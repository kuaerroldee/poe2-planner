import { useId, useRef, useState } from "react";
import type {
  MilestoneBundleDefinition,
  MilestoneBundleStatus,
  UpgradeCategory,
  UpgradePlan,
  UpgradeQueueItem
} from "../core/pob";
import type { TargetBuildSummary } from "../shared/planner-api";
import { handleTabListKeyDown } from "./ui-helpers";

type FilterCategory = "all" | UpgradeCategory;

const FILTER_TABS: readonly { id: FilterCategory; label: string }[] = [
  { id: "all", label: "All" },
  { id: "gear", label: "Gear" },
  { id: "gems", label: "Gems" },
  { id: "anoint", label: "Anoint & Jewels" },
  { id: "passives", label: "Passives" }
];
const FILTER_IDS = FILTER_TABS.map((tab) => tab.id);

export interface UpgradeQueueViewProps {
  targetBuild: TargetBuildSummary;
  upgradePlan: UpgradePlan;
  milestoneBundles: MilestoneBundleDefinition[];
  onOpenGuideNotes: () => void;
  onEditTarget: () => void;
  onCreateBundle: () => void;
  onEditBundle: (bundle: MilestoneBundleDefinition) => void;
  onDeleteBundle: (bundleId: string) => void;
  onToggleSnapshotDetails: () => void;
  showingSnapshotDetails: boolean;
}

function getRowTag(item: UpgradeQueueItem): { text: string; className: string } | null {
  if (item.bundleLocked) {
    return { text: "Locked", className: "tag tag-warn" };
  }
  if (item.priorityTier === "cap-fix") {
    return { text: "Cap fix", className: "tag tag-bad" };
  }
  if (item.priorityTier === "milestone-ready") {
    return { text: "Milestone", className: "tag tag-accent" };
  }
  return null;
}

function getBundleStatusLabel(bundle: MilestoneBundleStatus): { text: string; tagClass: string } {
  if (bundle.status === "complete") {
    return {
      text: `Complete · ${bundle.readyCount}/${bundle.totalCount}`,
      tagClass: "tag tag-ok"
    };
  }
  if (bundle.status === "locked") {
    return {
      text: `Locked · ${bundle.readyCount}/${bundle.totalCount} ready`,
      tagClass: "tag tag-warn"
    };
  }
  return {
    text: `Ready · ${bundle.readyCount}/${bundle.totalCount} ready`,
    tagClass: "tag tag-accent"
  };
}

export function UpgradeQueueView({
  targetBuild,
  upgradePlan,
  milestoneBundles,
  onOpenGuideNotes,
  onEditTarget,
  onCreateBundle,
  onEditBundle,
  onDeleteBundle,
  onToggleSnapshotDetails,
  showingSnapshotDetails
}: UpgradeQueueViewProps) {
  const [filter, setFilter] = useState<FilterCategory>("all");
  const tabRefs = useRef<Partial<Record<FilterCategory, HTMLButtonElement | null>>>({});
  const tabBaseId = useId();

  const bundleDefById = new Map(milestoneBundles.map((b) => [b.id, b]));
  const visibleItems =
    filter === "all"
      ? upgradePlan.queue
      : upgradePlan.queue.filter((item) => item.category === filter);

  const selectTab = (next: FilterCategory, shouldFocus = false) => {
    setFilter(next);
    const el = tabRefs.current[next];
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    if (shouldFocus) {
      el?.focus();
    }
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Upgrade Queue</h1>
          <div className="page-sub header-meta-row">
            <span>Target: {targetBuild.title}</span>
            {targetBuild.guideUrl ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="mono">{targetBuild.guideUrl}</span>
              </>
            ) : null}
            <span aria-hidden="true">·</span>
            <button type="button" className="inline-link" onClick={onOpenGuideNotes}>
              Guide notes
            </button>
            <span aria-hidden="true">·</span>
            <button type="button" className="inline-link" onClick={onEditTarget}>
              Edit target
            </button>
          </div>
        </div>
        <div className="header-actions">
          <button type="button" className="btn btn-ghost" onClick={onToggleSnapshotDetails}>
            {showingSnapshotDetails ? "Hide Snapshot details" : "Snapshot details"}
          </button>
          <button type="button" className="btn" onClick={onCreateBundle}>
            + Milestone Bundle
          </button>
        </div>
      </div>

      {upgradePlan.milestoneBundles.length > 0 ? (
        <section className="milestone-list" aria-label="Milestone Bundles">
          {upgradePlan.milestoneBundles.map((bundle) => {
            const status = getBundleStatusLabel(bundle);
            const rawDef = bundleDefById.get(bundle.id);
            return (
              <article
                key={bundle.id}
                className={bundle.status === "complete" || bundle.status === "ready" ? "milestone-bar ready" : "milestone-bar"}
              >
                <div className="milestone-top">
                  <div className="milestone-heading">
                    <span>{bundle.name}</span>
                    <span className={status.tagClass}>{status.text}</span>
                  </div>
                  <div className="milestone-meta">
                    {bundle.unmetPrerequisites.length > 0 ? (
                      <span className="prereq-warn">
                        Requires: {bundle.unmetPrerequisites.join(" · ")}
                      </span>
                    ) : bundle.status === "complete" ? (
                      <span>All pieces match Target Build</span>
                    ) : (
                      <span>Prerequisites met — equip together</span>
                    )}
                    {rawDef ? (
                      <button
                        type="button"
                        className="inline-link"
                        onClick={() => onEditBundle(rawDef)}
                      >
                        Edit
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="inline-link link-danger"
                      onClick={() => onDeleteBundle(bundle.id)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
                <div className="milestone-items">
                  {bundle.members.map((member) => (
                    <div key={member.upgradeKey} className="milestone-piece">
                      <div className="piece-info">
                        <span className="piece-name">{member.label}</span>
                        <span className="piece-sub">{member.reason}</span>
                      </div>
                      <span className={member.satisfied ? "tag tag-ok" : bundle.status === "locked" ? "tag tag-warn" : "tag tag-accent"}>
                        {member.satisfied ? "Matched" : bundle.status === "locked" ? "Locked" : "Ready"}
                      </span>
                    </div>
                  ))}
                </div>
              </article>
            );
          })}
        </section>
      ) : null}

      {upgradePlan.warnings.length > 0 ? (
        <div className="warn-banner" role="status">
          <strong>Some diff entries were skipped (fail-open):</strong>
          <ul>
            {upgradePlan.warnings.map((warning, idx) => (
              <li key={idx}>{warning}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="queue-toolbar">
        <div
          className="segmented"
          role="tablist"
          aria-label="Filter upgrades by category"
          onKeyDown={(event) => {
            handleTabListKeyDown(event, FILTER_IDS, filter, selectTab, (next) => {
              selectTab(next, true);
            });
          }}
        >
          {FILTER_TABS.map((tabDef) => {
            const selected = filter === tabDef.id;
            return (
              <button
                key={tabDef.id}
                ref={(el) => {
                  tabRefs.current[tabDef.id] = el;
                }}
                id={`${tabBaseId}-${tabDef.id}`}
                type="button"
                className="seg-btn"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectTab(tabDef.id)}
              >
                {tabDef.label}{" "}
                <span className="seg-count num">{upgradePlan.categoryCounts[tabDef.id]}</span>
              </button>
            );
          })}
        </div>
        <span className="sort-note">Sorted by cap floors, ready bundles, then general</span>
      </div>

      <div
        role="tabpanel"
        aria-labelledby={`${tabBaseId}-${filter}`}
        tabIndex={visibleItems.length === 0 ? 0 : undefined}
        className="queue-list-panel"
      >
        {visibleItems.length === 0 ? (
          <section className="panel">
            <div className="panel-body">
              <p className="muted-note">
                {upgradePlan.queue.length === 0
                  ? "Snapshot matches your Target Build across all tracked slots and non-gear systems."
                  : "No pending upgrades in this category."}
              </p>
            </div>
          </section>
        ) : (
          <div className="queue-list">
            {visibleItems.map((item, idx) => {
              const tag = getRowTag(item);
              return (
                <details
                  key={item.key}
                  className={item.bundleLocked ? "queue-item locked" : "queue-item"}
                >
                  <summary className="queue-row">
                    <span className="row-rank num">{idx + 1}</span>
                    <span className="row-main-col">
                      <span className="row-title-line">
                        <span className="row-title" data-testid="queue-item-title">
                          {item.title}
                        </span>
                        {tag ? <span className={tag.className}>{tag.text}</span> : null}
                      </span>
                      <span className="row-sub">{item.summary}</span>
                    </span>
                    <span className="row-delta">
                      <span className="row-metric-primary">{item.slot}</span>
                      <span className="row-metric-sub">{item.currentText} → {item.targetText}</span>
                    </span>
                  </summary>
                  <div className="queue-details">
                    {item.lockReason ? (
                      <div className="queue-lock-note">{item.lockReason}</div>
                    ) : null}
                    {item.addressesDeficits.length > 0 ? (
                      <div className="queue-detail-meta">
                        Addresses hard floor: {item.addressesDeficits.join(", ")}
                      </div>
                    ) : null}
                    {item.bundleName && !item.bundleLocked ? (
                      <div className="queue-detail-meta">
                        Milestone Bundle: {item.bundleName}
                      </div>
                    ) : null}
                    <ul className="queue-detail-list">
                      {item.details.map((line, detailIdx) => (
                        <li key={detailIdx}>{line}</li>
                      ))}
                    </ul>
                  </div>
                </details>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
