import { useState } from "react";
import type { UpgradePlan, UpgradeQueueItem } from "../../core/pob";
import { Icon, OrbitLines } from "../icons";
import { resolveItemArt } from "../item-art";

export interface UpgradePlanViewProps {
  upgradePlan: UpgradePlan;
  onOpenListings: (item: UpgradeQueueItem) => void;
  onOpenSteps: (item: UpgradeQueueItem) => void;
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

function isSearchableItem(item: UpgradeQueueItem): boolean {
  return item.subKind === "equipment" || item.subKind === "jewel";
}

function formatExPrice(cost: number | null | undefined): string {
  if (typeof cost !== "number" || !Number.isFinite(cost)) return "—";
  return `${Number(cost.toFixed(1))} ex`;
}

function ItemThumb({ item }: { item: UpgradeQueueItem }) {
  const art = resolveItemArt(item.baseType ?? item.targetText);
  if (!art) return null;
  return <img className={art.className} src={art.src} alt="" />;
}

export function UpgradePlanView({
  upgradePlan,
  onOpenListings,
  onOpenSteps,
  onOpenTrade
}: UpgradePlanViewProps) {
  const [category, setCategory] = useState<PlanCategoryFilter>("all");

  if (upgradePlan.queue.length === 0) {
    return (
      <section className="empty-state">
        <h2 className="positive">All tracked upgrades complete</h2>
        <p>Your active Snapshot matches the current Target Build across tracked systems.</p>
      </section>
    );
  }

  const [recommended, ...others] = upgradePlan.queue;
  const recItem = recommended!;
  const recSearchable = isSearchableItem(recItem);
  const recArt = resolveItemArt(recItem.baseType ?? recItem.targetText);
  const recDeficits = upgradePlan.hardDeficits.filter((d) =>
    recItem.addressesDeficits.includes(d.label)
  );

  const filteredOthers = others.filter((item) => {
    if (category === "all") return true;
    if (category === "milestones") return item.bundleId !== null;
    return item.category === category;
  });

  const handleRowClick = (item: UpgradeQueueItem) => {
    if (item.bundleLocked) {
      onOpenSteps(item);
      return;
    }
    if (isSearchableItem(item)) {
      onOpenListings(item);
      return;
    }
    onOpenSteps(item);
  };

  return (
    <>
      {upgradePlan.warnings.length > 0 ? (
        <div className="warn-note" role="status">
          {upgradePlan.warnings.join(" ")}
        </div>
      ) : null}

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
          {recItem.bundleLocked ? (
            <button type="button" className="action" onClick={() => onOpenSteps(recItem)}>
              Review set <Icon name="arrow" />
            </button>
          ) : recSearchable ? (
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
              filteredOthers.map((item) => {
                const searchable = isSearchableItem(item);
                const statusNode = item.bundleLocked ? (
                  <span className="lock">
                    <Icon name="lock" /> Locked
                  </span>
                ) : item.priorityTier === "cap-fix" ? (
                  <span className="tier-badge numeric">Cap fix</span>
                ) : item.priorityTier === "milestone-ready" ? (
                  <span className="gain numeric">Bundle ready</span>
                ) : (
                  <span className="muted numeric">
                    {searchable ? "Listings" : "Steps"}
                  </span>
                );

                return (
                  <button
                    key={item.key}
                    type="button"
                    className="grid entry"
                    onClick={() => handleRowClick(item)}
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
                        : searchable && !item.bundleLocked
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

      {recSearchable && recItem.estimatedCostEx === null ? (
        <p className="callout muted">
          No cached listings for {recItem.slot} yet.{" "}
          <button type="button" className="text" onClick={() => onOpenTrade(recItem.key)}>
            Edit search filters
          </button>
        </p>
      ) : null}
    </>
  );
}
