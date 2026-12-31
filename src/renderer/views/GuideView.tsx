import type { MilestoneBundleStatus } from "../../core/pob";
import type { TargetBuildSummary } from "../../shared/planner-api";
import { Icon } from "../icons";
import { isSafeHttpUrl } from "../ui-helpers";

export interface GuideViewProps {
  targetBuild: TargetBuildSummary | null;
  bundles: MilestoneBundleStatus[];
  onEditTarget: () => void;
  onOpenPreset: () => void;
  onCreateBundle: () => void;
  onEditBundle: (bundleId: string) => void;
  onDeleteBundle: (bundleId: string) => void;
  onBackToPlan: () => void;
}

export function GuideView({
  targetBuild,
  bundles,
  onEditTarget,
  onOpenPreset,
  onCreateBundle,
  onEditBundle,
  onDeleteBundle,
  onBackToPlan
}: GuideViewProps) {
  if (!targetBuild) {
    return (
      <div className="detail">
        <section className="empty-state">
          <h2>Add a Target Build</h2>
          <p>
            Pair a Target Build PoB2 share code or XML with your guide URL and progression notes to
            unlock the upgrade plan and Milestone Bundles.
          </p>
          <button type="button" className="action" onClick={onEditTarget}>
            Load Target Build <Icon name="arrow" />
          </button>
          <button type="button" className="quiet" aria-haspopup="dialog" onClick={onOpenPreset}>
            Import Guide Preset
          </button>
        </section>
      </div>
    );
  }

  const label = (status: MilestoneBundleStatus["status"]) =>
    status === "complete" ? "Complete" : status === "ready" ? "Ready" : "Locked";

  return (
    <div className="detail">
      <div className="line spread">
        <h2>{targetBuild.title}</h2>
        <button type="button" className="quiet" onClick={onEditTarget}>
          Edit Target
        </button>
      </div>
      <p>
        Lv {targetBuild.build.level} {targetBuild.build.ascendClassName || targetBuild.build.className} ·{" "}
        {targetBuild.equippedItemCount} items · {targetBuild.skillGroupCount} skill groups ·{" "}
        {targetBuild.jewelCount} jewels · {targetBuild.passiveNodeCount} nodes
      </p>

      {targetBuild.guideUrl ? (
        <p className="callout">
          {isSafeHttpUrl(targetBuild.guideUrl) ? (
            <a href={targetBuild.guideUrl} target="_blank" rel="noopener noreferrer" className="mono">
              {targetBuild.guideUrl}
            </a>
          ) : (
            <span className="mono">{targetBuild.guideUrl}</span>
          )}
        </p>
      ) : null}

      <button type="button" className="quiet" aria-haspopup="dialog" onClick={onOpenPreset}>
        Guide Preset
      </button>

      <h3 className="callout">Progression notes</h3>
      <p>{targetBuild.guideNotes || "No progression notes saved for this Target Build."}</p>

      {targetBuild.notes ? (
        <details>
          <summary>PoB2 embedded notes</summary>
          <p>{targetBuild.notes}</p>
        </details>
      ) : null}

      <section aria-label="Milestone Bundles">
        <div className="line spread callout">
          <h2>Milestone Bundles</h2>
          <button type="button" className="quiet" onClick={onCreateBundle}>
            + Milestone Bundle
          </button>
        </div>
        {bundles.length === 0 ? (
          <p className="muted">
            No Milestone Bundles configured. Group coupled items, gems, or passive changes that must
            be equipped together.
          </p>
        ) : (
          bundles.map((bundle) => (
            <article key={bundle.id} className="bundle-card">
              <div className="bundle-head">
                <div>
                  <strong>{bundle.name}</strong>{" "}
                  <span className={`bundle-status ${bundle.status}`}>
                    {label(bundle.status)} · {bundle.readyCount}/{bundle.totalCount} matched
                  </span>
                </div>
                <div className="bundle-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => onEditBundle(bundle.id)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => onDeleteBundle(bundle.id)}
                  >
                    Remove
                  </button>
                </div>
              </div>
              {bundle.notes ? <p className="muted">{bundle.notes}</p> : null}
              {bundle.unmetPrerequisites.length > 0 ? (
                <p className="gold">Requires: {bundle.unmetPrerequisites.join(", ")}</p>
              ) : null}
              <ul className="bundle-members">
                {bundle.members.map((member) => (
                  <li key={member.upgradeKey}>
                    <span>{member.label}</span>{" "}
                    <span className="muted">
                      ({member.satisfied ? "Matched" : member.reason})
                    </span>
                  </li>
                ))}
              </ul>
            </article>
          ))
        )}
      </section>

      <details>
        <summary>Guide Preset</summary>
        <p>
          Secret-free Guide Preset export and import arrives in a follow-up update. Personal
          Snapshots and account credentials always stay local.
        </p>
      </details>

      <p className="callout">
        <button type="button" className="text" onClick={onBackToPlan}>
          Back to upgrade plan <Icon name="arrow" />
        </button>
      </p>
    </div>
  );
}
