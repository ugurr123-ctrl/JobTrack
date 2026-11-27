import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZES = [16, 32, 48, 128];
const OUTPUT_DIR = path.resolve(process.cwd(), 'public', 'icons');

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc ^= buffer[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBytes, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([length, typeBytes, data, crc]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter type None
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  return (
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
    Math.min(Math.max(qx, qy), 0) -
    r
  );
}

function sampleIconPixel(u, v) {
  // Normalized coordinates in [-1, 1]
  const x = u * 2 - 1;
  const y = v * 2 - 1;

  // Rounded square container
  const bgDist = sdRoundedBox(x, y, 0.92, 0.92, 0.32);
  if (bgDist > 0.04) {
    return [0, 0, 0, 0];
  }

  // Subtle Tavriqelo deep purple gradient (#6D28D9 -> #4C1D95)
  const t = clamp((u * 0.45 + v * 0.75), 0, 1);
  let r = 109 * (1 - t) + 76 * t;
  let g = 40 * (1 - t) + 29 * t;
  let b = 217 * (1 - t) + 149 * t;

  // Soft top highlight rim inside rounded container
  if (bgDist < -0.02 && bgDist > -0.09 && y < 0) {
    r = r * 0.9 + 255 * 0.1;
    g = g * 0.9 + 255 * 0.1;
    b = b * 0.9 + 255 * 0.1;
  }

  // Crisp white geometric "T" + track check mark emblem
  // Top bar of T
  const topBar = sdRoundedBox(x, y + 0.34, 0.46, 0.125, 0.06);
  // Vertical stem of T
  const stem = sdRoundedBox(x + 0.08, y - 0.08, 0.125, 0.44, 0.06);
  // Right accent tracker dot / notch in soft lilac-white
  const trackMark = sdRoundedBox(x - 0.30, y - 0.28, 0.15, 0.15, 0.06);

  const glyphDist = Math.min(topBar, stem);

  if (glyphDist <= 0) {
    r = 255;
    g = 255;
    b = 255;
  } else if (trackMark <= 0) {
    r = 221;
    g = 214;
    b = 254;
  }

  const alpha = clamp((0.02 - bgDist) / 0.04, 0, 1) * 255;
  return [r, g, b, alpha];
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const samples = 4; // 4x4 supersampling for razor-sharp anti-aliasing at 16px..128px

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rAcc = 0;
      let gAcc = 0;
      let bAcc = 0;
      let aAcc = 0;

      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const u = (x + (sx + 0.5) / samples) / size;
          const v = (y + (sy + 0.5) / samples) / size;
          const [r, g, b, a] = sampleIconPixel(u, v);
          rAcc += r * (a / 255);
          gAcc += g * (a / 255);
          bAcc += b * (a / 255);
          aAcc += a;
        }
      }

      const count = samples * samples;
      const a = aAcc / count;
      const idx = (y * size + x) * 4;
      if (a > 0.01) {
        const alphaNorm = a / 255;
        rgba[idx] = Math.round(clamp(rAcc / count / alphaNorm, 0, 255));
        rgba[idx + 1] = Math.round(clamp(gAcc / count / alphaNorm, 0, 255));
        rgba[idx + 2] = Math.round(clamp(bAcc / count / alphaNorm, 0, 255));
        rgba[idx + 3] = Math.round(clamp(a, 0, 255));
      } else {
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 0;
      }
    }
  }

  return encodePng(size, size, rgba);
}

fs.mkdirSync(OUTPUT_DIR, { recursive: true });
for (const size of SIZES) {
  const png = renderIcon(size);
  const filePath = path.join(OUTPUT_DIR, `icon-${size}.png`);
  fs.writeFileSync(filePath, png);
  console.log(`Generated ${path.relative(process.cwd(), filePath)} (${png.length} bytes)`);
}
