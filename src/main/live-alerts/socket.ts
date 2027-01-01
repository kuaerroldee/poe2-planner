import type { IncomingMessage } from "node:http";
import WebSocket from "ws";
import { DEFAULT_TRADE_USER_AGENT, TRADE2_ORIGIN } from "../../core/trade/client";
import { isCloudflareChallenge } from "../../core/trade/rate-limiter";
import type { LiveSocketEvents, WatchTarget } from "../../core/watcher/watcher";

const TRADE_LIVE_ORIGIN = "wss://www.pathofexile.com";
const HEARTBEAT_MS = 30_000;
const LIVE_HANDLE = /^[A-Za-z0-9_-][A-Za-z0-9._+/=-]{0,4095}$/;

function isLiveHandle(value: unknown): value is string {
  return typeof value === "string" && LIVE_HANDLE.test(value);
}

export function parseLiveSocketMessage(raw: string): { ids: string[]; fetchAlone: boolean } | null {
  let update: { new?: unknown; result?: unknown } | null;
  try {
    update = JSON.parse(raw) as typeof update;
  } catch {
    return null;
  }
  const result = update?.result;
  if (isLiveHandle(result)) return { ids: [result], fetchAlone: true };
  const ids = Array.isArray(result) ? result : update?.new;
  if (Array.isArray(ids)) {
    return { ids: ids.filter(isLiveHandle), fetchAlone: false };
  }
  return null;
}

export function connectTradeLiveSocket(
  target: WatchTarget, searchId: string, credential: string, events: LiveSocketEvents,
  observe?: (headers: Headers, status: number) => number
): () => void {
  const pathname = `/api/trade2/live/poe2/${encodeURIComponent(target.league)}/${encodeURIComponent(searchId)}`;
  const socket = new WebSocket(TRADE_LIVE_ORIGIN + pathname, {
    origin: TRADE2_ORIGIN,
    headers: { Cookie: `POESESSID=${credential}`, "User-Agent": DEFAULT_TRADE_USER_AGENT },
    followRedirects: false,
    handshakeTimeout: 10_000,
    maxPayload: 128 * 1024,
    perMessageDeflate: false
  });
  const toHeaders = (response: IncomingMessage) => {
    const headers = new Headers();
    for (const [key, value] of Object.entries(response.headers)) {
      if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(",") : value);
    }
    return headers;
  };
  const observeResponse = (response: IncomingMessage) => {
    const headers = toHeaders(response);
    const challenge = isCloudflareChallenge(headers);
    return { challenge, delay: challenge ? 0 : observe?.(headers, response.statusCode ?? 0) };
  };
  socket.on("upgrade", (response) => {
    observeResponse(response);
  });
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
    const { challenge, delay } = observeResponse(response);
    response.destroy();
    if (challenge) {
      events.end(response.statusCode, 0, undefined, true);
    } else {
      events.end(response.statusCode, delay);
    }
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
    const parsed = parseLiveSocketMessage(data.toString());
    if (!parsed) return;
    if (parsed.fetchAlone) events.items(parsed.ids, true);
    else events.items(parsed.ids);
  });
  return () => socket.terminate();
}
