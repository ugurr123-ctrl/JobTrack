export const APPLICATION_STATUSES = [
  'Saved',
  'Applied',
  'Interview',
  'Offer',
  'Closed',
] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const APPLICATION_OUTCOMES = [
  'Accepted',
  'Rejected',
  'Withdrawn',
  'Other',
] as const;

export type ApplicationOutcome = (typeof APPLICATION_OUTCOMES)[number];

export interface JobApplication {
  id: string;
  position: string;
  company: string;
  location: string;
  jobUrl: string;
  normalizedUrl: string;
  status: ApplicationStatus;
  outcome: ApplicationOutcome | null;
  appliedAt: string | null;
  followUpAt: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateApplicationInput {
  position: string;
  company?: string;
  location?: string;
  jobUrl?: string;
  status?: ApplicationStatus;
  outcome?: ApplicationOutcome | null;
  appliedAt?: string | null;
  followUpAt?: string | null;
  notes?: string;
}

export interface UpdateApplicationInput {
  position?: string;
  company?: string;
  location?: string;
  jobUrl?: string;
  status?: ApplicationStatus;
  outcome?: ApplicationOutcome | null;
  appliedAt?: string | null;
  followUpAt?: string | null;
  notes?: string;
}

export interface ExtractedJobData {
  position: string;
  company: string;
  location: string;
  jobUrl: string;
  source: 'json-ld' | 'page-fallback' | 'manual';
  tabAccessible: boolean;
  pageTitle: string;
}

export function isApplicationStatus(value: unknown): value is ApplicationStatus {
  return (
    typeof value === 'string' &&
    (APPLICATION_STATUSES as readonly string[]).includes(value)
  );
}

export function isApplicationOutcome(value: unknown): value is ApplicationOutcome {
  return (
    typeof value === 'string' &&
    (APPLICATION_OUTCOMES as readonly string[]).includes(value)
  );
}
