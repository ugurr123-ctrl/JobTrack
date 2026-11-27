import {
  type ApplicationOutcome,
  type ApplicationStatus,
  type CreateApplicationInput,
  type JobApplication,
  type UpdateApplicationInput,
  isApplicationOutcome,
  isApplicationStatus,
} from '../types/application';
import { isValidDateOnly, normalizeDateOnly } from '../utils/dates';
import { sanitizePlainText } from '../utils/jobPostingParser';
import { normalizeJobUrl, validateHttpUrl } from '../utils/url';
import {
  STORAGE_KEY,
  StorageAccessError,
  type StorageBackend,
  createDefaultStorageBackend,
} from './storageBackend';

export class ValidationError extends Error {
  readonly fieldErrors: Record<string, string>;

  constructor(message: string, fieldErrors: Record<string, string> = {}) {
    super(message);
    this.name = 'ValidationError';
    this.fieldErrors = fieldErrors;
  }
}

export class StaleWriteError extends Error {
  readonly latestRecord: JobApplication | null;

  constructor(message: string, latestRecord: JobApplication | null) {
    super(message);
    this.name = 'StaleWriteError';
    this.latestRecord = latestRecord;
  }
}

interface StoredEnvelope {
  schemaVersion: 1;
  applications: JobApplication[];
}

const LOCK_NAME = 'tavriqelo-jobtrack-storage-v1';

function generateUniqueId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const randomPart = Math.random().toString(36).slice(2, 11);
  return `job_${Date.now().toString(36)}_${randomPart}`;
}

function sanitizeStoredApplication(raw: unknown): JobApplication | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;

  const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : null;
  const position = typeof rec.position === 'string' ? rec.position.trim() : '';
  if (!id || !position) return null;

  const company = typeof rec.company === 'string' ? rec.company.trim() : '';
  const location = typeof rec.location === 'string' ? rec.location.trim() : '';

  const rawUrl = typeof rec.jobUrl === 'string' ? rec.jobUrl.trim() : '';
  const urlCheck = validateHttpUrl(rawUrl, { allowEmpty: true });
  const jobUrl = urlCheck.valid ? urlCheck.url : '';
  const normalizedUrl = urlCheck.valid ? urlCheck.normalizedUrl : '';

  const status: ApplicationStatus = isApplicationStatus(rec.status)
    ? rec.status
    : 'Saved';

  let outcome: ApplicationOutcome | null = null;
  if (status === 'Closed' && isApplicationOutcome(rec.outcome)) {
    outcome = rec.outcome;
  }

  const appliedAt = isValidDateOnly(rec.appliedAt) ? rec.appliedAt : null;
  const followUpAt = isValidDateOnly(rec.followUpAt) ? rec.followUpAt : null;
  const notes = typeof rec.notes === 'string' ? rec.notes : '';

  const createdAt =
    typeof rec.createdAt === 'string' && !Number.isNaN(Date.parse(rec.createdAt))
      ? rec.createdAt
      : new Date().toISOString();
  const updatedAt =
    typeof rec.updatedAt === 'string' && !Number.isNaN(Date.parse(rec.updatedAt))
      ? rec.updatedAt
      : createdAt;

  return {
    id,
    position,
    company,
    location,
    jobUrl,
    normalizedUrl,
    status,
    outcome,
    appliedAt,
    followUpAt,
    notes,
    createdAt,
    updatedAt,
  };
}

function parseEnvelope(raw: unknown): JobApplication[] {
  if (raw === undefined || raw === null) {
    return [];
  }

  let list: unknown[];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (
    typeof raw === 'object' &&
    Array.isArray((raw as Partial<StoredEnvelope>).applications)
  ) {
    list = (raw as StoredEnvelope).applications;
  } else {
    throw new StorageAccessError(
      'Saved application data is in an unrecognized format.'
    );
  }

  const seenIds = new Set<string>();
  const sanitized: JobApplication[] = [];
  for (const item of list) {
    const valid = sanitizeStoredApplication(item);
    if (valid && !seenIds.has(valid.id)) {
      seenIds.add(valid.id);
      sanitized.push(valid);
    }
  }
  return sanitized;
}

function validateDateField(
  value: string | null | undefined,
  fieldName: string,
  label: string,
  errors: Record<string, string>
): string | null {
  if (value === undefined || value === null || value.trim() === '') {
    return null;
  }
  const normalized = normalizeDateOnly(value);
  if (!normalized) {
    errors[fieldName] = `${label} must be a valid date (YYYY-MM-DD).`;
    return null;
  }
  return normalized;
}

export class ApplicationStore {
  private readonly backend: StorageBackend;
  private mutationQueue: Promise<void> = Promise.resolve();

  constructor(backend: StorageBackend = createDefaultStorageBackend()) {
    this.backend = backend;
  }

  /**
   * Serializes read-modify-write operations both in-process (FIFO queue)
   * and across extension contexts (popup.html + dashboard.html) via Web Locks API.
   */
  private runSerialized<T>(task: () => Promise<T>): Promise<T> {
    const executeWithCrossContextLock = async (): Promise<T> => {
      if (
        typeof navigator !== 'undefined' &&
        navigator.locks &&
        typeof navigator.locks.request === 'function'
      ) {
        return navigator.locks.request(LOCK_NAME, async () => task());
      }
      return task();
    };

    const next = this.mutationQueue.then(executeWithCrossContextLock, executeWithCrossContextLock);
    this.mutationQueue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  private async readAllRaw(): Promise<JobApplication[]> {
    const raw = await this.backend.get(STORAGE_KEY);
    return parseEnvelope(raw);
  }

  private async writeAllRaw(applications: JobApplication[]): Promise<void> {
    const envelope: StoredEnvelope = {
      schemaVersion: 1,
      applications,
    };
    await this.backend.set(STORAGE_KEY, envelope);
  }

  async listApplications(): Promise<JobApplication[]> {
    return this.readAllRaw();
  }

  async getApplicationById(id: string): Promise<JobApplication | null> {
    const all = await this.readAllRaw();
    return all.find((app) => app.id === id) ?? null;
  }

  async findByUrl(rawUrl: string): Promise<JobApplication[]> {
    const normalized = normalizeJobUrl(rawUrl);
    if (!normalized) return [];
    const all = await this.readAllRaw();
    return all.filter((app) => app.normalizedUrl === normalized);
  }

  async createApplication(input: CreateApplicationInput): Promise<JobApplication> {
    const fieldErrors: Record<string, string> = {};

    const position = sanitizePlainText(input.position);
    if (!position) {
      fieldErrors.position = 'Position is required.';
    }

    const company = sanitizePlainText(input.company ?? '');
    const location = sanitizePlainText(input.location ?? '');

    const rawUrl = (input.jobUrl ?? '').trim();
    const urlResult = validateHttpUrl(rawUrl, { allowEmpty: true });
    if (!urlResult.valid) {
      fieldErrors.jobUrl = urlResult.error ?? 'Enter a valid http:// or https:// URL.';
    }

    const status: ApplicationStatus = input.status ?? 'Saved';
    if (!isApplicationStatus(status)) {
      fieldErrors.status = 'Select a valid status.';
    }

    let outcome: ApplicationOutcome | null = null;
    if (status === 'Closed' && input.outcome) {
      if (!isApplicationOutcome(input.outcome)) {
        fieldErrors.outcome = 'Select a valid outcome.';
      } else {
        outcome = input.outcome;
      }
    }

    const appliedAt = validateDateField(
      input.appliedAt,
      'appliedAt',
      'Applied date',
      fieldErrors
    );
    const followUpAt = validateDateField(
      input.followUpAt,
      'followUpAt',
      'Follow-up date',
      fieldErrors
    );

    if (Object.keys(fieldErrors).length > 0) {
      throw new ValidationError('Please fix the highlighted fields.', fieldErrors);
    }

    const notes = typeof input.notes === 'string' ? input.notes : '';

    return this.runSerialized(async () => {
      const existing = await this.readAllRaw();
      const now = new Date().toISOString();

      const record: JobApplication = {
        id: generateUniqueId(),
        position,
        company,
        location,
        jobUrl: urlResult.url,
        normalizedUrl: urlResult.normalizedUrl,
        status,
        outcome,
        appliedAt,
        followUpAt,
        notes,
        createdAt: now,
        updatedAt: now,
      };

      await this.writeAllRaw([record, ...existing]);
      return record;
    });
  }

  async updateApplication(
    id: string,
    patch: UpdateApplicationInput,
    options: { expectedUpdatedAt?: string } = {}
  ): Promise<JobApplication> {
    const fieldErrors: Record<string, string> = {};

    if (patch.position !== undefined) {
      const cleaned = sanitizePlainText(patch.position);
      if (!cleaned) {
        fieldErrors.position = 'Position is required.';
      }
    }

    let validatedUrl: { url: string; normalizedUrl: string } | undefined;
    if (patch.jobUrl !== undefined) {
      const urlResult = validateHttpUrl(patch.jobUrl, { allowEmpty: true });
      if (!urlResult.valid) {
        fieldErrors.jobUrl = urlResult.error ?? 'Enter a valid http:// or https:// URL.';
      } else {
        validatedUrl = {
          url: urlResult.url,
          normalizedUrl: urlResult.normalizedUrl,
        };
      }
    }

    if (patch.status !== undefined && !isApplicationStatus(patch.status)) {
      fieldErrors.status = 'Select a valid status.';
    }

    if (
      patch.outcome !== undefined &&
      patch.outcome !== null &&
      !isApplicationOutcome(patch.outcome)
    ) {
      fieldErrors.outcome = 'Select a valid outcome.';
    }

    const nextAppliedAt =
      patch.appliedAt !== undefined
        ? validateDateField(patch.appliedAt, 'appliedAt', 'Applied date', fieldErrors)
        : undefined;
    const nextFollowUpAt =
      patch.followUpAt !== undefined
        ? validateDateField(patch.followUpAt, 'followUpAt', 'Follow-up date', fieldErrors)
        : undefined;

    if (Object.keys(fieldErrors).length > 0) {
      throw new ValidationError('Please fix the highlighted fields.', fieldErrors);
    }

    return this.runSerialized(async () => {
      const existingList = await this.readAllRaw();
      const idx = existingList.findIndex((item) => item.id === id);
      if (idx === -1) {
        throw new StaleWriteError(
          'This application was deleted in another tab.',
          null
        );
      }

      const current = existingList[idx];
      if (
        options.expectedUpdatedAt &&
        current.updatedAt !== options.expectedUpdatedAt
      ) {
        throw new StaleWriteError(
          'This application was updated in another view. Please review the latest changes before saving.',
          current
        );
      }

      const nextStatus = patch.status ?? current.status;
      let nextOutcome: ApplicationOutcome | null =
        patch.outcome !== undefined ? patch.outcome : current.outcome;
      if (nextStatus !== 'Closed') {
        nextOutcome = null;
      }

      // Ensure updatedAt strictly advances even if two edits occur in the same ms
      let nowIso = new Date().toISOString();
      if (nowIso <= current.updatedAt) {
        nowIso = new Date(Date.parse(current.updatedAt) + 1).toISOString();
      }

      const updated: JobApplication = {
        ...current,
        position:
          patch.position !== undefined
            ? sanitizePlainText(patch.position)
            : current.position,
        company:
          patch.company !== undefined
            ? sanitizePlainText(patch.company)
            : current.company,
        location:
          patch.location !== undefined
            ? sanitizePlainText(patch.location)
            : current.location,
        jobUrl: validatedUrl ? validatedUrl.url : current.jobUrl,
        normalizedUrl: validatedUrl
          ? validatedUrl.normalizedUrl
          : current.normalizedUrl,
        status: nextStatus,
        outcome: nextOutcome,
        appliedAt: nextAppliedAt !== undefined ? nextAppliedAt : current.appliedAt,
        followUpAt: nextFollowUpAt !== undefined ? nextFollowUpAt : current.followUpAt,
        notes: patch.notes !== undefined ? patch.notes : current.notes,
        updatedAt: nowIso,
      };

      const nextList = [...existingList];
      nextList[idx] = updated;
      await this.writeAllRaw(nextList);
      return updated;
    });
  }

  async deleteApplication(id: string): Promise<boolean> {
    return this.runSerialized(async () => {
      const existingList = await this.readAllRaw();
      const nextList = existingList.filter((item) => item.id !== id);
      if (nextList.length === existingList.length) {
        return false;
      }
      await this.writeAllRaw(nextList);
      return true;
    });
  }

  subscribe(
    onData: (applications: JobApplication[]) => void,
    onError?: (error: Error) => void
  ): () => void {
    return this.backend.subscribe(STORAGE_KEY, (rawValue) => {
      try {
        const parsed = parseEnvelope(rawValue);
        onData(parsed);
      } catch (error) {
        if (onError) {
          onError(
            error instanceof Error
              ? error
              : new StorageAccessError('Unable to sync storage update.')
          );
        }
      }
    });
  }
}

export const applicationStore = new ApplicationStore();
