import { assertNativeUserDataIsolation } from "./workspace/paths";
import { createDesktopLifecycle } from "./desktop-lifecycle";
import { createDesktopTray } from "./desktop-tray";
import { registerGuidePresetFileHandlers } from "./guide-preset-files";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { IpcMainInvokeEvent } from "electron";
import { app, BrowserWindow, dialog, ipcMain, safeStorage, session, shell } from "electron";
import { Trade2Client, TradeRateLimiter } from "../core/trade";
import { isSafeHttpUrl } from "../shared/constants";
import { registerLiveAlertsIpcHandlers, registerPlannerIpcHandlers, registerPob2VerifierIpcHandlers, registerSetupIpcHandlers } from "./ipc";
import { LIVE_ALERTS_CHANNELS } from "../shared/live-alerts-api";
import { createLiveAlertsService } from "./live-alerts/service";
import { canonicalInstallation, resolveWorkspacePob2Runtime } from "./pob2/installation";
import { createFinalistVerifier } from "./pob2/verifier";
import { createSetupService, readDeveloperOverrides } from "./setup/service";
import { createTradeBrowserSession, type TradeBrowserSession } from "./trade-session/trade-session";
import {
  openPlannerWorkspace,
  resolveUserDataDir,
  type PlannerWorkspace
} from "./workspace";

const PRODUCTION_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https://web.poecdn.com; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'";

let liveAlerts: ReturnType<typeof createLiveAlertsService> | null = null;
let tradeBrowserSession: TradeBrowserSession | null = null;
let pob2Verifier: ReturnType<typeof createFinalistVerifier> | null = null;
let workspace: PlannerWorkspace | null = null;
let mainWindow: BrowserWindow | null = null;
let desktopTray: ReturnType<typeof createDesktopTray> | null = null;
let dashboardReady = false;
const desktopAssets = path.join(app.getAppPath(), "assets", "desktop");

const desktop = createDesktopLifecycle({
  dashboard: () => dashboardReady ? (mainWindow ??= createMainWindow()) : null,
  canHide: () => desktopTray !== null,
  quit: () => app.quit(),
  cleanup: () => {
    desktopTray?.destroy();
    desktopTray = null;
    pob2Verifier?.stop();
    pob2Verifier = null;
    liveAlerts?.stop();
    liveAlerts = null;
    tradeBrowserSession?.stop();
    tradeBrowserSession = null;
    workspace?.close();
    workspace = null;
  }
});

function updateTray() {
  if (liveAlerts) desktopTray?.update(liveAlerts.status());
}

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
    icon: path.join(desktopAssets, "icon.png"),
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

  window.on("close", (event) => desktop.hideDashboard(event, window));
  window.on("minimize", () => desktop.hideDashboard(undefined, window));
  window.on("session-end", desktop.beforeQuit);
  window.on("closed", () => {
    if (mainWindow === window) {
      mainWindow = null;
    }
  });

  return window;
}

const installDir = app.isPackaged
  ? path.resolve(process.resourcesPath, process.platform === "darwin" ? "../.." : "..")
  : app.getAppPath();
const userDataDir = resolveUserDataDir({
  platform: process.platform,
  env: process.env,
  homeDir: os.homedir(),
  appDir: installDir
});
assertNativeUserDataIsolation(userDataDir, installDir);
app.setPath("userData", userDataDir);

app.on("before-quit", desktop.beforeQuit);
app.on("window-all-closed", () => {
  if (!desktopTray && process.platform !== "darwin") desktop.requestQuit();
});
app.on("activate", desktop.openDashboard);

if (app.requestSingleInstanceLock()) {
  app.on("second-instance", desktop.openDashboard);
  void app.whenReady().then(start).catch((error: unknown) => {
    console.error("Could not start POE2Planner.", error);
    desktop.requestQuit();
  });
} else {
  desktop.requestQuit();
}

async function start() {
  if (process.platform === "win32") app.setAppUserModelId("com.erroldee.poe2planner");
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

  const tradeRateLimiter = new TradeRateLimiter({ maxWaitMs: 15_000 });
  const browserSession = createTradeBrowserSession({
    onSessionChanged: () => liveAlerts?.reconcile(),
    getParentWindow: () => mainWindow
  });
  tradeBrowserSession = browserSession;
  await browserSession.refreshCookieStatus();
  if (desktop.isQuitting()) return;
  const tradeClient = new Trade2Client({
    rateLimiter: tradeRateLimiter,
    sessionFetchFn: browserSession.fetch,
    hasBrowserSession: () => browserSession.isReady()
  });
  workspace = openPlannerWorkspace({ userDataDir, tradeClient });
  await workspace.adoptSavedPob2Installation();
  if (desktop.isQuitting()) return;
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
    tradeRateLimiter,
    fetch,
    browserSession
  );
  const isPlannerDocument = (event: IpcMainInvokeEvent) => {
    const frame = event.senderFrame;
    return event.sender === mainWindow?.webContents &&
      frame !== null && frame === event.sender.mainFrame && isPlannerUrl(frame.url);
  };
  liveAlerts = createLiveAlertsService(workspace, tradeClient, tradeRateLimiter, setup.readCredential, (update) => {
    updateTray();
    const contents = mainWindow?.webContents;
    if (contents && !contents.isDestroyed() && isPlannerUrl(contents.getURL())) {
      contents.send(LIVE_ALERTS_CHANNELS.update, update);
    }
  }, browserSession);
  const reconcileWatches = () => liveAlerts?.reconcile();
  registerPlannerIpcHandlers(ipcMain, workspace, reconcileWatches);
  registerGuidePresetFileHandlers(ipcMain, dialog, () => mainWindow, isPlannerDocument);
  registerSetupIpcHandlers(ipcMain, setup, isPlannerDocument, reconcileWatches);
  registerLiveAlertsIpcHandlers(ipcMain, liveAlerts.api, isPlannerDocument);

  const plannerWorkspace = workspace;
  const finalVerifier = createFinalistVerifier({
    readInput: plannerWorkspace.readFinalistSource,
    isCurrent: plannerWorkspace.isCurrentVerification,
    verificationRevision: plannerWorkspace.verificationRevision,
    resolveRuntime: () => resolveWorkspacePob2Runtime(plannerWorkspace)
  });
  pob2Verifier = finalVerifier;
  registerPob2VerifierIpcHandlers(ipcMain, {
    verifyFinalists: finalVerifier.verify,
    async chooseInstallation() {
      const window = mainWindow;
      if (!window) return null;
      const current = plannerWorkspace.readSetup().settings;
      const folder = await dialog.showOpenDialog(window, {
        title: "Choose a trusted PoB2 source folder",
        defaultPath: current?.pob2Directory,
        properties: ["openDirectory"]
      });
      const pob2Directory = folder.filePaths[0];
      if (folder.canceled || !pob2Directory || window.isDestroyed()) return null;
      const executable = await dialog.showOpenDialog(window, {
        title: "Choose a trusted LuaJIT executable",
        defaultPath: current?.luaJitPath,
        properties: ["openFile"]
      });
      const luaJitPath = executable.filePaths[0];
      if (executable.canceled || !luaJitPath || window.isDestroyed()) return null;
      const paths = await canonicalInstallation({ pob2Directory, luaJitPath }).catch(() => null);
      if (!paths) throw new Error("Choose a PoB2 source folder with HeadlessWrapper.lua and an executable LuaJIT file.");
      if (!workspace) return null;
      plannerWorkspace.choosePob2Installation(paths);
      return paths;
    }
  }, isPlannerDocument);
  try {
    desktopTray = createDesktopTray(desktopAssets, {
      open: desktop.openDashboard,
      setPaused: (paused) => liveAlerts?.setPaused(paused),
      quit: desktop.requestQuit
    });
    updateTray();
  } catch {
    desktopTray?.destroy();
    desktopTray = null;
  }
  dashboardReady = true;
  desktop.openDashboard();
  reconcileWatches();
}
