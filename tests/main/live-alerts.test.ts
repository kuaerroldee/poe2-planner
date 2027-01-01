import { EventEmitter } from "node:events";
import { afterEach, expect, it, vi } from "vitest";
import { Trade2Client, TradeRateLimiter } from "../../src/core/trade";
import { createLiveWatcher } from "../../src/core/watcher/watcher";
import { createLiveAlertsService } from "../../src/main/live-alerts/service";
import type { SlotWatch } from "../../src/main/workspace/live-watch-plan";
import { connectTradeLiveSocket } from "../../src/main/live-alerts/socket";
import { createDiscordAlertDispatcher, sendDiscordAlert } from "../../src/main/live-alerts/discord";
import { registerLiveAlertsIpcHandlers } from "../../src/main/ipc";
import { LIVE_ALERTS_CHANNELS, type LiveAlert, type LiveAlertsApi } from "../../src/shared/live-alerts-api";

const transport = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("ws", () => ({
  default: class extends EventEmitter {
    constructor(url: string, options: unknown) {
      super();
      transport.create(url, options, this);
    }
    terminate = vi.fn();
    ping = vi.fn();
  }
}));

afterEach(() => vi.useRealTimers());

type FakeSocket = EventEmitter & { terminate: () => void; ping: () => void };
const lastSocket = () => transport.create.mock.lastCall![2] as FakeSocket;

it.each([401, 403])("handles Trade2 HTTP %i with a fixed TLS host and no cookie forwarding", (status) => {
  const end = vi.fn();
  const items = vi.fn();
  const open = vi.fn();
  const stop = connectTradeLiveSocket(
    { key: "gear:Ring 1", revision: "v1", league: "Standard / HC" },
    "search+id", "fixture-session", { end, items, open }
  );

  expect(transport.create).toHaveBeenLastCalledWith(
    "wss://www.pathofexile.com/api/trade2/live/poe2/Standard%20%2F%20HC/search%2Bid",
    expect.objectContaining({
      followRedirects: false,
      origin: "https://www.pathofexile.com",
      headers: expect.objectContaining({ Cookie: "POESESSID=fixture-session" })
    }),
    expect.any(EventEmitter)
  );
  const socket = transport.create.mock.lastCall![2] as EventEmitter & { terminate: () => void };
  socket.emit("open");
  socket.emit("message", Buffer.from('{"new":["good-id","/bad-id",123]}'), false);
  expect(open).toHaveBeenCalledOnce();
  expect(items).toHaveBeenCalledWith(["good-id"]);
  socket.emit("unexpected-response", {}, { statusCode: status, headers: {}, destroy: vi.fn() });
  expect(end).toHaveBeenCalledWith(status, undefined);
  stop();
  expect(socket.terminate).toHaveBeenCalledOnce();
});

it("dispatches the alert embed only to a valid Discord webhook", async () => {
  const alert = {
    slot: "Ring 1",
    offer: { name: "Ruby Ring", baseType: "Ruby Ring", normalizedPriceEx: 10, score: 25, inPerson: false,
      tradeUrl: "https://www.pathofexile.com/trade2/search/poe2/Standard/abc", modLines: ["+50 to maximum Life"],
      dpsDelta: null, ehpDelta: null }
  } as LiveAlert;
  const request = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  const signal = new AbortController().signal;
  await sendDiscordAlert("https://discord.com.example/api/webhooks/1234/fixture-token", alert, signal, request);
  expect(request).not.toHaveBeenCalled();
  const webhook = "https://discord.com/api/webhooks/1234/fixture-token";
  await sendDiscordAlert(webhook, alert, signal, request);
  expect(request).toHaveBeenCalledWith(webhook, expect.objectContaining({
    method: "POST", redirect: "error"
  }));
  const json = JSON.parse(String(request.mock.lastCall?.[1]?.body));
  expect(json.embeds[0]).toMatchObject({ title: "Ring 1 · Ruby Ring", description: "+50 to maximum Life" });
});

it("enforces the Live Search cap and app document boundary in IPC", () => {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  const ipc = { handle: (channel: string, listener: (event: unknown, ...args: unknown[]) => unknown) => handlers.set(channel, listener) };
  const api = {
    saveLiveAlertSettings: vi.fn(),
    resumeAllLiveWatches: vi.fn()
  } as unknown as Omit<LiveAlertsApi, "subscribeLiveAlerts">;
  const appDocument = {};
  registerLiveAlertsIpcHandlers(ipc as never, api, (event) => event === appDocument);
  const save = handlers.get(LIVE_ALERTS_CHANNELS.saveSettings)!;
  expect(() => save(null, { maxWatches: 6, chime: false })).toThrow("planner window");
  expect(() => save(appDocument, { maxWatches: 13, chime: true })).toThrow("12");
  expect(() => save(appDocument, { maxWatches: 2.5, chime: true })).toThrow("whole number");
  save(appDocument, { maxWatches: 12, chime: true });
  expect(api.saveLiveAlertSettings).toHaveBeenCalledWith({ maxWatches: 12, chime: true });
  const resumeAll = handlers.get(LIVE_ALERTS_CHANNELS.resumeAll)!;
  expect(() => resumeAll(null)).toThrow("planner window");
  resumeAll(appDocument);
  expect(api.resumeAllLiveWatches).toHaveBeenCalledOnce();
});

it("serializes Discord alerts and retries a definitive 429 before sending the next embed", async () => {
  const base = {
    slot: "Ring 1",
    statChanges: ["+35 Life"],
    offer: { name: "First ring", baseType: "Ruby Ring", normalizedPriceEx: 10, score: 25, inPerson: false,
      tradeUrl: "https://www.pathofexile.com/trade2/search/poe2/Standard/abc", modLines: ["+50 to maximum Life"],
      dpsDelta: null, ehpDelta: null }
  } as LiveAlert;
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "0" } }))
    .mockImplementation(async () => new Response(null, { status: 204 }));
  const controller = new AbortController();
  const dispatch = createDiscordAlertDispatcher(
    () => "https://discord.com/api/webhooks/1234/fixture-token", controller.signal, request
  );
  dispatch(base);
  dispatch({ ...base, offer: { ...base.offer, name: "Second ring" } });
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(3));
  const embeds = request.mock.calls.map(([, options]) => JSON.parse(String(options?.body)).embeds[0]);
  expect(embeds.map((embed) => embed.title)).toEqual(["Ring 1 · First ring", "Ring 1 · First ring", "Ring 1 · Second ring"]);
  expect(embeds[0].fields).toContainEqual({ name: "Item stat changes (estimated)", value: "+35 Life", inline: false });
  controller.abort();
});

const token = "eyJhbGciOiJIUzI1NiJ9." + "a".repeat(600) + ".sig+/=";

it.each([
  ["an ID array", { new: ["first", "second"] }, ["first,second"]],
  ["a single result token", { result: token, count: 2 }, [encodeURIComponent(token)]],
  ["a result list", { result: ["first", "second"], count: 2 }, ["first,second"]]
])("fetches the listings announced by %s frame", async (_name, frame, paths) => {
  vi.useFakeTimers();
  const request = vi.fn<typeof fetch>(async () => Response.json({ result: [] }));
  const trade = new Trade2Client({ fetchFn: request });
  const watcher = createLiveWatcher({
    search: async () => "search-id",
    connect: connectTradeLiveSocket,
    onItems: async (target, searchId, ids, signal) => {
      await trade.fetchListings(target.league, searchId, ids, null, signal);
    },
    onStatus: vi.fn()
  });
  watcher.reconcile([{ key: "gear:Ring 1", revision: "v1", league: "Standard" }], 6, "fixture-session");
  await vi.advanceTimersByTimeAsync(750);
  lastSocket().emit("open");
  lastSocket().emit("message", Buffer.from(JSON.stringify(frame)), false);
  await vi.advanceTimersByTimeAsync(150);
  expect(request.mock.calls.map(([url]) => url)).toEqual(paths.map((path) =>
    `https://www.pathofexile.com/api/trade2/fetch/${path}?query=search-id&realm=poe2`
  ));
  watcher.stop();
});

it("fetches each burst result token on its own", async () => {
  vi.useFakeTimers();
  const onItems = vi.fn();
  const watcher = createLiveWatcher({
    search: async () => "search-id", connect: connectTradeLiveSocket, onItems, onStatus: vi.fn()
  });
  watcher.reconcile([{ key: "gear:Ring 1", revision: "v1", league: "Standard" }], 6, "fixture-session");
  await vi.advanceTimersByTimeAsync(750);
  lastSocket().emit("open");
  for (const frame of [{ result: "token-one" }, { new: ["plain-id"] }, { result: "token-two" }]) {
    lastSocket().emit("message", Buffer.from(JSON.stringify(frame)), false);
  }
  await vi.advanceTimersByTimeAsync(1000);
  expect(onItems.mock.calls.map(([, , ids]) => ids)).toEqual([["token-one"], ["plain-id"], ["token-two"]]);
  watcher.stop();
});

it("terminates a half-open socket that stops answering pings and clears the heartbeat on close", async () => {
  vi.useFakeTimers();
  const events = { open: vi.fn(), items: vi.fn(), end: vi.fn() };
  connectTradeLiveSocket(
    { key: "gear:Ring 1", revision: "v1", league: "Standard" }, "search-id", "fixture-session", events
  );
  const socket = lastSocket();
  socket.emit("open");
  await vi.advanceTimersByTimeAsync(30_000);
  socket.emit("pong");
  await vi.advanceTimersByTimeAsync(30_000);
  expect(socket.ping).toHaveBeenCalledTimes(2);
  expect(socket.terminate).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(socket.terminate).toHaveBeenCalledOnce();
  socket.emit("close");
  expect(events.end).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it("sends the queued 429 retry even when its timer wakes before the Retry-After deadline", async () => {
  const realNow = Date.now.bind(Date);
  let clockLag = 0;
  const clock = vi.spyOn(Date, "now").mockImplementation(() => realNow() - clockLag);
  try {
    const sentAt: number[] = [];
    const request = vi.fn<typeof fetch>(async () => {
      sentAt.push(Date.now());
      if (sentAt.length > 1) return new Response(null, { status: 204 });
      setTimeout(() => { clockLag = 20; }, 10);
      return new Response(null, { status: 429, headers: { "Retry-After": "0.1" } });
    });
    const dispatch = createDiscordAlertDispatcher(
      () => "https://discord.com/api/webhooks/1234/fixture-token", new AbortController().signal, request
    );
    dispatch({
      slot: "Ring 1", statChanges: [],
      offer: { name: "Ruby Ring", baseType: "Ruby Ring", modLines: [], dpsDelta: null, ehpDelta: null }
    } as unknown as LiveAlert);
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    expect(sentAt[1]! - sentAt[0]!).toBeGreaterThanOrEqual(100);
  } finally {
    clock.mockRestore();
  }
});

it("pauses all sockets for the session and resumes configured watches without changing saved settings", async () => {
  vi.useFakeTimers();
  const target = {
    key: "gear:Ring 1", revision: "v1", league: "Standard", payload: {}, rates: null
  } as SlotWatch;
  const settings = { maxWatches: 6, chime: true };
  const workspace = {
    getLiveWatchPlan: () => ({ targets: [target], settings }),
    readLiveAlerts: () => ({ profileId: "test", unreadCount: 0, pausedKeys: [], alerts: [], settings }),
    recordLiveOffers: vi.fn(),
    saveLiveAlertSettings: vi.fn(),
    markLiveAlertsRead: vi.fn(),
    dismissLiveAlert: vi.fn(),
    markLiveAlertBought: vi.fn(),
    resumeLiveWatch: vi.fn()
  };
  const search = vi.fn<typeof fetch>(async () => Response.json({ id: "search-id", result: [] }));
  const publish = vi.fn();
  const limiter = new TradeRateLimiter();
  const service = createLiveAlertsService(
    workspace, new Trade2Client({ fetchFn: search, rateLimiter: limiter }), limiter,
    () => "fixture-session", publish
  );
  try {
    service.reconcile();
    await vi.advanceTimersByTimeAsync(750);
    const openSocket = lastSocket();
    openSocket.emit("open");
    expect(service.status()).toMatchObject({ activeCount: 1, paused: false });
    expect(await service.api.getLiveAlerts()).toMatchObject({ activeCount: 1, paused: false });
    service.setPaused(true);
    expect(openSocket.terminate).toHaveBeenCalledOnce();
    expect(service.status()).toMatchObject({ activeCount: 0, paused: true });
    expect(await service.api.getLiveAlerts()).toMatchObject({ activeCount: 0, paused: true });
    expect(publish).toHaveBeenLastCalledWith({ state: expect.objectContaining({ activeCount: 0, paused: true }) });
    expect(await service.api.saveLiveAlertSettings(settings)).toMatchObject({ activeCount: 0, paused: true });
    service.reconcile();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(search).toHaveBeenCalledOnce();

    expect(await service.api.resumeAllLiveWatches()).toMatchObject({ activeCount: 0, paused: false });
    expect(publish).toHaveBeenLastCalledWith({ state: expect.objectContaining({ activeCount: 0, paused: false }) });
    await vi.advanceTimersByTimeAsync(750);
    const reopened = lastSocket();
    expect(reopened).not.toBe(openSocket);
    reopened.emit("open");
    expect(service.status()).toMatchObject({ activeCount: 1, paused: false });
    expect(await service.api.getLiveAlerts()).toMatchObject({ activeCount: 1, paused: false });
    expect(workspace.saveLiveAlertSettings).toHaveBeenCalledOnce();
    expect(workspace.resumeLiveWatch).not.toHaveBeenCalled();
    service.stop();
    expect(reopened.terminate).toHaveBeenCalledOnce();
  } finally {
    service.stop();
  }
});

it("forwards only a safe error code on socket errors without leaking cookies", () => {
  const end = vi.fn();
  connectTradeLiveSocket(
    { key: "gear:Ring 1", revision: "v1", league: "Standard" },
    "search-id", "secret-session-cookie", { open: vi.fn(), items: vi.fn(), end }
  );
  const socket = lastSocket();
  const err = Object.assign(new Error("boom POESESSID=secret-session-cookie"), { code: "ECONNRESET" });
  socket.emit("error", err);
  expect(end).toHaveBeenCalledWith(undefined, undefined, "ECONNRESET");
});

it("publishes pendingCount and lastError through LiveAlertsService when Live Search hits 429", async () => {
  vi.useFakeTimers();
  const target = {
    key: "gear:Ring 1", revision: "v1", league: "Standard", payload: {}, rates: null
  } as SlotWatch;
  const settings = { maxWatches: 6, chime: false };
  const workspace = {
    getLiveWatchPlan: () => ({ targets: [target], settings }),
    readLiveAlerts: () => ({ profileId: "test", unreadCount: 0, pausedKeys: [], alerts: [], settings }),
    recordLiveOffers: vi.fn(),
    saveLiveAlertSettings: vi.fn(),
    markLiveAlertsRead: vi.fn(),
    dismissLiveAlert: vi.fn(),
    markLiveAlertBought: vi.fn(),
    resumeLiveWatch: vi.fn()
  };
  const search = vi.fn<typeof fetch>(async () =>
    new Response("Rate limited", { status: 429, headers: { "Retry-After": "120" } })
  );
  const publish = vi.fn();
  const limiter = new TradeRateLimiter({ maxWaitMs: 15_000 });
  const service = createLiveAlertsService(
    workspace, new Trade2Client({ fetchFn: search, rateLimiter: limiter }), limiter,
    () => "fixture-session", publish
  );
  try {
    service.reconcile();
    expect(await service.api.getLiveAlerts()).toMatchObject({ activeCount: 0, pendingCount: 1, session: "ready" });
    await vi.advanceTimersByTimeAsync(750);
    const state = await service.api.getLiveAlerts();
    expect(state.lastError).toMatch(/429|rate limit/i);
    expect(state.lastError).toMatch(/2m/);
    expect(publish).toHaveBeenLastCalledWith({
      state: expect.objectContaining({ lastError: expect.stringMatching(/2m/) })
    });
  } finally {
    service.stop();
  }
});

it("signals cloudflareChallenge on cf-mitigated: challenge handshake and prefers tradeSession adapter", async () => {
  const end = vi.fn();
  const observe = vi.fn(() => 60_000);
  connectTradeLiveSocket(
    { key: "gear:Ring 1", revision: "v1", league: "Standard" },
    "search-id", "fixture-session", { open: vi.fn(), items: vi.fn(), end }, observe
  );
  lastSocket().emit("unexpected-response", {}, {
    statusCode: 429,
    headers: {
      "cf-mitigated": "challenge",
      "retry-after": "120",
      "x-rate-limit-ip": "1:60:60",
      "x-rate-limit-ip-state": "1:60:60"
    },
    destroy: vi.fn()
  });
  expect(observe).not.toHaveBeenCalled();
  expect(end).toHaveBeenCalledWith(429, 0, undefined, true);

  vi.useFakeTimers();
  const target = {
    key: "gear:Ring 1", revision: "v1", league: "Standard", payload: {}, rates: null
  } as SlotWatch;
  const settings = { maxWatches: 6, chime: false };
  const workspace = {
    getLiveWatchPlan: () => ({ targets: [target], settings }),
    readLiveAlerts: () => ({ profileId: "test", unreadCount: 0, pausedKeys: [], alerts: [], settings }),
    recordLiveOffers: vi.fn(),
    saveLiveAlertSettings: vi.fn(),
    markLiveAlertsRead: vi.fn(),
    dismissLiveAlert: vi.fn(),
    markLiveAlertBought: vi.fn(),
    resumeLiveWatch: vi.fn()
  };
  const closeAdapter = vi.fn();
  const tradeSession = {
    sessionToken: () => "browser:1",
    connectLiveSocket: vi.fn((_target, _searchId, events, obs) => {
      const challengeHeaders = new Headers({
        "cf-mitigated": "challenge",
        "Retry-After": "120",
        "X-Rate-Limit-Ip": "1:60:60",
        "X-Rate-Limit-Ip-State": "1:60:60"
      });
      expect(obs?.(challengeHeaders, 429)).toBe(0);
      events.end(429, 0, undefined, true);
      return closeAdapter;
    })
  };
  const search = vi.fn<typeof fetch>(async () => Response.json({ id: "search-id", result: [] }));
  const limiter = new TradeRateLimiter();
  const service = createLiveAlertsService(
    workspace, new Trade2Client({ fetchFn: search, rateLimiter: limiter }), limiter,
    () => undefined, vi.fn(), tradeSession
  );
  try {
    service.reconcile();
    await vi.advanceTimersByTimeAsync(750);
    expect(tradeSession.connectLiveSocket).toHaveBeenCalledOnce();
    expect(limiter.requiredDelayMs("live")).toBe(0);
    expect(service.status().session).toBe("challenge");
    expect(closeAdapter).toHaveBeenCalledOnce();
    service.stop();
  } finally {
    service.stop();
  }
});
