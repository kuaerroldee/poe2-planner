/// <reference types="vite/client" />
import type { PlannerApi } from "../shared/planner-api";

import type { SetupApi } from "../shared/setup-api";

import type { LiveAlertsApi } from "../shared/live-alerts-api";

import type { Pob2VerifierApi } from "../shared/pob2-verifier-api";

import type { GuidePresetFilesApi } from "../shared/guide-preset-api";

declare global {
  interface Window {
    guidePresetFiles: GuidePresetFilesApi;
    plannerApi: PlannerApi;
    setupApi: SetupApi;
    pob2VerifierApi: Pob2VerifierApi;
    liveAlertsApi: LiveAlertsApi;
  }
}

export {};
