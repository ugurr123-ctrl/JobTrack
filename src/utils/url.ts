const TRACKING_PARAM_EXACT = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'gbraid',
  'wbraid',
  'msclkid',
  'yclid',
  'twclid',
  'ttclid',
  'li_fat_id',
  'mc_cid',
  'mc_eid',
  'trk',
  'trkinfo',
  'trackingid',
  'lipi',
  'midtoken',
  'midsig',
  'ebp',
  'recommendedflavor',
  'refid',
  'ref',
  'ref_src',
  'referrer',
  'src',
  'source',
  'campaign',
  'icid',
  's_cid',
  'si',
  'igshid',
  '_ga',
  '_gl',
  '_hsenc',
  '_hsmi',
  'hsctatracking',
  'mkt_tok',
  'vero_id',
  'oly_anon_id',
  'oly_enc_id',
  'spm',
  'from',
  'origin',
]);

// Explicitly protected job identifier parameters that must never be stripped
const JOB_ID_PARAM_PROTECTED = new Set([
  'id',
  'jobid',
  'job_id',
  'jk',
  'vjk',
  'gh_jid',
  'currentjobid',
  'requisitionid',
  'reqid',
  'req_id',
  'postingid',
  'posting_id',
  'job',
  'jid',
  'position',
  'positionid',
  'vacancy',
  'vacancyid',
  'opening',
  'openingid',
  'opportunityid',
]);

function isTrackingParam(paramName: string): boolean {
  const lower = paramName.toLowerCase();
  if (JOB_ID_PARAM_PROTECTED.has(lower)) {
    return false;
  }
  if (lower.startsWith('utm_') || lower.startsWith('hsa_')) {
    return true;
  }
  return TRACKING_PARAM_EXACT.has(lower);
}

export interface UrlValidationResult {
  valid: boolean;
  url: string;
  normalizedUrl: string;
  error?: string;
}

/**
 * Validates that a URL uses strictly http:// or https://.
 * Empty string is allowed when `allowEmpty` is true.
 */
export function validateHttpUrl(
  rawUrl: string,
  options: { allowEmpty?: boolean } = {}
): UrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    if (options.allowEmpty) {
      return { valid: true, url: '', normalizedUrl: '' };
    }
    return {
      valid: false,
      url: '',
      normalizedUrl: '',
      error: 'Enter a valid http:// or https:// URL.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      url: trimmed,
      normalizedUrl: '',
      error: 'Enter a valid http:// or https:// URL.',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      valid: false,
      url: trimmed,
      normalizedUrl: '',
      error: 'Only http:// and https:// URLs are allowed.',
    };
  }

  if (!parsed.hostname) {
    return {
      valid: false,
      url: trimmed,
      normalizedUrl: '',
      error: 'URL must include a valid domain name.',
    };
  }

  return {
    valid: true,
    url: trimmed,
    normalizedUrl: normalizeJobUrl(trimmed),
  };
}

/**
 * Normalizes a job URL for duplicate detection:
 * - Accepts only http/https (returns empty string otherwise)
 * - Lowercases protocol and hostname, removes default ports
 * - Removes hash fragment and trailing slashes on non-root paths
 * - Strips known marketing/tracking query params while preserving job IDs
 * - Sorts remaining query params deterministically
 */
export function normalizeJobUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return '';
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return '';
  }

  const protocol = parsed.protocol.toLowerCase();
  const hostname = parsed.hostname.toLowerCase();
  let port = parsed.port;
  if ((protocol === 'http:' && port === '80') || (protocol === 'https:' && port === '443')) {
    port = '';
  }

  let pathname = parsed.pathname || '/';
  // Collapse duplicate slashes and trim trailing slash (except root)
  pathname = pathname.replace(/\/{2,}/g, '/');
  if (pathname.length > 1 && pathname.endsWith('/')) {
    pathname = pathname.slice(0, -1);
  }

  const keptParams: Array<[string, string]> = [];
  parsed.searchParams.forEach((value, key) => {
    if (!isTrackingParam(key)) {
      keptParams.push([key, value]);
    }
  });

  keptParams.sort((a, b) => {
    const keyCmp = a[0].localeCompare(b[0]);
    return keyCmp !== 0 ? keyCmp : a[1].localeCompare(b[1]);
  });

  const cleanParams = new URLSearchParams();
  for (const [k, v] of keptParams) {
    cleanParams.append(k, v);
  }
  const search = cleanParams.toString();

  const origin = `${protocol}//${hostname}${port ? `:${port}` : ''}`;
  return `${origin}${pathname}${search ? `?${search}` : ''}`;
}
