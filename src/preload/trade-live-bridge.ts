import { ipcRenderer } from "electron";

const LIVE_URL_PREFIX = "wss://www.pathofexile.com/api/trade2/live/poe2/";
const sockets = new Map<string, WebSocket>();

ipcRenderer.on("trade-live:open", (_event, message: unknown) => {
  if (!message || typeof message !== "object") return;
  const { id, url } = message as { id?: unknown; url?: unknown };
  if (typeof id !== "string" || !id || typeof url !== "string" || !url.startsWith(LIVE_URL_PREFIX)) {
    return;
  }

  const existing = sockets.get(id);
  if (existing) {
    sockets.delete(id);
    try {
      existing.close();
    } catch {
      // Ignore close failures on replaced socket.
    }
  }

  let socket: WebSocket;
  try {
    socket = new WebSocket(url);
  } catch {
    ipcRenderer.send("trade-live:event", { id, type: "error" });
    ipcRenderer.send("trade-live:event", { id, type: "close", code: 1006 });
    return;
  }

  sockets.set(id, socket);

  socket.addEventListener("open", () => {
    if (sockets.get(id) !== socket) return;
    ipcRenderer.send("trade-live:event", { id, type: "open" });
  });

  socket.addEventListener("message", (event) => {
    if (sockets.get(id) !== socket) return;
    if (typeof event.data === "string") {
      ipcRenderer.send("trade-live:event", { id, type: "message", data: event.data });
    }
  });

  socket.addEventListener("error", () => {
    if (sockets.get(id) !== socket) return;
    ipcRenderer.send("trade-live:event", { id, type: "error" });
  });

  socket.addEventListener("close", (event) => {
    if (sockets.get(id) !== socket) return;
    sockets.delete(id);
    ipcRenderer.send("trade-live:event", { id, type: "close", code: event.code });
  });
});

ipcRenderer.on("trade-live:close", (_event, message: unknown) => {
  if (!message || typeof message !== "object") return;
  const { id } = message as { id?: unknown };
  if (typeof id !== "string" || !id) return;
  const socket = sockets.get(id);
  if (!socket) return;
  sockets.delete(id);
  try {
    socket.close();
  } catch {
    // Ignore close failures.
  }
});
