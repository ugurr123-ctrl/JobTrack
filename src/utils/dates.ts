import type { JobApplication } from '../types/application';

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Returns today's local calendar date formatted as YYYY-MM-DD.
 */
export function getTodayDateString(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Validates a YYYY-MM-DD day string and confirms it is a real calendar date.
 */
export function isValidDateOnly(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_ONLY_REGEX.test(value)) {
    return false;
  }
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}

/**
 * Normalizes optional date-only input to YYYY-MM-DD or null.
 */
export function normalizeDateOnly(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return isValidDateOnly(trimmed) ? trimmed : null;
}

/**
 * Returns true if the application has a followUpAt date strictly before today
 * and is not in the Closed status.
 */
export function isFollowUpOverdue(
  application: Pick<JobApplication, 'followUpAt' | 'status'>,
  today: string = getTodayDateString()
): boolean {
  if (application.status === 'Closed') {
    return false;
  }
  if (!application.followUpAt || !isValidDateOnly(application.followUpAt)) {
    return false;
  }
  return application.followUpAt < today;
}

/**
 * Returns the effective sort timestamp in ms:
 * uses appliedAt when present, otherwise falls back to createdAt.
 */
export function getEffectiveSortTimestamp(
  application: Pick<JobApplication, 'appliedAt' | 'createdAt'>
): number {
  if (application.appliedAt && isValidDateOnly(application.appliedAt)) {
    // Compare date-only consistently at end-of-day UTC or parse YYYY-MM-DD
    const [y, m, d] = application.appliedAt.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  }
  const created = Date.parse(application.createdAt);
  return Number.isNaN(created) ? 0 : created;
}

/**
 * Formats a YYYY-MM-DD date-only string for crisp English UI display (e.g., "Nov 27, 2026").
 */
export function formatDateOnly(dateStr: string | null | undefined): string {
  if (!dateStr || !isValidDateOnly(dateStr)) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

/**
 * Formats an ISO timestamp string to a concise calendar date (e.g., "Nov 27, 2026").
 */
export function formatIsoDate(isoStr: string | null | undefined): string {
  if (!isoStr) return '';
  const parsed = new Date(isoStr);
  if (Number.isNaN(parsed.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(parsed);
}
