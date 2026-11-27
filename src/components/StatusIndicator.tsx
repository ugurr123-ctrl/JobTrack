import {
  AlertTriangle,
  Archive,
  Award,
  Bookmark,
  MessageSquare,
  Send,
} from 'lucide-react';
import type { ApplicationOutcome, ApplicationStatus } from '../types/application';

interface StatusStyle {
  textClass: string;
  markerClass: string;
  label: string;
}

export const STATUS_STYLES: Record<ApplicationStatus, StatusStyle> = {
  Saved: {
    textClass: 'text-[#334155]',
    markerClass: 'text-[#475569]',
    label: 'Saved',
  },
  Applied: {
    textClass: 'text-[#6D28D9]',
    markerClass: 'text-[#6D28D9]',
    label: 'Applied',
  },
  Interview: {
    textClass: 'text-[#B45309]',
    markerClass: 'text-[#D97706]',
    label: 'Interview',
  },
  Offer: {
    textClass: 'text-[#047857]',
    markerClass: 'text-[#059669]',
    label: 'Offer',
  },
  Closed: {
    textClass: 'text-[#475569]',
    markerClass: 'text-[#64748B]',
    label: 'Closed',
  },
};

function StatusIcon({ status }: { status: ApplicationStatus }) {
  const iconClass = `h-3.5 w-3.5 shrink-0 ${STATUS_STYLES[status].markerClass}`;
  switch (status) {
    case 'Saved':
      return <Bookmark className={iconClass} aria-hidden="true" />;
    case 'Applied':
      return <Send className={iconClass} aria-hidden="true" />;
    case 'Interview':
      return <MessageSquare className={iconClass} aria-hidden="true" />;
    case 'Offer':
      return <Award className={iconClass} aria-hidden="true" />;
    case 'Closed':
      return <Archive className={iconClass} aria-hidden="true" />;
  }
}

interface StatusIndicatorProps {
  status: ApplicationStatus;
  outcome?: ApplicationOutcome | null;
}

/**
 * Renders application status using both distinct color AND explicit text + icon
 * without pill capsule clutter.
 */
export function StatusIndicator({ status, outcome }: StatusIndicatorProps) {
  const style = STATUS_STYLES[status];

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${style.textClass}`}
    >
      <StatusIcon status={status} />
      <span>{style.label}</span>
      {status === 'Closed' && outcome ? (
        <span className="font-normal text-[#475569]">· {outcome}</span>
      ) : null}
    </span>
  );
}

export function OverdueLabel() {
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#B91C1C] whitespace-nowrap">
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Follow-up overdue</span>
    </span>
  );
}
