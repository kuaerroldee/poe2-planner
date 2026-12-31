import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { app, BrowserWindow, ipcMain, safeStorage, session, shell } from "electron";
import { Trade2Client, TradeRateLimiter } from "../core/trade";
import { isSafeHttpUrl } from "../shared/constants";
import { registerPlannerIpcHandlers, registerSetupIpcHandlers } from "./ipc";
import { createSetupService, readDeveloperOverrides } from "./setup/service";
import {
  openPlannerWorkspace,
  resolveUserDataDir,
  type PlannerWorkspace
} from "./workspace";

const PRODUCTION_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https://web.poecdn.com; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'";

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
      sandbox: true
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
  workspace = openPlannerWorkspace({
    userDataDir,
    tradeClient: new Trade2Client({ rateLimiter: tradeRateLimiter })
  });
  registerPlannerIpcHandlers(ipcMain, workspace);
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
  registerSetupIpcHandlers(ipcMain, setup, (event) => {
    const frame = event.senderFrame;
    return event.sender === mainWindow?.webContents &&
      frame !== null && frame === event.sender.mainFrame && isPlannerUrl(frame.url);
  });
  mainWindow = createMainWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow();
    }
  });
});
