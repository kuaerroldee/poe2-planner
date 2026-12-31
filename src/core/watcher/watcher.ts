import { TradeRateLimitError } from "../trade/rate-limiter";

export const DEFAULT_WATCH_CAP = 6;
export const MAX_WATCH_CAP = 12;
const SEARCH_DEBOUNCE_MS = 750;

export interface WatchTarget {
  key: string;
  revision: string;
  league: string;
}

export interface LiveSocketEvents {
  open(): void;
  items(ids: string[], fetchAlone?: boolean): void;
  end(httpStatus?: number, retryDelayMs?: number): void;
}

export interface WatchStatus {
  activeCount: number;
  session: "missing" | "ready" | "expired";
}

interface WatchDependencies<T extends WatchTarget> {
  search(target: T, signal: AbortSignal): Promise<string>;
  beforeConnect?(signal: AbortSignal): Promise<void>;
  connect(target: T, searchId: string, session: string, events: LiveSocketEvents): () => void;
  onItems(target: T, searchId: string, ids: string[], signal: AbortSignal): void | Promise<void>;
  onStatus(): void;
}

interface Stream<T> {
  target: T;
  attempts: number;
  active: boolean;
  controller: AbortController;
  disconnect?: () => void;
  retry?: ReturnType<typeof setTimeout>;
  stable?: ReturnType<typeof setTimeout>;
  searchId?: string;
  flush?: ReturnType<typeof setTimeout>;
  pending: Map<string, boolean>;
}

export function createLiveWatcher<T extends WatchTarget>(deps: WatchDependencies<T>) {
  const streams = new Map<string, Stream<T>>();
  let session: string | undefined;
  let expired = false;
  let searchRetryAt = 0;

  const status = (): WatchStatus => ({
    activeCount: [...streams.values()].filter((stream) => stream.active).length,
    session: expired ? "expired" : session ? "ready" : "missing"
  });

  function disconnect(stream: Stream<T>) {
    stream.controller.abort();
    clearTimeout(stream.retry);
    clearTimeout(stream.flush);
    clearTimeout(stream.stable);
    stream.flush = undefined;
    stream.pending.clear();
    stream.active = false;
    const close = stream.disconnect;
    stream.disconnect = undefined;
    close?.();
  }

  function clearStreams() {
    for (const stream of streams.values()) disconnect(stream);
    streams.clear();
  }

  async function start(stream: Stream<T>, credential: string) {
    const hold = stream.searchId ? 0 : searchRetryAt - Date.now();
    if (hold > 0) {
      stream.retry = setTimeout(() => void start(stream, credential), Math.min(hold, 2_147_483_647));
      return;
    }
    const controller = stream.controller = new AbortController();
    const { signal } = controller;

    function end(httpStatus?: number, retryDelayMs = 0) {
      if (signal.aborted) return;
      if (httpStatus === 401 || httpStatus === 403) {
        expired = true;
        clearStreams();
      } else {
        disconnect(stream);
        if (httpStatus === 400 || httpStatus === 404) stream.searchId = undefined;
        const delay = Math.max(retryDelayMs, Math.min(60_000, 1000 * 2 ** Math.min(stream.attempts++, 6)));
        stream.retry = setTimeout(() => void start(stream, credential), delay);
      }
      deps.onStatus();
    }

    try {
      const searchId = stream.searchId ?? await deps.search(stream.target, signal);
      if (signal.aborted) return;
      stream.searchId = searchId;
      let fetching = false;

      function scheduleBatch() {
        if (signal.aborted || stream.flush || fetching || !stream.pending.size) return;
        stream.flush = setTimeout(() => {
          stream.flush = undefined;
          const [next] = stream.pending;
          const ids = next![1] ? [next![0]]
            : [...stream.pending].filter(([, alone]) => !alone).slice(0, 30).map(([id]) => id);
          for (const id of ids) stream.pending.delete(id);
          fetching = true;
          void Promise.resolve().then(() => {
            if (!signal.aborted) return deps.onItems(stream.target, searchId, ids, signal);
          }).catch(() => {
            // A failed batch does not close its socket or retry stale listings.
          }).finally(() => {
            fetching = false;
            scheduleBatch();
          });
        }, 150);
      }

      if (deps.beforeConnect) await deps.beforeConnect(signal);
      if (signal.aborted) return;
      const close = deps.connect(stream.target, searchId, credential, {
        open() {
          if (signal.aborted) return;
          stream.active = true;
          stream.stable = setTimeout(() => { stream.attempts = 0; }, 30_000);
          deps.onStatus();
        },
        items(ids, fetchAlone = false) {
          if (signal.aborted || !stream.active) return;
          for (const id of ids) {
            if (stream.pending.size >= 120) break;
            stream.pending.set(id, fetchAlone);
          }
          scheduleBatch();
        },
        end
      });
      if (signal.aborted) close();
      else stream.disconnect = close;
    } catch (error) {
      if (error instanceof TradeRateLimitError) {
        searchRetryAt = Math.max(searchRetryAt, Date.now() + (error.retryAfterMs ?? 0));
      }
      end();
    }
  }

  return {
    status,
    reconcile(targets: T[], cap: number, credential: string | undefined) {
      if (credential !== session) {
        clearStreams();
        session = credential;
        expired = false;
      }
      if (session && !expired) {
        const desired = new Map(targets.slice(0, Math.max(0, Math.min(MAX_WATCH_CAP, cap)))
          .map((target) => [target.key, target]));
        for (const [key, stream] of streams) {
          const target = desired.get(key);
          if (target?.revision !== stream.target.revision) {
            streams.delete(key);
            disconnect(stream);
          } else {
            stream.target = target;
          }
        }
        for (const target of desired.values()) {
          if (streams.has(target.key)) continue;
          const stream: Stream<T> = {
            target, attempts: 0, active: false, controller: new AbortController(), pending: new Map()
          };
          streams.set(target.key, stream);
          const credential = session;
          stream.retry = setTimeout(() => void start(stream, credential), SEARCH_DEBOUNCE_MS);
        }
      }
      deps.onStatus();
    },
    stop() {
      clearStreams();
      session = undefined;
      expired = false;
    }
  };
}
