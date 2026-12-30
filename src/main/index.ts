import os from "node:os";
import path from "node:path";
import { app, BrowserWindow, ipcMain, session, shell } from "electron";
import { registerPlannerIpcHandlers } from "./ipc";
import {
  openPlannerWorkspace,
  resolveUserDataDir,
  type PlannerWorkspace
} from "./workspace";

const PRODUCTION_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'";

let workspace: PlannerWorkspace | null = null;
let mainWindow: BrowserWindow | null = null;

function getDevServerUrl(): string | undefined {
  return !app.isPackaged ? process.env.VITE_DEV_SERVER_URL : undefined;
}

function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function createMainWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: "#0d1015",
    title: "POE2Planner",
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  const devServerUrl = getDevServerUrl();
  window.webContents.on("will-navigate", (event, targetUrl) => {
    if (devServerUrl && targetUrl.startsWith(devServerUrl)) {
      return;
    }
    if (targetUrl.startsWith("file://")) {
      return;
    }
    event.preventDefault();
  });

  if (devServerUrl) {
    void window.loadURL(devServerUrl);
  } else {
    void window.loadFile(path.join(__dirname, "../renderer/index.html"));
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

  workspace = openPlannerWorkspace({ userDataDir });
  registerPlannerIpcHandlers(ipcMain, workspace);
  mainWindow = createMainWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow();
    }
  });
});
