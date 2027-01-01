import type { IncomingMessage } from "node:http";
import WebSocket from "ws";
import { TRADE2_ORIGIN } from "../../core/trade/client";
import type { LiveSocketEvents, WatchTarget } from "../../core/watcher/watcher";

const TRADE_LIVE_ORIGIN = "wss://www.pathofexile.com";
const BROWSER_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const HEARTBEAT_MS = 30_000;
const LIVE_HANDLE = /^[A-Za-z0-9_-][A-Za-z0-9._+/=-]{0,4095}$/;

function isLiveHandle(value: unknown): value is string {
  return typeof value === "string" && LIVE_HANDLE.test(value);
}

export function connectTradeLiveSocket(
  target: WatchTarget, searchId: string, credential: string, events: LiveSocketEvents,
  observe?: (headers: Headers, status: number) => number
): () => void {
  const pathname = `/api/trade2/live/poe2/${encodeURIComponent(target.league)}/${encodeURIComponent(searchId)}`;
  const socket = new WebSocket(TRADE_LIVE_ORIGIN + pathname, {
    origin: TRADE2_ORIGIN,
    headers: { Cookie: `POESESSID=${credential}`, "User-Agent": BROWSER_USER_AGENT },
    followRedirects: false,
    handshakeTimeout: 10_000,
    maxPayload: 128 * 1024,
    perMessageDeflate: false
  });
  const observeResponse = (response: IncomingMessage) => {
    const headers = new Headers();
    for (const [key, value] of Object.entries(response.headers)) {
      if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(",") : value);
    }
    return observe?.(headers, response.statusCode ?? 0);
  };
  socket.on("upgrade", observeResponse);
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let responsive = true;
  socket.on("open", () => {
    heartbeat = setInterval(() => {
      if (!responsive) return socket.terminate();
      responsive = false;
      socket.ping();
    }, HEARTBEAT_MS);
    events.open();
  });
  socket.on("pong", () => { responsive = true; });
  socket.on("unexpected-response", (_request, response) => {
    const delay = observeResponse(response);
    response.destroy();
    events.end(response.statusCode, delay);
  });
  socket.on("error", (err: NodeJS.ErrnoException) => {
    const code = typeof err?.code === "string" && /^[A-Z0-9_.-]{1,64}$/i.test(err.code)
      ? err.code
      : "connection error";
    events.end(undefined, undefined, code);
  });
  socket.on("close", () => {
    clearInterval(heartbeat);
    events.end();
  });
  socket.on("message", (data, binary) => {
    if (binary) return;
    let update: { new?: unknown; result?: unknown } | null;
    try {
      update = JSON.parse(data.toString()) as typeof update;
    } catch {
      return;
    }
    const result = update?.result;
    if (isLiveHandle(result)) return events.items([result], true);
    const ids = Array.isArray(result) ? result : update?.new;
    if (Array.isArray(ids)) events.items(ids.filter(isLiveHandle));
  });
  return () => socket.terminate();
}
