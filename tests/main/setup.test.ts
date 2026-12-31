import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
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
    const checks = createConnectionChecks(request);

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

  it("only sends a test embed to Discord and requires a confirmed message", async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ id: "1042" }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const checks = createConnectionChecks(request);
    const webhook = "https://discord.com/api/webhooks/1234/fixture-webhook";
    await expect(checks.sendDiscordTest(webhook.replace("discord.com", "discord.com.example"))).resolves.toMatchObject({ status: "invalid" });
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
        const setup = createSetupService(first, encryption, {}, request);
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
        const local = createSetupService(reopened, encryption, readDeveloperOverrides(envFile, true), request);
        expect(await local.getSetupState()).toMatchObject({
          complete: true, credentials: { poeSession: "stored" }
        });
        expect((await reopened.getWorkspaceState()).profiles[0]?.league).toBe("Standard");
        await local.testTradeConnection();
        expect(request.mock.lastCall?.[1]?.headers).toMatchObject({ Cookie: "POESESSID=fixture-session" });

        const dev = createSetupService(reopened, encryption, readDeveloperOverrides(envFile, false), request);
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
