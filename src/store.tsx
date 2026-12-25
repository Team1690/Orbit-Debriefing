import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { buildModel, type Model } from '../shared/model.ts';
import type { AppData } from '../shared/types.ts';

type Method = 'POST' | 'PATCH' | 'PUT' | 'DELETE';

type Preview = (data: AppData) => AppData;

interface Store {
  data: AppData;
  model: Model;
  /**
   * Saves a change, then reloads. Throws an Error with a message fit to show.
   * With a preview, the screen shows the change at once, and takes it back if saving fails.
   */
  send: <T = unknown>(method: Method, url: string, body?: object, preview?: Preview) => Promise<T>;
}

const StoreContext = createContext<Store | null>(null);

/** While things are happening, look for changes often; after a few quiet minutes, less. */
const CHECK_BUSY_MS = 3_000;
const CHECK_QUIET_MS = 15_000;
const BUSY_MS = 5 * 60_000;
const OFFLINE = "Can't reach the server. Check your connection and try again.";

export class RequestError extends Error {
  /** The HTTP status, or 0 when the server could not be reached. */
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(method: string, url: string, body?: object): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${url}`, {
      method,
      headers: body && { 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
      // Lets a save finish even when the page is closed right after it.
      keepalive: method !== 'GET',
    });
  } catch {
    throw new RequestError(OFFLINE, 0);
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || result === null) throw new RequestError(result?.error ?? OFFLINE, response.status);
  return result as T;
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppData | null>(null);
  const [previews, setPreviews] = useState<Preview[]>([]);
  const [offline, setOffline] = useState(false);
  const latest = useRef(0);
  const loading = useRef<Promise<void>>(undefined);
  const saving = useRef<Promise<unknown>>(undefined);
  const seen = useRef(0);

  const load = useCallback(() => {
    const ticket = ++latest.current;
    const run = async () => {
      let next: AppData | null = null;
      try {
        next = await request<AppData>('GET', '/data');
      } catch {
        // Handled below, like an answer that never came.
      }
      // A newer request has overtaken this one, so wait for that answer instead.
      if (ticket !== latest.current) return loading.current;
      setOffline(!next);
      if (next) {
        seen.current = next.version;
        setData(next);
      }
    };
    return (loading.current = run());
  }, []);

  // Keep up with changes made on other screens. Asking for the version is cheap;
  // everything is loaded again only when it went up.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let lastNews = Date.now();
    const check = async () => {
      clearTimeout(timer);
      if (stopped || document.visibilityState !== 'visible') return;
      try {
        const { version } = await request<{ version: number }>('GET', '/version');
        if (version > seen.current) {
          lastNews = Date.now();
          await load();
        } else {
          setOffline(false);
        }
      } catch {
        setOffline(true);
      }
      if (stopped) return;
      clearTimeout(timer);
      timer = setTimeout(check, Date.now() - lastNews < BUSY_MS ? CHECK_BUSY_MS : CHECK_QUIET_MS);
    };
    const wake = () => {
      lastNews = Date.now();
      void check();
    };
    void load().then(check);
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
    };
  }, [load]);

  const send = useCallback<Store['send']>(
    async (method, url, body = {}, preview) => {
      if (preview) setPreviews((all) => [...all, preview]);
      // One at a time, so quick notes keep their order and the last mark pressed wins.
      const save = (saving.current ?? Promise.resolve()).catch(() => {}).then(() => request(method, url, body));
      saving.current = save;
      try {
        return (await save) as never;
      } finally {
        await load();
        if (preview) setPreviews((all) => all.filter((p) => p !== preview));
      }
    },
    [load],
  );

  const store = useMemo(() => {
    if (!data) return null;
    const shown = previews.reduce((soFar, preview) => preview(soFar), data);
    return { data: shown, model: buildModel(shown), send };
  }, [data, previews, send]);

  if (!store) {
    return <p className="loading">{offline ? "Can't reach the server. Trying again…" : 'Loading…'}</p>;
  }
  return (
    <StoreContext value={store}>
      {offline && (
        <p className="offline" role="status">
          Connection lost. Reconnecting… What you see may be out of date.
        </p>
      )}
      {children}
    </StoreContext>
  );
}

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useStore needs a StoreProvider');
  return store;
}

/** Runs a save, tracking whether it is in progress and what went wrong. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

let temporary = 0;
/** An id for something on screen that the server has not saved yet. Always below zero. */
export const temporaryId = (): number => --temporary;

export function localToday(): string {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}
