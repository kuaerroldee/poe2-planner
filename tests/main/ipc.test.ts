import { describe, expect, it, vi } from "vitest";
import { registerPlannerIpcHandlers } from "../../src/main/ipc";
import { IPC_CHANNELS } from "../../src/shared/ipc-channels";
import type { PlannerApi, WorkspaceState } from "../../src/shared/planner-api";

const EMPTY_STATE: WorkspaceState = {
  userDataDir: "/tmp/test",
  activeProfileId: "p1",
  profiles: [],
  activeSnapshot: null,
  snapshotHistory: []
};

describe("registerPlannerIpcHandlers", () => {
  it("registers all PlannerApi channels and validates runtime IPC payloads", async () => {
    const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
    const ipcMain = {
      handle: (channel: string, listener: (event: unknown, ...args: unknown[]) => unknown) => {
        handlers.set(channel, listener);
      }
    };

    const api: PlannerApi = {
      getWorkspaceState: vi.fn(async () => EMPTY_STATE),
      createProfile: vi.fn(async () => EMPTY_STATE),
      selectProfile: vi.fn(async () => EMPTY_STATE),
      importSnapshot: vi.fn(async () => ({
        ok: false as const,
        error: { code: "EMPTY_INPUT" as const, message: "empty" }
      }))
    };

    registerPlannerIpcHandlers(ipcMain as never, api);

    expect([...handlers.keys()].sort()).toEqual(Object.values(IPC_CHANNELS).sort());

    await handlers.get(IPC_CHANNELS.getWorkspaceState)!(null);
    expect(api.getWorkspaceState).toHaveBeenCalledTimes(1);

    await handlers.get(IPC_CHANNELS.createProfile)!(null, { name: "Shadow", league: "Standard" });
    expect(api.createProfile).toHaveBeenCalledWith({ name: "Shadow", league: "Standard" });

    await handlers.get(IPC_CHANNELS.selectProfile)!(null, "p1");
    expect(api.selectProfile).toHaveBeenCalledWith("p1");

    await handlers.get(IPC_CHANNELS.importSnapshot)!(null, "p1", "<PathOfBuilding2/>");
    expect(api.importSnapshot).toHaveBeenCalledWith("p1", "<PathOfBuilding2/>");

    expect(() => handlers.get(IPC_CHANNELS.createProfile)!(null, null)).toThrow(TypeError);
    expect(() => handlers.get(IPC_CHANNELS.selectProfile)!(null, 123)).toThrow(TypeError);
    expect(() => handlers.get(IPC_CHANNELS.importSnapshot)!(null, "p1", 456)).toThrow(TypeError);
  });
});
