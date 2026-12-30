// @vitest-environment jsdom
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { encodePob2ShareCode } from "../../src/core/pob";
import { openPlannerWorkspace, type PlannerWorkspace } from "../../src/main/workspace";
import { App } from "../../src/renderer/App";
import { createAltProfilePob2Xml, createSamplePob2Xml } from "../fixtures/pob2-xml";

const cleanups: Array<() => void> = [];

function createTestWorkspace(now: () => Date): PlannerWorkspace {
  const dir = mkdtempSync(path.join(tmpdir(), "poe2planner-ui-test-"));
  const ws = openPlannerWorkspace({ userDataDir: dir, clock: now });
  cleanups.push(() => {
    ws.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return ws;
}

afterEach(() => {
  cleanup();
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
});

describe("App", () => {
  it("renders the top header bar, 5-vital strip, and empty state when no Snapshot exists", async () => {
    const now = new Date("2026-12-30T01:18:00.000Z");
    const ws = createTestWorkspace(() => now);

    render(<App api={ws} now={() => now} />);

    expect(await screen.findByText("POE2Planner")).toBeInTheDocument();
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
    expect(vitals).toHaveTextContent("No Snapshot yet");
  });

  it("imports a valid PoB2 share code and updates the 5-vital strip, deficits, Snapshot age, and overview", async () => {
    const user = userEvent.setup();
    let currentTime = new Date("2026-12-30T01:00:00.000Z");
    const ws = createTestWorkspace(() => currentTime);

    render(<App api={ws} now={() => currentTime} />);
    await screen.findByText("No Snapshot yet");

    const topSyncBtn = screen.getAllByRole("button", { name: "Sync PoB2" })[0]!;
    await user.click(topSyncBtn);

    const dialog = screen.getByRole("dialog", { name: "Sync PoB2 Snapshot" });
    const textarea = within(dialog).getByLabelText("PoB2 share code or XML");
    await user.click(textarea);
    await user.paste(encodePob2ShareCode(createSamplePob2Xml()));
    await user.click(within(dialog).getByRole("button", { name: "Import Snapshot" }));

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
    expect(screen.getByText(/Whirling Blades/)).toBeInTheDocument();
    expect(screen.getByText("Viper Heart")).toBeInTheDocument();
  });

  it("imports raw PathOfBuilding2 XML through the Sync modal", async () => {
    const user = userEvent.setup();
    const now = new Date("2026-12-30T01:00:00.000Z");
    const ws = createTestWorkspace(() => now);

    render(<App api={ws} now={() => now} />);
    await screen.findByText("No Snapshot yet");

    await user.click(screen.getAllByRole("button", { name: "Sync PoB2" })[0]!);
    const dialog = screen.getByRole("dialog", { name: "Sync PoB2 Snapshot" });
    const textarea = within(dialog).getByLabelText("PoB2 share code or XML");
    await user.click(textarea);
    await user.paste(createAltProfilePob2Xml());
    await user.click(within(dialog).getByRole("button", { name: "Import Snapshot" }));

    const vitals = screen.getByRole("region", { name: "Character vitals" });
    expect(await within(vitals).findByText("68.2k")).toBeInTheDocument();
    expect(within(vitals).getByText("-5").closest(".stat-pair")).toHaveClass("deficit");
    expect(screen.getByText(/Lv 76 Monk · Invoker/)).toBeInTheDocument();
  });

  it("creates a second profile and switches vitals and Snapshot age independently", async () => {
    const user = userEvent.setup();
    let currentTime = new Date("2026-12-30T01:00:00.000Z");
    const ws = createTestWorkspace(() => currentTime);

    render(<App api={ws} now={() => currentTime} />);
    await screen.findByText("No Snapshot yet");

    await user.click(screen.getAllByRole("button", { name: "Sync PoB2" })[0]!);
    const syncDialog = screen.getByRole("dialog", { name: "Sync PoB2 Snapshot" });
    await user.click(within(syncDialog).getByLabelText("PoB2 share code or XML"));
    await user.paste(createSamplePob2Xml());
    await user.click(within(syncDialog).getByRole("button", { name: "Import Snapshot" }));

    const vitals = screen.getByRole("region", { name: "Character vitals" });
    expect(await within(vitals).findByText("142.8k")).toBeInTheDocument();

    currentTime = new Date("2026-12-30T01:18:00.000Z");
    await user.click(screen.getByRole("button", { name: "New Profile" }));
    const profileDialog = screen.getByRole("dialog", { name: "Create Profile" });
    await user.type(within(profileDialog).getByLabelText("Profile name"), "KaelStorm");
    const leagueInput = within(profileDialog).getByLabelText("League");
    await user.clear(leagueInput);
    await user.type(leagueInput, "Standard");
    await user.click(within(profileDialog).getByRole("button", { name: "Create Profile" }));

    expect(await within(vitals).findByText("No Snapshot yet")).toBeInTheDocument();
    expect(screen.getByLabelText("Active character profile and league")).toHaveDisplayValue(
      "KaelStorm · Standard"
    );

    await user.click(screen.getAllByRole("button", { name: "Sync PoB2" })[0]!);
    const syncDialog2 = screen.getByRole("dialog", { name: "Sync PoB2 Snapshot" });
    await user.click(within(syncDialog2).getByLabelText("PoB2 share code or XML"));
    await user.paste(createAltProfilePob2Xml());
    await user.click(within(syncDialog2).getByRole("button", { name: "Import Snapshot" }));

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
    const ws = createTestWorkspace(() => now);

    render(<App api={ws} now={() => now} />);
    await screen.findByText("No Snapshot yet");

    await user.click(screen.getAllByRole("button", { name: "Sync PoB2" })[0]!);
    let syncDialog = screen.getByRole("dialog", { name: "Sync PoB2 Snapshot" });
    await user.click(within(syncDialog).getByLabelText("PoB2 share code or XML"));
    await user.paste(createSamplePob2Xml());
    await user.click(within(syncDialog).getByRole("button", { name: "Import Snapshot" }));

    const vitals = screen.getByRole("region", { name: "Character vitals" });
    expect(await within(vitals).findByText("142.8k")).toBeInTheDocument();

    await user.click(screen.getAllByRole("button", { name: "Sync PoB2" })[0]!);
    syncDialog = screen.getByRole("dialog", { name: "Sync PoB2 Snapshot" });
    await user.click(within(syncDialog).getByLabelText("PoB2 share code or XML"));
    await user.paste("!!!corrupted-share-code!!!");
    await user.click(within(syncDialog).getByRole("button", { name: "Import Snapshot" }));

    expect(await within(syncDialog).findByRole("alert")).toHaveTextContent(/share code/i);
    expect(syncDialog).toHaveAttribute("open");
    expect(within(vitals).getByText("142.8k")).toBeInTheDocument();

    const stored = await ws.getWorkspaceState();
    expect(stored.snapshotHistory).toHaveLength(1);
    expect(stored.activeSnapshot?.vitals.dps).toBe(142800);
  });
});
