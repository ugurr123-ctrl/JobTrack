export interface ParsedJobPosting {
  position: string;
  company: string;
  location: string;
  foundJobPosting: boolean;
}

/**
 * Sanitizes text extracted from external pages into clean plain text.
 * Strips HTML tags if present in structured data descriptions/titles
 * and normalizes whitespace.
 */
export function sanitizePlainText(input: unknown): string {
  if (typeof input !== 'string') return '';
  // Remove simple HTML tags if a job site embedded markup in JSON-LD title/location
  const withoutTags = input.replace(/<[^>]*>/g, ' ');
  return withoutTags
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isJobPostingType(typeValue: unknown): boolean {
  if (typeof typeValue === 'string') {
    const normalized = typeValue.trim().toLowerCase();
    return (
      normalized === 'jobposting' ||
      normalized.endsWith('/jobposting') ||
      normalized.endsWith(':jobposting')
    );
  }
  if (Array.isArray(typeValue)) {
    return typeValue.some((item) => isJobPostingType(item));
  }
  return false;
}

function findJobPostingNode(node: unknown): Record<string, unknown> | null {
  if (!node || typeof node !== 'object') {
    return null;
  }

  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findJobPostingNode(item);
      if (found) return found;
    }
    return null;
  }

  const record = node as Record<string, unknown>;
  if (isJobPostingType(record['@type'])) {
    return record;
  }

  if (Array.isArray(record['@graph'])) {
    const foundInGraph = findJobPostingNode(record['@graph']);
    if (foundInGraph) return foundInGraph;
  }

  if (record['mainEntity'] && typeof record['mainEntity'] === 'object') {
    const foundInMain = findJobPostingNode(record['mainEntity']);
    if (foundInMain) return foundInMain;
  }

  return null;
}

function buildIdMap(node: unknown, map: Map<string, Record<string, unknown>>): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) buildIdMap(item, map);
    return;
  }
  const rec = node as Record<string, unknown>;
  if (typeof rec['@id'] === 'string' && rec['@id'].trim()) {
    map.set(rec['@id'].trim(), rec);
  }
  if (Array.isArray(rec['@graph'])) {
    buildIdMap(rec['@graph'], map);
  }
}

function extractCompanyName(
  hiringOrg: unknown,
  idMap: Map<string, Record<string, unknown>>
): string {
  if (!hiringOrg) return '';
  if (typeof hiringOrg === 'string') {
    return sanitizePlainText(hiringOrg);
  }
  if (Array.isArray(hiringOrg)) {
    for (const item of hiringOrg) {
      const name = extractCompanyName(item, idMap);
      if (name) return name;
    }
    return '';
  }
  if (typeof hiringOrg === 'object') {
    const org = hiringOrg as Record<string, unknown>;
    if (typeof org.name === 'string') {
      return sanitizePlainText(org.name);
    }
    if (typeof org.legalName === 'string') {
      return sanitizePlainText(org.legalName);
    }
    if (typeof org['@id'] === 'string') {
      const referenced = idMap.get(org['@id'].trim());
      if (referenced && referenced !== org) {
        return extractCompanyName(referenced, idMap);
      }
    }
  }
  return '';
}

function extractAddressText(address: unknown): string {
  if (!address) return '';
  if (typeof address === 'string') {
    return sanitizePlainText(address);
  }
  if (Array.isArray(address)) {
    for (const item of address) {
      const text = extractAddressText(item);
      if (text) return text;
    }
    return '';
  }
  if (typeof address === 'object') {
    const addr = address as Record<string, unknown>;
    const locality = sanitizePlainText(addr.addressLocality);
    const region = sanitizePlainText(addr.addressRegion);
    const countryRaw = addr.addressCountry;
    let country = '';
    if (typeof countryRaw === 'string') {
      country = sanitizePlainText(countryRaw);
    } else if (countryRaw && typeof countryRaw === 'object') {
      country = sanitizePlainText((countryRaw as Record<string, unknown>).name);
    }

    const parts = [locality, region, country].filter(Boolean);
    // Deduplicate identical consecutive segments (e.g., "Singapore, Singapore")
    const uniqueParts: string[] = [];
    for (const part of parts) {
      if (!uniqueParts.some((existing) => existing.toLowerCase() === part.toLowerCase())) {
        uniqueParts.push(part);
      }
    }
    return uniqueParts.join(', ');
  }
  return '';
}

function extractSingleLocation(locationNode: unknown): string {
  if (!locationNode) return '';
  if (typeof locationNode === 'string') {
    return sanitizePlainText(locationNode);
  }
  if (typeof locationNode === 'object') {
    const loc = locationNode as Record<string, unknown>;
    const fromAddress = extractAddressText(loc.address);
    if (fromAddress) return fromAddress;
    if (typeof loc.name === 'string') {
      return sanitizePlainText(loc.name);
    }
  }
  return '';
}

function extractLocation(posting: Record<string, unknown>): string {
  const locations: string[] = [];

  const jobLocation = posting.jobLocation;
  if (Array.isArray(jobLocation)) {
    for (const item of jobLocation) {
      const text = extractSingleLocation(item);
      if (text && !locations.includes(text)) {
        locations.push(text);
      }
    }
  } else if (jobLocation) {
    const text = extractSingleLocation(jobLocation);
    if (text) locations.push(text);
  }

  const jobLocationType = sanitizePlainText(posting.jobLocationType).toUpperCase();
  const isRemote = jobLocationType === 'TELECOMMUTE';

  if (locations.length > 0) {
    const joined = locations.slice(0, 2).join(' / ');
    if (isRemote && !joined.toLowerCase().includes('remote')) {
      return `Remote (${joined})`;
    }
    return joined;
  }

  if (isRemote) {
    const req = posting.applicantLocationRequirements;
    let reqName = '';
    if (Array.isArray(req) && req.length > 0) {
      reqName = extractSingleLocation(req[0]);
    } else if (req) {
      reqName = extractSingleLocation(req);
    }
    return reqName ? `Remote (${reqName})` : 'Remote';
  }

  return '';
}

/**
 * Parses an array of raw JSON-LD script text blocks and extracts
 * schema.org JobPosting fields (position, company, location).
 * Handles object, array, and @graph structures and safely skips malformed JSON.
 * Never fabricates unknown fields; falls back to pageTitle for position when missing.
 */
export function extractJobPostingFromJsonLd(
  rawJsonLdBlocks: readonly string[],
  fallbackPageTitle: string = ''
): ParsedJobPosting {
  for (const rawBlock of rawJsonLdBlocks) {
    const trimmed = rawBlock.replace(/^\uFEFF/, '').trim();
    if (!trimmed) continue;

    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      // Malformed JSON-LD block — skip silently and try next block
      continue;
    }

    const posting = findJobPostingNode(parsed);
    if (!posting) continue;

    const idMap = new Map<string, Record<string, unknown>>();
    buildIdMap(parsed, idMap);

    const position =
      sanitizePlainText(posting.title) ||
      sanitizePlainText(posting.name) ||
      sanitizePlainText(fallbackPageTitle);
    const company = extractCompanyName(posting.hiringOrganization, idMap);
    const location = extractLocation(posting);

    return {
      position,
      company,
      location,
      foundJobPosting: true,
    };
  }

  return {
    position: sanitizePlainText(fallbackPageTitle),
    company: '',
    location: '',
    foundJobPosting: false,
  };
}

/**
 * Self-contained DOM collector function designed to be injected into the active tab
 * via chrome.scripting.executeScript({ target: { tabId }, func: collectPageJsonLdAndTitle }).
 * Must not reference any closure variables outside itself.
 */
export function collectPageJsonLdAndTitle(): {
  title: string;
  jsonLdBlocks: string[];
} {
  const scripts = Array.from(document.querySelectorAll('script[type]')).filter(
    (el) => (el.getAttribute('type') || '').toLowerCase().includes('ld+json')
  );
  const jsonLdBlocks = scripts
    .map((el) => el.textContent ?? '')
    .filter((content) => content.trim().length > 0);
  return {
    title: document.title || '',
    jsonLdBlocks,
  };
}
