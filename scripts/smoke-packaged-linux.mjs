import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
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
const env = { ...process.env, XDG_CONFIG_HOME: configDir };

function dashboardMapped() {
  try {
    const windows = execFileSync("xprop", ["-root", "_NET_CLIENT_LIST"], { encoding: "utf8" });
    return (windows.match(/0x[0-9a-f]+/gi) ?? []).some((id) => {
      const title = execFileSync("xprop", ["-id", id, "_NET_WM_NAME"], { encoding: "utf8" });
      return title.includes("POE2Planner");
    });
  } catch {
    return false;
  }
}

async function launch() {
  const child = spawn(path.resolve(binary), ["--inspect=127.0.0.1:0", "--password-store=gnome-libsecret", "--disable-gpu"], {
    env,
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
      if (endpoint && dashboardMapped()) break;
      await wait(100);
    }
    assert.ok(endpoint && dashboardMapped(), "Packaged Electron did not show its dashboard and test inspector.");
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
          params: { expression, returnByValue: true }
        }));
      });
      return result;
    }

    const electron = "process.mainModule?.require('electron')";
    const window = `${electron}?.BrowserWindow.getAllWindows()[0]`;
    async function runInDashboard(source) {
      await evaluate(`(() => {
        globalThis.__poe2SmokeResult = null;
        ${window}.webContents.executeJavaScript(${JSON.stringify(source)}).then(
          (value) => { globalThis.__poe2SmokeResult = { value }; },
          (error) => { globalThis.__poe2SmokeResult = { error: error.message }; }
        );
        return true;
      })()`);
      for (let attempt = 0; attempt < 80; attempt++) {
        const result = await evaluate("globalThis.__poe2SmokeResult");
        if (result?.error) throw new Error(result.error);
        if (result) return result.value;
        await wait(125);
      }
      throw new Error("Packaged dashboard request timed out.");
    }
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
        await evaluate(`Boolean(setTimeout(() => ${electron}.app.quit(), 0).unref())`, true).catch(() => {});
        socket.close();
        const [code] = await Promise.race([exited, wait(5_000).then(() => { throw new Error("Packaged Electron did not quit."); })]);
        assert.equal(code, 0, `Packaged Electron exited with status ${code}.`);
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

    await app.evaluate(`(${app.window}.close(), true)`);
    assert.equal(await app.evaluate(`${app.window}.isVisible()`), false);
    const secondInstance = spawn(path.resolve(binary), ["--disable-gpu"], { env, stdio: "ignore" });
    try {
      const [code] = await Promise.race([
        once(secondInstance, "exit"), wait(15_000).then(() => { throw new Error("Second launch did not exit."); })
      ]);
      assert.equal(code, 0);
      let restored = false;
      for (let attempt = 0; attempt < 40; attempt++) {
        restored = await app.evaluate(`${app.window}.isVisible()`);
        if (restored) break;
        await wait(125);
      }
      assert.ok(restored, "Second launch did not reopen the existing dashboard.");
    } finally {
      secondInstance.kill();
    }
    await app.evaluate(`(${app.window}.minimize(), true)`);
    let hidden = false;
    for (let attempt = 0; attempt < 40; attempt++) {
      hidden = await app.evaluate(`!${app.window}.isVisible()`);
      if (hidden) break;
      await wait(125);
    }
    assert.ok(hidden, "Minimize did not hide the dashboard.");
    assert.equal(await app.evaluate(`(${app.electron}.app.emit("activate"), ${app.window}.isVisible())`), true);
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
