import { afterEach, expect, it, vi } from "vitest";
import { TradeAuthError } from "../../src/core/trade/client";
import { TradeCloudflareError, TradeRateLimitError } from "../../src/core/trade/rate-limiter";
import { createLiveWatcher, type WatchTarget, type LiveSocketEvents } from "../../src/core/watcher/watcher";

afterEach(() => vi.useRealTimers());

type Watcher = ReturnType<typeof createLiveWatcher<WatchTarget>>;

function makeTarget(index: number): WatchTarget {
  return { key: `gear:${index}`, revision: "one", league: "Standard" };
}

it("enforces the cap while connecting and stops all watches on auth failure until credentials change", async () => {
  const sockets: Array<{ events: LiveSocketEvents; close: ReturnType<typeof vi.fn> }> = [];
  const watcher = createLiveWatcher({
    search: async (target) => target.key,
    connect: (_target, _search, _secret, events) => {
      const close = vi.fn();
      sockets.push({ events, close });
      return close;
    },
    onItems: vi.fn(),
    onStatus: vi.fn()
  });
  const targets = Array.from({ length: 14 }, (_, index) => makeTarget(index));
  watcher.reconcile(targets, 6, "fixture-session");
  await vi.waitFor(() => expect(sockets).toHaveLength(6));
  watcher.reconcile(targets, 12, "fixture-session");
  await vi.waitFor(() => expect(sockets).toHaveLength(12));
  sockets[0]!.events.open();
  expect(watcher.status().activeCount).toBe(1);
  sockets[1]!.events.end(403);
  expect(sockets.every((socket) => socket.close.mock.calls.length === 1)).toBe(true);
  expect(watcher.status()).toEqual({ activeCount: 0, session: "expired" });
  watcher.reconcile(targets, 12, "fixture-session");
  expect(sockets).toHaveLength(12);
  watcher.reconcile(targets, 6, "replacement");
  await vi.waitFor(() => expect(sockets).toHaveLength(18));
  watcher.stop();
});

it("backs off a failing stream and ignores results from retired watches", async () => {
  vi.useFakeTimers();
  const sockets: LiveSocketEvents[] = [];
  const onItems = vi.fn();
  const watcher = createLiveWatcher({
    search: async () => "search-id",
    connect: (_target, _search, _secret, events) => {
      sockets.push(events);
      return () => {};
    },
    onItems,
    onStatus: vi.fn()
  });
  const targets = [makeTarget(1)];
  watcher.reconcile(targets, 6, "fixture-session");
  await vi.advanceTimersByTimeAsync(750);
  sockets[0]!.end();
  await vi.advanceTimersByTimeAsync(999);
  expect(sockets).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(sockets).toHaveLength(2);
  sockets[1]!.end();
  await vi.advanceTimersByTimeAsync(1999);
  expect(sockets).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(sockets).toHaveLength(3);
  sockets[2]!.open();
  sockets[2]!.items(["abc", "abc", "def"]);
  await vi.advanceTimersByTimeAsync(150);
  expect(onItems).toHaveBeenCalledWith(targets[0], "search-id", ["abc", "def"], expect.any(AbortSignal));
  watcher.reconcile([], 6, "fixture-session");
  sockets[2]!.items(["late"]);
  await vi.advanceTimersByTimeAsync(200);
  expect(onItems).toHaveBeenCalledTimes(1);
  watcher.stop();
});

it("defers reconnect until the server-supplied retry delay has elapsed", async () => {
  vi.useFakeTimers();
  const sockets: LiveSocketEvents[] = [];
  const watcher = createLiveWatcher({
    search: async () => "search-id",
    connect: (_target, _search, _secret, events) => {
      sockets.push(events);
      return () => {};
    },
    onItems: vi.fn(),
    onStatus: vi.fn()
  });
  watcher.reconcile([makeTarget(1)], 6, "fixture-session");
  await vi.advanceTimersByTimeAsync(750);
  sockets[0]!.end(429, 60_000);
  await vi.advanceTimersByTimeAsync(59_999);
  expect(sockets).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(sockets).toHaveLength(2);
  watcher.stop();
});

it("sends one search for the settled filter revision", async () => {
  vi.useFakeTimers();
  const search = vi.fn(async (target: WatchTarget) => target.revision);
  const watcher = createLiveWatcher({
    search, connect: () => () => {}, onItems: vi.fn(), onStatus: vi.fn()
  });
  for (const revision of ["2", "25", "250"]) {
    watcher.reconcile([{ ...makeTarget(1), revision }], 6, "fixture-session");
    await vi.advanceTimersByTimeAsync(200);
  }
  await vi.advanceTimersByTimeAsync(2000);
  expect(search.mock.calls.map(([target]) => target.revision)).toEqual(["250"]);
  watcher.stop();
});

it("holds every new Live Search until a search Retry-After has elapsed", async () => {
  vi.useFakeTimers();
  const search = vi.fn<(target: WatchTarget) => Promise<string>>()
    .mockRejectedValueOnce(new TradeRateLimitError("limited", "search", 60_000))
    .mockResolvedValue("search-id");
  const watcher = createLiveWatcher({
    search, connect: () => () => {}, onItems: vi.fn(), onStatus: vi.fn()
  });
  watcher.reconcile([makeTarget(1)], 6, "fixture-session");
  await vi.advanceTimersByTimeAsync(750);
  watcher.reconcile([{ ...makeTarget(1), revision: "two" }, makeTarget(2)], 6, "fixture-session");
  await vi.advanceTimersByTimeAsync(59_999);
  expect(search).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(search).toHaveBeenCalledTimes(3);
  watcher.stop();
});

it("keeps received listings and the in-flight fetch across an ordinary reconnect", async () => {
  vi.useFakeTimers();
  const sockets: LiveSocketEvents[] = [];
  const fetches: Array<{ ids: string[]; signal: AbortSignal; finish: () => void }> = [];
  const watcher = createLiveWatcher({
    search: async () => "search-id",
    connect: (_target, _search, _secret, events) => {
      sockets.push(events);
      return () => {};
    },
    onItems: (_target, _search, ids, signal) =>
      new Promise<void>((finish) => { fetches.push({ ids, signal, finish }); }),
    onStatus: vi.fn()
  });
  watcher.reconcile([makeTarget(1)], 6, "fixture-session");
  await vi.advanceTimersByTimeAsync(750);
  sockets[0]!.open();
  sockets[0]!.items(["first"]);
  await vi.advanceTimersByTimeAsync(150);
  sockets[0]!.items(["queued"]);
  sockets[0]!.end();
  await vi.advanceTimersByTimeAsync(1000);
  sockets[1]!.open();
  sockets[0]!.items(["from-dead-socket"]);
  sockets[1]!.items(["second"]);
  await vi.advanceTimersByTimeAsync(150);
  expect(fetches).toHaveLength(1);
  expect(fetches[0]!.signal.aborted).toBe(false);
  fetches[0]!.finish();
  await vi.advanceTimersByTimeAsync(150);
  expect(fetches.map((fetch) => fetch.ids)).toEqual([["first"], ["queued", "second"]]);
  watcher.stop();
});

it.each([
  ["retirement", (watcher: Watcher) => watcher.reconcile([], 6, "fixture-session")],
  ["a changed revision", (watcher: Watcher) =>
    watcher.reconcile([{ ...makeTarget(1), revision: "two" }], 6, "fixture-session")],
  ["shutdown", (watcher: Watcher) => watcher.stop()],
  ["auth expiry", (_watcher: Watcher, socket: LiveSocketEvents) => socket.end(401)]
])("aborts and discards listings on %s, even between connections", async (_name, retire) => {
  vi.useFakeTimers();
  const sockets: LiveSocketEvents[] = [];
  const signals: AbortSignal[] = [];
  const onItems = vi.fn((_target: WatchTarget, _search: string, _ids: string[], signal: AbortSignal) => {
    signals.push(signal);
    return new Promise<void>((finish) => signal.addEventListener("abort", () => finish()));
  });
  const watcher: Watcher = createLiveWatcher({
    search: async () => "search-id",
    connect: (_target, _search, _secret, events) => {
      sockets.push(events);
      return () => {};
    },
    onItems,
    onStatus: vi.fn()
  });
  watcher.reconcile([makeTarget(1), makeTarget(2)], 6, "fixture-session");
  await vi.advanceTimersByTimeAsync(750);
  sockets[0]!.open();
  sockets[1]!.open();
  sockets[0]!.items(["first"]);
  await vi.advanceTimersByTimeAsync(150);
  sockets[0]!.items(["queued"]);
  if (_name !== "auth expiry") sockets[0]!.end();
  retire(watcher, sockets[_name === "auth expiry" ? 1 : 0]!);
  await vi.advanceTimersByTimeAsync(5000);
  expect(signals[0]!.aborted).toBe(true);
  expect(onItems).toHaveBeenCalledTimes(1);
  watcher.stop();
});

it("reports pendingCount while connecting, surfaces rate-limit/HTTP/error lastError, and clears on open", async () => {
  vi.useFakeTimers();
  const sockets: LiveSocketEvents[] = [];
  const search = vi.fn<(target: WatchTarget) => Promise<string>>()
    .mockRejectedValueOnce(new TradeRateLimitError("limited", "search", 60_000))
    .mockResolvedValue("search-id");
  const watcher = createLiveWatcher({
    search,
    connect: (_target, _search, _secret, events) => {
      sockets.push(events);
      return () => {};
    },
    onItems: vi.fn(),
    onStatus: vi.fn()
  });

  watcher.reconcile([makeTarget(1)], 6, "fixture-session");
  expect(watcher.status()).toMatchObject({ activeCount: 0, pendingCount: 1, session: "ready" });
  await vi.advanceTimersByTimeAsync(750);
  expect(watcher.status().lastError).toMatch(/429|rate limit/i);
  expect(watcher.status().lastError).toMatch(/1m|60s/);

  await vi.advanceTimersByTimeAsync(60_000);
  sockets[0]!.end(429, 30_000);
  expect(watcher.status().lastError).toMatch(/429/);
  expect(watcher.status().lastError).toMatch(/30s/);

  await vi.advanceTimersByTimeAsync(30_000);
  sockets[1]!.end(undefined, undefined, "ECONNRESET");
  expect(watcher.status().lastError).toMatch(/ECONNRESET/);

  await vi.advanceTimersByTimeAsync(4_000);
  sockets[2]!.open();
  expect(watcher.status()).toEqual({ activeCount: 1, session: "ready" });
  watcher.stop();
});

it("stops all watches and marks the session expired when createLiveSearch throws TradeAuthError", async () => {
  const close = vi.fn();
  const watcher = createLiveWatcher({
    search: async (target) => {
      if (target.key === "gear:2") throw new TradeAuthError(403, "Trade2 rejected POESESSID.");
      return "search-id";
    },
    connect: () => close,
    onItems: vi.fn(),
    onStatus: vi.fn()
  });
  watcher.reconcile([makeTarget(1), makeTarget(2)], 6, "fixture-session");
  await vi.waitFor(() => expect(watcher.status()).toEqual({ activeCount: 0, session: "expired" }));
  watcher.stop();
});

it("stops all watches and marks the session expired when onItems throws TradeAuthError", async () => {
  vi.useFakeTimers();
  const sockets: Array<{ events: LiveSocketEvents; close: ReturnType<typeof vi.fn> }> = [];
  const onStatus = vi.fn();
  const onItems = vi.fn(async (target: WatchTarget) => {
    if (target.key === "gear:1") throw new TradeAuthError(401, "Trade2 rejected POESESSID.");
  });
  const watcher = createLiveWatcher({
    search: async (target) => target.key,
    connect: (_target, _search, _secret, events) => {
      const close = vi.fn();
      sockets.push({ events, close });
      return close;
    },
    onItems,
    onStatus
  });

  watcher.reconcile([makeTarget(1), makeTarget(2)], 6, "fixture-session");
  await vi.advanceTimersByTimeAsync(750);
  sockets[0]!.events.open();
  sockets[1]!.events.open();
  expect(watcher.status().activeCount).toBe(2);

  const callsBeforeExpiry = onStatus.mock.calls.length;
  sockets[0]!.events.items(["listing-1"]);
  await vi.advanceTimersByTimeAsync(150);
  await Promise.resolve();
  expect(sockets.every((socket) => socket.close.mock.calls.length === 1)).toBe(true);
  expect(watcher.status()).toEqual({ activeCount: 0, session: "expired" });
  expect(onStatus.mock.calls.length).toBeGreaterThan(callsBeforeExpiry);
  watcher.stop();
});

it("stops all watches without retrying on Cloudflare challenge and recovers when session token changes", async () => {
  vi.useFakeTimers();
  const sockets: Array<{ events: LiveSocketEvents; close: ReturnType<typeof vi.fn> }> = [];
  const search = vi.fn<(target: WatchTarget) => Promise<string>>()
    .mockRejectedValueOnce(new TradeCloudflareError(429, "search"))
    .mockResolvedValue("search-id");
  const watcher = createLiveWatcher({
    search,
    connect: (_target, _search, _secret, events) => {
      const close = vi.fn();
      sockets.push({ events, close });
      return close;
    },
    onItems: vi.fn(),
    onStatus: vi.fn()
  });

  watcher.reconcile([makeTarget(1)], 6, "browser:0");
  await vi.advanceTimersByTimeAsync(750);
  expect(watcher.status()).toEqual({ activeCount: 0, session: "challenge" });
  await vi.advanceTimersByTimeAsync(120_000);
  expect(search).toHaveBeenCalledTimes(1);

  watcher.reconcile([makeTarget(1)], 6, "browser:1");
  await vi.advanceTimersByTimeAsync(750);
  expect(search).toHaveBeenCalledTimes(2);
  sockets[0]!.events.end(429, 60_000, undefined, true);
  expect(watcher.status()).toEqual({ activeCount: 0, session: "challenge" });
  await vi.advanceTimersByTimeAsync(120_000);
  expect(sockets).toHaveLength(1);

  watcher.reconcile([makeTarget(1)], 6, "browser:2");
  await vi.advanceTimersByTimeAsync(750);
  sockets[1]!.events.open();
  expect(watcher.status()).toEqual({ activeCount: 1, session: "ready" });
  watcher.stop();
});
