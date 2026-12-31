import { afterEach, expect, it, vi } from "vitest";
import { createLiveWatcher, type WatchTarget, type LiveSocketEvents } from "../../src/core/watcher/watcher";

afterEach(() => vi.useRealTimers());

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
  await vi.advanceTimersByTimeAsync(0);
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
  await vi.advanceTimersByTimeAsync(0);
  sockets[0]!.end(429, 60_000);
  await vi.advanceTimersByTimeAsync(59_999);
  expect(sockets).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(sockets).toHaveLength(2);
  watcher.stop();
});
