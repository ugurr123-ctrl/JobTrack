import {
  AlertCircle,
  Download,
  LayoutGrid,
  List,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { BrandMark } from '../components/BrandMark';
import { OverdueLabel, StatusIndicator } from '../components/StatusIndicator';
import { useApplications } from '../hooks/useApplications';
import {
  APPLICATION_STATUSES,
  type ApplicationStatus,
  type JobApplication,
} from '../types/application';
import { downloadApplicationsCsv } from '../utils/csv';
import {
  formatDateOnly,
  formatIsoDate,
  getEffectiveSortTimestamp,
  isFollowUpOverdue,
} from '../utils/dates';
import { ApplicationDrawer } from './ApplicationDrawer';

type ViewMode = 'board' | 'list';
type SortMode = 'newest' | 'oldest' | 'company';
type StatusFilter = 'All' | ApplicationStatus;

interface DashboardAppProps {
  externalSelectedId?: string | null;
  onExternalSelectionHandled?: () => void;
  extraHeaderAction?: React.ReactNode;
}

export function DashboardApp({
  externalSelectedId,
  onExternalSelectionHandled,
  extraHeaderAction,
}: DashboardAppProps) {
  const {
    applications,
    loading,
    error,
    reload,
    createApplication,
    updateApplication,
    deleteApplication,
  } = useApplications();

  const [viewMode, setViewMode] = useState<ViewMode>('board');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [sortMode, setSortMode] = useState<SortMode>('newest');

  const [drawerMode, setDrawerMode] = useState<'closed' | 'create' | 'edit'>(
    'closed'
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Open specific application if dashboard.html?id=... was passed
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const idParam = params.get('id');
    if (idParam) {
      setSelectedId(idParam);
      setDrawerMode('edit');
    }
  }, []);

  // Handle selection triggered from external preview wrapper
  useEffect(() => {
    if (!externalSelectedId) return;
    setSelectedId(externalSelectedId);
    setDrawerMode('edit');
    onExternalSelectionHandled?.();
  }, [externalSelectedId, onExternalSelectionHandled]);

  const selectedApplication = useMemo(() => {
    if (!selectedId) return null;
    return applications.find((item) => item.id === selectedId) ?? null;
  }, [applications, selectedId]);

  // If the currently edited application was deleted externally, close drawer cleanly
  useEffect(() => {
    if (
      drawerMode === 'edit' &&
      !loading &&
      selectedId &&
      !selectedApplication
    ) {
      setDrawerMode('closed');
      setSelectedId(null);
    }
  }, [drawerMode, loading, selectedId, selectedApplication]);

  const filteredApplications = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    const matches = applications.filter((app) => {
      if (statusFilter !== 'All' && app.status !== statusFilter) {
        return false;
      }
      if (!query) return true;
      return (
        app.position.toLowerCase().includes(query) ||
        app.company.toLowerCase().includes(query)
      );
    });

    return [...matches].sort((a, b) => {
      if (sortMode === 'company') {
        const companyCmp = (a.company || '\uffff').localeCompare(
          b.company || '\uffff',
          undefined,
          { sensitivity: 'base' }
        );
        if (companyCmp !== 0) return companyCmp;
      }
      const timeA = getEffectiveSortTimestamp(a);
      const timeB = getEffectiveSortTimestamp(b);
      if (timeA !== timeB) {
        return sortMode === 'oldest' ? timeA - timeB : timeB - timeA;
      }
      const createdA = Date.parse(a.createdAt) || 0;
      const createdB = Date.parse(b.createdAt) || 0;
      return sortMode === 'oldest' ? createdA - createdB : createdB - createdA;
    });
  }, [applications, searchQuery, statusFilter, sortMode]);

  const columnsToRender = useMemo(() => {
    if (statusFilter === 'All') {
      return APPLICATION_STATUSES;
    }
    return [statusFilter];
  }, [statusFilter]);

  const applicationsByStatus = useMemo(() => {
    const grouped: Record<ApplicationStatus, JobApplication[]> = {
      Saved: [],
      Applied: [],
      Interview: [],
      Offer: [],
      Closed: [],
    };
    for (const app of filteredApplications) {
      grouped[app.status].push(app);
    }
    return grouped;
  }, [filteredApplications]);

  const openEditDrawer = (app: JobApplication) => {
    setSelectedId(app.id);
    setDrawerMode('edit');
  };

  const openCreateDrawer = () => {
    setSelectedId(null);
    setDrawerMode('create');
  };

  const closeDrawer = () => {
    setDrawerMode('closed');
    setSelectedId(null);
    if (typeof window !== 'undefined' && window.location.search.includes('id=')) {
      const url = new URL(window.location.href);
      url.searchParams.delete('id');
      window.history.replaceState({}, '', url.toString());
    }
  };

  const clearFilters = () => {
    setSearchQuery('');
    setStatusFilter('All');
  };

  const hasActiveFilters =
    searchQuery.trim().length > 0 || statusFilter !== 'All';

  const getCardDateText = (app: JobApplication): string => {
    if (app.appliedAt) {
      return `Applied ${formatDateOnly(app.appliedAt)}`;
    }
    return `Saved ${formatIsoDate(app.createdAt)}`;
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col lg:flex-row">
      {/* Left Brand & Navigation Rail */}
      <aside className="lg:w-56 lg:min-h-screen bg-white border-b lg:border-b-0 lg:border-r border-[#E2E8F0] px-4 py-4 flex flex-col gap-5 shrink-0">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandMark size={26} />
            <span className="text-sm font-bold tracking-tight text-[#0F172A] whitespace-nowrap truncate">
              Tavriqelo JobTrack
            </span>
          </div>
          {extraHeaderAction ? (
            <div className="lg:hidden">{extraHeaderAction}</div>
          ) : null}
        </div>

        {/* View Mode Switcher */}
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-[#64748B] px-2">View</span>
          <div
            role="group"
            aria-label="Board or list view"
            className="grid grid-cols-2 gap-1 p-1 bg-[#F1F5F9] rounded-lg"
          >
            <button
              type="button"
              onClick={() => setViewMode('board')}
              aria-pressed={viewMode === 'board'}
              className={`inline-flex items-center justify-center gap-1.5 h-8 px-2.5 text-xs font-semibold rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6D28D9] cursor-pointer whitespace-nowrap ${
                viewMode === 'board'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Board</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-pressed={viewMode === 'list'}
              className={`inline-flex items-center justify-center gap-1.5 h-8 px-2.5 text-xs font-semibold rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6D28D9] cursor-pointer whitespace-nowrap ${
                viewMode === 'list'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <List className="h-3.5 w-3.5" aria-hidden="true" />
              <span>List</span>
            </button>
          </div>
        </div>

        {/* Status Quick Filters */}
        <nav
          aria-label="Filter by status"
          className="hidden lg:flex flex-col gap-0.5"
        >
          <span className="text-xs font-medium text-[#64748B] px-2 pb-1">
            Statuses
          </span>
          <button
            type="button"
            onClick={() => setStatusFilter('All')}
            aria-current={statusFilter === 'All' ? 'page' : undefined}
            className={`flex items-center justify-between px-2.5 py-2 text-xs font-medium rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6D28D9] cursor-pointer ${
              statusFilter === 'All'
                ? 'bg-[#F5F3FF] text-[#6D28D9] font-semibold'
                : 'text-[#334155] hover:bg-[#F1F5F9]'
            }`}
          >
            <span>All applications</span>
            <span className="tabular-nums text-[#64748B]">
              {applications.length}
            </span>
          </button>
          {APPLICATION_STATUSES.map((statusOption) => {
            const count = applications.filter(
              (a) => a.status === statusOption
            ).length;
            const active = statusFilter === statusOption;
            return (
              <button
                key={statusOption}
                type="button"
                onClick={() => setStatusFilter(statusOption)}
                aria-current={active ? 'page' : undefined}
                className={`flex items-center justify-between px-2.5 py-2 text-xs font-medium rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6D28D9] cursor-pointer ${
                  active
                    ? 'bg-[#F5F3FF] text-[#6D28D9] font-semibold'
                    : 'text-[#334155] hover:bg-[#F1F5F9]'
                }`}
              >
                <span>{statusOption}</span>
                <span className="tabular-nums text-[#64748B]">{count}</span>
              </button>
            );
          })}
        </nav>

        {/* Export Utility in Sidebar Bottom */}
        <div className="hidden lg:flex flex-col gap-2 mt-auto pt-4 border-t border-[#E2E8F0]">
          <button
            type="button"
            disabled={
              hasActiveFilters
                ? filteredApplications.length === 0
                : applications.length === 0
            }
            onClick={() =>
              downloadApplicationsCsv(
                hasActiveFilters ? filteredApplications : applications
              )
            }
            className="inline-flex items-center justify-center gap-1.5 h-9 px-3 text-xs font-semibold text-[#334155] bg-white border border-[#CBD5E1] hover:bg-[#F1F5F9] disabled:opacity-50 disabled:cursor-not-allowed rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6D28D9] cursor-pointer whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{hasActiveFilters ? 'Export filtered CSV' : 'Export CSV'}</span>
          </button>
          {extraHeaderAction ? <div>{extraHeaderAction}</div> : null}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Search, Filter, Sort, and Primary CTA Bar */}
        <header className="bg-white border-b border-[#E2E8F0] px-4 sm:px-6 py-3.5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1 min-w-0">
              {/* Search Position / Company */}
              <div className="relative flex-1 max-w-sm">
                <Search
                  className="h-4 w-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <label htmlFor="dashboard-search" className="sr-only">
                  Search by position or company
                </label>
                <input
                  id="dashboard-search"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search position or company"
                  className="w-full h-9 pl-9 pr-8 text-sm text-[#0F172A] bg-white border border-[#CBD5E1] rounded-md placeholder:text-[#94A3B8] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6D28D9]"
                />
                {searchQuery ? (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : null}
              </div>

              {/* Status Filter Select */}
              <div className="flex items-center gap-2">
                <label
                  htmlFor="dashboard-status-filter"
                  className="sr-only"
                >
                  Filter by status
                </label>
                <select
                  id="dashboard-status-filter"
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(e.target.value as StatusFilter)
                  }
                  className="h-9 px-2.5 text-sm text-[#0F172A] bg-white border border-[#CBD5E1] rounded-md focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6D28D9]"
                >
                  <option value="All">All statuses</option>
                  {APPLICATION_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>

                {/* Sort Select */}
                <label htmlFor="dashboard-sort" className="sr-only">
                  Sort applications
                </label>
                <select
                  id="dashboard-sort"
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as SortMode)}
                  className="h-9 px-2.5 text-sm text-[#0F172A] bg-white border border-[#CBD5E1] rounded-md focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6D28D9]"
                >
                  <option value="newest">Newest first</option>
                  <option value="oldest">Oldest first</option>
                  <option value="company">Company (A–Z)</option>
                </select>
              </div>
            </div>

            {/* Primary Actions */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={
                  hasActiveFilters
                    ? filteredApplications.length === 0
                    : applications.length === 0
                }
                onClick={() =>
                  downloadApplicationsCsv(
                    hasActiveFilters ? filteredApplications : applications
                  )
                }
                className="lg:hidden inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-[#334155] bg-white border border-[#CBD5E1] hover:bg-[#F1F5F9] disabled:opacity-50 disabled:cursor-not-allowed rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6D28D9] cursor-pointer whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{hasActiveFilters ? 'Export filtered CSV' : 'Export CSV'}</span>
              </button>
              <button
                type="button"
                onClick={openCreateDrawer}
                className="inline-flex items-center gap-1.5 h-9 px-4 text-sm font-semibold text-white bg-[#6D28D9] hover:bg-[#5B21B6] rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6D28D9] cursor-pointer whitespace-nowrap"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add an application</span>
              </button>
            </div>
          </div>
        </header>

        {/* Main Workspace Canvas */}
        <main className="flex-1 p-4 sm:p-6">
          {/* 1. Loading State */}
          {loading ? (
            <div
              className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-4"
              aria-busy="true"
              aria-label="Loading applications"
            >
              {APPLICATION_STATUSES.map((col) => (
                <div key={col} className="flex flex-col gap-3">
                  <div className="h-5 w-24 rounded bg-slate-200/80 animate-pulse" />
                  <div className="h-24 rounded-lg bg-white border border-[#E2E8F0] animate-pulse" />
                  <div className="h-24 rounded-lg bg-white border border-[#E2E8F0] animate-pulse" />
                </div>
              ))}
            </div>
          ) : error ? (
            /* 2. Storage Error State */
            <div
              role="alert"
              className="max-w-lg mx-auto mt-12 bg-white border border-red-200 rounded-lg p-6 flex flex-col gap-3"
            >
              <div className="flex items-start gap-3">
                <AlertCircle
                  className="h-5 w-5 text-[#B91C1C] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div>
                  <h1 className="text-base font-semibold text-[#0F172A]">
                    Could not access local storage
                  </h1>
                  <p className="text-sm text-[#475569] mt-1">{error}</p>
                </div>
              </div>
              <div className="pl-8">
                <button
                  type="button"
                  onClick={() => void reload()}
                  className="inline-flex items-center gap-1.5 h-9 px-4 text-sm font-semibold text-white bg-[#6D28D9] hover:bg-[#5B21B6] rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6D28D9] cursor-pointer"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  <span>Retry</span>
                </button>
              </div>
            </div>
          ) : applications.length === 0 ? (
            /* 3. Empty State (fresh install, no fake records) */
            <div className="max-w-md mx-auto mt-16 text-center flex flex-col items-center gap-3">
              <h1 className="text-lg font-semibold text-[#0F172A]">
                No applications saved yet
              </h1>
              <p className="text-sm text-[#475569] leading-relaxed">
                Save a job listing from the browser popup while browsing, or add
                your first application directly here.
              </p>
              <button
                type="button"
                onClick={openCreateDrawer}
                className="mt-2 inline-flex items-center gap-1.5 h-10 px-5 text-sm font-semibold text-white bg-[#6D28D9] hover:bg-[#5B21B6] rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6D28D9] cursor-pointer"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add an application</span>
              </button>
            </div>
          ) : filteredApplications.length === 0 ? (
            /* 4. No Filter Results State */
            <div className="max-w-md mx-auto mt-16 text-center flex flex-col items-center gap-3">
              <h2 className="text-base font-semibold text-[#0F172A]">
                No matching applications
              </h2>
              <p className="text-sm text-[#475569]">
                No applications match your current search or status filter.
              </p>
              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="mt-1 h-9 px-4 text-sm font-semibold text-[#334155] bg-white border border-[#CBD5E1] hover:bg-[#F1F5F9] rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6D28D9] cursor-pointer"
                >
                  Clear filters
                </button>
              ) : null}
            </div>
          ) : viewMode === 'board' ? (
            /* Board View by Status */
            <div
              className={`grid gap-4 items-start ${
                columnsToRender.length === 1
                  ? 'grid-cols-1 max-w-xl'
                  : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-5'
              }`}
            >
              {columnsToRender.map((columnStatus) => {
                const items = applicationsByStatus[columnStatus];
                return (
                  <section
                    key={columnStatus}
                    aria-label={`${columnStatus} applications`}
                    className="flex flex-col gap-2.5 min-w-0"
                  >
                    <div className="flex items-center justify-between px-1 pb-1 border-b border-[#E2E8F0]">
                      <StatusIndicator status={columnStatus} />
                      <span className="text-xs font-medium text-[#64748B] tabular-nums">
                        {items.length}
                      </span>
                    </div>

                    {items.length === 0 ? (
                      <p className="text-xs text-[#94A3B8] px-1 py-4">
                        No {columnStatus.toLowerCase()} applications
                      </p>
                    ) : (
                      <div className="flex flex-col gap-2.5">
                        {items.map((app) => {
                          const overdue = isFollowUpOverdue(app);
                          return (
                            <button
                              key={app.id}
                              type="button"
                              onClick={() => openEditDrawer(app)}
                              className="w-full text-left bg-white border border-[#E2E8F0] hover:border-[#CBD5E1] rounded-lg p-3.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6D28D9] cursor-pointer flex flex-col gap-1.5"
                            >
                              <h3 className="text-sm font-semibold text-[#0F172A] leading-snug break-words">
                                {app.position}
                              </h3>

                              {app.company ? (
                                <p className="text-xs font-medium text-[#334155] break-words">
                                  {app.company}
                                </p>
                              ) : null}

                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1.5 mt-0.5 border-t border-[#F1F5F9]">
                                <StatusIndicator
                                  status={app.status}
                                  outcome={app.outcome}
                                />
                                <span
                                  className="text-xs text-[#94A3B8]"
                                  aria-hidden="true"
                                >
                                  ·
                                </span>
                                <span className="text-xs text-[#64748B] tabular-nums">
                                  {getCardDateText(app)}
                                </span>
                              </div>

                              {overdue ? (
                                <div className="pt-0.5">
                                  <OverdueLabel />
                                </div>
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          ) : (
            /* Compact List View (responsive for narrow and wide viewports) */
            <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
              <div className="hidden md:grid md:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.1fr)] gap-4 px-4 py-2.5 border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-semibold text-[#475569]">
                <span>Position</span>
                <span>Company</span>
                <span>Status</span>
                <span>Date</span>
                <span>Follow-up</span>
              </div>

              <ul className="divide-y divide-[#E2E8F0]">
                {filteredApplications.map((app) => {
                  const overdue = isFollowUpOverdue(app);
                  return (
                    <li key={app.id}>
                      <button
                        type="button"
                        onClick={() => openEditDrawer(app)}
                        className="w-full text-left px-4 py-3 hover:bg-[#F8FAFC] transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#6D28D9] cursor-pointer grid grid-cols-1 md:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.1fr)] gap-1.5 md:gap-4 md:items-center"
                      >
                        <div className="min-w-0">
                          <span className="text-sm font-semibold text-[#0F172A] block truncate">
                            {app.position}
                          </span>
                          {app.location ? (
                            <span className="text-xs text-[#64748B] block truncate">
                              {app.location}
                            </span>
                          ) : null}
                        </div>

                        <div className="text-sm text-[#334155] truncate">
                          {app.company || (
                            <span className="text-[#94A3B8]">—</span>
                          )}
                        </div>

                        <div>
                          <StatusIndicator
                            status={app.status}
                            outcome={app.outcome}
                          />
                        </div>

                        <div className="text-xs text-[#475569] tabular-nums">
                          {getCardDateText(app)}
                        </div>

                        <div className="text-xs tabular-nums">
                          {overdue ? (
                            <OverdueLabel />
                          ) : app.followUpAt ? (
                            <span className="text-[#475569]">
                              {formatDateOnly(app.followUpAt)}
                            </span>
                          ) : (
                            <span className="text-[#94A3B8]">—</span>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </main>
      </div>

      {/* Right-Side Detail / Create Panel */}
      {drawerMode === 'create' ||
      (drawerMode === 'edit' && selectedApplication !== null) ? (
        <ApplicationDrawer
          mode={drawerMode === 'create' ? 'create' : 'edit'}
          application={selectedApplication}
          onClose={closeDrawer}
          onCreate={createApplication}
          onUpdate={updateApplication}
          onDelete={deleteApplication}
        />
      ) : null}
    </div>
  );
}
