// @vitest-environment jsdom
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openPlannerWorkspace, type PlannerWorkspace } from "../../src/main/workspace";
import { App } from "../../src/renderer/App";
import {
  createAltProfilePob2Xml,
  createDiffSnapshotPob2Xml,
  createSamplePob2Xml,
  createTargetBuildPob2Xml,
  encodePob2ShareCode
} from "../fixtures/pob2-xml";

const cleanups: Array<() => void> = [];

function createTestWorkspace(now: () => Date, existingDir?: string): {
  ws: PlannerWorkspace;
  dir: string;
} {
  const dir = existingDir ?? mkdtempSync(path.join(tmpdir(), "poe2planner-ui-test-"));
  const ws = openPlannerWorkspace({ userDataDir: dir, clock: now });
  if (!existingDir) {
    cleanups.push(() => {
      ws.close();
      rmSync(dir, { recursive: true, force: true });
    });
  } else {
    cleanups.push(() => ws.close());
  }
  return { ws, dir };
}

async function importSnapshotViaModal(
  user: ReturnType<typeof userEvent.setup>,
  input: string
) {
  await user.click(screen.getAllByRole("button", { name: "Sync PoB2" })[0]!);
  const dialog = screen.getByRole("dialog", { name: "Sync PoB2 Snapshot" });
  const textarea = within(dialog).getByLabelText("PoB2 share code or XML");
  expect(textarea).toHaveFocus();
  await user.click(textarea);
  await user.paste(input);
  await user.click(within(dialog).getByRole("button", { name: "Import Snapshot" }));
  return dialog;
}

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
});

describe("App", () => {
  it("renders the top header bar, 5-vital strip, and empty state when no Snapshot exists", async () => {
    const now = new Date("2026-12-30T01:18:00.000Z");
    const { ws } = createTestWorkspace(() => now);

    render(<App api={ws} now={() => now} />);

    expect(await screen.findByText("No Snapshot yet")).toBeInTheDocument();
    expect(screen.getByText("POE2Planner")).toBeInTheDocument();
    expect(screen.getByLabelText("Active character profile and league")).toHaveDisplayValue(
      "Main Character · Dawn of the Hunt"
    );
    expect(screen.getByRole("button", { name: "New Profile" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Sync PoB2" }).length).toBeGreaterThanOrEqual(1);

    const vitals = screen.getByRole("region", { name: "Character vitals" });
    expect(vitals).toHaveTextContent("DPS");
    expect(vitals).toHaveTextContent("Effective HP");
    expect(vitals).toHaveTextContent("Resistances");
    expect(vitals).toHaveTextContent("Attributes");
    expect(vitals).toHaveTextContent("Spirit");
  });

  it("hydrates vitals directly from a pre-existing persisted Snapshot and advances age on timer", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "poe2planner-ui-persist-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));

    let currentTime = new Date("2026-12-30T01:00:00.000Z");
    const initialWs = openPlannerWorkspace({ userDataDir: dir, clock: () => currentTime });
    const profileId = (await initialWs.getWorkspaceState()).activeProfileId;
    await initialWs.importSnapshot(profileId, createSamplePob2Xml());
    initialWs.close();

    vi.useFakeTimers();
    vi.setSystemTime(currentTime);
    const { ws } = createTestWorkspace(() => currentTime, dir);
    render(<App api={ws} now={() => currentTime} />);

    const vitals = screen.getByRole("region", { name: "Character vitals" });
    await act(async () => {
      await Promise.resolve();
    });
    expect(within(vitals).getByText("142.8k")).toBeInTheDocument();
    expect(within(vitals).getByText("Snapshot just now")).toBeInTheDocument();

    currentTime = new Date("2026-12-30T01:02:00.000Z");
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(within(vitals).getByText("Snapshot 2m ago")).toBeInTheDocument();
  });

  it("imports a valid PoB2 share code and updates the 5-vital strip, deficits, Snapshot age, and overview", async () => {
    const user = userEvent.setup();
    const currentTime = new Date("2026-12-30T01:00:00.000Z");
    const { ws } = createTestWorkspace(() => currentTime);

    render(<App api={ws} now={() => currentTime} />);
    await screen.findByText("No Snapshot yet");

    await importSnapshotViaModal(user, encodePob2ShareCode(createSamplePob2Xml()));

    const vitals = screen.getByRole("region", { name: "Character vitals" });
    expect(await within(vitals).findByText("142.8k")).toBeInTheDocument();
    expect(within(vitals).getByText("28.5k")).toBeInTheDocument();
    expect(within(vitals).getByText("64% (-11%)").closest(".stat-pair")).toHaveClass("deficit");
    expect(within(vitals).getAllByText("75%")).toHaveLength(2);
    expect(within(vitals).getByText("25% (-25%)").closest(".stat-pair")).toHaveClass("caution");
    expect(within(vitals).getByText("94/96").closest(".stat-pair")).toHaveClass("deficit");
    expect(within(vitals).getByText("185")).toBeInTheDocument();
    expect(within(vitals).getByText("142")).toBeInTheDocument();
    expect(within(vitals).getByText("130")).toBeInTheDocument();
    expect(within(vitals).getByText("30")).toBeInTheDocument();
    expect(within(vitals).getByText("Snapshot just now")).toBeInTheDocument();

    expect(screen.getByText(/Lv 88 Shadow · Infiltrator/)).toBeInTheDocument();
    expect(screen.getByText("Tempest Edge")).toBeInTheDocument();
    expect(screen.getByText(/Concentrated Effect \(disabled\)/)).toBeInTheDocument();
    expect(screen.getByText("Viper Heart")).toBeInTheDocument();
    expect(screen.getByText("Build notes")).toBeInTheDocument();
  });

  it("imports raw PathOfBuilding2 XML through the Sync modal", async () => {
    const user = userEvent.setup();
    const now = new Date("2026-12-30T01:00:00.000Z");
    const { ws } = createTestWorkspace(() => now);

    render(<App api={ws} now={() => now} />);
    await screen.findByText("No Snapshot yet");

    await importSnapshotViaModal(user, createAltProfilePob2Xml());

    const vitals = screen.getByRole("region", { name: "Character vitals" });
    expect(await within(vitals).findByText("68.2k")).toBeInTheDocument();
    expect(within(vitals).getByText("-5").closest(".stat-pair")).toHaveClass("deficit");
    expect(screen.getByText(/Lv 76 Monk · Invoker/)).toBeInTheDocument();
  });

  it("creates a second profile, validates blank names, and switches vitals and Snapshot age independently", async () => {
    const user = userEvent.setup();
    let currentTime = new Date("2026-12-30T01:00:00.000Z");
    const { ws } = createTestWorkspace(() => currentTime);

    render(<App api={ws} now={() => currentTime} />);
    await screen.findByText("No Snapshot yet");

    await importSnapshotViaModal(user, createSamplePob2Xml());
    const vitals = screen.getByRole("region", { name: "Character vitals" });
    expect(await within(vitals).findByText("142.8k")).toBeInTheDocument();

    currentTime = new Date("2026-12-30T01:18:00.000Z");
    await user.click(screen.getByRole("button", { name: "New Profile" }));
    const profileDialog = screen.getByRole("dialog", { name: "Create Profile" });
    expect(within(profileDialog).getByLabelText("Profile name")).toHaveFocus();
    await user.click(within(profileDialog).getByRole("button", { name: "Create Profile" }));
    expect(await within(profileDialog).findByRole("alert")).toHaveTextContent(/name/i);

    await user.type(within(profileDialog).getByLabelText("Profile name"), "KaelStorm");
    const leagueInput = within(profileDialog).getByLabelText("League");
    await user.clear(leagueInput);
    await user.type(leagueInput, "Standard");
    await user.click(within(profileDialog).getByRole("button", { name: "Create Profile" }));

    expect(await within(vitals).findByText("No Snapshot yet")).toBeInTheDocument();
    expect(screen.getByLabelText("Active character profile and league")).toHaveDisplayValue(
      "KaelStorm · Standard"
    );

    await importSnapshotViaModal(user, createAltProfilePob2Xml());
    expect(await within(vitals).findByText("68.2k")).toBeInTheDocument();
    expect(within(vitals).getByText("Snapshot just now")).toBeInTheDocument();

    const select = screen.getByLabelText("Active character profile and league");
    await user.selectOptions(select, "Main Character · Dawn of the Hunt");

    expect(await within(vitals).findByText("142.8k")).toBeInTheDocument();
    expect(within(vitals).getByText("Snapshot 18m ago")).toBeInTheDocument();
  });

  it("shows an inline validation error for invalid imports without clearing existing vitals", async () => {
    const user = userEvent.setup();
    const now = new Date("2026-12-30T01:00:00.000Z");
    const { ws } = createTestWorkspace(() => now);

    render(<App api={ws} now={() => now} />);
    await screen.findByText("No Snapshot yet");

    await importSnapshotViaModal(user, createSamplePob2Xml());
    const vitals = screen.getByRole("region", { name: "Character vitals" });
    expect(await within(vitals).findByText("142.8k")).toBeInTheDocument();

    const syncDialog = await importSnapshotViaModal(user, "!!!corrupted-share-code!!!");
    expect(await within(syncDialog).findByRole("alert")).toHaveTextContent(/share code/i);
    expect(syncDialog).toHaveAttribute("open");
    expect(within(vitals).getByText("142.8k")).toBeInTheDocument();

    const stored = await ws.getWorkspaceState();
    expect(stored.snapshotHistory).toHaveLength(1);
    expect(stored.activeSnapshot?.vitals.dps).toBe(142800);
  });

  it("loads a hybrid Target Build, rejects invalid Target exports without losing saved state, and opens Guide notes from the queue header", async () => {
    const user = userEvent.setup();
    const now = new Date("2026-12-30T01:00:00.000Z");
    const { ws } = createTestWorkspace(() => now);

    render(<App api={ws} now={() => now} />);
    await screen.findByText("No Snapshot yet");

    await importSnapshotViaModal(user, createDiffSnapshotPob2Xml());
    expect(await screen.findByText("Load Target Build")).toBeInTheDocument();

    // Open Sync modal and switch to Target Build & Notes tab
    await user.click(screen.getAllByRole("button", { name: "Sync PoB2" })[0]!);
    const syncDialog = screen.getByRole("dialog", { name: "Sync PoB2 Snapshot" });
    await user.click(within(syncDialog).getByRole("tab", { name: "Target Build & Notes" }));

    const targetDialog = screen.getByRole("dialog", { name: "Target Build & Notes" });
    const targetInput = within(targetDialog).getByLabelText("Target Build PoB2 share code or XML");
    await user.click(targetInput);
    await user.paste(encodePob2ShareCode(createTargetBuildPob2Xml()));
    await user.type(
      within(targetDialog).getByLabelText("Guide URL"),
      "https://poe.ninja/poe2/pob/31d08"
    );
    await user.type(
      within(targetDialog).getByLabelText("Progression & Milestone Bundle notes"),
      "Equip Spirit chest + amulet + recoup jewel together at 160 Spirit."
    );
    await user.click(within(targetDialog).getByRole("button", { name: "Save Target Build" }));

    // Upgrade Queue renders with Target metadata, clickable Guide URL, and Guide notes trigger
    expect(await screen.findByRole("heading", { name: "Upgrade Queue" })).toBeInTheDocument();
    expect(within(screen.getByRole("main")).getByText("Target: Peuget2 Immortal Whirling Blades")).toBeInTheDocument();
    expect(
      within(screen.getByRole("main")).getByRole("link", { name: "https://poe.ninja/poe2/pob/31d08" })
    ).toHaveAttribute("href", "https://poe.ninja/poe2/pob/31d08");

    await user.click(screen.getByRole("button", { name: "Guide notes" }));
    const notesDialog = screen.getByRole("dialog", { name: "Guide Notes" });
    expect(notesDialog).toHaveTextContent(
      "Equip Spirit chest + amulet + recoup jewel together at 160 Spirit."
    );
    expect(within(notesDialog).getByRole("link", { name: "https://poe.ninja/poe2/pob/31d08" })).toHaveAttribute(
      "href",
      "https://poe.ninja/poe2/pob/31d08"
    );
    await user.click(within(notesDialog).getByRole("button", { name: "Close" }));

    // Invalid Target Build keeps saved Target intact
    await user.click(screen.getAllByRole("button", { name: "Sync PoB2" })[0]!);
    const reopenDialog = screen.getByRole("dialog", { name: "Sync PoB2 Snapshot" });
    await user.click(within(reopenDialog).getByRole("tab", { name: "Target Build & Notes" }));
    const badInput = within(reopenDialog).getByLabelText("Target Build PoB2 share code or XML");
    await user.clear(badInput);
    await user.click(badInput);
    await user.paste("!!!bad-target!!!");
    await user.click(within(reopenDialog).getByRole("button", { name: "Save Target Build" }));
    expect(await within(reopenDialog).findByRole("alert")).toHaveTextContent(/share code/i);

    const state = await ws.getWorkspaceState();
    expect(state.activeTargetBuild?.title).toBe("Peuget2 Immortal Whirling Blades");
  });

  it("shows a saved Target Build before any Snapshot is imported", async () => {
    const now = new Date("2026-12-30T01:00:00.000Z");
    const { ws } = createTestWorkspace(() => now);
    const profileId = (await ws.getWorkspaceState()).activeProfileId;

    await ws.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(),
      guideUrl: "https://poe.ninja/poe2/pob/31d08",
      guideNotes: "Pre-import notes"
    });

    render(<App api={ws} now={() => now} />);
    expect(await screen.findByText(/Target saved: Peuget2 Immortal Whirling Blades/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guide notes" })).toBeInTheDocument();
  });

  it("creates a Milestone Bundle that gates locked pieces below general upgrades and unlocks when a higher-Spirit Snapshot is imported", async () => {
    const user = userEvent.setup();
    const now = new Date("2026-12-30T01:00:00.000Z");
    const { ws } = createTestWorkspace(() => now);
    const profileId = (await ws.getWorkspaceState()).activeProfileId;

    await ws.importSnapshot(profileId, createDiffSnapshotPob2Xml({ spirit: 130, fireResist: 75, chaosResist: 50, str: 120, reqStr: 114 }));
    await ws.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(),
      guideUrl: "https://poe.ninja/poe2/pob/31d08",
      guideNotes: "Immortal swap notes"
    });

    render(<App api={ws} now={() => now} />);
    await screen.findByRole("heading", { name: "Upgrade Queue" });

    await user.click(screen.getByRole("button", { name: "+ Milestone Bundle" }));
    const bundleDialog = screen.getByRole("dialog", { name: "Create Milestone Bundle" });
    await user.type(within(bundleDialog).getByLabelText("Bundle name"), "Immortal Defensive Swap");
    await user.type(within(bundleDialog).getByLabelText("Min Spirit"), "160");
    await user.click(within(bundleDialog).getByLabelText(/Body Armour — Immortal Shroud/i));
    await user.click(within(bundleDialog).getByLabelText(/Amulet — Solar Pendant/i));
    await user.click(within(bundleDialog).getByLabelText(/Jewel \(Node 26725\)/i));
    await user.click(within(bundleDialog).getByRole("button", { name: "Save Bundle" }));

    const bundleSection = await screen.findByRole("region", { name: "Milestone Bundles" });
    expect(within(bundleSection).getByText("Immortal Defensive Swap")).toBeInTheDocument();
    expect(within(bundleSection).getByText(/Locked · 0\/3 matched/)).toBeInTheDocument();
    expect(within(bundleSection).getByText(/Requires: Spirit 130\/160/)).toBeInTheDocument();

    const getQueueTitles = () =>
      screen.getAllByTestId("queue-item-title").map((el) => el.textContent ?? "");

    const lockedOrder = getQueueTitles();
    const weaponIdxLocked = lockedOrder.findIndex((t) => t.includes("Weapon 1 — Nightfall Fang"));
    const jewelIdxLocked = lockedOrder.findIndex((t) => t.includes("Jewel (Node 26725)"));
    expect(jewelIdxLocked).toBeGreaterThan(weaponIdxLocked);

    // Import Snapshot with 160 Spirit to unlock bundle
    await importSnapshotViaModal(
      user,
      createDiffSnapshotPob2Xml({ spirit: 160, spiritUnreserved: 15, fireResist: 75, chaosResist: 50, str: 120, reqStr: 114 })
    );

    expect(await within(bundleSection).findByText(/Ready · 0\/3 matched/)).toBeInTheDocument();
    const readyOrder = getQueueTitles();
    const weaponIdxReady = readyOrder.findIndex((t) => t.includes("Weapon 1 — Nightfall Fang"));
    const jewelIdxReady = readyOrder.findIndex((t) => t.includes("Jewel (Node 26725)"));
    expect(jewelIdxReady).toBeLessThan(weaponIdxReady);
  });

  it("filters Upgrade Queue by category tabs with live counts and keyboard arrows, and expands rows on click", async () => {
    const user = userEvent.setup();
    const now = new Date("2026-12-30T01:00:00.000Z");
    const { ws } = createTestWorkspace(() => now);
    const profileId = (await ws.getWorkspaceState()).activeProfileId;

    await ws.importSnapshot(profileId, createDiffSnapshotPob2Xml());
    await ws.saveTargetBuild(profileId, {
      rawInput: createTargetBuildPob2Xml(),
      guideUrl: "",
      guideNotes: ""
    });

    render(<App api={ws} now={() => now} />);
    await screen.findByRole("heading", { name: "Upgrade Queue" });

    const tablist = screen.getByRole("tablist", { name: "Filter upgrades by category" });
    const allTab = within(tablist).getByRole("tab", { name: /All/ });
    const gearTab = within(tablist).getByRole("tab", { name: /Gear/ });
    const gemsTab = within(tablist).getByRole("tab", { name: /Gems/ });
    const anointTab = within(tablist).getByRole("tab", { name: /Anoint & Jewels/ });
    const passivesTab = within(tablist).getByRole("tab", { name: /Passives/ });

    // Independent expected counts from createDiffSnapshotPob2Xml vs createTargetBuildPob2Xml:
    // gear (4 equipment + 1 charm + 1 rune = 6), gems (1 links + 3 gem = 4),
    // anoint & jewels (1 anoint + 1 jewel = 2), passives (1 tree = 1), total = 13.
    expect(allTab).toHaveTextContent("13");
    expect(gearTab).toHaveTextContent("6");
    expect(gemsTab).toHaveTextContent("4");
    expect(anointTab).toHaveTextContent("2");
    expect(passivesTab).toHaveTextContent("1");

    // Arrow key navigation moves selection across tabs
    allTab.focus();
    await user.keyboard("{ArrowRight}");
    expect(gearTab).toHaveAttribute("aria-selected", "true");

    await user.click(gemsTab);
    expect(gemsTab).toHaveAttribute("aria-selected", "true");
    const panel = screen.getByRole("tabpanel", { name: /Gems/ });
    const gemTitles = within(panel)
      .getAllByTestId("queue-item-title")
      .map((el) => el.textContent ?? "");
    expect(gemTitles).toHaveLength(4);
    expect(gemTitles.some((t) => t.includes("Whirling Blades"))).toBe(true);

    // Click row summary to expand detailed diff breakdown
    const linkRowTitle = within(panel).getByText(/Whirling Blades — Upgrade to 5-link/);
    const detailsEl = linkRowTitle.closest("details")!;
    expect(detailsEl).not.toHaveAttribute("open");
    await user.click(linkRowTitle);
    expect(detailsEl).toHaveAttribute("open");
    expect(
      within(detailsEl).getByText(/Add sockets on Whirling Blades using Greater Jeweller's Orb/)
    ).toBeInTheDocument();
  });

  it("ignores a stale in-flight profile switch that resolves after creating a new profile", async () => {
    const user = userEvent.setup();
    const now = new Date("2026-12-30T01:00:00.000Z");
    const { ws } = createTestWorkspace(() => now);
    const initialState = await ws.getWorkspaceState();
    const mainProfileId = initialState.activeProfileId;
    const withAlt = await ws.createProfile({ name: "Stale Target", league: "Standard" });
    const staleProfileId = withAlt.activeProfileId;
    await ws.selectProfile(mainProfileId);

    let resolveStaleSelect!: (value: Awaited<ReturnType<typeof ws.selectProfile>>) => void;
    const wrappedApi = {
      ...ws,
      selectProfile: (profileId: string) => {
        if (profileId === staleProfileId) {
          return new Promise<Awaited<ReturnType<typeof ws.selectProfile>>>((resolve) => {
            resolveStaleSelect = resolve;
          });
        }
        return ws.selectProfile(profileId);
      }
    };

    render(<App api={wrappedApi} now={() => now} />);
    const select = await screen.findByLabelText("Active character profile and league");
    expect(select).toHaveDisplayValue("Main Character · Dawn of the Hunt");

    await user.selectOptions(select, "Stale Target · Standard");

    await user.click(screen.getByRole("button", { name: "New Profile" }));
    const profileDialog = screen.getByRole("dialog", { name: "Create Profile" });
    await user.type(within(profileDialog).getByLabelText("Profile name"), "Fresh Profile");
    await user.click(within(profileDialog).getByRole("button", { name: "Create Profile" }));
    expect(await screen.findByDisplayValue("Fresh Profile · Dawn of the Hunt")).toBeInTheDocument();

    const staleResolvedState = await ws.selectProfile(staleProfileId);
    await act(async () => {
      resolveStaleSelect(staleResolvedState);
      await Promise.resolve();
    });

    expect(screen.getByLabelText("Active character profile and league")).toHaveDisplayValue(
      "Fresh Profile · Dawn of the Hunt"
    );
  });
});
