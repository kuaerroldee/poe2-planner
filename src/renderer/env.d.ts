/// <reference types="vite/client" />
import type { PlannerApi } from "../shared/planner-api";

import type { SetupApi } from "../shared/setup-api";

import type { LiveAlertsApi } from "../shared/live-alerts-api";

import type { Pob2VerifierApi } from "../shared/pob2-verifier-api";

declare global {
  interface Window {
    plannerApi: PlannerApi;
    setupApi: SetupApi;
    pob2VerifierApi: Pob2VerifierApi;
    liveAlertsApi: LiveAlertsApi;
  }
}

export {};
