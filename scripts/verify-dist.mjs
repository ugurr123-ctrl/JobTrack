import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve(process.cwd(), 'dist');
const errors = [];

function assertFileExists(relativePath, sourceLabel) {
  const cleaned = relativePath.replace(/^\.\//, '').replace(/^\//, '');
  const fullPath = path.join(distDir, cleaned);
  if (!fs.existsSync(fullPath)) {
    errors.push(`Missing file referenced by ${sourceLabel}: ${relativePath}`);
    return null;
  }
  const stat = fs.statSync(fullPath);
  if (!stat.isFile() || stat.size === 0) {
    errors.push(`Empty or invalid file referenced by ${sourceLabel}: ${relativePath}`);
    return null;
  }
  return fullPath;
}

const manifestPath = assertFileExists('manifest.json', 'extension root');
if (manifestPath) {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  if (manifest.manifest_version !== 3) {
    errors.push(`Expected manifest_version 3, got ${manifest.manifest_version}`);
  }

  const allowedPermissions = new Set(['storage', 'activeTab', 'scripting']);
  const perms = Array.isArray(manifest.permissions) ? manifest.permissions : [];
  for (const perm of perms) {
    if (!allowedPermissions.has(perm)) {
      errors.push(`Disallowed permission in manifest.json: ${perm}`);
    }
  }
  for (const required of allowedPermissions) {
    if (!perms.includes(required)) {
      errors.push(`Missing required permission in manifest.json: ${required}`);
    }
  }
  if (manifest.host_permissions && manifest.host_permissions.length > 0) {
    errors.push('manifest.json must not declare permanent host_permissions');
  }

  if (manifest.action?.default_popup) {
    assertFileExists(manifest.action.default_popup, 'manifest.action.default_popup');
  } else {
    errors.push('manifest.json missing action.default_popup');
  }

  const requiredIconSizes = ['16', '32', '48', '128'];
  for (const size of requiredIconSizes) {
    const iconPath = manifest.icons?.[size];
    const actionIconPath = manifest.action?.default_icon?.[size];
    if (!iconPath) {
      errors.push(`manifest.json missing icons[${size}]`);
    } else {
      assertFileExists(iconPath, `manifest.icons[${size}]`);
    }
    if (!actionIconPath) {
      errors.push(`manifest.json missing action.default_icon[${size}]`);
    } else {
      assertFileExists(actionIconPath, `manifest.action.default_icon[${size}]`);
    }
  }
}

const htmlFiles = ['popup.html', 'dashboard.html'];
for (const htmlFile of htmlFiles) {
  const fullHtmlPath = assertFileExists(htmlFile, 'extension entry point');
  if (!fullHtmlPath) continue;

  const html = fs.readFileSync(fullHtmlPath, 'utf8');

  // Check for external scripts, stylesheets, or font links
  const externalRefRegex = /(?:src|href)=["'](https?:\/\/[^"']+)["']/gi;
  let extMatch;
  while ((extMatch = externalRefRegex.exec(html)) !== null) {
    errors.push(`External URL not allowed in ${htmlFile}: ${extMatch[1]}`);
  }

  // Verify every local src/href reference exists in dist/
  const assetRefRegex = /(?:src|href)=["']([^"']+)["']/gi;
  let match;
  while ((match = assetRefRegex.exec(html)) !== null) {
    const ref = match[1];
    if (ref.startsWith('#') || ref.startsWith('data:')) continue;
    assertFileExists(ref, htmlFile);
  }
}

if (errors.length > 0) {
  console.error('Extension dist verification FAILED:');
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log('Extension dist verification PASSED: manifest.json, popup.html, dashboard.html, icons (16/32/48/128), and all bundled assets verified.');
