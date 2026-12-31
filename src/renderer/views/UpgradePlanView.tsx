import { useState } from "react";
import type { MilestoneBundleStatus, UpgradePlan, UpgradeQueueItem } from "../../core/pob";
import { Icon, OrbitLines } from "../icons";
import { resolveItemArt } from "../item-art";

export interface UpgradePlanViewProps {
  upgradePlan: UpgradePlan;
  onOpenListings: (item: UpgradeQueueItem) => void;
  onOpenSteps: (item: UpgradeQueueItem) => void;
  onOpenBundle: (bundle: MilestoneBundleStatus) => void;
  onOpenTrade: (upgradeKey: string) => void;
  onOpenGuide: () => void;
}

type PlanCategoryFilter = "all" | "gear" | "gems" | "anoint" | "passives" | "milestones";

const CATEGORY_OPTIONS: ReadonlyArray<{ value: PlanCategoryFilter; label: string }> = [
  { value: "all", label: "All types" },
  { value: "gear", label: "Gear" },
  { value: "gems", label: "Skills" },
  { value: "anoint", label: "Anoint & Jewels" },
  { value: "passives", label: "Passives" },
  { value: "milestones", label: "Milestones" }
];

type PlanEntry =
  | { kind: "item"; key: string; item: UpgradeQueueItem }
  | { kind: "bundle"; key: string; bundle: MilestoneBundleStatus; anchorItem: UpgradeQueueItem };

function isSearchableItem(item: UpgradeQueueItem): boolean {
  return item.subKind === "equipment" || item.subKind === "jewel";
}

function formatExPrice(cost: number | null | undefined): string {
  if (typeof cost !== "number" || !Number.isFinite(cost)) return "—";
  return `${Number(cost.toFixed(1))} ex`;
}

function formatGold(gold: number | null | undefined): string {
  if (typeof gold !== "number" || !Number.isFinite(gold) || gold <= 0) return "";
  return `~${gold.toLocaleString("en-US")} gold est.`;
}

function ItemThumb({ item }: { item: UpgradeQueueItem }) {
  const art = resolveItemArt(item.baseType ?? item.targetText);
  if (!art) return null;
  return <img className={art.className} src={art.src} alt="" />;
}

function buildDisplayEntries(upgradePlan: UpgradePlan): PlanEntry[] {
  const bundlesById = new Map(upgradePlan.milestoneBundles.map((b) => [b.id, b]));
  const seenBundles = new Set<string>();
  const entries: PlanEntry[] = [];

  for (const item of upgradePlan.queue) {
    if (item.bundleId) {
      const bundle = bundlesById.get(item.bundleId);
      if (bundle && bundle.status !== "complete") {
        if (seenBundles.has(bundle.id)) continue;
        seenBundles.add(bundle.id);
        entries.push({
          kind: "bundle",
          key: `bundle:${bundle.id}`,
          bundle,
          anchorItem: item
        });
        continue;
      }
    }
    entries.push({ kind: "item", key: item.key, item });
  }

  return entries;
}

export function UpgradePlanView({
  upgradePlan,
  onOpenListings,
  onOpenSteps,
  onOpenBundle,
  onOpenTrade
}: UpgradePlanViewProps) {
  const [category, setCategory] = useState<PlanCategoryFilter>("all");

  const entries = buildDisplayEntries(upgradePlan);
  if (entries.length === 0) {
    return (
      <section className="empty-state">
        <h2 className="positive">All tracked upgrades complete</h2>
        <p>Your active Snapshot matches the current Target Build across tracked systems.</p>
      </section>
    );
  }

  const [recommended, ...others] = entries;
  const recEntry = recommended!;

  const filteredOthers = others.filter((entry) => {
    if (category === "all") return true;
    if (category === "milestones") return entry.kind === "bundle";
    if (entry.kind === "bundle") return false;
    return entry.item.category === category;
  });

  const handleRowClick = (entry: PlanEntry) => {
    if (entry.kind === "bundle") {
      onOpenBundle(entry.bundle);
      return;
    }
    if (isSearchableItem(entry.item)) {
      onOpenListings(entry.item);
      return;
    }
    onOpenSteps(entry.item);
  };

  return (
    <>
      {upgradePlan.warnings.length > 0 ? (
        <div className="warn-note" role="status">
          {upgradePlan.warnings.join(" ")}
        </div>
      ) : null}

      {recEntry.kind === "bundle" ? (
        <section className="feature" aria-label="Recommended upgrade">
          <div className="showcase">
            <OrbitLines />
            <ItemThumb item={recEntry.anchorItem} />
          </div>
          <div>
            <div className="line feature-heading">
              <h2 className="feature-title">{recEntry.bundle.name}</h2>
              <span className="slot">Milestone Bundle</span>
            </div>
            <p className="reason">
              {recEntry.bundle.canApplyTogether
                ? "All required pieces are collected and prerequisites are met. Apply the full set together to keep defences intact."
                : recEntry.bundle.notes ||
                  `Collect all ${recEntry.bundle.totalCount} pieces before switching. ${recEntry.bundle.unmetPrerequisites.join(", ")}`}
            </p>
            <dl className="changes">
              <div>
                <dt>Pieces collected</dt>
                <dd>
                  {recEntry.bundle.collectedCount ?? recEntry.bundle.readyCount} of{" "}
                  {recEntry.bundle.totalCount}
                </dd>
              </div>
              {recEntry.bundle.passiveRespecNodes && recEntry.bundle.passiveRespecNodes > 0 ? (
                <div>
                  <dt>Passive respec</dt>
                  <dd>
                    {recEntry.bundle.passiveRespecNodes} nodes
                    {recEntry.bundle.passiveRespecGold
                      ? ` · ${formatGold(recEntry.bundle.passiveRespecGold)}`
                      : ""}
                  </dd>
                </div>
              ) : null}
            </dl>
          </div>
          <div className="offer">
            <div className="price">
              {recEntry.bundle.remainingCostEx !== null &&
              recEntry.bundle.remainingCostEx !== undefined &&
              recEntry.bundle.remainingCostEx > 0 ? (
                <strong>{formatExPrice(recEntry.bundle.remainingCostEx)} left</strong>
              ) : recEntry.bundle.remainingCostEx === null ? (
                <span className="muted">
                  Prices pending
                  {recEntry.bundle.passiveRespecGold
                    ? ` · ${formatGold(recEntry.bundle.passiveRespecGold)}`
                    : ""}
                </span>
              ) : recEntry.bundle.passiveRespecGold ? (
                <strong>{formatGold(recEntry.bundle.passiveRespecGold)}</strong>
              ) : (
                <span className="muted">
                  {recEntry.bundle.canApplyTogether ? "Ready to apply" : "Collect pieces"}
                </span>
              )}
            </div>
            <button
              type="button"
              className="action"
              onClick={() => onOpenBundle(recEntry.bundle)}
            >
              Review set <Icon name="arrow" />
            </button>
          </div>
        </section>
      ) : (
        (() => {
          const recItem = recEntry.item;
          const recSearchable = isSearchableItem(recItem);
          const recArt = resolveItemArt(recItem.baseType ?? recItem.targetText);
          const recDeficits = upgradePlan.hardDeficits.filter((d) =>
            recItem.addressesDeficits.includes(d.label)
          );
          return (
            <section className="feature" aria-label="Recommended upgrade">
              <div className="showcase">
                <OrbitLines />
                {recArt ? <img className={recArt.className} src={recArt.src} alt="" /> : null}
              </div>
              <div>
                <div className="line feature-heading">
                  <h2 className="feature-title">{recItem.targetText || recItem.title}</h2>
                  <span className="slot">{recItem.slot}</span>
                </div>
                <p className="reason">{recItem.summary}</p>
                {recDeficits.length > 0 ? (
                  <dl className="changes">
                    {recDeficits.map((deficit) => (
                      <div key={deficit.id}>
                        <dt>{deficit.label}</dt>
                        <dd>
                          {deficit.current}
                          {deficit.kind === "resistance" ? "%" : ""}
                          <Icon name="arrow" />
                          <span className="sr">to</span>
                          <strong className="positive">
                            {deficit.required}
                            {deficit.kind === "resistance" ? "%" : ""}
                          </strong>
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <dl className="changes">
                    <div>
                      <dt>Current</dt>
                      <dd>{recItem.currentText}</dd>
                    </div>
                    <div>
                      <dt>Target</dt>
                      <dd className="positive">{recItem.targetText}</dd>
                    </div>
                  </dl>
                )}
              </div>
              <div className="offer">
                <div className="price">
                  {recItem.estimatedCostEx !== null && recItem.estimatedCostEx !== undefined ? (
                    <>
                      <span>{recItem.priceSource === "poe-ninja" ? "Est." : "From"}</span>{" "}
                      <strong>{formatExPrice(recItem.estimatedCostEx)}</strong>
                    </>
                  ) : (
                    <span className="muted">Review change</span>
                  )}
                </div>
                {recSearchable ? (
                  <button type="button" className="action" onClick={() => onOpenListings(recItem)}>
                    View listings <Icon name="arrow" />
                  </button>
                ) : (
                  <button type="button" className="action" onClick={() => onOpenSteps(recItem)}>
                    View steps <Icon name="arrow" />
                  </button>
                )}
              </div>
            </section>
          );
        })()
      )}

      {others.length > 0 ? (
        <section className="queue" aria-label="Remaining upgrades">
          <div className="line spread section-head">
            <h2>Up next</h2>
            <label className="filter line">
              <Icon name="filter" />
              <select
                id="category"
                className="clean-select"
                aria-label="Filter remaining upgrades"
                value={category}
                onChange={(event) => setCategory(event.target.value as PlanCategoryFilter)}
              >
                {CATEGORY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <Icon name="down" />
            </label>
          </div>
          <div className="column-names grid" aria-hidden="true">
            <span>Upgrade</span>
            <span>Status</span>
            <span>Cost</span>
            <span />
          </div>
          <div id="rows">
            {filteredOthers.length === 0 ? (
              <p className="empty">
                No more upgrades of this type.{" "}
                <button type="button" className="text" onClick={() => setCategory("all")}>
                  Show all types
                </button>
              </p>
            ) : (
              filteredOthers.map((entry) => {
                if (entry.kind === "bundle") {
                  const { bundle, anchorItem } = entry;
                  const collected = bundle.collectedCount ?? bundle.readyCount;
                  const costLabel =
                    bundle.remainingCostEx === 0
                      ? "Collected"
                      : bundle.remainingCostEx !== null && bundle.remainingCostEx !== undefined
                        ? formatExPrice(bundle.remainingCostEx)
                        : "Check price";
                  return (
                    <button
                      key={entry.key}
                      type="button"
                      className="grid entry"
                      onClick={() => handleRowClick(entry)}
                    >
                      <span className="line item">
                        <ItemThumb item={anchorItem} />
                        <span>
                          <strong data-testid="queue-item-title">{bundle.name}</strong>
                          <small>
                            {collected} of {bundle.totalCount} pieces
                            {bundle.unmetPrerequisites.length > 0
                              ? ` · Requires ${bundle.unmetPrerequisites.join(", ")}`
                              : ""}
                          </small>
                        </span>
                      </span>
                      {bundle.canApplyTogether ? (
                        <span className="gain numeric">Ready</span>
                      ) : bundle.unmetPrerequisites.length > 0 ? (
                        <span className="lock">
                          <Icon name="lock" /> Locked
                        </span>
                      ) : (
                        <span className="muted numeric">Collecting</span>
                      )}
                      <span className="numeric">{costLabel}</span>
                      <Icon name="next" />
                    </button>
                  );
                }

                const item = entry.item;
                const searchable = isSearchableItem(item);
                const statusNode =
                  item.priorityTier === "cap-fix" ? (
                    <span className="tier-badge numeric">Cap fix</span>
                  ) : item.priorityTier === "milestone-ready" ? (
                    <span className="gain numeric">Bundle ready</span>
                  ) : (
                    <span className="muted numeric">{searchable ? "Listings" : "Steps"}</span>
                  );

                return (
                  <button
                    key={entry.key}
                    type="button"
                    className="grid entry"
                    onClick={() => handleRowClick(entry)}
                  >
                    <span className="line item">
                      <ItemThumb item={item} />
                      <span>
                        <strong data-testid="queue-item-title">{item.title}</strong>
                        <small>{item.summary}</small>
                      </span>
                    </span>
                    {statusNode}
                    <span className="numeric">
                      {item.estimatedCostEx !== null && item.estimatedCostEx !== undefined
                        ? formatExPrice(item.estimatedCostEx)
                        : searchable
                          ? "Check price"
                          : "—"}
                    </span>
                    <Icon name="next" />
                  </button>
                );
              })
            )}
          </div>
        </section>
      ) : null}

      {recEntry.kind === "item" &&
      isSearchableItem(recEntry.item) &&
      recEntry.item.estimatedCostEx === null ? (
        <p className="callout muted">
          No cached listings for {recEntry.item.slot} yet.{" "}
          <button type="button" className="text" onClick={() => onOpenTrade(recEntry.item.key)}>
            Edit search filters
          </button>
        </p>
      ) : null}
    </>
  );
}
