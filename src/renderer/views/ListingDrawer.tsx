import type { Pob2Deltas, VerifyFinalistsResult } from "../../shared/pob2-verifier-api";
import { CopyPob2ItemButton, VerifiedListingChanges, formatVerifiedChange, type VerifyListingSlot } from "./Pob2ListingControls";
import { useEffect, useId, useRef, useState } from "react";
// Direct module imports avoid pulling node:zlib from src/core/pob/codec.ts into Vite's browser bundle.
import { buildOfferRawText } from "../../core/pob/overlay";
import type { MilestoneBundleStatus, UpgradeQueueItem } from "../../core/pob";
import { extractOverlayItemStats } from "../../core/pob/diff/stats";
import {
  currencyShortLabel,
  formatMaxPriceLabel,
  formatPointTotal,
  formatTradeModValue,
  normalizeCurrencyKey,
  preferredStatsForFilter,
  type EconomyRatesSnapshot,
  type SlotFilterConfig,
  type SlotTradeSearchResult,
  type TradeListingOffer
} from "../../core/trade";
import type { SnapshotSummary } from "../../shared/planner-api";
import { Icon } from "../icons";
import { resolveItemArt } from "../item-art";
import { isSafeHttpUrl } from "../ui-helpers";

export interface ListingDrawerProps {
  open: boolean;
  mode: "item" | "bundle";
  item: UpgradeQueueItem | null;
  bundle: MilestoneBundleStatus | null;
  snapshot: SnapshotSummary | null;
  economyRates?: EconomyRatesSnapshot | null;
  filter: SlotFilterConfig | null;
  searchResult: SlotTradeSearchResult | null;
  searching: boolean;
  searchError: string | null;
  busy?: boolean;
  onBack?: () => void;
  onClose: () => void;
  onSearch: (upgradeKey: string, force: boolean) => void;
  onEditFilters: (upgradeKey: string) => void;
  onOpenMemberListings: (upgradeKey: string) => void;
  onMarkBought: (upgradeKey: string, offerId: string) => void;
  onVerifyFinalists?: VerifyListingSlot;
  verificationRevision?: number;
  onCompleteStep: (upgradeKey: string) => void;
  onApplyBundle: (bundleId: string) => void;
}

export function buildOfferPreviewLines(
  offer: TradeListingOffer,
  upgradeKey: string,
  snapshot: SnapshotSummary | null
): Array<{ label: string; value: string }> {
  const lines: Array<{ label: string; value: string }> = [];
  if (snapshot && (upgradeKey.startsWith("gear:") || upgradeKey.startsWith("jewel:"))) {
    const isJewel = upgradeKey.startsWith("jewel:");
    const currentRaw = isJewel
      ? (snapshot.jewels.find((j) => `jewel:${j.nodeId}` === upgradeKey)?.rawText ?? "")
      : (snapshot.items.find((i) => `gear:${i.slot}` === upgradeKey)?.rawText ?? "");
    const oldStats = extractOverlayItemStats(currentRaw);
    const newStats = extractOverlayItemStats(buildOfferRawText(offer));
    const pushDelta = (label: string, delta: number, unit = "") => {
      if (delta === 0) return;
      lines.push({ label, value: `${delta > 0 ? "+" : ""}${delta}${unit}` });
    };
    pushDelta("Fire resistance", newStats.fireResist - oldStats.fireResist, "%");
    pushDelta("Cold resistance", newStats.coldResist - oldStats.coldResist, "%");
    pushDelta("Lightning resistance", newStats.lightningResist - oldStats.lightningResist, "%");
    pushDelta("Chaos resistance", newStats.chaosResist - oldStats.chaosResist, "%");
    pushDelta("Strength", newStats.str - oldStats.str);
    pushDelta("Dexterity", newStats.dex - oldStats.dex);
    pushDelta("Intelligence", newStats.int - oldStats.int);
    pushDelta("Spirit", newStats.spirit - oldStats.spirit);
    pushDelta("Life", newStats.life - oldStats.life);
    pushDelta("Energy Shield", newStats.energyShield - oldStats.energyShield);
  }
  if (typeof offer.dpsDelta === "number" && Number.isFinite(offer.dpsDelta)) {
    lines.push({
      label: "Estimated damage",
      value: `${offer.dpsDelta >= 0 ? "+" : ""}${Math.round(offer.dpsDelta).toLocaleString("en-US")} DPS`
    });
  }
  if (typeof offer.ehpDelta === "number" && Number.isFinite(offer.ehpDelta)) {
    lines.push({
      label: "Estimated effective HP",
      value: `${offer.ehpDelta >= 0 ? "+" : ""}${Math.round(offer.ehpDelta).toLocaleString("en-US")}`
    });
  }
  return lines;
}

export function ListingOfferCard({
  offer,
  filter,
  selectionName,
  selected,
  onSelect,
  verified
}: {
  offer: TradeListingOffer;
  filter: SlotFilterConfig | null;
  selectionName?: string;
  selected?: boolean;
  onSelect?: (offerId: string) => void;
  verified?: Pob2Deltas;
}) {
  const [copied, setCopied] = useState(false);
  const [liveImgFailed, setLiveImgFailed] = useState(false);
  const [localImgFailed, setLocalImgFailed] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setLiveImgFailed(false);
    setLocalImgFailed(false);
  }, [offer.iconUrl, offer.baseType]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const useLive = Boolean(offer.iconUrl) && !liveImgFailed;
  const art = useLive
    ? resolveItemArt(offer.baseType, offer.iconUrl)
    : !localImgFailed
      ? resolveItemArt(offer.baseType)
      : null;
  const preferred = filter ? preferredStatsForFilter(filter) : [];
  const chosen = preferred.filter((key) => (offer.mods[key] ?? 0) > 0);

  const handleCopyWhisper = async () => {
    if (!offer.whisper || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(offer.whisper);
      setCopied(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const bodyContent = (
    <>
      {art ? (
        <img
          className={art.className}
          src={art.src}
          alt=""
          onError={() => {
            if (useLive) {
              setLiveImgFailed(true);
            } else {
              setLocalImgFailed(true);
            }
          }}
        />
      ) : null}
      <div className="listing-body">
        <div className="line spread">
          <strong data-testid="trade-offer-name">{offer.name}</strong>
          {offer.normalizedPriceEx !== null ? (
            offer.priceAmount !== null &&
            offer.priceCurrency &&
            normalizeCurrencyKey(offer.priceCurrency) !== "exalted" ? (
              <b>
                {offer.priceAmount} {currencyShortLabel(offer.priceCurrency)} (≈ {offer.normalizedPriceEx} ex)
              </b>
            ) : (
              <b>{offer.normalizedPriceEx} ex</b>
            )
          ) : offer.priceAmount !== null && offer.priceCurrency ? (
            <b>
              {offer.priceAmount} {currencyShortLabel(offer.priceCurrency)}
            </b>
          ) : null}
        </div>
        <small>
          {offer.baseType || "Item"} · {offer.inPerson ? "In-Person" : "Instant Buyout"}
          {offer.score !== undefined ? ` · ${formatPointTotal(offer.score)}` : ""}
          {offer.itemLevel > 0 ? ` · ilvl ${offer.itemLevel}` : ""}
          {offer.openSockets > 0
            ? ` · ${offer.openSockets} open socket${offer.openSockets === 1 ? "" : "s"}`
            : ""}
        </small>
        {verified ? (
          <span className="socket-badge">
            Verified by PoB2 · {formatVerifiedChange(verified.dps, " DPS")} · {formatVerifiedChange(verified.ehp, " EHP")}
          </span>
        ) : null}
        {offer.runeCredit && offer.runeCredit.creditedDeficits.length > 0 ? (
          <span className="socket-badge">
            Socket credit:{" "}
            {offer.runeCredit.creditedDeficits
              .map((c) => `${c.runeLabel} (+${c.amount} ${c.stat})`)
              .join(", ")}
          </span>
        ) : null}
        <span className="listing-mods">
          {preferred.length > 1 ? (
            <span className="priority-values positive">
              <span className="muted">
                {chosen.length} of {preferred.length} priorities
              </span>
              {chosen.length > 0
                ? " · " + chosen.map((k) => formatTradeModValue(k, offer.mods[k] ?? 0)).join(" · ")
                : ""}
            </span>
          ) : null}
          {offer.modLines.length > 0
            ? offer.modLines.join(" · ")
            : Object.entries(offer.mods)
                .map(([key, value]) => `${value} ${key}`)
                .join(" · ")}
        </span>
      </div>
    </>
  );

  const actionsRow = (
    <div className="listing-actions">
      {isSafeHttpUrl(offer.tradeUrl) ? (
        <a
          href={offer.tradeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="btn btn-sm"
        >
          Open on Trade2 <Icon name="external" />
        </a>
      ) : null}
      <CopyPob2ItemButton offer={offer} />
      {offer.whisper ? (
        <button type="button" className="btn btn-sm" onClick={() => void handleCopyWhisper()}>
          <Icon name={copied ? "check" : "copy"} />
          {copied ? "Copied" : "Copy Whisper"}
        </button>
      ) : null}
    </div>
  );

  return (
    <article className={`listing-card${selected ? " selected" : ""}`}>
      {selectionName && onSelect ? (
        <div className="listing-body">
          <label className="listing-select">
            <input
              type="radio"
              name={selectionName}
              value={offer.id}
              checked={Boolean(selected)}
              onChange={() => onSelect(offer.id)}
            />
            {bodyContent}
          </label>
          {actionsRow}
        </div>
      ) : (
        <>
          {bodyContent}
          {actionsRow}
        </>
      )}
    </article>
  );
}

export function OfferSelectionPanel({
  offers,
  filter,
  upgradeKey,
  snapshot,
  selectionName,
  selectedOfferId,
  onSelectOffer,
  isBundleMember,
  busy,
  onMarkBought,
  onVerifyFinalists,
  verificationRevision,
  showDisclaimer = false
}: {
  offers: TradeListingOffer[];
  filter: SlotFilterConfig | null;
  upgradeKey: string;
  snapshot: SnapshotSummary | null;
  selectionName: string;
  selectedOfferId: string;
  onSelectOffer: (offerId: string) => void;
  isBundleMember: boolean;
  busy: boolean;
  onMarkBought: (upgradeKey: string, offerId: string) => void;
  onVerifyFinalists?: VerifyListingSlot;
  verificationRevision?: number;
  showDisclaimer?: boolean;
}) {
  const context = JSON.stringify([snapshot?.id, upgradeKey, verificationRevision]);
  const contextRef = useRef({ context, revision: 0 });
  if (contextRef.current.context !== context) {
    contextRef.current = { context, revision: contextRef.current.revision + 1 };
  }
  const revision = contextRef.current.revision;
  const [running, setRunning] = useState(false);
  const [verification, setVerification] = useState<{ revision: number; result: VerifyFinalistsResult } | null>(null);
  const result = verification?.revision === revision ? verification.result : null;

  async function verify() {
    if (!snapshot || !onVerifyFinalists || running) return;
    setRunning(true);
    try {
      const result = await onVerifyFinalists(snapshot.id, upgradeKey);
      if (contextRef.current.revision === revision) setVerification({ revision, result });
    } catch {
      if (contextRef.current.revision === revision) setVerification({ revision, result: { status: "failed", message: "PoB2 could not evaluate these listings." } });
    } finally {
      setRunning(false);
    }
  }

  const deltasFor = (offer: TradeListingOffer | null) =>
    offer && result?.status === "ok"
      ? result.listings.find((listing) => listing.offerId === offer.id && listing.itemText === offer.pob2Text)?.deltas
      : undefined;

  const activeOffer = offers.find((o) => o.id === selectedOfferId) ?? offers[0] ?? null;
  const activeDeltas = deltasFor(activeOffer);
  const previewLines = activeOffer
    ? buildOfferPreviewLines(activeOffer, upgradeKey, snapshot)
    : [];

  return (
    <>
      {onVerifyFinalists && snapshot && offers.length ? (
        <div className="pob2-verification">
          <button type="button" className="quiet" onClick={() => void verify()} disabled={running}>
            {running ? "Verifying finalists…" : "Verify finalists"}
          </button>
          {result?.status === "ok" && result.skipped ? (
            <p role="status" className="muted">{result.skipped} {result.skipped === 1 ? "listing needs" : "listings need"} an estimate or manual check in PoB2, for example when item data is missing (refresh listings) or your main skill cannot use that weapon set.</p>
          ) : result && result.status !== "ok" ? (
            <p role="status" className="muted">{result.message} You can still compare estimates and copy items into PoB2.</p>
          ) : null}
        </div>
      ) : null}
      {offers.map((offer) => (
        <ListingOfferCard
          key={offer.id}
          offer={offer}
          filter={filter}
          selectionName={selectionName}
          selected={activeOffer?.id === offer.id}
          onSelect={onSelectOffer}
          verified={deltasFor(offer)}
        />
      ))}
      {activeOffer ? (
        <>
          <h3>
            With {activeOffer.name} <span className="muted">({activeDeltas ? "PoB2 verification" : "local estimate"})</span>
          </h3>
          {isBundleMember ? (
            <p className="muted">
              {activeDeltas
                ? "Verified for this piece alone against your Snapshot. Marking bought collects it for the Milestone Bundle. Apply the set together to equip it."
                : "These gains apply when you equip the full set."}
            </p>
          ) : null}
          {activeDeltas ? (
            <>
              <p className="muted">Compared with the imported Snapshot.</p>
              <VerifiedListingChanges deltas={activeDeltas} />
            </>
          ) : previewLines.length > 0 ? (
            <dl className="fields">
              {previewLines.map((line) => (
                <div key={line.label}>
                  <dt>{line.label}</dt>
                  <dd>{line.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          <div className="panel-bottom">
            <button
              type="button"
              className="action"
              disabled={busy}
              onClick={() => onMarkBought(upgradeKey, activeOffer.id)}
            >
              Mark {activeOffer.name} bought <Icon name="check" />
            </button>
          </div>
          {showDisclaimer ? (
            <p className="callout muted">
              Recording a purchase only updates this local plan. It won&apos;t buy or equip
              anything in the game.
            </p>
          ) : null}
        </>
      ) : null}
    </>
  );
}

export function ListingDrawer({
  open,
  mode,
  item,
  bundle,
  snapshot,
  economyRates = null,
  filter,
  searchResult,
  searching,
  searchError,
  busy = false,
  onBack,
  onClose,
  onSearch,
  onEditFilters,
  onOpenMemberListings,
  onMarkBought,
  onVerifyFinalists,
  verificationRevision,
  onCompleteStep,
  onApplyBundle
}: ListingDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [selectedOfferId, setSelectedOfferId] = useState<string>("");

  const offers = searchResult?.rankedOffers ?? [];

  useEffect(() => {
    setSelectedOfferId("");
  }, [item?.key]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      dialog.querySelector<HTMLElement>("h2")?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleClose = () => onClose();
    dialog.addEventListener("close", handleClose);
    const handleClick = (event: MouseEvent) => {
      if (event.target === dialog && event.clientX < dialog.getBoundingClientRect().left) {
        dialog.close();
      }
    };
    dialog.addEventListener("click", handleClick);
    return () => {
      dialog.removeEventListener("close", handleClose);
      dialog.removeEventListener("click", handleClick);
    };
  }, [onClose]);

  const isBundleView = mode === "bundle" && bundle !== null;
  const isGear =
    !isBundleView && item !== null && (item.subKind === "equipment" || item.subKind === "jewel");

  const title = isBundleView
    ? bundle.name
    : item
      ? isGear
        ? `${item.slot} listings`
        : item.title
      : "Details";

  return (
    <dialog ref={dialogRef} className="drawer-dialog" aria-labelledby={titleId}>
      <div className="panel-head line">
        {onBack ? (
          <button type="button" className="icon-btn" aria-label="Back" onClick={onBack}>
            <Icon name="back" />
          </button>
        ) : null}
        <h2 id={titleId} tabIndex={-1}>
          {title}
        </h2>
        <button
          type="button"
          className="icon-btn"
          aria-label="Close"
          onClick={() => dialogRef.current?.close()}
        >
          <Icon name="close" />
        </button>
      </div>

      {isBundleView && bundle ? (
        <>
          <p>{bundle.notes || "Collect coupled pieces before applying them together."}</p>
          <h3>
            {bundle.collectedCount ?? bundle.readyCount} of {bundle.totalCount} pieces collected
          </h3>
          <dl className="fields materials">
            {bundle.members.map((member) => {
              const isSearchableMember =
                member.upgradeKey.startsWith("gear:") || member.upgradeKey.startsWith("jewel:");
              return (
                <div key={member.upgradeKey}>
                  <dt>
                    <strong>{member.collectedLabel || member.label}</strong>
                    <div className="muted" style={{ fontSize: "0.85rem" }}>
                      {member.reason}
                    </div>
                  </dt>
                  <dd>
                    {member.satisfied ? (
                      <span className="positive">Equipped</span>
                    ) : member.collected ? (
                      <span className="positive">Collected</span>
                    ) : isSearchableMember ? (
                      <button
                        type="button"
                        className="text"
                        aria-label={`View listings, ${member.label}`}
                        onClick={() => onOpenMemberListings(member.upgradeKey)}
                      >
                        View listings
                      </button>
                    ) : (
                      <span className="muted">With swap</span>
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
          <p>
            {bundle.remainingCostEx === 0
              ? "All collectible pieces ready."
              : bundle.remainingCostEx !== null && bundle.remainingCostEx !== undefined
                ? `${Number(bundle.remainingCostEx.toFixed(1))} ex remaining`
                : "Adjust Trade filters to price the remaining pieces."}
            {bundle.passiveRespecNodes && bundle.passiveRespecNodes > 0
              ? ` · ${bundle.passiveRespecNodes} passive ${
                  bundle.passiveRespecNodes === 1 ? "refund" : "refunds"
                }${
                  bundle.passiveRespecGold
                    ? ` (~${bundle.passiveRespecGold.toLocaleString("en-US")} gold est.)`
                    : ""
                }`
              : ""}
          </p>
          {bundle.unmetPrerequisites.length > 0 ? (
            <p className="gold">Requires: {bundle.unmetPrerequisites.join(", ")}</p>
          ) : null}
          <div className="panel-bottom">
            {bundle.canApplyTogether ? (
              <button
                type="button"
                className="action"
                disabled={busy}
                onClick={() => onApplyBundle(bundle.id)}
              >
                Apply set together <Icon name="arrow" />
              </button>
            ) : (
              <p className="line muted">
                <Icon name="lock" /> Full swap locked until all pieces are collected and
                prerequisites are met.
              </p>
            )}
          </div>
        </>
      ) : item && isGear ? (
        <>
          <p>{item.summary}</p>
          <div className="line spread listing-tools">
            <button type="button" className="quiet" onClick={() => onEditFilters(item.key)}>
              <Icon name="filter" /> Edit search filters
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={searching}
              onClick={() => onSearch(item.key, true)}
            >
              <Icon name="sync" /> {searching ? "Searching…" : "Refresh"}
            </button>
          </div>
          {searchError ? (
            <div className="error-banner" role="alert">
              {searchError}
            </div>
          ) : null}
          {searchResult ? (
            <>
              <p className="muted">
                {offers.length} {offers.length === 1 ? "match" : "matches"}
                {filter ? (() => {
                  const maxLabel = formatMaxPriceLabel(filter, economyRates);
                  return maxLabel ? ` · Max ${maxLabel}` : "";
                })() : ""}
              </p>
              {filter?.customAffixes?.length ? (
                <p className="muted">
                  Affixes:{" "}
                  {filter.customAffixes
                    .map((affix) =>
                      affix.min !== null ? `${affix.text} (min ${affix.min})` : affix.text
                    )
                    .join(" · ")}
                </p>
              ) : null}
              {searchResult.priceComparison.text ? (
                <p className="order-note">{searchResult.priceComparison.text}</p>
              ) : null}
              {searchResult.warnings.length > 0 ? (
                <p className="warn-note">{searchResult.warnings.join(" ")}</p>
              ) : null}
              {offers.length === 0 ? (
                <p className="empty">
                  No Acceptable Items match these filters. Adjust minimums or include In-Person
                  listings in Trade.
                </p>
              ) : (
                <OfferSelectionPanel
                  offers={offers}
                  filter={filter}
                  upgradeKey={item.key}
                  snapshot={snapshot}
                  selectionName="listing-drawer"
                  selectedOfferId={selectedOfferId}
                  onSelectOffer={setSelectedOfferId}
                  isBundleMember={Boolean(item.bundleId)}
                  busy={busy}
                  onMarkBought={onMarkBought}
                  onVerifyFinalists={onVerifyFinalists}
                  verificationRevision={verificationRevision}
                  showDisclaimer
                />
              )}
            </>
          ) : (
            <p className="muted callout">
              {searching
                ? "Fetching Acceptable Items from PoE 2 Trade…"
                : "Click Refresh to query PoE 2 Trade for this slot."}
            </p>
          )}
        </>
      ) : item ? (
        <>
          <p>{item.summary}</p>
          {item.materials && item.materials.length > 0 ? (
            <dl className="fields materials">
              {item.materials.map((mat) => {
                const art = resolveItemArt(mat.name);
                return (
                  <div key={mat.name}>
                    <dt className="line">
                      {art ? <img className={art.className} src={art.src} alt="" /> : null}
                      <span>
                        {mat.quantity && mat.quantity > 1
                          ? `${mat.quantity}× ${mat.name}`
                          : mat.name}
                      </span>
                    </dt>
                    <dd>{mat.costEx !== null ? `${mat.costEx} ex` : "Price unavailable"}</dd>
                  </div>
                );
              })}
            </dl>
          ) : null}
          {item.estimatedCostEx !== null && item.estimatedCostEx !== undefined ? (
            <dl className="fields">
              <div>
                <dt>Estimated cost</dt>
                <dd>{item.estimatedCostEx} ex</dd>
              </div>
            </dl>
          ) : null}
          {item.details.length > 0 ? (
            <ol>
              {item.details.map((line, idx) => (
                <li key={idx}>{line}</li>
              ))}
            </ol>
          ) : null}
          <div className="panel-bottom">
            <button
              type="button"
              className="action"
              disabled={busy}
              onClick={() => onCompleteStep(item.key)}
            >
              Mark complete <Icon name="check" />
            </button>
          </div>
        </>
      ) : null}
    </dialog>
  );
}
