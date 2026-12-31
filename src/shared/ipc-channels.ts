export const IPC_CHANNELS = {
  getWorkspaceState: "planner:get-workspace-state",
  createProfile: "planner:create-profile",
  selectProfile: "planner:select-profile",
  importSnapshot: "planner:import-snapshot",
  saveTargetBuild: "planner:save-target-build",
  saveMilestoneBundle: "planner:save-milestone-bundle",
  deleteMilestoneBundle: "planner:delete-milestone-bundle",
  refreshMarketData: "planner:refresh-market-data",
  searchSlotListings: "planner:search-slot-listings",
  saveSlotFilter: "planner:save-slot-filter",
  resetSlotFilter: "planner:reset-slot-filter",
  markListingBought: "planner:mark-listing-bought",
  pasteItem: "planner:paste-item",
  completeUpgradeStep: "planner:complete-upgrade-step",
  applyMilestoneBundle: "planner:apply-milestone-bundle",
  undoLastLocalChange: "planner:undo-last-local-change",
  revertLocalChanges: "planner:revert-local-changes"
} as const;
