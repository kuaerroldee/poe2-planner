export const IPC_CHANNELS = {
  getWorkspaceState: "planner:get-workspace-state",
  createProfile: "planner:create-profile",
  selectProfile: "planner:select-profile",
  importSnapshot: "planner:import-snapshot",
  saveTargetBuild: "planner:save-target-build",
  saveMilestoneBundle: "planner:save-milestone-bundle",
  deleteMilestoneBundle: "planner:delete-milestone-bundle"
} as const;
