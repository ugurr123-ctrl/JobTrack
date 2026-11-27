import type { ExtractedJobData } from '../types/application';
import {
  collectPageJsonLdAndTitle,
  extractJobPostingFromJsonLd,
  sanitizePlainText,
} from '../utils/jobPostingParser';
import { validateHttpUrl } from '../utils/url';

export interface SimulatedTabContext {
  title: string;
  url: string;
  jsonLdBlocks?: string[];
  accessible: boolean;
}

const RESTRICTED_URL_PREFIXES = [
  'chrome://',
  'chrome-extension://',
  'edge://',
  'about:',
  'view-source:',
  'devtools://',
  'file://',
  'https://chrome.google.com/webstore',
  'https://chromewebstore.google.com',
];

export function isChromeExtensionRuntime(): boolean {
  return (
    typeof chrome !== 'undefined' &&
    typeof chrome.runtime !== 'undefined' &&
    typeof chrome.runtime.id === 'string' &&
    chrome.runtime.id.length > 0
  );
}

function isRestrictedUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return RESTRICTED_URL_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

export function extractFromTabSnapshot(tab: SimulatedTabContext): ExtractedJobData {
  const urlCheck = validateHttpUrl(tab.url, { allowEmpty: false });
  const validJobUrl = urlCheck.valid ? urlCheck.url : '';
  const cleanPageTitle = sanitizePlainText(tab.title);

  if (!tab.accessible || !urlCheck.valid || isRestrictedUrl(tab.url)) {
    return {
      position: '',
      company: '',
      location: '',
      jobUrl: validJobUrl,
      source: 'manual',
      tabAccessible: false,
      pageTitle: cleanPageTitle,
    };
  }

  const parsed = extractJobPostingFromJsonLd(
    tab.jsonLdBlocks ?? [],
    cleanPageTitle
  );

  return {
    position: parsed.position,
    company: parsed.company,
    location: parsed.location,
    jobUrl: validJobUrl,
    source: parsed.foundJobPosting ? 'json-ld' : 'page-fallback',
    tabAccessible: true,
    pageTitle: cleanPageTitle,
  };
}

/**
 * Reads the currently active tab title, URL, and schema.org JobPosting JSON-LD
 * strictly on-demand when the extension popup opens.
 */
export async function extractActiveTabJobData(
  simulatedTab?: SimulatedTabContext
): Promise<ExtractedJobData> {
  if (simulatedTab) {
    return extractFromTabSnapshot(simulatedTab);
  }

  if (
    !isChromeExtensionRuntime() ||
    typeof chrome.tabs === 'undefined' ||
    typeof chrome.scripting === 'undefined'
  ) {
    return {
      position: '',
      company: '',
      location: '',
      jobUrl: '',
      source: 'manual',
      tabAccessible: false,
      pageTitle: '',
    };
  }

  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const activeTab = tabs[0];
    if (!activeTab || activeTab.id === undefined) {
      return {
        position: '',
        company: '',
        location: '',
        jobUrl: '',
        source: 'manual',
        tabAccessible: false,
        pageTitle: '',
      };
    }

    const tabUrl = activeTab.url ?? '';
    const tabTitle = activeTab.title ?? '';
    const urlCheck = validateHttpUrl(tabUrl, { allowEmpty: false });

    if (!urlCheck.valid || isRestrictedUrl(tabUrl)) {
      return {
        position: '',
        company: '',
        location: '',
        jobUrl: '',
        source: 'manual',
        tabAccessible: false,
        pageTitle: sanitizePlainText(tabTitle),
      };
    }

    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId: activeTab.id },
        func: collectPageJsonLdAndTitle,
      });

      const payload = results?.[0]?.result;
      const pageTitle = sanitizePlainText(payload?.title || tabTitle);
      const blocks = Array.isArray(payload?.jsonLdBlocks)
        ? payload.jsonLdBlocks
        : [];

      const parsed = extractJobPostingFromJsonLd(blocks, pageTitle);
      return {
        position: parsed.position,
        company: parsed.company,
        location: parsed.location,
        jobUrl: urlCheck.url,
        source: parsed.foundJobPosting ? 'json-ld' : 'page-fallback',
        tabAccessible: true,
        pageTitle,
      };
    } catch {
      // Scripting blocked on this tab — fall back to tab title and URL if http/https
      return {
        position: sanitizePlainText(tabTitle),
        company: '',
        location: '',
        jobUrl: urlCheck.url,
        source: 'manual',
        tabAccessible: false,
        pageTitle: sanitizePlainText(tabTitle),
      };
    }
  } catch {
    return {
      position: '',
      company: '',
      location: '',
      jobUrl: '',
      source: 'manual',
      tabAccessible: false,
      pageTitle: '',
    };
  }
}

export function openDashboardTab(
  applicationId?: string,
  fallbackNavigate?: (applicationId?: string) => void
): void {
  const query = applicationId ? `?id=${encodeURIComponent(applicationId)}` : '';

  if (isChromeExtensionRuntime() && typeof chrome.tabs?.create === 'function') {
    const url = chrome.runtime.getURL(`dashboard.html${query}`);
    void chrome.tabs.create({ url });
    return;
  }

  if (fallbackNavigate) {
    fallbackNavigate(applicationId);
    return;
  }

  // Fallback for standalone dashboard.html in local dev
  if (typeof window !== 'undefined') {
    const targetUrl = `./dashboard.html${query}`;
    window.location.assign(targetUrl);
  }
}

export function openSafeExternalUrl(rawUrl: string): boolean {
  const check = validateHttpUrl(rawUrl, { allowEmpty: false });
  if (!check.valid) return false;

  if (isChromeExtensionRuntime() && typeof chrome.tabs?.create === 'function') {
    void chrome.tabs.create({ url: check.url });
    return true;
  }

  const anchor = document.createElement('a');
  anchor.href = check.url;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.click();
  return true;
}
