import { CopyPob2ItemButton } from "./Pob2ListingControls";
import { useId, useRef, useState } from "react";
import { currencyShortLabel } from "../../core/trade";
import { MAX_WATCH_CAP } from "../../core/watcher/watcher";
import type { LiveAlert, LiveAlertsApi, LiveAlertsState } from "../../shared/live-alerts-api";
import { ModalDialog } from "../ModalDialog";
import { resolveItemArt } from "../item-art";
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
  state, api, open, waitingKeys, onClose, onSetup, onVerifyTradeSession, onBought
}: {
  state: LiveAlertsState | null;
  waitingKeys: string[];
  api: LiveAlertsApi;
  open: boolean;
  onClose: () => void;
  onSetup: () => void;
  onVerifyTradeSession?: () => void;
  onBought: (id: string) => Promise<void>;
}) {
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const watchSummary = useRef<HTMLParagraphElement>(null);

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

  const bySlot = new Map<string, LiveAlert[]>();
  for (const alert of state?.alerts ?? []) {
    const group = bySlot.get(alert.upgradeKey);
    if (group) group.push(alert);
    else bySlot.set(alert.upgradeKey, [alert]);
  }
  for (const matches of bySlot.values()) {
    matches.sort((a, b) => (a.offer.normalizedPriceEx ?? Infinity) - (b.offer.normalizedPriceEx ?? Infinity));
  }

  function renderAlert({ id, upgradeKey, slot, offer, statChanges }: LiveAlert) {
    const waiting = waitingKeys.includes(upgradeKey);
    const art = resolveItemArt(offer.baseType, offer.iconUrl);
    const priceLabel =
      offer.normalizedPriceEx !== null
        ? `${offer.normalizedPriceEx} ex`
        : offer.priceAmount !== null && offer.priceCurrency
          ? `${offer.priceAmount} ${currencyShortLabel(offer.priceCurrency)}`
          : "Unpriced";
    return (
      <article key={id} className="live-alert-card">
        <div className="line">
          {art ? <img className={art.className} src={art.src} alt="" /> : null}
          <div>
            <p className="muted">{slot} · {offer.inPerson ? "In Person" : "Instant Buyout"}</p>
            <h3>{offer.name}</h3>
          </div>
        </div>
        <p>{priceLabel} · {offer.score} estimated points</p>
        {offer.modLines.length || statChanges.length ? <details><summary>Item modifiers</summary>
          <ul>{offer.modLines.map((mod, index) => <li key={index}>{mod}</li>)}</ul>
          {statChanges.length ? <p>Estimated change: {statChanges.join(", ")}</p> : null}
        </details> : null}
        {waiting ? null : <p className="muted">This slot is not waiting for an upgrade in your local plan.</p>}
        <div className="listing-actions">
          <a className="quiet" href={offer.tradeUrl} target="_blank" rel="noreferrer">
            <Icon name="external" /> Open on Trade2
          </a>
          <CopyPob2ItemButton offer={offer} />
          {offer.whisper ? <button className="quiet" type="button" disabled={busy}
            onClick={() => void run(async () => navigator.clipboard.writeText(offer.whisper), "Whisper copied.")}>
            Copy Whisper
          </button> : null}
          {waiting ? <button className="quiet" type="button" disabled={busy}
            onClick={() => void run(async () => {
              await onBought(id);
              watchSummary.current?.focus();
            })}>Mark Bought</button> : null}
          <button className="quiet" type="button" disabled={busy}
            onClick={() => void run(async () => {
              await api.dismissLiveAlert(id);
              watchSummary.current?.focus();
            })}>Dismiss</button>
        </div>
      </article>
    );
  }

  return (
    <ModalDialog open={open} titleId={titleId} title="Live Alerts" drawer onClose={onClose}>
      {state ? (
        <>
          <div className="alerts-settings">
            <p ref={watchSummary} data-initial-focus tabIndex={-1}>
              {state.activeCount} of {state.settings.maxWatches} watches active
              {state.paused ? " (paused)" : state.pendingCount ? ` (${state.pendingCount} connecting…)` : ""}
            </p>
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
          {state.paused ? (
            <div className="notice" role="status">
              <span>All watches are paused for this session from the system tray. Saved slot watch settings are unchanged.</span>
              <button className="quiet" type="button" disabled={busy}
                onClick={() => void run(async () => {
                  await api.resumeAllLiveWatches();
                  watchSummary.current?.focus();
                })}>
                Resume All Watches
              </button>
            </div>
          ) : null}
          {state.session === "challenge" ? (
            <div className="notice" role="alert">
              <span>Trade2 requires Cloudflare verification. Live Search watches are paused.</span>
              <button className="quiet" type="button" onClick={onVerifyTradeSession ?? onSetup}>
                Verify Trade2 Session
              </button>
            </div>
          ) : state.session !== "ready" ? (
            <div className="notice">
              <span>{state.session === "expired"
                ? onVerifyTradeSession
                  ? "Session expired. Sign in via Verify Trade2 Session or update POESESSID in Setup Wizard."
                  : "Session expired. Update POESESSID in Setup Wizard."
                : onVerifyTradeSession
                  ? "Sign in via Verify Trade2 Session or add POESESSID in Setup Wizard to activate Live Search."
                  : "Add POESESSID in Setup Wizard to activate Live Search."}</span>
              {onVerifyTradeSession ? (
                <button className="quiet" type="button" onClick={onVerifyTradeSession}>
                  Verify Trade2 Session
                </button>
              ) : null}
              <button className="quiet" type="button" onClick={onSetup}>Open Setup Wizard</button>
            </div>
          ) : null}
          {!state.paused && state.session === "ready" && state.lastError ? (
            <p className="error-banner" role="alert">{state.lastError}</p>
          ) : null}
          {message ? <p role={error ? "alert" : "status"}>{message}</p> : null}
          {state.alerts.length ? (
            <ol className="live-alert-list">
              {[...bySlot].map(([key, [best, ...others]]) => best ? (
                <li key={key}>
                  {renderAlert(best)}
                  {others.length ? <details>
                    <summary>{others.length} more {best.slot} {others.length === 1 ? "match" : "matches"}</summary>
                    {others.map(renderAlert)}
                  </details> : null}
                </li>
              ) : null)}
            </ol>
          ) : <p className="muted">No new matches for your watches.</p>}
        </>
      ) : <p role="status">Loading alerts…</p>}
    </ModalDialog>
  );
}
