import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";

const binary = process.argv[2];
if (process.platform !== "linux" || !binary) {
  throw new Error("Usage on Linux: node scripts/smoke-packaged-linux.mjs /path/to/poe2-planner");
}
const configDir = await mkdtemp(path.join(os.tmpdir(), "poe2planner-smoke-"));
const credential = "synthetic-release-smoke-cookie";

async function launch() {
  const child = spawn(path.resolve(binary), ["--inspect=127.0.0.1:0", "--password-store=gnome-libsecret", "--disable-gpu"], {
    env: { ...process.env, XDG_CONFIG_HOME: configDir },
    stdio: ["ignore", "ignore", "pipe"]
  });
  const exited = once(child, "exit");
  let socket;
  try {
    let notice = "";
    child.stderr.on("data", (chunk) => { notice = (notice + chunk).slice(-8192); });
    let endpoint;
    for (let attempt = 0; attempt < 100 && child.exitCode === null; attempt++) {
      endpoint = notice.match(/Debugger listening on (ws:\/\/127\.0\.0\.1:\d+\/[^\s]+)/)?.[1];
      if (endpoint) break;
      await wait(100);
    }
    assert.ok(endpoint, "Packaged Electron did not expose its test inspector.");
    socket = new WebSocket(endpoint);
    await Promise.race([once(socket, "open"), wait(5_000).then(() => { throw new Error("Inspector did not open."); })]);

    let id = 0;
    async function evaluate(expression, allowDisconnect = false) {
      const request = ++id;
      const result = new Promise((resolve, reject) => {
        const timer = setTimeout(() => complete(reject, new Error("Packaged Electron evaluation timed out.")), 10_000);
        function complete(callback, value) {
          clearTimeout(timer);
          socket.removeEventListener("message", receive);
          socket.removeEventListener("close", closed);
          callback(value);
        }
        function receive(event) {
          const message = JSON.parse(event.data);
          if (message.id !== request) return;
          if (message.error || message.result.exceptionDetails) {
            complete(reject, new Error(message.error?.message ?? message.result.exceptionDetails.exception?.description ??
              "Packaged Electron evaluation failed."));
          } else {
            complete(resolve, message.result.result.value);
          }
        }
        function closed() {
          if (allowDisconnect) complete(resolve);
          else complete(reject, new Error("Packaged Electron closed its inspector."));
        }
        socket.addEventListener("message", receive);
        socket.addEventListener("close", closed);
        socket.send(JSON.stringify({
          id: request, method: "Runtime.evaluate",
          params: { expression, awaitPromise: true, returnByValue: true }
        }));
      });
      return result;
    }

    const electron = "process.mainModule?.require('electron')";
    const window = `${electron}?.BrowserWindow.getAllWindows()[0]`;
    const runInDashboard = (source) => evaluate(`${window}.webContents.executeJavaScript(${JSON.stringify(source)})`);
    let ready = false;
    for (let attempt = 0; attempt < 80; attempt++) {
      ready = await evaluate(`Boolean(${window}?.webContents.getURL().startsWith("file:") && !${window}.webContents.isLoading())`);
      if (ready) break;
      await wait(125);
    }
    assert.ok(ready, "Packaged dashboard did not load.");
    assert.equal(await evaluate(`${electron}.app.isPackaged`), true);
    assert.equal(await evaluate(`${electron}.app.getPath("userData")`), path.join(configDir, "poe2planner"));
    assert.equal(await evaluate(`${electron}.safeStorage.getSelectedStorageBackend()`), "gnome_libsecret");

    return {
      evaluate, electron, window, runInDashboard,
      async close() {
        await evaluate(`setTimeout(() => ${electron}.app.quit(), 0).unref(); true`, true).catch(() => {});
        socket.close();
        const [code] = await Promise.race([exited, wait(5_000).then(() => { throw new Error("Packaged Electron did not quit."); })]);
        assert.equal(code, 0);
      },
      stop() { socket.close(); child.kill(); }
    };
  } catch (error) {
    socket?.close();
    child.kill();
    throw error;
  }
}

try {
  let app = await launch();
  try {
    const stored = await app.runInDashboard(`(async () => {
      const initial = await plannerApi.createProfile({ name: "Release smoke", league: "Standard" });
      await setupApi.saveSetup({
        profileId: initial.activeProfileId, league: "Standard", pob2Directory: "", luaJitPath: "",
        poeSession: ${JSON.stringify(credential)}
      });
      return setupApi.getSetupState();
    })()`);
    assert.equal(stored.secureStorage, true);
    assert.equal(stored.credentials.poeSession, "stored");

    await app.evaluate(`${app.window}.close(); true`);
    assert.equal(await app.evaluate(`${app.window}.isVisible()`), false);
    assert.equal(await app.evaluate(`${app.electron}.app.emit("activate"); ${app.window}.isVisible()`), true);
    await app.close();
  } finally {
    app.stop();
  }

  app = await launch();
  try {
    const state = await app.runInDashboard("plannerApi.getWorkspaceState()");
    assert.equal(state.profiles.find((profile) => profile.id === state.activeProfileId).name, "Release smoke");

    const decrypted = await app.evaluate(`(() => {
      const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
      const db = new DatabaseSync(${JSON.stringify(path.join(configDir, "poe2planner", "poe2planner.sqlite"))}, { readOnly: true });
      try {
        const saved = JSON.parse(db.prepare("SELECT value FROM app_state WHERE key = ?").get("setup_settings").value);
        const encrypted = Buffer.from(saved.credentials.poeSession, "base64");
        const expected = ${JSON.stringify(credential)};
        return !encrypted.includes(expected) && ${app.electron}.safeStorage.decryptString(encrypted) === expected;
      } finally {
        db.close();
      }
    })()`);
    assert.equal(decrypted, true, "Stored credential should be ciphertext and decrypt after relaunch.");
    await app.close();
  } finally {
    app.stop();
  }
  console.log("Packaged tray hide/reopen, SQLite persistence, AppData isolation, and OS-keyring encryption passed.");
} finally {
  await rm(configDir, { recursive: true, force: true });
}
