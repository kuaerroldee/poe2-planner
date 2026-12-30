export {};

if (typeof window !== "undefined") {
  await import("@testing-library/jest-dom/vitest");

  if (typeof HTMLDialogElement !== "undefined") {
    if (!HTMLDialogElement.prototype.showModal) {
      HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
        this.setAttribute("open", "");
      };
    }
    if (!HTMLDialogElement.prototype.close) {
      HTMLDialogElement.prototype.close = function close(
        this: HTMLDialogElement,
        returnValue?: string
      ) {
        if (!this.hasAttribute("open")) {
          return;
        }
        if (returnValue !== undefined) {
          this.returnValue = returnValue;
        }
        this.removeAttribute("open");
        this.dispatchEvent(new Event("close"));
      };
    }
  }
}
