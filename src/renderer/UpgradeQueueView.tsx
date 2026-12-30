import { useId, useRef, useState } from "react";
import type {
  MilestoneBundleStatus,
  UpgradeCategory,
  UpgradePlan,
  UpgradeQueueItem
} from "../core/pob";
import type { TargetBuildSummary } from "../shared/planner-api";
import { handleTabListKeyDown, isSafeHttpUrl } from "./ui-helpers";

type FilterCategory = "all" | UpgradeCategory;

const FILTER_TABS: readonly { id: FilterCategory; label: string }[] = [
  { id: "all", label: "All" },
  { id: "gear", label: "Gear" },
  { id: "gems", label: "Gems" },
  { id: "anoint", label: "Anoint & Jewels" },
  { id: "passives", label: "Passives" }
];
const FILTER_IDS = FILTER_TABS.map((tab) => tab.id);

const BUNDLE_STATUS_META: Record<
  MilestoneBundleStatus["status"],
  { prefix: string; tagClass: string; memberTagClass: string; memberText: string; summary: string }
> = {
  complete: {
    prefix: "Complete",
    tagClass: "tag tag-ok",
    memberTagClass: "tag tag-ok",
    memberText: "Matched",
    summary: "All pieces match Target Build"
  },
  locked: {
    prefix: "Locked",
    tagClass: "tag tag-warn",
    memberTagClass: "tag tag-warn",
    memberText: "Locked",
    summary: "Waiting for prerequisites"
  },
  ready: {
    prefix: "Ready",
    tagClass: "tag tag-accent",
    memberTagClass: "tag tag-accent",
    memberText: "Ready",
    summary: "Prerequisites met — equip together"
  }
};

export interface UpgradeQueueViewProps {
  targetBuild: TargetBuildSummary;
  upgradePlan: UpgradePlan;
  onOpenGuideNotes: () => void;
  onEditTarget: () => void;
  onCreateBundle: () => void;
  onEditBundle: (bundleId: string) => void;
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

export function UpgradeQueueView({
  targetBuild,
  upgradePlan,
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

  const visibleItems =
    filter === "all"
      ? upgradePlan.queue
      : upgradePlan.queue.filter((item) => item.category === filter);

  const selectTab = (next: FilterCategory) => {
    setFilter(next);
    const el = tabRefs.current[next];
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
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
                {isSafeHttpUrl(targetBuild.guideUrl) ? (
                  <a
                    href={targetBuild.guideUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="guide-link mono header-guide-url"
                    title={targetBuild.guideUrl}
                  >
                    {targetBuild.guideUrl}
                  </a>
                ) : (
                  <span className="mono header-guide-url" title={targetBuild.guideUrl}>
                    {targetBuild.guideUrl}
                  </span>
                )}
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
            const meta = BUNDLE_STATUS_META[bundle.status];
            return (
              <article
                key={bundle.id}
                className={bundle.status === "locked" ? "milestone-bar" : "milestone-bar ready"}
              >
                <div className="milestone-top">
                  <div className="milestone-heading">
                    <span>{bundle.name}</span>
                    <span className={meta.tagClass}>
                      {meta.prefix} · {bundle.readyCount}/{bundle.totalCount} matched
                    </span>
                  </div>
                  <div className="milestone-meta">
                    {bundle.unmetPrerequisites.length > 0 ? (
                      <span className="prereq-warn">
                        Requires: {bundle.unmetPrerequisites.join(" · ")}
                      </span>
                    ) : (
                      <span>{meta.summary}</span>
                    )}
                    <button
                      type="button"
                      className="inline-link"
                      onClick={() => onEditBundle(bundle.id)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="inline-link link-danger"
                      onClick={() => onDeleteBundle(bundle.id)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
                {bundle.notes ? <p className="bundle-notes">{bundle.notes}</p> : null}
                <div className="milestone-items">
                  {bundle.members.map((member) => (
                    <div key={member.upgradeKey} className="milestone-piece">
                      <div className="piece-info">
                        <span className="piece-name">{member.label}</span>
                        <span className="piece-sub">{member.reason}</span>
                      </div>
                      <span
                        className={
                          member.satisfied ? "tag tag-ok" : meta.memberTagClass
                        }
                      >
                        {member.satisfied ? "Matched" : member.reason.startsWith("Unverified") ? "Unverified" : meta.memberText}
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
              tabRefs.current[next]?.focus();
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
                    {!item.bundleLocked && item.addressesDeficits.length > 0 ? (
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
