import { TradeAuthError } from "../trade/client";
import { TradeCloudflareError, TradeRateLimitError, formatCooldown } from "../trade/rate-limiter";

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
  end(httpStatus?: number, retryDelayMs?: number, reason?: string, cloudflareChallenge?: boolean): void;
}

export interface WatchStatus {
  activeCount: number;
  pendingCount?: number;
  session: "missing" | "ready" | "expired" | "challenge";
  lastError?: string;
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
  lastError?: string;
  controller: AbortController;
  disconnect?: () => void;
  retry?: ReturnType<typeof setTimeout>;
  stable?: ReturnType<typeof setTimeout>;
  searchId?: string;
  flush?: ReturnType<typeof setTimeout>;
  fetching: boolean;
  pending: Map<string, { searchId: string; alone: boolean }>;
}

export function createLiveWatcher<T extends WatchTarget>(deps: WatchDependencies<T>) {
  const streams = new Map<string, Stream<T>>();
  let session: string | undefined;
  let expired = false;
  let challengeRequired = false;
  let searchRetryAt = 0;

  const status = (): WatchStatus => {
    const activeCount = [...streams.values()].filter((stream) => stream.active).length;
    const pendingCount = [...streams.values()].filter(
      (stream) => !stream.active && !stream.controller.signal.aborted
    ).length;
    const lastError = expired || challengeRequired
      ? undefined
      : [...streams.values()].find((stream) => stream.lastError)?.lastError;
    return {
      activeCount,
      ...(pendingCount > 0 ? { pendingCount } : {}),
      session: expired ? "expired" : challengeRequired ? "challenge" : session ? "ready" : "missing",
      ...(lastError ? { lastError } : {})
    };
  };

  function disconnect(stream: Stream<T>) {
    clearTimeout(stream.retry);
    clearTimeout(stream.stable);
    stream.active = false;
    const close = stream.disconnect;
    stream.disconnect = undefined;
    close?.();
  }

  function retire(stream: Stream<T>) {
    stream.controller.abort();
    clearTimeout(stream.flush);
    stream.pending.clear();
    disconnect(stream);
  }

  function clearStreams() {
    for (const stream of streams.values()) retire(stream);
    streams.clear();
  }

  function expireSession() {
    expired = true;
    clearStreams();
    deps.onStatus();
  }

  function requireChallenge() {
    challengeRequired = true;
    clearStreams();
    deps.onStatus();
  }

  function scheduleBatch(stream: Stream<T>) {
    const { signal } = stream.controller;
    if (signal.aborted || stream.flush || stream.fetching || !stream.pending.size) return;
    stream.flush = setTimeout(() => {
      stream.flush = undefined;
      const [next] = stream.pending;
      const [first, { searchId, alone }] = next!;
      const ids = alone ? [first] : [...stream.pending]
        .filter(([, entry]) => !entry.alone && entry.searchId === searchId).slice(0, 30).map(([id]) => id);
      for (const id of ids) stream.pending.delete(id);
      stream.fetching = true;
      void Promise.resolve().then(() => {
        if (!signal.aborted) return deps.onItems(stream.target, searchId, ids, signal);
      }).catch((error) => {
        if (!signal.aborted && error instanceof TradeAuthError) {
          expireSession();
        } else if (!signal.aborted && error instanceof TradeCloudflareError) {
          requireChallenge();
        }
      }).finally(() => {
        stream.fetching = false;
        scheduleBatch(stream);
      });
    }, 150);
  }

  async function start(stream: Stream<T>, credential: string) {
    const hold = stream.searchId ? 0 : searchRetryAt - Date.now();
    if (hold > 0) {
      stream.retry = setTimeout(() => void start(stream, credential), Math.min(hold, 2_147_483_647));
      return;
    }
    const { signal } = stream.controller;
    let ended = false;

    function end(httpStatus?: number, retryDelayMs = 0, reason?: string, cloudflareChallenge?: boolean) {
      if (ended || signal.aborted) return;
      ended = true;
      if (cloudflareChallenge) {
        requireChallenge();
        return;
      }
      if (httpStatus === 401 || httpStatus === 403) {
        expireSession();
        return;
      }
      disconnect(stream);
      if (httpStatus === 400 || httpStatus === 404) stream.searchId = undefined;
      const delay = Math.max(retryDelayMs, Math.min(60_000, 1000 * 2 ** Math.min(stream.attempts++, 6)));
      const waitLabel = formatCooldown(delay);
      if (httpStatus === 429) {
        stream.lastError = `Trade2 rate limit (HTTP 429). Retrying in ${waitLabel}.`;
      } else if (httpStatus) {
        stream.lastError = `Trade2 live search returned HTTP ${httpStatus}. Retrying in ${waitLabel}.`;
      } else if (reason) {
        stream.lastError = `Trade2 live search failed (${reason}). Retrying in ${waitLabel}.`;
      } else {
        stream.lastError = `Trade2 live search disconnected. Retrying in ${waitLabel}.`;
      }
      stream.retry = setTimeout(() => void start(stream, credential), delay);
      deps.onStatus();
    }

    try {
      const searchId = stream.searchId ?? await deps.search(stream.target, signal);
      if (signal.aborted) return;
      stream.searchId = searchId;

      if (deps.beforeConnect) await deps.beforeConnect(signal);
      if (signal.aborted) return;
      const close = deps.connect(stream.target, searchId, credential, {
        open() {
          if (ended || signal.aborted) return;
          stream.active = true;
          stream.lastError = undefined;
          stream.stable = setTimeout(() => { stream.attempts = 0; }, 30_000);
          deps.onStatus();
        },
        items(ids, fetchAlone = false) {
          if (ended || signal.aborted || !stream.active) return;
          for (const id of ids) {
            if (stream.pending.size >= 120) break;
            stream.pending.set(id, { searchId, alone: fetchAlone });
          }
          scheduleBatch(stream);
        },
        end
      });
      if (ended || signal.aborted) close();
      else stream.disconnect = close;
    } catch (error) {
      if (error instanceof TradeCloudflareError) {
        requireChallenge();
        return;
      }
      if (error instanceof TradeAuthError) {
        end(error.status);
        return;
      }
      if (error instanceof TradeRateLimitError) {
        const retryMs = error.retryAfterMs ?? 0;
        searchRetryAt = Math.max(searchRetryAt, Date.now() + retryMs);
        end(429, retryMs);
        return;
      }
      const reason = error instanceof Error ? error.message.slice(0, 200) : "search failed";
      end(undefined, 0, reason);
    }
  }

  return {
    status,
    reconcile(targets: T[], cap: number, credential: string | undefined) {
      if (credential !== session) {
        clearStreams();
        session = credential;
        expired = false;
        challengeRequired = false;
      }
      if (session && !expired && !challengeRequired) {
        const desired = new Map(targets.slice(0, Math.max(0, Math.min(MAX_WATCH_CAP, cap)))
          .map((target) => [target.key, target]));
        for (const [key, stream] of streams) {
          const target = desired.get(key);
          if (target?.revision !== stream.target.revision) {
            streams.delete(key);
            retire(stream);
          } else {
            stream.target = target;
          }
        }
        for (const target of desired.values()) {
          if (streams.has(target.key)) continue;
          const stream: Stream<T> = {
            target, attempts: 0, active: false, fetching: false, controller: new AbortController(), pending: new Map()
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
      challengeRequired = false;
    }
  };
}
