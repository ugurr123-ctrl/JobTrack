export const STORAGE_KEY = 'tavriqelo_jobtrack_applications_v1';

export type StorageChangeListener = (rawValue: unknown) => void;

export interface StorageBackend {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  subscribe(key: string, listener: StorageChangeListener): () => void;
}

export class StorageAccessError extends Error {
  readonly causeError?: unknown;

  constructor(message: string, causeError?: unknown) {
    super(message);
    this.name = 'StorageAccessError';
    this.causeError = causeError;
  }
}

export function hasChromeStorageLocal(): boolean {
  return (
    typeof chrome !== 'undefined' &&
    typeof chrome.storage !== 'undefined' &&
    typeof chrome.storage.local !== 'undefined'
  );
}

export class ChromeStorageBackend implements StorageBackend {
  async get(key: string): Promise<unknown> {
    try {
      const result = await chrome.storage.local.get(key);
      return result?.[key];
    } catch (error) {
      throw new StorageAccessError(
        'Unable to read saved applications from Chrome storage.',
        error
      );
    }
  }

  async set(key: string, value: unknown): Promise<void> {
    try {
      await chrome.storage.local.set({ [key]: value });
    } catch (error) {
      throw new StorageAccessError(
        'Unable to save changes to Chrome storage.',
        error
      );
    }
  }

  subscribe(key: string, listener: StorageChangeListener): () => void {
    const handler = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string
    ) => {
      if (areaName !== 'local') return;
      if (Object.prototype.hasOwnProperty.call(changes, key)) {
        listener(changes[key].newValue);
      }
    };

    chrome.storage.onChanged.addListener(handler);
    return () => {
      chrome.storage.onChanged.removeListener(handler);
    };
  }
}

/**
 * Fallback storage backend used only when running outside the Chrome extension
 * runtime (e.g., local Vite web preview). Syncs across tabs and same-page views
 * using localStorage, BroadcastChannel, and custom window events.
 */
export class BrowserPreviewStorageBackend implements StorageBackend {
  private readonly channelName = 'tavriqelo-jobtrack-sync';
  private readonly localListeners = new Map<string, Set<StorageChangeListener>>();

  async get(key: string): Promise<unknown> {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw === null) return undefined;
      return JSON.parse(raw);
    } catch (error) {
      throw new StorageAccessError(
        'Unable to read saved applications from browser storage.',
        error
      );
    }
  }

  async set(key: string, value: unknown): Promise<void> {
    try {
      const serialized = JSON.stringify(value);
      window.localStorage.setItem(key, serialized);
    } catch (error) {
      throw new StorageAccessError(
        'Unable to save changes to browser storage.',
        error
      );
    }

    // Notify same-document subscribers immediately (e.g., popup preview + dashboard)
    const listeners = this.localListeners.get(key);
    if (listeners) {
      for (const listener of listeners) {
        listener(value);
      }
    }

    // Notify other tabs in the same origin
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const channel = new BroadcastChannel(this.channelName);
        channel.postMessage({ key, value });
        channel.close();
      } catch {
        // Ignore BroadcastChannel restriction in opaque origins
      }
    }
  }

  subscribe(key: string, listener: StorageChangeListener): () => void {
    let set = this.localListeners.get(key);
    if (!set) {
      set = new Set();
      this.localListeners.set(key, set);
    }
    set.add(listener);

    const onStorage = (event: StorageEvent) => {
      if (event.key !== key) return;
      try {
        const parsed = event.newValue === null ? undefined : JSON.parse(event.newValue);
        listener(parsed);
      } catch {
        // Ignore malformed external storage entry
      }
    };
    window.addEventListener('storage', onStorage);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(this.channelName);
        channel.onmessage = (event: MessageEvent) => {
          if (event.data?.key === key) {
            listener(event.data.value);
          }
        };
      } catch {
        channel = null;
      }
    }

    return () => {
      set?.delete(listener);
      window.removeEventListener('storage', onStorage);
      if (channel) {
        channel.close();
      }
    };
  }
}

/**
 * Deterministic in-memory storage backend for unit and integration tests.
 * Supports simulated failure injection for storage error resilience testing.
 */
export class MemoryStorageBackend implements StorageBackend {
  private readonly store = new Map<string, string>();
  private readonly listeners = new Map<string, Set<StorageChangeListener>>();
  public failNextGet: Error | null = null;
  public failNextSet: Error | null = null;

  async get(key: string): Promise<unknown> {
    if (this.failNextGet) {
      const err = this.failNextGet;
      this.failNextGet = null;
      throw new StorageAccessError(err.message, err);
    }
    const raw = this.store.get(key);
    return raw === undefined ? undefined : JSON.parse(raw);
  }

  async set(key: string, value: unknown): Promise<void> {
    if (this.failNextSet) {
      const err = this.failNextSet;
      this.failNextSet = null;
      throw new StorageAccessError(err.message, err);
    }
    const cloned = JSON.parse(JSON.stringify(value));
    this.store.set(key, JSON.stringify(cloned));
    const keyListeners = this.listeners.get(key);
    if (keyListeners) {
      for (const listener of keyListeners) {
        listener(JSON.parse(JSON.stringify(cloned)));
      }
    }
  }

  subscribe(key: string, listener: StorageChangeListener): () => void {
    let set = this.listeners.get(key);
    if (!set) {
      set = new Set();
      this.listeners.set(key, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
    };
  }
}

export function createDefaultStorageBackend(): StorageBackend {
  if (hasChromeStorageLocal()) {
    return new ChromeStorageBackend();
  }
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    return new BrowserPreviewStorageBackend();
  }
  return new MemoryStorageBackend();
}
