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
  createSamplePob2Xml,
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
});
