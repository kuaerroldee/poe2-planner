import { useId, useState } from "react";
import { MAX_WATCH_CAP } from "../../core/watcher/watcher";
import type { LiveAlertsApi, LiveAlertsState } from "../../shared/live-alerts-api";
import { ModalDialog } from "../ModalDialog";
import { Icon } from "../icons";

export function playAlertChime(): void {
  try {
    const context = new AudioContext();
    const tone = context.createOscillator();
    const envelope = context.createGain();
    const now = context.currentTime;
    tone.frequency.value = 660;
    envelope.gain.setValueAtTime(0, now);
    envelope.gain.linearRampToValueAtTime(0.08, now + 0.015);
    envelope.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    tone.connect(envelope);
    envelope.connect(context.destination);
    tone.onended = () => { void context.close().catch(() => undefined); };
    tone.start(now);
    tone.stop(now + 0.17);
  } catch {
    // Audio may be unavailable. The alert remains visible.
  }
}

export function LiveAlertsDrawer({
  state, api, open, onClose, onSetup, onBought
}: {
  state: LiveAlertsState | null;
  api: LiveAlertsApi;
  open: boolean;
  onClose: () => void;
  onSetup: () => void;
  onBought: (id: string) => Promise<void>;
}) {
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);

  async function run(action: () => Promise<unknown>, success = "") {
    setBusy(true);
    setMessage("");
    setError(false);
    try {
      await action();
      setMessage(success);
    } catch {
      setError(true);
      setMessage("Could not complete this action. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalDialog open={open} titleId={titleId} title="Live Alerts" drawer onClose={onClose}>
      {state ? (
        <>
          <div className="alerts-settings">
            <p data-initial-focus tabIndex={-1}>{state.activeCount} of {state.settings.maxWatches} watches active</p>
            <label className="option">
              Watch limit
              <select className="input" value={state.settings.maxWatches} disabled={busy}
                onChange={(event) => {
                  const maxWatches = Number(event.currentTarget.value);
                  void run(() => api.saveLiveAlertSettings({ ...state.settings, maxWatches }));
                }}>
                {Array.from({ length: MAX_WATCH_CAP }, (_, index) => index + 1).map((cap) =>
                  <option key={cap} value={cap}>{cap}</option>
                )}
              </select>
            </label>
            <label className="option">
              Audio chime
              <input type="checkbox" checked={state.settings.chime} disabled={busy}
                onChange={(event) => {
                  const chime = event.currentTarget.checked;
                  void run(() => api.saveLiveAlertSettings({ ...state.settings, chime }));
                }} />
            </label>
          </div>
          {state.session !== "ready" ? (
            <div className="notice">
              <span>{state.session === "expired"
                ? "Session expired. Update POESESSID in Setup Wizard."
                : "Add POESESSID in Setup Wizard to activate Live Search."}</span>
              <button className="quiet" type="button" onClick={onSetup}>Open Setup Wizard</button>
            </div>
          ) : null}
          {message ? <p role={error ? "alert" : "status"}>{message}</p> : null}
          {state.alerts.length ? (
            <ol className="live-alert-list">
              {state.alerts.map(({ id, slot, offer }) => (
                <li key={id}>
                  <p className="muted">{slot} · {offer.inPerson ? "In Person" : "Instant Buyout"}</p>
                  <h3>{offer.name}</h3>
                  <p>{offer.normalizedPriceEx} ex · {offer.score} estimated points</p>
                  {offer.modLines.length ? <details><summary>Item modifiers</summary>
                    <ul>{offer.modLines.map((mod, index) => <li key={index}>{mod}</li>)}</ul>
                  </details> : null}
                  <div className="listing-actions">
                    <a className="quiet" href={offer.tradeUrl} target="_blank" rel="noreferrer">
                      <Icon name="external" /> Open on Trade2
                    </a>
                    {offer.whisper ? <button className="quiet" type="button" disabled={busy}
                      onClick={() => void run(async () => navigator.clipboard.writeText(offer.whisper), "Whisper copied.")}>
                      Copy Whisper
                    </button> : null}
                    <button className="quiet" type="button" disabled={busy}
                      onClick={() => void run(() => onBought(id))}>Mark Bought</button>
                    <button className="quiet" type="button" disabled={busy}
                      onClick={() => void run(() => api.dismissLiveAlert(id))}>Dismiss</button>
                  </div>
                </li>
              ))}
            </ol>
          ) : <p className="muted">No new matches for your watches.</p>}
        </>
      ) : <p role="status">Loading alerts…</p>}
    </ModalDialog>
  );
}
