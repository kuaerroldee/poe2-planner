import type { KeyboardEvent } from "react";

export { isSafeHttpUrl } from "../shared/constants";

export function handleTabListKeyDown<T extends string>(
  event: KeyboardEvent<HTMLElement>,
  values: readonly T[],
  current: T,
  onSelect: (next: T) => void,
  focusTab: (next: T) => void
): void {
  const index = values.indexOf(current);
  if (index < 0) return;

  let nextIndex: number | null = null;
  if (event.key === "ArrowRight") {
    nextIndex = (index + 1) % values.length;
  } else if (event.key === "ArrowLeft") {
    nextIndex = (index - 1 + values.length) % values.length;
  } else if (event.key === "Home") {
    nextIndex = 0;
  } else if (event.key === "End") {
    nextIndex = values.length - 1;
  }

  if (nextIndex === null) return;
  event.preventDefault();
  const next = values[nextIndex]!;
  onSelect(next);
  focusTab(next);
}
