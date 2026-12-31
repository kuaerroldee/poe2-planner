/// <reference types="vite/client" />
import type { PlannerApi } from "../shared/planner-api";

import type { SetupApi } from "../shared/setup-api";

import type { LiveAlertsApi } from "../shared/live-alerts-api";

declare global {
  interface Window {
    plannerApi: PlannerApi;
    setupApi: SetupApi;
    liveAlertsApi: LiveAlertsApi;
  }
}

export {};
