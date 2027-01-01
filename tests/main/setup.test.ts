import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Trade2Client, TradeRateLimiter } from "../../src/core/trade";
import { openPlannerWorkspace } from "../../src/main/workspace";
import { createSetupService, readDeveloperOverrides } from "../../src/main/setup/service";
import { describe, expect, it, vi } from "vitest";
import { createCredentialStore } from "../../src/main/setup/credentials";
import { createConnectionChecks } from "../../src/main/setup/connections";

const encryption = {
  isEncryptionAvailable: () => true,
  encryptString: vi.fn(() => Buffer.from([21, 8, 74])),
  decryptString: vi.fn(() => "fixture-session")
};

describe("Setup Wizard credentials", () => {
  it("stores ciphertext and recovers the session through the OS encryption adapter", () => {
    const store = createCredentialStore(encryption, {});
    const encrypted = store.update({}, { poeSession: "fixture-session" });
    expect(encrypted).toEqual({ poeSession: "FQhK" });
    expect(encryption.encryptString).toHaveBeenCalledWith("fixture-session");
    expect(store.get(encrypted, "poeSession")).toBe("fixture-session");
    expect(encryption.decryptString).toHaveBeenCalledWith(Buffer.from([21, 8, 74]));
    expect(store.update(encrypted, { poeSession: null })).toEqual({});
  });
});

describe("Setup Wizard connection checks", () => {
  it("checks a session against authenticated Trade2 settings without following redirects", async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockRejectedValueOnce(new Error("fixture-session"));
    const checks = createConnectionChecks(request, new TradeRateLimiter());

    await expect(checks.testTradeConnection("fixture-session")).resolves.toMatchObject({ status: "ok" });
    expect(request).toHaveBeenLastCalledWith(
      "https://www.pathofexile.com/api/trade2/settings",
      expect.objectContaining({ redirect: "error", headers: expect.objectContaining({ Cookie: "POESESSID=fixture-session" }) })
    );
    for (const status of [401, 403]) {
      await expect(checks.testTradeConnection("fixture-session")).resolves.toMatchObject({
        status: "rejected", message: expect.stringContaining(String(status))
      });
    }
    const failure = await checks.testTradeConnection("fixture-session");
    expect(failure.status).toBe("network");
    expect(failure.message).not.toContain("fixture-session");
    await expect(checks.testTradeConnection("abc; another=value")).resolves.toMatchObject({ status: "invalid" });
    expect(request).toHaveBeenCalledTimes(4);
  });

  it("shares Trade2 penalties with the client and reports exhausted 429s as rate limiting", async () => {
    let now = 0;
    const sleep = vi.fn(async (ms: number) => { now += ms; });
    const limiter = new TradeRateLimiter({ clock: () => now, sleep, maxRetries: 0 });
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ result: [] }, {
        headers: { "X-Rate-Limit-Ip": "5:10:60", "X-Rate-Limit-Ip-State": "1:10:60" }
      }))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(new Response(null, { status: 429 }));
    await new Trade2Client({ fetchFn: request, rateLimiter: limiter }).syncLeagues();
    const checks = createConnectionChecks(request, limiter);

    await expect(checks.testTradeConnection("fixture-session")).resolves.toMatchObject({ status: "ok" });
    expect(sleep.mock.calls).toEqual([[60_000]]);
    await expect(checks.testTradeConnection("fixture-session")).resolves.toMatchObject({
      status: "unavailable", message: expect.stringContaining("429")
    });
  });

  it("only sends a test embed to Discord and requires a confirmed message", async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ id: "1042" }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const checks = createConnectionChecks(request, new TradeRateLimiter());
    const webhook = "https://discord.com/api/webhooks/1234/fixture-webhook";
    await expect(checks.sendDiscordTest(webhook.replace("discord.com", "discord.com.example"))).resolves.toMatchObject({ status: "invalid" });
    await expect(checks.sendDiscordTest(webhook.replace("/api/", "/api/v10/"))).resolves.toMatchObject({ status: "invalid" });
    expect(request).not.toHaveBeenCalled();
    await expect(checks.sendDiscordTest(webhook)).resolves.toMatchObject({ status: "ok" });
    expect(request).toHaveBeenLastCalledWith(
      webhook + "?wait=true", expect.objectContaining({ method: "POST", redirect: "error" })
    );
    const payload = JSON.parse(String(request.mock.calls[0]?.[1]?.body));
    expect(payload.embeds).toEqual([expect.objectContaining({ title: "PoE 2 Planner test" })]);
    await expect(checks.sendDiscordTest(webhook)).resolves.toMatchObject({ status: "unavailable" });
  });
});

describe("Setup Wizard persistence", () => {
  it("persists encrypted settings, selects the profile's league and honors unpackaged overrides", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "planner-setup-"));
    try {
      const envFile = path.join(dir, ".env.local");
      writeFileSync(envFile, "POESESSID=fixture-override\n");
      const request = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({}));
      const first = openPlannerWorkspace({ userDataDir: dir });
      try {
        const setup = createSetupService(first, encryption, {}, new TradeRateLimiter(), request);
        expect((await setup.getSetupState()).complete).toBe(false);
        const { activeProfileId } = await first.getWorkspaceState();
        await setup.saveSetup({
          profileId: activeProfileId, league: "Standard",
          pob2Directory: "", luaJitPath: "", poeSession: "fixture-session"
        });
      } finally {
        first.close();
      }

      const reopened = openPlannerWorkspace({ userDataDir: dir });
      try {
        const local = createSetupService(reopened, encryption, readDeveloperOverrides(envFile, true), new TradeRateLimiter(), request);
        expect(await local.getSetupState()).toMatchObject({
          complete: true, credentials: { poeSession: "stored" }
        });
        expect((await reopened.getWorkspaceState()).profiles[0]?.league).toBe("Standard");
        await local.testTradeConnection();
        expect(request.mock.lastCall?.[1]?.headers).toMatchObject({ Cookie: "POESESSID=fixture-session" });

        const browserFetch = vi.fn<typeof fetch>();
        const withBrowser = createSetupService(
          reopened, encryption, readDeveloperOverrides(envFile, true), new TradeRateLimiter(), request,
          {
            isReady: () => true,
            fetch: browserFetch,
            openVerificationWindow: vi.fn(async () => ({ signedIn: true })),
            clearSession: vi.fn(async () => undefined)
          }
        );
        await expect(withBrowser.testTradeConnection()).resolves.toMatchObject({
          status: "ok", message: "Trade2 accepted your session."
        });
        expect(browserFetch).not.toHaveBeenCalled();
        expect(request.mock.lastCall?.[1]?.headers).toMatchObject({ Cookie: "POESESSID=fixture-session" });

        const dev = createSetupService(reopened, encryption, readDeveloperOverrides(envFile, false), new TradeRateLimiter(), request);
        expect(await dev.getSetupState()).toMatchObject({ credentials: { poeSession: "developer" } });
        await dev.testTradeConnection();
        expect(request.mock.lastCall?.[1]?.headers).toMatchObject({ Cookie: "POESESSID=fixture-override" });
        expect(readFileSync(path.join(dir, "poe2planner.sqlite")).includes("fixture-session")).toBe(false);
      } finally {
        reopened.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

it("refuses to persist a draft without OS encryption while allowing credential-free setup", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "planner-setup-"));
  const workspace = openPlannerWorkspace({ userDataDir: dir });
  try {
    const encryptString = vi.fn();
    const setup = createSetupService(workspace, { ...encryption, isEncryptionAvailable: () => false, encryptString }, {}, new TradeRateLimiter());
    const { activeProfileId } = await workspace.getWorkspaceState();
    const input = { profileId: activeProfileId, league: "Standard", pob2Directory: "", luaJitPath: "" };
    await expect(setup.saveSetup({ ...input, poeSession: "fixture-session" })).rejects.toThrow("OS credential storage is unavailable");
    expect(encryptString).not.toHaveBeenCalled();
    expect(await setup.getSetupState()).toMatchObject({ complete: false, secureStorage: false });
    expect((await workspace.getWorkspaceState()).profiles[0]?.league).not.toBe("Standard");
    await setup.saveSetup(input);
    expect(await setup.getSetupState()).toMatchObject({ complete: true, credentials: { poeSession: "missing" } });
  } finally {
    workspace.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it("checks the PoB2 wrapper and the LuaJIT executable paths without launching a process", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "planner-setup-"));
  const workspace = openPlannerWorkspace({ userDataDir: dir });
  try {
    const setup = createSetupService(workspace, encryption, {}, new TradeRateLimiter());
    const luaJitPath = path.join(dir, process.platform === "win32" ? "luajit.exe" : "luajit");
    const paths = { pob2Directory: dir, luaJitPath };
    await expect(setup.verifyPob2Installation(paths)).resolves.toMatchObject({
      status: "invalid", message: expect.stringContaining("HeadlessWrapper.lua")
    });
    writeFileSync(path.join(dir, "HeadlessWrapper.lua"), "");
    await expect(setup.verifyPob2Installation(paths)).resolves.toMatchObject({
      status: "invalid", message: expect.stringContaining("executable LuaJIT")
    });
    writeFileSync(luaJitPath, "", { mode: 0o700 });
    await expect(setup.verifyPob2Installation(paths)).resolves.toMatchObject({ status: "ok" });
  } finally {
    workspace.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
