import { useCallback, useEffect, useState } from 'react';
import {
  type ApplicationStore,
  applicationStore,
} from '../storage/applicationStore';
import type {
  CreateApplicationInput,
  JobApplication,
  UpdateApplicationInput,
} from '../types/application';

export interface UseApplicationsResult {
  applications: JobApplication[];
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  createApplication: (input: CreateApplicationInput) => Promise<JobApplication>;
  updateApplication: (
    id: string,
    patch: UpdateApplicationInput,
    options?: { expectedUpdatedAt?: string }
  ) => Promise<JobApplication>;
  deleteApplication: (id: string) => Promise<boolean>;
}

export function useApplications(
  store: ApplicationStore = applicationStore
): UseApplicationsResult {
  const [applications, setApplications] = useState<JobApplication[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const items = await store.listApplications();
      setApplications(items);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load saved applications from local storage.'
      );
    } finally {
      setLoading(false);
    }
  }, [store]);

  useEffect(() => {
    void load();
    const unsubscribe = store.subscribe(
      (nextItems) => {
        setApplications(nextItems);
        setError(null);
      },
      (err) => {
        setError(err.message);
      }
    );
    return unsubscribe;
  }, [load, store]);

  const createApplication = useCallback(
    async (input: CreateApplicationInput) => {
      const created = await store.createApplication(input);
      // Immediately reflect in local state; subscription will also keep all views aligned
      setApplications((prev) => {
        if (prev.some((item) => item.id === created.id)) {
          return prev;
        }
        return [created, ...prev];
      });
      return created;
    },
    [store]
  );

  const updateApplication = useCallback(
    async (
      id: string,
      patch: UpdateApplicationInput,
      options?: { expectedUpdatedAt?: string }
    ) => {
      const updated = await store.updateApplication(id, patch, options);
      setApplications((prev) =>
        prev.map((item) => (item.id === id ? updated : item))
      );
      return updated;
    },
    [store]
  );

  const deleteApplication = useCallback(
    async (id: string) => {
      const removed = await store.deleteApplication(id);
      if (removed) {
        setApplications((prev) => prev.filter((item) => item.id !== id));
      }
      return removed;
    },
    [store]
  );

  return {
    applications,
    loading,
    error,
    reload: load,
    createApplication,
    updateApplication,
    deleteApplication,
  };
}
