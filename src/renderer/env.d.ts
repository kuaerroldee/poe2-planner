/// <reference types="vite/client" />
import type { PlannerApi } from "../shared/planner-api";

declare global {
  interface Window {
    plannerApi: PlannerApi;
  }
}

export {};
