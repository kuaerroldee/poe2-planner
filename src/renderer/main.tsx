import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Root element #root not found.");
}

createRoot(rootEl).render(
  <StrictMode>
    <App api={window.plannerApi} setupApi={window.setupApi} liveAlertsApi={window.liveAlertsApi} pob2VerifierApi={window.pob2VerifierApi} guidePresetFiles={window.guidePresetFiles} />
  </StrictMode>
);
