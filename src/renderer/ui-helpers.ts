import type { KeyboardEvent } from "react";
import type { CollectedBundlePiece, UpgradePlan } from "../core/pob";

export { isSafeHttpUrl } from "../shared/constants";

export function findActiveCollectedPiece(
  collectedByKey: Record<string, CollectedBundlePiece> | undefined,
  upgradePlan: UpgradePlan | null | undefined,
  upgradeKey: string
): CollectedBundlePiece | null {
  if (!collectedByKey || !upgradeKey) return null;
  const piece = collectedByKey[upgradeKey];
  if (!piece) return null;
  const belongsToActiveBundle = upgradePlan?.milestoneBundles.some(
    (bundle) =>
      bundle.id === piece.bundleId &&
      bundle.status !== "complete" &&
      bundle.members.some((member) => member.upgradeKey === upgradeKey)
  );
  return belongsToActiveBundle ? piece : null;
}

export function formatUpgradeSlotLabel(key: string): string {
  const idx = key.indexOf(":");
  if (idx < 0) return key;
  const prefix = key.slice(0, idx);
  const rest = key.slice(idx + 1);
  return prefix === "jewel" ? `Jewel (Node ${rest})` : rest;
}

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
