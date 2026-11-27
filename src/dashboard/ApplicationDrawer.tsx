import { AlertTriangle, ExternalLink, Trash2, X } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { openSafeExternalUrl } from '../chrome/extensionApi';
import { OverdueLabel } from '../components/StatusIndicator';
import { StaleWriteError, ValidationError } from '../storage/applicationStore';
import {
  APPLICATION_OUTCOMES,
  APPLICATION_STATUSES,
  type ApplicationOutcome,
  type ApplicationStatus,
  type CreateApplicationInput,
  type JobApplication,
  type UpdateApplicationInput,
} from '../types/application';
import {
  formatIsoDate,
  isFollowUpOverdue,
  normalizeDateOnly,
} from '../utils/dates';
import { validateHttpUrl } from '../utils/url';

interface ApplicationDrawerProps {
  mode: 'create' | 'edit';
  application: JobApplication | null;
  onClose: () => void;
  onCreate: (input: CreateApplicationInput) => Promise<JobApplication>;
  onUpdate: (
    id: string,
    patch: UpdateApplicationInput,
    options?: { expectedUpdatedAt?: string }
  ) => Promise<JobApplication>;
  onDelete: (id: string) => Promise<boolean>;
}

interface FormState {
  position: string;
  company: string;
  location: string;
  jobUrl: string;
  status: ApplicationStatus;
  outcome: ApplicationOutcome | '';
  appliedAt: string;
  followUpAt: string;
  notes: string;
}

function toFormState(app: JobApplication | null): FormState {
  if (!app) {
    return {
      position: '',
      company: '',
      location: '',
      jobUrl: '',
      status: 'Saved',
      outcome: '',
      appliedAt: '',
      followUpAt: '',
      notes: '',
    };
  }
  return {
    position: app.position,
    company: app.company,
    location: app.location,
    jobUrl: app.jobUrl,
    status: app.status,
    outcome: app.outcome ?? '',
    appliedAt: app.appliedAt ?? '',
    followUpAt: app.followUpAt ?? '',
    notes: app.notes,
  };
}

export function ApplicationDrawer({
  mode,
  application,
  onClose,
  onCreate,
  onUpdate,
  onDelete,
}: ApplicationDrawerProps) {
  const [form, setForm] = useState<FormState>(() => toFormState(application));
  const [dirtyFields, setDirtyFields] = useState<Set<keyof FormState>>(
    () => new Set()
  );
  const [baseUpdatedAt, setBaseUpdatedAt] = useState<string | undefined>(
    application?.updatedAt
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const positionInputRef = useRef<HTMLInputElement | null>(null);
  const loadedIdRef = useRef<string | null>(application?.id ?? null);

  // Reset form when opening a different application or switching between create/edit
  useEffect(() => {
    const nextId = mode === 'edit' ? (application?.id ?? null) : null;
    if (nextId !== loadedIdRef.current) {
      loadedIdRef.current = nextId;
      setForm(toFormState(mode === 'edit' ? application : null));
      setDirtyFields(new Set());
      setBaseUpdatedAt(mode === 'edit' ? application?.updatedAt : undefined);
      setFieldErrors({});
      setFormError(null);
      setConflictNotice(null);
      setSavedFeedback(null);
      setConfirmingDelete(false);
    }
  }, [mode, application]);

  // Live sync incoming updates from popup/another tab into clean fields without losing unsaved edits
  useEffect(() => {
    if (mode !== 'edit' || !application) return;
    if (application.updatedAt === baseUpdatedAt) return;

    const latest = toFormState(application);
    if (dirtyFields.size === 0) {
      setForm(latest);
      setBaseUpdatedAt(application.updatedAt);
      setConflictNotice(null);
    } else {
      // Merge only untouched fields and notify that record changed externally
      setForm((prev) => {
        const merged = { ...prev };
        (Object.keys(latest) as Array<keyof FormState>).forEach((key) => {
          if (!dirtyFields.has(key)) {
            (merged as Record<string, string>)[key] = latest[key];
          }
        });
        return merged;
      });
      setConflictNotice(
        'This application was updated in another view. Reload latest before overwriting if needed.'
      );
    }
  }, [mode, application, baseUpdatedAt, dirtyFields]);

  // Close drawer on Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (mode === 'create') {
      positionInputRef.current?.focus();
    }
  }, [mode]);

  const updateField = <K extends keyof FormState>(
    key: K,
    value: FormState[K]
  ) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'status' && value !== 'Closed') {
        next.outcome = '';
      }
      return next;
    });
    setDirtyFields((prev) => {
      const next = new Set(prev);
      next.add(key);
      if (key === 'status' && value !== 'Closed') {
        next.add('outcome');
      }
      return next;
    });
    setSavedFeedback(null);
    if (fieldErrors[key]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const handleReloadLatest = () => {
    if (!application) return;
    setForm(toFormState(application));
    setDirtyFields(new Set());
    setBaseUpdatedAt(application.updatedAt);
    setConflictNotice(null);
    setFormError(null);
    setFieldErrors({});
  };

  const buildDirtyPatch = (): UpdateApplicationInput => {
    const patch: UpdateApplicationInput = {};
    if (dirtyFields.has('position')) patch.position = form.position;
    if (dirtyFields.has('company')) patch.company = form.company;
    if (dirtyFields.has('location')) patch.location = form.location;
    if (dirtyFields.has('jobUrl')) patch.jobUrl = form.jobUrl;
    if (dirtyFields.has('status')) patch.status = form.status;
    if (dirtyFields.has('outcome') || dirtyFields.has('status')) {
      patch.outcome =
        form.status === 'Closed' && form.outcome ? form.outcome : null;
    }
    if (dirtyFields.has('appliedAt')) patch.appliedAt = form.appliedAt || null;
    if (dirtyFields.has('followUpAt'))
      patch.followUpAt = form.followUpAt || null;
    if (dirtyFields.has('notes')) patch.notes = form.notes;
    return patch;
  };

  const handleMergeAndSave = async () => {
    if (!application) return;
    setFormError(null);
    setSavedFeedback(null);

    const errors: Record<string, string> = {};
    if (dirtyFields.has('position') && !form.position.trim()) {
      errors.position = 'Position is required.';
    }
    if (dirtyFields.has('jobUrl')) {
      const urlResult = validateHttpUrl(form.jobUrl, { allowEmpty: true });
      if (!urlResult.valid) {
        errors.jobUrl =
          urlResult.error ?? 'Enter a valid http:// or https:// URL.';
      }
    }
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setSaving(true);
    try {
      const patch = buildDirtyPatch();
      const updated = await onUpdate(application.id, patch, {
        expectedUpdatedAt: application.updatedAt,
      });
      setForm(toFormState(updated));
      setBaseUpdatedAt(updated.updatedAt);
      setDirtyFields(new Set());
      setConflictNotice(null);
      setSavedFeedback('Merged your edits with the latest version.');
    } catch (err) {
      if (err instanceof ValidationError) {
        setFieldErrors(err.fieldErrors);
      } else if (err instanceof StaleWriteError) {
        setConflictNotice(err.message);
      } else {
        setFormError(
          err instanceof Error
            ? err.message
            : 'Unable to save merged changes.'
        );
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setSavedFeedback(null);

    const errors: Record<string, string> = {};
    if (!form.position.trim()) {
      errors.position = 'Position is required.';
    }

    const urlResult = validateHttpUrl(form.jobUrl, { allowEmpty: true });
    if (!urlResult.valid) {
      errors.jobUrl =
        urlResult.error ?? 'Enter a valid http:// or https:// URL.';
    }

    if (form.appliedAt && !normalizeDateOnly(form.appliedAt)) {
      errors.appliedAt = 'Enter a valid applied date.';
    }
    if (form.followUpAt && !normalizeDateOnly(form.followUpAt)) {
      errors.followUpAt = 'Enter a valid follow-up date.';
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setSaving(true);

    try {
      if (mode === 'create') {
        const created = await onCreate({
          position: form.position,
          company: form.company,
          location: form.location,
          jobUrl: form.jobUrl,
          status: form.status,
          outcome:
            form.status === 'Closed' && form.outcome ? form.outcome : null,
          appliedAt: form.appliedAt || null,
          followUpAt: form.followUpAt || null,
          notes: form.notes,
        });
        setBaseUpdatedAt(created.updatedAt);
        setDirtyFields(new Set());
        onClose();
      } else if (application) {
        const updated = await onUpdate(
          application.id,
          {
            position: form.position,
            company: form.company,
            location: form.location,
            jobUrl: form.jobUrl,
            status: form.status,
            outcome:
              form.status === 'Closed' && form.outcome ? form.outcome : null,
            appliedAt: form.appliedAt || null,
            followUpAt: form.followUpAt || null,
            notes: form.notes,
          },
          { expectedUpdatedAt: baseUpdatedAt }
        );
        setForm(toFormState(updated));
        setBaseUpdatedAt(updated.updatedAt);
        setDirtyFields(new Set());
        setConflictNotice(null);
        setSavedFeedback('Changes saved.');
      }
    } catch (err) {
      if (err instanceof ValidationError) {
        setFieldErrors(err.fieldErrors);
      } else if (err instanceof StaleWriteError) {
        setConflictNotice(err.message);
      } else {
        setFormError(
          err instanceof Error
            ? err.message
            : 'Unable to save changes to storage.'
        );
      }
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!application) return;
    setDeleting(true);
    setFormError(null);
    try {
      await onDelete(application.id);
      onClose();
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Unable to delete this application.'
      );
      setDeleting(false);
    }
  };

  const canOpenUrl = validateHttpUrl(form.jobUrl, { allowEmpty: false }).valid;
  const overdue = isFollowUpOverdue({
    followUpAt: form.followUpAt || null,
    status: form.status,
  });

  const deleteTargetDescription = application
    ? application.company
      ? `"${application.position}" at ${application.company}`
      : `"${application.position}"`
    : '';

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-[#0F172A]/25"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <aside className="w-full max-w-md bg-white h-full border-l border-[#E2E8F0] shadow-xl flex flex-col">
        {/* Drawer Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-[#E2E8F0]">
          <div className="min-w-0">
            <h2
              id="drawer-title"
              className="text-base font-semibold text-[#0F172A] truncate"
            >
              {mode === 'create' ? 'Add an application' : 'Application details'}
            </h2>
            {mode === 'edit' && application ? (
              <p className="text-xs text-[#64748B] mt-0.5 tabular-nums">
                Saved {formatIsoDate(application.createdAt)} · Updated{' '}
                {formatIsoDate(application.updatedAt)}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="h-8 w-8 inline-flex items-center justify-center rounded-md text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6D28D9] cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Drawer Body */}
        <form
          onSubmit={handleSubmit}
          noValidate
          className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-4"
        >
          {conflictNotice ? (
            <div
              role="alert"
              className="bg-amber-50 border border-amber-200 rounded-md p-3 flex flex-col gap-2"
            >
              <div className="flex items-start gap-2 text-xs text-amber-900">
                <AlertTriangle
                  className="h-4 w-4 shrink-0 text-amber-700 mt-0.5"
                  aria-hidden="true"
                />
                <span>{conflictNotice}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {dirtyFields.size > 0 ? (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleMergeAndSave()}
                    className="px-2.5 py-1 text-xs font-semibold text-white bg-[#6D28D9] hover:bg-[#5B21B6] disabled:opacity-60 rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6D28D9] cursor-pointer"
                  >
                    Merge my edits
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleReloadLatest}
                  className="px-2.5 py-1 text-xs font-semibold text-amber-950 bg-white border border-amber-300 hover:bg-amber-100 rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6D28D9] cursor-pointer"
                >
                  Reload latest version
                </button>
              </div>
            </div>
          ) : null}

          <div className="flex flex-col gap-1">
            <label
              htmlFor="drawer-position"
              className="text-xs font-semibold text-[#0F172A]"
            >
              Position <span className="text-[#B91C1C]">*</span>
            </label>
            <input
              ref={positionInputRef}
              id="drawer-position"
              type="text"
              required
              value={form.position}
              onChange={(e) => updateField('position', e.target.value)}
              placeholder="e.g. Senior Product Designer"
              aria-invalid={Boolean(fieldErrors.position)}
              aria-describedby={
                fieldErrors.position ? 'drawer-position-error' : undefined
              }
              className="h-9 px-3 text-sm text-[#0F172A] bg-white border border-[#CBD5E1] rounded-md placeholder:text-[#94A3B8] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6D28D9]"
            />
            {fieldErrors.position ? (
              <p
                id="drawer-position-error"
                className="text-xs text-[#B91C1C]"
                role="alert"
              >
                {fieldErrors.position}
              </p>
            ) : null}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label
                htmlFor="drawer-company"
                className="text-xs font-semibold text-[#0F172A]"
              >
                Company
              </label>
              <input
                id="drawer-company"
                type="text"
                value={form.company}
                onChange={(e) => updateField('company', e.target.value)}
                placeholder="Company name"
                className="h-9 px-3 text-sm text-[#0F172A] bg-white border border-[#CBD5E1] rounded-md placeholder:text-[#94A3B8] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6D28D9]"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="drawer-location"
                className="text-xs font-semibold text-[#0F172A]"
              >
                Location
              </label>
              <input
                id="drawer-location"
                type="text"
                value={form.location}
                onChange={(e) => updateField('location', e.target.value)}
                placeholder="City or Remote"
                className="h-9 px-3 text-sm text-[#0F172A] bg-white border border-[#CBD5E1] rounded-md placeholder:text-[#94A3B8] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6D28D9]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label
                htmlFor="drawer-status"
                className="text-xs font-semibold text-[#0F172A]"
              >
                Status
              </label>
              <select
                id="drawer-status"
                value={form.status}
                onChange={(e) =>
                  updateField('status', e.target.value as ApplicationStatus)
                }
                className="h-9 px-2.5 text-sm text-[#0F172A] bg-white border border-[#CBD5E1] rounded-md focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6D28D9]"
              >
                {APPLICATION_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            {form.status === 'Closed' ? (
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="drawer-outcome"
                  className="text-xs font-semibold text-[#0F172A]"
                >
                  Outcome (optional)
                </label>
                <select
                  id="drawer-outcome"
                  value={form.outcome}
                  onChange={(e) =>
                    updateField(
                      'outcome',
                      e.target.value as ApplicationOutcome | ''
                    )
                  }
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
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="drawer-job-url"
                className="text-xs font-semibold text-[#0F172A]"
              >
                Job URL
              </label>
              {canOpenUrl ? (
                <button
                  type="button"
                  onClick={() => openSafeExternalUrl(form.jobUrl)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#6D28D9] hover:text-[#5B21B6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6D28D9] rounded cursor-pointer whitespace-nowrap"
                >
                  <span>Open job link</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </button>
              ) : null}
            </div>
            <input
              id="drawer-job-url"
              type="url"
              value={form.jobUrl}
              onChange={(e) => updateField('jobUrl', e.target.value)}
              placeholder="https://company.com/jobs/12345"
              aria-invalid={Boolean(fieldErrors.jobUrl)}
              aria-describedby={
                fieldErrors.jobUrl ? 'drawer-job-url-error' : undefined
              }
              className="h-9 px-3 text-sm text-[#0F172A] bg-white border border-[#CBD5E1] rounded-md placeholder:text-[#94A3B8] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6D28D9]"
            />
            {fieldErrors.jobUrl ? (
              <p
                id="drawer-job-url-error"
                className="text-xs text-[#B91C1C]"
                role="alert"
              >
                {fieldErrors.jobUrl}
              </p>
            ) : null}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label
                htmlFor="drawer-applied-at"
                className="text-xs font-semibold text-[#0F172A]"
              >
                Applied date
              </label>
              <input
                id="drawer-applied-at"
                type="date"
                value={form.appliedAt}
                onChange={(e) => updateField('appliedAt', e.target.value)}
                aria-invalid={Boolean(fieldErrors.appliedAt)}
                className="h-9 px-2.5 text-sm text-[#0F172A] bg-white border border-[#CBD5E1] rounded-md tabular-nums focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6D28D9]"
              />
              {fieldErrors.appliedAt ? (
                <p className="text-xs text-[#B91C1C]" role="alert">
                  {fieldErrors.appliedAt}
                </p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="drawer-follow-up-at"
                className="text-xs font-semibold text-[#0F172A]"
              >
                Follow-up date
              </label>
              <input
                id="drawer-follow-up-at"
                type="date"
                value={form.followUpAt}
                onChange={(e) => updateField('followUpAt', e.target.value)}
                aria-invalid={Boolean(fieldErrors.followUpAt)}
                className="h-9 px-2.5 text-sm text-[#0F172A] bg-white border border-[#CBD5E1] rounded-md tabular-nums focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6D28D9]"
              />
              {overdue ? (
                <div className="mt-0.5">
                  <OverdueLabel />
                </div>
              ) : null}
              {fieldErrors.followUpAt ? (
                <p className="text-xs text-[#B91C1C]" role="alert">
                  {fieldErrors.followUpAt}
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor="drawer-notes"
              className="text-xs font-semibold text-[#0F172A]"
            >
              Notes
            </label>
            <textarea
              id="drawer-notes"
              rows={5}
              value={form.notes}
              onChange={(e) => updateField('notes', e.target.value)}
              placeholder="Interview details, contacts, questions, or salary range"
              className="p-3 text-sm text-[#0F172A] bg-white border border-[#CBD5E1] rounded-md placeholder:text-[#94A3B8] resize-y focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6D28D9]"
            />
          </div>

          {formError ? (
            <p className="text-xs text-[#B91C1C]" role="alert">
              {formError}
            </p>
          ) : null}

          {savedFeedback ? (
            <p className="text-xs font-medium text-[#047857]" role="status">
              {savedFeedback}
            </p>
          ) : null}

          {/* Action Footer */}
          <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#E2E8F0]">
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={saving}
                className="h-9 px-4 text-sm font-semibold text-white bg-[#6D28D9] hover:bg-[#5B21B6] disabled:opacity-60 rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6D28D9] cursor-pointer whitespace-nowrap"
              >
                {saving
                  ? 'Saving...'
                  : mode === 'create'
                    ? 'Save application'
                    : 'Save changes'}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="h-9 px-3 text-sm font-medium text-[#334155] bg-white border border-[#CBD5E1] hover:bg-[#F1F5F9] rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6D28D9] cursor-pointer whitespace-nowrap"
              >
                Close
              </button>
            </div>

            {mode === 'edit' && application && !confirmingDelete ? (
              <button
                type="button"
                onClick={() => setConfirmingDelete(true)}
                className="inline-flex items-center gap-1.5 h-9 px-2.5 text-xs font-semibold text-[#B91C1C] hover:bg-red-50 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B91C1C] cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Delete</span>
              </button>
            ) : null}
          </div>

          {/* Explicit Delete Confirmation Naming Target Record */}
          {mode === 'edit' && application && confirmingDelete ? (
            <div
              role="alertdialog"
              aria-labelledby="delete-confirm-heading"
              className="bg-red-50 border border-red-200 rounded-md p-3.5 flex flex-col gap-2.5"
            >
              <p
                id="delete-confirm-heading"
                className="text-xs font-semibold text-[#0F172A] break-words"
              >
                Delete {deleteTargetDescription}?
              </p>
              <p className="text-xs text-[#475569]">
                This removes the application and its notes from local storage.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void handleConfirmDelete()}
                  className="h-8 px-3 text-xs font-semibold text-white bg-[#B91C1C] hover:bg-red-800 disabled:opacity-60 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B91C1C] cursor-pointer whitespace-nowrap"
                >
                  {deleting ? 'Deleting...' : 'Delete application'}
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setConfirmingDelete(false)}
                  className="h-8 px-3 text-xs font-semibold text-[#334155] bg-white border border-[#CBD5E1] hover:bg-[#F1F5F9] rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6D28D9] cursor-pointer whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
        </form>
      </aside>
    </div>
  );
}
