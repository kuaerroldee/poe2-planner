import path from "node:path";
import crypto from "node:crypto";
import { BrowserWindow, ipcMain, session } from "electron";
import { TRADE2_ORIGIN } from "../../core/trade/client";
import { isCloudflareChallenge } from "../../core/trade/rate-limiter";
import type { LiveSocketEvents, WatchTarget } from "../../core/watcher/watcher";
import { validPoeSession } from "../../shared/setup-api";
import { parseLiveSocketMessage } from "../live-alerts/socket";

export const TRADE2_PARTITION = "persist:trade2";
const TRADE_LIVE_ORIGIN = "wss://www.pathofexile.com";
const BRIDGE_PAGE_URL = `${TRADE2_ORIGIN}/robots.txt`;

interface CapturedResponse {
  statusCode: number;
  headers: Headers;
}

interface BridgeLoadResult {
  ready: boolean;
  statusCode?: number;
  cloudflareChallenge?: boolean;
}

interface ActiveBridgeSocket {
  url: string;
  opened: boolean;
  ended: boolean;
  events: LiveSocketEvents;
  observe?: (headers: Headers, status: number) => number;
}

export interface TradeBrowserSession {
  refreshCookieStatus(): Promise<boolean>;
  isReady(): boolean;
  sessionToken(): string | undefined;
  fetch: typeof fetch;
  openVerificationWindow(): Promise<{ signedIn: boolean }>;
  clearSession(): Promise<void>;
  connectLiveSocket(
    target: WatchTarget,
    searchId: string,
    events: LiveSocketEvents,
    observe?: (headers: Headers, status: number) => number
  ): () => void;
  stop(): void;
}

function recordToHeaders(raw: Record<string, string[]> | undefined): Headers {
  const headers = new Headers();
  if (!raw) return headers;
  for (const [key, values] of Object.entries(raw)) {
    headers.set(key, values.join(","));
  }
  return headers;
}

function isHttpsUrl(url: string): boolean {
  const parsed = URL.parse(url);
  return parsed !== null && parsed.protocol === "https:";
}

export function createTradeBrowserSession({
  onSessionChanged,
  getParentWindow
}: {
  onSessionChanged: () => void;
  getParentWindow: () => BrowserWindow | null;
}): TradeBrowserSession {
  const tradeSession = session.fromPartition(TRADE2_PARTITION);
  let hasCookie = false;
  let revision = 0;
  let sessionGeneration = 0;
  let stopped = false;

  let verifyWindow: BrowserWindow | null = null;
  let verifyPromise: Promise<{ signedIn: boolean }> | null = null;

  let bridgeWindow: BrowserWindow | null = null;
  let bridgeLoadPromise: Promise<BridgeLoadResult> | null = null;
  const activeSockets = new Map<string, ActiveBridgeSocket>();
  const capturedResponses = new Map<string, CapturedResponse>();

  tradeSession.webRequest.onHeadersReceived(
    {
      urls: [
        "wss://www.pathofexile.com/api/trade2/live/*",
        "https://www.pathofexile.com/api/trade2/live/*",
        BRIDGE_PAGE_URL
      ]
    },
    (details, callback) => {
      capturedResponses.set(details.url, {
        statusCode: details.statusCode,
        headers: recordToHeaders(details.responseHeaders)
      });
      callback({});
    }
  );

  function capturedResponseKeys(url: string): [string, string] | [string] {
    return url.startsWith("wss://")
      ? [url, `https://${url.slice("wss://".length)}`]
      : [url];
  }

  function lookupCapturedResponse(url: string): CapturedResponse | undefined {
    for (const key of capturedResponseKeys(url)) {
      const hit = capturedResponses.get(key);
      if (hit) return hit;
    }
    return undefined;
  }

  function clearCapturedResponse(url: string) {
    for (const key of capturedResponseKeys(url)) {
      capturedResponses.delete(key);
    }
  }

  function guardVerificationWindow(target: BrowserWindow) {
    target.webContents.on("will-navigate", (event, targetUrl) => {
      if (!isHttpsUrl(targetUrl)) event.preventDefault();
    });
    target.webContents.on("will-redirect", (event, targetUrl) => {
      if (!isHttpsUrl(targetUrl)) event.preventDefault();
    });
    target.webContents.setWindowOpenHandler(({ url }) => {
      if (!isHttpsUrl(url)) return { action: "deny" };
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          webPreferences: {
            partition: TRADE2_PARTITION,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
          }
        }
      };
    });
    target.webContents.on("did-create-window", (popup) => {
      guardVerificationWindow(popup);
    });
  }

  function destroyBridgeWindow() {
    bridgeLoadPromise = null;
    const existing = bridgeWindow;
    bridgeWindow = null;
    for (const [id, entry] of activeSockets) {
      activeSockets.delete(id);
      if (!entry.ended) {
        entry.ended = true;
        entry.events.end(undefined, undefined, "bridge reset");
      }
    }
    if (existing && !existing.isDestroyed()) {
      existing.destroy();
    }
  }

  const onBridgeEvent = (event: Electron.IpcMainEvent, payload: unknown) => {
    if (!bridgeWindow || bridgeWindow.isDestroyed() || event.sender !== bridgeWindow.webContents) {
      return;
    }
    if (!payload || typeof payload !== "object") return;
    const message = payload as { id?: unknown; type?: unknown; data?: unknown; code?: unknown };
    if (typeof message.id !== "string" || typeof message.type !== "string") return;
    const entry = activeSockets.get(message.id);
    if (!entry || entry.ended) return;

    if (message.type === "open") {
      entry.opened = true;
      const captured = lookupCapturedResponse(entry.url);
      clearCapturedResponse(entry.url);
      if (captured && !isCloudflareChallenge(captured.headers)) {
        entry.observe?.(captured.headers, captured.statusCode);
      }
      entry.events.open();
      return;
    }

    if (message.type === "message" && typeof message.data === "string") {
      const parsed = parseLiveSocketMessage(message.data);
      if (!parsed) return;
      if (parsed.fetchAlone) entry.events.items(parsed.ids, true);
      else entry.events.items(parsed.ids);
      return;
    }

    if (message.type === "close") {
      activeSockets.delete(message.id);
      entry.ended = true;
      const captured = lookupCapturedResponse(entry.url);
      clearCapturedResponse(entry.url);
      if (!entry.opened && captured) {
        if (isCloudflareChallenge(captured.headers)) {
          entry.events.end(captured.statusCode, 0, undefined, true);
          return;
        }
        const delay = entry.observe?.(captured.headers, captured.statusCode);
        entry.events.end(captured.statusCode, delay);
        return;
      }
      entry.events.end(undefined, undefined, typeof message.code === "number" ? `close ${message.code}` : undefined);
    }
  };

  ipcMain.on("trade-live:event", onBridgeEvent);

  function ensureBridgeReady(): Promise<BridgeLoadResult> {
    if (stopped) return Promise.resolve({ ready: false });
    if (bridgeLoadPromise && bridgeWindow && !bridgeWindow.isDestroyed()) {
      return bridgeLoadPromise;
    }

    const win = new BrowserWindow({
      show: false,
      width: 1,
      height: 1,
      webPreferences: {
        partition: TRADE2_PARTITION,
        preload: path.join(__dirname, "../preload/trade-live-bridge.cjs"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });
    bridgeWindow = win;
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.on("closed", () => {
      if (bridgeWindow === win) {
        destroyBridgeWindow();
      }
    });

    const resetFailedBridge = (failure: Omit<BridgeLoadResult, "ready"> = {}): BridgeLoadResult => {
      if (bridgeWindow === win) {
        bridgeWindow = null;
        bridgeLoadPromise = null;
      }
      if (!win.isDestroyed()) {
        win.destroy();
      }
      return { ready: false, ...failure };
    };

    const readBridgeFailure = (): Omit<BridgeLoadResult, "ready"> => {
      if (bridgeWindow !== win) return {};
      const captured = capturedResponses.get(BRIDGE_PAGE_URL);
      if (!captured) return {};
      return {
        statusCode: captured.statusCode,
        ...(isCloudflareChallenge(captured.headers) ? { cloudflareChallenge: true } : {})
      };
    };

    capturedResponses.delete(BRIDGE_PAGE_URL);
    bridgeLoadPromise = win
      .loadURL(BRIDGE_PAGE_URL)
      .then((): BridgeLoadResult => {
        if (stopped || bridgeWindow !== win || win.isDestroyed()) {
          return resetFailedBridge();
        }
        const failure = readBridgeFailure();
        if (failure.cloudflareChallenge) {
          return resetFailedBridge(failure);
        }
        return { ready: true };
      })
      .catch(() => resetFailedBridge(readBridgeFailure()));
    return bridgeLoadPromise;
  }

  async function refreshCookieStatus(): Promise<boolean> {
    const generation = sessionGeneration;
    let next = false;
    try {
      const cookies = await tradeSession.cookies.get({ url: TRADE2_ORIGIN, name: "POESESSID" });
      next = cookies.some((cookie) => Boolean(cookie.value) && validPoeSession(cookie.value));
    } catch {
      next = false;
    }
    if (generation !== sessionGeneration) return false;
    hasCookie = next;
    return hasCookie;
  }

  const sessionFetch: typeof fetch = (input, init) => {
    return tradeSession.fetch(input as Parameters<typeof tradeSession.fetch>[0], {
      ...init,
      credentials: "include"
    }) as unknown as Promise<Response>;
  };

  return {
    refreshCookieStatus,
    isReady: () => hasCookie,
    sessionToken: () => (hasCookie ? `browser:${revision}` : undefined),
    fetch: sessionFetch,

    openVerificationWindow() {
      if (verifyWindow && !verifyWindow.isDestroyed() && verifyPromise) {
        verifyWindow.focus();
        return verifyPromise;
      }

      const parent = getParentWindow();
      const win = new BrowserWindow({
        width: 1080,
        height: 760,
        title: "Sign in & Verify — Path of Exile 2 Trade",
        ...(parent && !parent.isDestroyed() ? { parent } : {}),
        webPreferences: {
          partition: TRADE2_PARTITION,
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true
        }
      });
      verifyWindow = win;

      guardVerificationWindow(win);

      verifyPromise = new Promise<{ signedIn: boolean }>((resolve) => {
        const generation = sessionGeneration;
        win.once("closed", () => {
          if (verifyWindow === win) {
            verifyWindow = null;
            verifyPromise = null;
          }
          if (generation !== sessionGeneration || stopped) {
            resolve({ signedIn: false });
            return;
          }
          void refreshCookieStatus().then((signedIn) => {
            if (generation !== sessionGeneration || stopped) {
              resolve({ signedIn: false });
              return;
            }
            revision += 1;
            destroyBridgeWindow();
            onSessionChanged();
            resolve({ signedIn });
          });
        });
      });

      void win.loadURL(`${TRADE2_ORIGIN}/trade2`).catch(() => {
        // User may close the window or navigate while offline.
      });

      return verifyPromise;
    },

    async clearSession() {
      sessionGeneration += 1;
      hasCookie = false;
      destroyBridgeWindow();
      if (verifyWindow && !verifyWindow.isDestroyed()) {
        verifyWindow.destroy();
        verifyWindow = null;
        verifyPromise = null;
      }
      await tradeSession.clearStorageData({
        storages: ["cookies", "localstorage", "cachestorage"]
      });
      hasCookie = false;
      revision += 1;
      if (!stopped) onSessionChanged();
    },

    connectLiveSocket(target, searchId, events, observe) {
      const id = crypto.randomUUID();
      const pathname = `/api/trade2/live/poe2/${encodeURIComponent(target.league)}/${encodeURIComponent(searchId)}`;
      const url = TRADE_LIVE_ORIGIN + pathname;
      const entry: ActiveBridgeSocket = { url, opened: false, ended: false, events, observe };
      activeSockets.set(id, entry);
      clearCapturedResponse(url);

      let cancelled = false;
      void ensureBridgeReady().then((result) => {
        if (cancelled || entry.ended || stopped) return;
        if (!result.ready || !bridgeWindow || bridgeWindow.isDestroyed()) {
          activeSockets.delete(id);
          entry.ended = true;
          if (result.cloudflareChallenge) {
            entry.events.end(result.statusCode, 0, undefined, true);
          } else {
            entry.events.end(result.statusCode, undefined, "bridge unavailable");
          }
          return;
        }
        bridgeWindow.webContents.send("trade-live:open", { id, url });
      });

      return () => {
        cancelled = true;
        if (activeSockets.has(id)) {
          activeSockets.delete(id);
          if (bridgeWindow && !bridgeWindow.isDestroyed()) {
            bridgeWindow.webContents.send("trade-live:close", { id });
          }
        }
      };
    },

    stop() {
      stopped = true;
      ipcMain.removeListener("trade-live:event", onBridgeEvent);
      destroyBridgeWindow();
      if (verifyWindow && !verifyWindow.isDestroyed()) {
        verifyWindow.destroy();
        verifyWindow = null;
      }
    }
  };
}
