import { EventEmitter } from "node:events";
import { expect, it, vi } from "vitest";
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
  }
}));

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
  const api = { saveLiveAlertSettings: vi.fn() } as unknown as Omit<LiveAlertsApi, "subscribeLiveAlerts">;
  const appDocument = {};
  registerLiveAlertsIpcHandlers(ipc as never, api, (event) => event === appDocument);
  const save = handlers.get(LIVE_ALERTS_CHANNELS.saveSettings)!;
  expect(() => save(null, { maxWatches: 6, chime: false })).toThrow("planner window");
  expect(() => save(appDocument, { maxWatches: 13, chime: true })).toThrow("12");
  expect(() => save(appDocument, { maxWatches: 2.5, chime: true })).toThrow("whole number");
  save(appDocument, { maxWatches: 12, chime: true });
  expect(api.saveLiveAlertSettings).toHaveBeenCalledWith({ maxWatches: 12, chime: true });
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
