import type { JobApplication } from '../types/application';
import { getTodayDateString } from './dates';

const CSV_HEADERS = [
  'ID',
  'Position',
  'Company',
  'Location',
  'Status',
  'Outcome',
  'Applied Date',
  'Follow-up Date',
  'Job URL',
  'Notes',
  'Created At',
  'Updated At',
] as const;

const FORMULA_TRIGGER_REGEX = /^[\s]*[=+\-@]|^[\t\r]/;

/**
 * Prevents spreadsheet formula injection (CSV/Excel injection) and escapes
 * commas, quotes, and multi-line newlines per RFC 4180.
 */
export function sanitizeAndEscapeCsvCell(rawValue: string | null | undefined): string {
  let value = rawValue ?? '';
  if (typeof value !== 'string') {
    value = String(value);
  }

  // Neutralize formula execution in Excel / Calc / Google Sheets
  if (value.length > 0 && FORMULA_TRIGGER_REGEX.test(value)) {
    value = `'${value}`;
  }

  const needsQuotes =
    value.includes(',') ||
    value.includes('"') ||
    value.includes('\n') ||
    value.includes('\r');

  if (needsQuotes) {
    return `"${value.replace(/"/g, '""')}"`;
  }

  return value;
}

/**
 * Serializes job applications into RFC 4180 CSV with CRLF line endings
 * and Excel formula injection protection.
 */
export function applicationsToCsv(applications: readonly JobApplication[]): string {
  const headerLine = CSV_HEADERS.map((h) => sanitizeAndEscapeCsvCell(h)).join(',');
  const rows = applications.map((app) => {
    const fields = [
      app.id,
      app.position,
      app.company,
      app.location,
      app.status,
      app.outcome ?? '',
      app.appliedAt ?? '',
      app.followUpAt ?? '',
      app.jobUrl,
      app.notes,
      app.createdAt,
      app.updatedAt,
    ];
    return fields.map((field) => sanitizeAndEscapeCsvCell(field)).join(',');
  });

  return [headerLine, ...rows].join('\r\n');
}

/**
 * Triggers a browser file download of the CSV export with UTF-8 BOM
 * for smooth Excel character decoding.
 */
export function downloadApplicationsCsv(applications: readonly JobApplication[]): void {
  const csvContent = `\uFEFF${applicationsToCsv(applications)}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `tavriqelo-jobtrack-${getTodayDateString()}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
