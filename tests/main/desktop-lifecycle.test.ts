import { expect, it, vi } from "vitest";
import { createDesktopLifecycle } from "../../src/main/desktop-lifecycle";

it("keeps the dashboard alive in the tray, restores it, and releases resources once on quit", () => {
  const window = { hide: vi.fn(), restore: vi.fn(), show: vi.fn(), focus: vi.fn(), isMinimized: () => true };
  const quit = vi.fn();
  const cleanup = vi.fn();
  let trayReady = false;
  const lifecycle = createDesktopLifecycle({
    dashboard: () => window,
    canHide: () => trayReady,
    quit,
    cleanup
  });
  const event = { preventDefault: vi.fn() };
  lifecycle.hideDashboard(event, window);
  expect(window.hide).not.toHaveBeenCalled();
  trayReady = true;
  lifecycle.hideDashboard(event, window);
  expect(event.preventDefault).toHaveBeenCalledOnce();
  expect(window.hide).toHaveBeenCalledOnce();
  expect(cleanup).not.toHaveBeenCalled();
  lifecycle.openDashboard();
  expect(window.restore).toHaveBeenCalledOnce();
  expect(window.show).toHaveBeenCalledOnce();
  expect(window.focus).toHaveBeenCalledOnce();
  lifecycle.requestQuit();
  lifecycle.requestQuit();
  expect(quit).toHaveBeenCalledOnce();
  lifecycle.beforeQuit();
  lifecycle.beforeQuit();
  lifecycle.hideDashboard(event, window);
  expect(cleanup).toHaveBeenCalledOnce();
  expect(window.hide).toHaveBeenCalledOnce();
});
