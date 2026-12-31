import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { IpcMainInvokeEvent } from "electron";
import { app, BrowserWindow, ipcMain, safeStorage, session, shell } from "electron";
import { Trade2Client, TradeRateLimiter } from "../core/trade";
import { isSafeHttpUrl } from "../shared/constants";
import { registerLiveAlertsIpcHandlers, registerPlannerIpcHandlers, registerSetupIpcHandlers } from "./ipc";
import { LIVE_ALERTS_CHANNELS } from "../shared/live-alerts-api";
import { createLiveAlertsService } from "./live-alerts/service";
import { createSetupService, readDeveloperOverrides } from "./setup/service";
import {
  openPlannerWorkspace,
  resolveUserDataDir,
  type PlannerWorkspace
} from "./workspace";

const PRODUCTION_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https://web.poecdn.com; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'";

let liveAlerts: ReturnType<typeof createLiveAlertsService> | null = null;
let workspace: PlannerWorkspace | null = null;
let mainWindow: BrowserWindow | null = null;

function getDevServerUrl(): string | undefined {
  return !app.isPackaged ? process.env.VITE_DEV_SERVER_URL : undefined;
}

const rendererFile = path.join(__dirname, "../renderer/index.html");

function isPlannerUrl(candidate: string): boolean {
  const expected = new URL(getDevServerUrl() ?? pathToFileURL(rendererFile));
  const actual = URL.parse(candidate);
  return actual !== null && actual.protocol === expected.protocol && actual.host === expected.host &&
    actual.pathname === expected.pathname;
}

function createMainWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: "#101216",
    title: "POE2Planner",
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      autoplayPolicy: "no-user-gesture-required"
    }
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeHttpUrl(url)) {
      void shell.openExternal(url).catch(() => {
        // Ignore OS URL-handler launch failures without crashing main.
      });
    }
    return { action: "deny" };
  });

  const devServerUrl = getDevServerUrl();
  window.webContents.on("will-navigate", (event, targetUrl) => {
    if (!isPlannerUrl(targetUrl)) event.preventDefault();
  });

  if (devServerUrl) {
    void window.loadURL(devServerUrl);
  } else {
    void window.loadFile(rendererFile);
  }

  window.on("closed", () => {
    if (mainWindow === window) {
      mainWindow = null;
    }
  });

  return window;
}

const userDataDir = resolveUserDataDir({
  platform: process.platform,
  env: process.env,
  homeDir: os.homedir(),
  appDir: app.getAppPath()
});
app.setPath("userData", userDataDir);

app.on("before-quit", () => {
  liveAlerts?.stop();
  liveAlerts = null;
  workspace?.close();
  workspace = null;
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

void app.whenReady().then(() => {
  if (!getDevServerUrl()) {
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          "Content-Security-Policy": [PRODUCTION_CSP]
        }
      });
    });
  }

  const tradeRateLimiter = new TradeRateLimiter();
  const tradeClient = new Trade2Client({ rateLimiter: tradeRateLimiter });
  workspace = openPlannerWorkspace({ userDataDir, tradeClient });
  const setup = createSetupService(
    workspace,
    {
      isEncryptionAvailable: () => safeStorage.isEncryptionAvailable() &&
        (process.platform !== "linux" ||
          !["basic_text", "unknown"].includes(safeStorage.getSelectedStorageBackend())),
      encryptString: (value) => safeStorage.encryptString(value),
      decryptString: (value) => safeStorage.decryptString(value)
    },
    readDeveloperOverrides(path.join(app.getAppPath(), ".env.local"), app.isPackaged),
    tradeRateLimiter
  );
  const isPlannerDocument = (event: IpcMainInvokeEvent) => {
    const frame = event.senderFrame;
    return event.sender === mainWindow?.webContents &&
      frame !== null && frame === event.sender.mainFrame && isPlannerUrl(frame.url);
  };
  liveAlerts = createLiveAlertsService(workspace, tradeClient, tradeRateLimiter, setup.readCredential, (update) => {
    const contents = mainWindow?.webContents;
    if (contents && !contents.isDestroyed() && isPlannerUrl(contents.getURL())) {
      contents.send(LIVE_ALERTS_CHANNELS.update, update);
    }
  });
  const reconcileWatches = () => liveAlerts?.reconcile();
  registerPlannerIpcHandlers(ipcMain, workspace, reconcileWatches);
  registerSetupIpcHandlers(ipcMain, setup, isPlannerDocument, reconcileWatches);
  registerLiveAlertsIpcHandlers(ipcMain, liveAlerts.api, isPlannerDocument);
  mainWindow = createMainWindow();
  reconcileWatches();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow();
    }
  });
});
