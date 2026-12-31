import { constants } from "node:fs";
import { open, writeFile } from "node:fs/promises";
import type { BrowserWindow, Dialog, IpcMain, IpcMainInvokeEvent } from "electron";
import { parseGuidePreset, serializeGuidePreset } from "../core/guide-preset";
import { GUIDE_PRESET_FILE_CHANNELS, MAX_GUIDE_PRESET_BYTES } from "../shared/guide-preset-api";

export function registerGuidePresetFileHandlers(
  ipc: IpcMain,
  dialog: Dialog,
  getWindow: () => BrowserWindow | null,
  isPlannerDocument: (event: IpcMainInvokeEvent) => boolean
): void {
  const filters = [{ name: "Guide Preset JSON", extensions: ["json"] }];

  function requireWindow(event: IpcMainInvokeEvent): BrowserWindow {
    const window = getWindow();
    if (!window || !isPlannerDocument(event)) throw new Error("Guide Preset dialog is unavailable.");
    return window;
  }

  ipc.handle(GUIDE_PRESET_FILE_CHANNELS.open, async (event): Promise<string | null> => {
    const selected = await dialog.showOpenDialog(requireWindow(event), {
      title: "Open Guide Preset",
      properties: ["openFile"],
      filters
    });
    const path = selected.filePaths[0];
    if (selected.canceled || !path) return null;

    const flags = process.platform === "win32" ? "r" : constants.O_RDONLY | constants.O_NONBLOCK;
    const file = await open(path, flags);
    try {
      const info = await file.stat();
      if (!info.isFile() || info.size > MAX_GUIDE_PRESET_BYTES) {
        throw new Error("Select a Guide Preset JSON file up to 16 MB.");
      }
      const chunks: Buffer[] = [];
      let bytes = 0;
      for await (const chunk of file.createReadStream({ end: MAX_GUIDE_PRESET_BYTES, autoClose: false })) {
        bytes += chunk.length;
        if (bytes > MAX_GUIDE_PRESET_BYTES) throw new Error("Guide Preset exceeds 16 MB.");
        chunks.push(chunk);
      }
      return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
    } finally {
      await file.close();
    }
  });

  ipc.handle(GUIDE_PRESET_FILE_CHANNELS.save, async (event, json: string): Promise<boolean> => {
    const window = requireWindow(event);
    const { preset } = parseGuidePreset(json);
    const selected = await dialog.showSaveDialog(window, {
      title: "Save Guide Preset",
      defaultPath: "guide-preset.json",
      filters
    });
    if (selected.canceled || !selected.filePath) return false;
    await writeFile(selected.filePath, serializeGuidePreset(preset), "utf8");
    return true;
  });
}
