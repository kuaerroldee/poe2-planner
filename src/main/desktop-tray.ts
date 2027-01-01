import path from "node:path";
import { Menu, nativeImage, Tray } from "electron";

interface TrayStatus {
  activeCount: number;
  paused: boolean;
}

interface TrayActions {
  open(): void;
  setPaused(paused: boolean): void;
  quit(): void;
}

export function createDesktopTray(assets: string, actions: TrayActions) {
  const isMac = process.platform === "darwin";
  let icon = nativeImage.createFromPath(path.join(assets, isMac ? "trayTemplate.png" : "tray.png"));
  if (icon.isEmpty()) throw new Error("Tray icon is unavailable.");
  if (isMac) icon.setTemplateImage(true);
  if (process.platform === "win32") icon = icon.resize({ width: 16, height: 16 });
  const tray = new Tray(icon);
  tray.on("click", actions.open);
  let previous: TrayStatus | undefined;

  return {
    update(status: TrayStatus) {
      if (previous?.activeCount === status.activeCount && previous.paused === status.paused) return;
      previous = status;
      const count = `${status.activeCount} active ${status.activeCount === 1 ? "watch" : "watches"}`;
      const label = status.paused ? `${count} (paused)` : count;
      tray.setToolTip(`POE2Planner · ${label}`);
      tray.setContextMenu(Menu.buildFromTemplate([
        { label, enabled: false },
        { label: "Open Dashboard", click: actions.open },
        {
          label: status.paused ? "Resume All Watches" : "Pause All Watches",
          click: () => actions.setPaused(!status.paused)
        },
        { type: "separator" },
        { label: "Quit POE2Planner", click: actions.quit }
      ]));
    },
    destroy() { tray.destroy(); }
  };
}
