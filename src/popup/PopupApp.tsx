import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Info,
  RefreshCw,
} from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import {
  type SimulatedTabContext,
  extractActiveTabJobData,
  openDashboardTab,
} from '../chrome/extensionApi';
import { BrandMark } from '../components/BrandMark';
import { OverdueLabel, StatusIndicator } from '../components/StatusIndicator';
import { useApplications } from '../hooks/useApplications';
import {
  StaleWriteError,
  ValidationError,
} from '../storage/applicationStore';
import {
  APPLICATION_OUTCOMES,
  APPLICATION_STATUSES,
  type ApplicationOutcome,
  type ApplicationStatus,
  type ExtractedJobData,
  type JobApplication,
} from '../types/application';
import {
  formatDateOnly,
  formatIsoDate,
  isFollowUpOverdue,
} from '../utils/dates';
import { normalizeJobUrl, validateHttpUrl } from '../utils/url';

interface PopupAppProps {
  simulatedTab?: SimulatedTabContext;
  onOpenDashboard?: (applicationId?: string) => void;
}

export function PopupApp({ simulatedTab, onOpenDashboard }: PopupAppProps) {
  const {
    applications,
    loading: storeLoading,
    error: storeError,
    reload,
    createApplication,
    updateApplication,
  } = useApplications();

  const [extracting, setExtracting] = useState(true);
  const [extractedMeta, setExtractedMeta] = useState<ExtractedJobData | null>(
    null
  );

  const [position, setPosition] = useState('');
  const [company, setCompany] = useState('');
  const [location, setLocation] = useState('');
  const [status, setStatus] = useState<ApplicationStatus>('Saved');
  const [outcome, setOutcome] = useState<ApplicationOutcome | ''>('');
  const [jobUrl, setJobUrl] = useState('');

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Only collapse form behind "Already in your tracker" when the active tab itself opened on an already-saved URL.
  // If user is manually editing the form, never unmount it mid-typing.
  const [userEditingForm, setUserEditingForm] = useState(false);
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const [updatingExistingId, setUpdatingExistingId] = useState<string | null>(
    null
  );
  const [existingSyncMessage, setExistingSyncMessage] = useState<string | null>(
    null
  );

  const [savedRecord, setSavedRecord] = useState<JobApplication | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function runExtraction() {
      setExtracting(true);
      setSavedRecord(null);
      setUserEditingForm(false);
      setConfirmDuplicate(false);
      setFieldErrors({});
      setSubmitError(null);
      setExistingSyncMessage(null);

      const data = await extractActiveTabJobData(simulatedTab);
      if (cancelled) return;

      setExtractedMeta(data);
      setPosition(data.position);
      setCompany(data.company);
      setLocation(data.location);
      setJobUrl(data.jobUrl);
      setStatus('Saved');
      setOutcome('');
      setExtracting(false);
    }

    void runExtraction();

    return () => {
      cancelled = true;
    };
  }, [simulatedTab]);

  const currentNormalizedUrl = useMemo(() => normalizeJobUrl(jobUrl), [jobUrl]);

  const matchingExisting = useMemo(() => {
    if (!currentNormalizedUrl) return [];
    return applications.filter(
      (app) => app.normalizedUrl === currentNormalizedUrl
    );
  }, [applications, currentNormalizedUrl]);

  const primaryExisting = matchingExisting[0] ?? null;

  // Keep savedRecord synchronized if it's edited elsewhere
  const liveSavedRecord = useMemo(() => {
    if (!savedRecord) return null;
    return applications.find((a) => a.id === savedRecord.id) ?? savedRecord;
  }, [applications, savedRecord]);

  const handleOpenDashboard = (applicationId?: string) => {
    openDashboardTab(applicationId, onOpenDashboard);
  };

  const handleExistingStatusChange = async (
    existing: JobApplication,
    nextStatus: ApplicationStatus
  ) => {
    setUpdatingExistingId(existing.id);
    setExistingSyncMessage(null);
    setSubmitError(null);
    try {
      await updateApplication(
        existing.id,
        { status: nextStatus },
        { expectedUpdatedAt: existing.updatedAt }
      );
      setExistingSyncMessage(`Status updated to ${nextStatus}.`);
    } catch (err) {
      if (err instanceof StaleWriteError) {
        setSubmitError(err.message);
      } else {
        setSubmitError(
          err instanceof Error
            ? err.message
            : 'Unable to update application status.'
        );
      }
    } finally {
      setUpdatingExistingId(null);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitError(null);

    const nextErrors: Record<string, string> = {};
    if (!position.trim()) {
      nextErrors.position = 'Position is required.';
    }

    const urlCheck = validateHttpUrl(jobUrl, { allowEmpty: true });
    if (!urlCheck.valid) {
      nextErrors.jobUrl =
        urlCheck.error ?? 'Enter a valid http:// or https:// URL.';
    }

    if (matchingExisting.length > 0 && !confirmDuplicate) {
      nextErrors.duplicate =
        'Confirm that you want to save another copy of this job listing.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setSaving(true);
    try {
      const created = await createApplication({
        position,
        company,
        location,
        status,
        outcome: status === 'Closed' && outcome ? outcome : null,
        jobUrl,
      });
      setSavedRecord(created);
      setUserEditingForm(false);
      setConfirmDuplicate(false);
    } catch (err) {
      if (err instanceof ValidationError) {
        setFieldErrors(err.fieldErrors);
      } else {
        setSubmitError(
          err instanceof Error
            ? err.message
            : 'Unable to save application. Please try again.'
        );
      }
    } finally {
      setSaving(false);
    }
  };

  const isDuplicateBlockingForm =
    Boolean(primaryExisting) && !userEditingForm && !liveSavedRecord;

  const isLoading = storeLoading || extracting;

  return (
    <div className="w-[380px] max-w-full max-h-[580px] bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      {/* Header */}
      <header className="flex items-center justify-between gap-4 px-4 py-3 bg-white border-b border-[#E2E8F0] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <BrandMark size={22} />
          <span className="text-sm font-semibold tracking-tight text-[#0F172A] whitespace-nowrap truncate">
            Tavriqelo JobTrack
          </span>
        </div>
        <button
          type="button"
          onClick={() => handleOpenDashboard()}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6D28D9] hover:text-[#5B21B6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6D28D9] rounded px-1.5 py-1 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span>Open dashboard</span>
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </header>

      <main className="p-4 flex flex-col gap-3 overflow-y-auto">
        {/* Storage Error State */}
        {storeError ? (
          <div
            role="alert"
            className="bg-white border border-red-200 rounded-lg p-3.5 flex flex-col gap-2.5"
          >
            <div className="flex items-start gap-2 text-red-700">
              <AlertCircle
                className="h-4 w-4 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="text-xs leading-relaxed">
                <p className="font-semibold text-[#0F172A]">
                  Storage unavailable
                </p>
                <p className="text-[#475569] mt-0.5">{storeError}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void reload()}
              className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F172A] bg-[#F1F5F9] hover:bg-[#E2E8F0] rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6D28D9] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Retry</span>
            </button>
          </div>
        ) : isLoading ? (
          <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading job details">
            <div className="h-9 rounded-md bg-slate-200/70 animate-pulse" />
            <div className="h-9 rounded-md bg-slate-200/70 animate-pulse" />
            <div className="h-9 rounded-md bg-slate-200/70 animate-pulse" />
            <div className="h-9 rounded-md bg-slate-200/70 animate-pulse" />
            <div className="h-10 rounded-md bg-slate-200/70 animate-pulse mt-1" />
          </div>
        ) : liveSavedRecord ? (
          /* Post-Save Confirmation View */
          <section
            aria-live="polite"
            className="bg-white border border-[#E2E8F0] rounded-lg p-4 flex flex-col gap-3"
          >
            <div className="flex items-center gap-2 text-[#047857]">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <h1 className="text-sm font-semibold text-[#0F172A]">
                Application saved
              </h1>
            </div>

            <div className="flex flex-col gap-1 border-t border-[#E2E8F0] pt-3">
              <p className="text-sm font-semibold text-[#0F172A] break-words">
                {liveSavedRecord.position}
              </p>
              {liveSavedRecord.company ? (
                <p className="text-xs text-[#334155] break-words">
                  {liveSavedRecord.company}
                </p>
              ) : null}
              <div className="flex items-center gap-2 mt-1">
                <StatusIndicator
                  status={liveSavedRecord.status}
                  outcome={liveSavedRecord.outcome}
                />
                <span className="text-xs text-[#64748B] tabular-nums">
                  · {formatIsoDate(liveSavedRecord.createdAt)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleOpenDashboard(liveSavedRecord.id)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#6D28D9] hover:bg-[#5B21B6] rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6D28D9] cursor-pointer whitespace-nowrap"
              >
                <span>View application</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setSavedRecord(null);
                  setPosition('');
                  setCompany('');
                  setLocation('');
                  setJobUrl('');
                  setStatus('Saved');
                  setOutcome('');
                  setConfirmDuplicate(false);
                  setUserEditingForm(true);
                }}
                className="px-3 py-2 text-xs font-semibold text-[#334155] bg-white border border-[#CBD5E1] hover:bg-[#F1F5F9] rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6D28D9] cursor-pointer whitespace-nowrap"
              >
                Add another
              </button>
            </div>
          </section>
        ) : (
          <>
            {/* Existing Application Match Panel */}
            {primaryExisting ? (
              <section
                aria-label="Existing saved application"
                className="bg-white border border-[#CBD5E1] rounded-lg p-3.5 flex flex-col gap-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#6D28D9]">
                      Already in your tracker
                    </p>
                    <h2 className="text-sm font-semibold text-[#0F172A] mt-0.5 break-words">
                      {primaryExisting.position}
                    </h2>
                    {primaryExisting.company ? (
                      <p className="text-xs text-[#334155] break-words">
                        {primaryExisting.company}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#64748B] tabular-nums">
                  <StatusIndicator
                    status={primaryExisting.status}
                    outcome={primaryExisting.outcome}
                  />
                  <span aria-hidden="true">·</span>
                  <span>
                    {primaryExisting.appliedAt
                      ? `Applied ${formatDateOnly(primaryExisting.appliedAt)}`
                      : `Saved ${formatIsoDate(primaryExisting.createdAt)}`}
                  </span>
                  {isFollowUpOverdue(primaryExisting) ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <OverdueLabel />
                    </>
                  ) : null}
                </div>

                {/* Live quick status update synced with Dashboard */}
                <div className="flex items-center gap-2 pt-1 border-t border-[#E2E8F0]">
                  <label
                    htmlFor="existing-status-select"
                    className="text-xs font-medium text-[#334155] whitespace-nowrap"
                  >
                    Status
                  </label>
                  <select
                    id="existing-status-select"
                    value={primaryExisting.status}
                    disabled={updatingExistingId === primaryExisting.id}
                    onChange={(e) =>
                      void handleExistingStatusChange(
                        primaryExisting,
                        e.target.value as ApplicationStatus
                      )
                    }
                    className="flex-1 h-8 px-2 text-xs text-[#0F172A] bg-white border border-[#CBD5E1] rounded-md focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6D28D9]"
                  >
                    {APPLICATION_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => handleOpenDashboard(primaryExisting.id)}
                    className="px-2.5 h-8 text-xs font-semibold text-white bg-[#6D28D9] hover:bg-[#5B21B6] rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6D28D9] whitespace-nowrap cursor-pointer"
                  >
                    View application
                  </button>
                </div>

                {existingSyncMessage ? (
                  <p className="text-xs text-[#047857]" role="status">
                    {existingSyncMessage}
                  </p>
                ) : null}

                {!userEditingForm ? (
                  <button
                    type="button"
                    onClick={() => setUserEditingForm(true)}
                    className="self-start text-xs font-medium text-[#475569] hover:text-[#0F172A] underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6D28D9] rounded cursor-pointer"
                  >
                    Save another copy of this listing
                  </button>
                ) : null}
              </section>
            ) : null}

            {/* Extraction Notice (inaccessible page or manual fallback) */}
            {!isDuplicateBlockingForm && extractedMeta && !extractedMeta.tabAccessible ? (
              <div className="flex items-start gap-2 text-xs text-[#334155] bg-white border border-[#E2E8F0] rounded-md px-3 py-2">
                <Info
                  className="h-3.5 w-3.5 text-[#64748B] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span>
                  This tab cannot be read automatically. Enter the job details
                  manually.
                </span>
              </div>
            ) : null}

            {!isDuplicateBlockingForm &&
            extractedMeta &&
            extractedMeta.tabAccessible &&
            extractedMeta.source === 'page-fallback' ? (
              <div className="flex items-start gap-2 text-xs text-[#334155] bg-white border border-[#E2E8F0] rounded-md px-3 py-2">
                <Info
                  className="h-3.5 w-3.5 text-[#64748B] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span>
                  No structured job posting found. Filled from page title and
                  URL.
                </span>
              </div>
            ) : null}

            {/* Save Job Form */}
            {!isDuplicateBlockingForm ? (
              <form
                onSubmit={handleSubmit}
                noValidate
                className="bg-white border border-[#E2E8F0] rounded-lg p-3.5 flex flex-col gap-3"
              >
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="popup-position"
                    className="text-xs font-semibold text-[#0F172A]"
                  >
                    Position <span className="text-[#B91C1C]">*</span>
                  </label>
                  <input
                    id="popup-position"
                    name="position"
                    type="text"
                    required
                    value={position}
                    onChange={(e) => {
                      setUserEditingForm(true);
                      setPosition(e.target.value);
                      if (fieldErrors.position) {
                        setFieldErrors((prev) => {
                          const next = { ...prev };
                          delete next.position;
                          return next;
                        });
                      }
                    }}
                    placeholder="e.g. Frontend Engineer"
                    aria-invalid={Boolean(fieldErrors.position)}
                    aria-describedby={
                      fieldErrors.position ? 'popup-position-error' : undefined
                    }
                    className="h-9 px-2.5 text-sm text-[#0F172A] bg-white border border-[#CBD5E1] rounded-md placeholder:text-[#94A3B8] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6D28D9]"
                  />
                  {fieldErrors.position ? (
                    <p
                      id="popup-position-error"
                      className="text-xs text-[#B91C1C]"
                      role="alert"
                    >
                      {fieldErrors.position}
                    </p>
                  ) : null}
                </div>

                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="popup-company"
                    className="text-xs font-semibold text-[#0F172A]"
                  >
                    Company
                  </label>
                  <input
                    id="popup-company"
                    name="company"
                    type="text"
                    value={company}
                    onChange={(e) => {
                      setUserEditingForm(true);
                      setCompany(e.target.value);
                    }}
                    placeholder="Company name"
                    className="h-9 px-2.5 text-sm text-[#0F172A] bg-white border border-[#CBD5E1] rounded-md placeholder:text-[#94A3B8] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6D28D9]"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="popup-location"
                    className="text-xs font-semibold text-[#0F172A]"
                  >
                    Location
                  </label>
                  <input
                    id="popup-location"
                    name="location"
                    type="text"
                    value={location}
                    onChange={(e) => {
                      setUserEditingForm(true);
                      setLocation(e.target.value);
                    }}
                    placeholder="City, region, or Remote"
                    className="h-9 px-2.5 text-sm text-[#0F172A] bg-white border border-[#CBD5E1] rounded-md placeholder:text-[#94A3B8] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6D28D9]"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="popup-status"
                    className="text-xs font-semibold text-[#0F172A]"
                  >
                    Status
                  </label>
                  <select
                    id="popup-status"
                    name="status"
                    value={status}
                    onChange={(e) => {
                      const nextStatus = e.target.value as ApplicationStatus;
                      setUserEditingForm(true);
                      setStatus(nextStatus);
                      if (nextStatus !== 'Closed') {
                        setOutcome('');
                      }
                    }}
                    className="h-9 px-2.5 text-sm text-[#0F172A] bg-white border border-[#CBD5E1] rounded-md focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6D28D9]"
                  >
                    {APPLICATION_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                {status === 'Closed' ? (
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="popup-outcome"
                      className="text-xs font-semibold text-[#0F172A]"
                    >
                      Outcome (optional)
                    </label>
                    <select
                      id="popup-outcome"
                      name="outcome"
                      value={outcome}
                      onChange={(e) => {
                        setUserEditingForm(true);
                        setOutcome(e.target.value as ApplicationOutcome | '');
                      }}
                      className="h-9 px-2.5 text-sm text-[#0F172A] bg-white border border-[#CBD5E1] rounded-md focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6D28D9]"
                    >
                      <option value="">Not specified</option>
                      {APPLICATION_OUTCOMES.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}

                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="popup-job-url"
                    className="text-xs font-semibold text-[#0F172A]"
                  >
                    Job URL
                  </label>
                  <input
                    id="popup-job-url"
                    name="jobUrl"
                    type="url"
                    value={jobUrl}
                    onChange={(e) => {
                      setUserEditingForm(true);
                      setJobUrl(e.target.value);
                      if (fieldErrors.jobUrl) {
                        setFieldErrors((prev) => {
                          const next = { ...prev };
                          delete next.jobUrl;
                          return next;
                        });
                      }
                    }}
                    placeholder="https://company.com/careers/job-id"
                    aria-invalid={Boolean(fieldErrors.jobUrl)}
                    aria-describedby={
                      fieldErrors.jobUrl ? 'popup-job-url-error' : undefined
                    }
                    className="h-9 px-2.5 text-sm text-[#0F172A] bg-white border border-[#CBD5E1] rounded-md placeholder:text-[#94A3B8] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6D28D9]"
                  />
                  {fieldErrors.jobUrl ? (
                    <p
                      id="popup-job-url-error"
                      className="text-xs text-[#B91C1C]"
                      role="alert"
                    >
                      {fieldErrors.jobUrl}
                    </p>
                  ) : null}
                </div>

                {/* Explicit duplicate confirmation when matching URL exists */}
                {matchingExisting.length > 0 ? (
                  <div className="flex flex-col gap-1 pt-1 border-t border-[#E2E8F0]">
                    <label className="flex items-start gap-2 text-xs text-[#334155] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={confirmDuplicate}
                        onChange={(e) => {
                          setConfirmDuplicate(e.target.checked);
                          if (fieldErrors.duplicate) {
                            setFieldErrors((prev) => {
                              const next = { ...prev };
                              delete next.duplicate;
                              return next;
                            });
                          }
                        }}
                        className="mt-0.5 h-3.5 w-3.5 accent-[#6D28D9] rounded"
                      />
                      <span>
                        This job URL is already saved. Confirm saving a
                        duplicate entry.
                      </span>
                    </label>
                    {fieldErrors.duplicate ? (
                      <p className="text-xs text-[#B91C1C]" role="alert">
                        {fieldErrors.duplicate}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {submitError ? (
                  <p className="text-xs text-[#B91C1C]" role="alert">
                    {submitError}
                  </p>
                ) : null}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={saving}
                    className="flex-1 h-9 px-4 text-sm font-semibold text-white bg-[#6D28D9] hover:bg-[#5B21B6] disabled:opacity-60 rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6D28D9] cursor-pointer whitespace-nowrap"
                  >
                    {saving
                      ? 'Saving...'
                      : matchingExisting.length > 0
                        ? 'Save duplicate'
                        : 'Save application'}
                  </button>
                  {userEditingForm && primaryExisting ? (
                    <button
                      type="button"
                      onClick={() => {
                        setUserEditingForm(false);
                        setConfirmDuplicate(false);
                      }}
                      className="h-9 px-3 text-xs font-semibold text-[#334155] bg-white border border-[#CBD5E1] hover:bg-[#F1F5F9] rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6D28D9] cursor-pointer whitespace-nowrap"
                    >
                      Cancel
                    </button>
                  ) : null}
                </div>
              </form>
            ) : null}
          </>
        )}
      </main>
    </div>
  );
}
