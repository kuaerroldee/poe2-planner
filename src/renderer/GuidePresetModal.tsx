import { useEffect, useId, useState } from "react";
import type { GuidePresetDestination, GuidePresetFilesApi, ImportGuidePresetResult } from "../shared/guide-preset-api";
import type { PlannerApi, ProfileSummary } from "../shared/planner-api";
import { MAX_TITLE_LENGTH } from "../shared/constants";
import { ModalDialog } from "./ModalDialog";

interface GuidePresetModalProps {
  profile: ProfileSummary;
  profiles: ProfileSummary[];
  exportPreset: PlannerApi["exportGuidePreset"];
  files?: GuidePresetFilesApi;
  onImport(raw: string, destination: GuidePresetDestination): Promise<ImportGuidePresetResult>;
  onClose(): void;
}

export function GuidePresetModal({ profile, profiles, exportPreset, files, onImport, onClose }: GuidePresetModalProps) {
  const titleId = useId();
  const [preview, setPreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [previewError, setPreviewError] = useState("");
  const [raw, setRaw] = useState("");
  const [destination, setDestination] = useState(profile.id);
  const [name, setName] = useState("");
  const [league, setLeague] = useState(profile.league);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    let current = true;
    void exportPreset(profile.id).then((json) => {
      if (current) setPreview(json);
    }).catch((error: unknown) => {
      if (current) setPreviewError(error instanceof Error ? error.message : "Could not prepare the Guide Preset.");
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [exportPreset, profile.id]);

  const creating = destination === "new";
  const destinationName = creating ? name.trim() : profiles.find((entry) => entry.id === destination)?.name;
  const eligible = !!raw.trim() && !!destinationName && (!creating || !!league.trim());
  const locked = busy || review;

  async function run(action: () => Promise<void>, failure: string) {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await action();
    } catch {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalDialog open titleId={titleId} title="Guide Preset" lockClose={busy} onClose={onClose}>
      <section className="preset-summary" aria-label="Guide Preset contents">
        <div>
          <h3>Included</h3>
          <p>Target Build PoB2 export, guide URL and progression notes, Milestone Bundles, and saved slot weights and budgets.</p>
        </div>
        <div>
          <h3>Never Exported</h3>
          <p>Personal Snapshots, POESESSID, Discord webhooks, watch state, and alert history.</p>
        </div>
      </section>
      <section className="preset-section" aria-label="Export Guide Preset">
        {loading ? <p>Preparing JSON preview…</p> : previewError ? <p role="alert">{previewError}</p> : preview === null ? (
          <p>Add a Target Build to preview and export a Guide Preset.</p>
        ) : (
          <>
            <label className="field">
              <span>JSON preview</span>
              <textarea className="input mono" rows={5} value={preview} readOnly />
            </label>
            <div className="line preset-actions">
              <button type="button" className="btn btn-ghost" disabled={locked} onClick={() => void run(async () => {
                await navigator.clipboard.writeText(preview);
                setStatus("Guide Preset JSON copied.");
              }, "Could not copy Guide Preset JSON.")}>Copy JSON</button>
              {files ? (
                <button type="button" className="btn btn-ghost" disabled={locked} onClick={() => void run(async () => {
                  if (await files.save(preview)) setStatus("Guide Preset JSON saved.");
                }, "Could not save Guide Preset JSON.")}>Save JSON</button>
              ) : null}
            </div>
          </>
        )}
      </section>
      <section className="preset-section" aria-label="Import Guide Preset">
        <h3>Import Guide Preset</h3>
        <fieldset className="preset-inputs" disabled={locked}>
          <label className="field">
            <span>Preset JSON to import</span>
            <textarea className="input mono" data-initial-focus rows={4} value={raw}
              onChange={(event) => { setRaw(event.target.value); setError(""); }} />
          </label>
          {files ? (
            <button type="button" className="btn btn-ghost" onClick={() => void run(async () => {
              const content = await files.open();
              if (content !== null) setRaw(content);
            }, "Could not read the file. Choose a UTF-8 JSON file up to 16 MB.")}>Open JSON file</button>
          ) : null}
          <label className="field">
            <span>Import into</span>
            <select className="input" value={destination} onChange={(event) => setDestination(event.target.value)}>
              {profiles.map((entry) => <option key={entry.id} value={entry.id}>{entry.name} · {entry.league}</option>)}
              <option value="new">New profile</option>
            </select>
          </label>
          {creating ? (
            <>
              <label className="field">
                <span>New profile name</span>
                <input className="input" maxLength={MAX_TITLE_LENGTH} value={name}
                  onChange={(event) => setName(event.target.value)} />
              </label>
              <label className="field">
                <span>New profile league</span>
                <input className="input" maxLength={MAX_TITLE_LENGTH} value={league}
                  onChange={(event) => setLeague(event.target.value)} />
              </label>
            </>
          ) : null}
        </fieldset>
        {review ? (
          <div className="callout">
            <p>{creating
              ? <>Create <strong>{destinationName}</strong> with this Guide Preset?</>
              : <>Replace the Target Build, Milestone Bundles, and saved slot weights and budgets in <strong>{destinationName}</strong>?</>}
            </p>
            <div className="line preset-actions">
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setReview(false)}>Back</button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void run(async () => {
                const result = await onImport(raw, creating
                  ? { newProfile: { name: name.trim(), league: league.trim() } }
                  : { profileId: destination });
                if (!result.ok) {
                  setError(result.error);
                  setReview(false);
                }
              }, "Could not import the Guide Preset.")}>Confirm import</button>
            </div>
          </div>
        ) : (
          <button type="button" className="btn btn-primary" disabled={!eligible || busy}
            onClick={() => { setError(""); setStatus(""); setReview(true); }}>Review import</button>
        )}
      </section>
      {error ? <p className="error-banner" role="alert">{error}</p> : null}
      {status ? <p role="status">{status}</p> : null}
    </ModalDialog>
  );
}
