interface DashboardWindow {
  hide(): void;
  isMinimized(): boolean;
  restore(): void;
  show(): void;
  focus(): void;
}

interface DesktopLifecycleOptions {
  dashboard(): DashboardWindow | null;
  canHide(): boolean;
  quit(): void;
  cleanup(): void;
}

export function createDesktopLifecycle({ dashboard, canHide, quit, cleanup }: DesktopLifecycleOptions) {
  let quitting = false;
  let cleanedUp = false;

  return {
    isQuitting: () => quitting,
    hideDashboard(event: { preventDefault(): void } | undefined, window: DashboardWindow) {
      if (quitting || !canHide()) return;
      event?.preventDefault();
      window.hide();
    },
    openDashboard() {
      if (quitting) return;
      const window = dashboard();
      if (!window) return;
      if (window.isMinimized()) window.restore();
      window.show();
      window.focus();
    },
    requestQuit() {
      if (quitting) return;
      quitting = true;
      quit();
    },
    beforeQuit() {
      quitting = true;
      if (cleanedUp) return;
      cleanedUp = true;
      cleanup();
    }
  };
}
