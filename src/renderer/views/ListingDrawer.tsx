import { useEffect, useId, useRef, useState } from "react";
import type { MilestoneBundleStatus, UpgradeQueueItem } from "../../core/pob";
import {
  formatPointTotal,
  formatTradeModValue,
  preferredStatsForFilter,
  type SlotFilterConfig,
  type SlotTradeSearchResult,
  type TradeListingOffer
} from "../../core/trade";
import { Icon } from "../icons";
import { resolveItemArt } from "../item-art";
import { isSafeHttpUrl } from "../ui-helpers";

export interface ListingDrawerProps {
  open: boolean;
  item: UpgradeQueueItem | null;
  bundle: MilestoneBundleStatus | null;
  filter: SlotFilterConfig | null;
  searchResult: SlotTradeSearchResult | null;
  searching: boolean;
  searchError: string | null;
  onClose: () => void;
  onSearch: (upgradeKey: string, force: boolean) => void;
  onEditFilters: (upgradeKey: string) => void;
}

export function ListingOfferCard({
  offer,
  filter
}: {
  offer: TradeListingOffer;
  filter: SlotFilterConfig | null;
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

  return (
    <article className="listing-card">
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
            <b>{offer.normalizedPriceEx} ex</b>
          ) : offer.priceAmount !== null && offer.priceCurrency ? (
            <b>
              {offer.priceAmount} {offer.priceCurrency}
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
          {offer.whisper ? (
            <button type="button" className="btn btn-sm" onClick={() => void handleCopyWhisper()}>
              <Icon name={copied ? "check" : "copy"} />
              {copied ? "Copied" : "Copy Whisper"}
            </button>
          ) : null}
        </div>
      </div>
    </article>
  );
}

export function ListingDrawer({
  open,
  item,
  bundle,
  filter,
  searchResult,
  searching,
  searchError,
  onClose,
  onSearch,
  onEditFilters
}: ListingDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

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

  const isGear =
    item !== null &&
    !item.bundleLocked &&
    (item.subKind === "equipment" || item.subKind === "jewel");

  const title = item
    ? item.bundleLocked && bundle
      ? bundle.name
      : isGear
        ? `${item.slot} listings`
        : item.title
    : "Details";

  return (
    <dialog ref={dialogRef} className="drawer-dialog" aria-labelledby={titleId}>
      <div className="panel-head line">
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

      {item && item.bundleLocked && bundle ? (
        <>
          <p>{bundle.notes || "Complete prerequisites before equipping coupled bundle pieces."}</p>
          <h3>
            {bundle.readyCount} of {bundle.totalCount} matched
          </h3>
          {bundle.unmetPrerequisites.length > 0 ? (
            <p className="gold">Requires: {bundle.unmetPrerequisites.join(", ")}</p>
          ) : null}
          <ul className="bundle-members">
            {bundle.members.map((member) => (
              <li key={member.upgradeKey}>
                <strong>{member.label}</strong>{" "}
                <span className="muted">— {member.satisfied ? "Matched" : member.reason}</span>
              </li>
            ))}
          </ul>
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
                {searchResult.rankedOffers.length}{" "}
                {searchResult.rankedOffers.length === 1 ? "match" : "matches"}
                {filter?.maxPriceEx !== null && filter?.maxPriceEx !== undefined
                  ? ` · Max ${filter.maxPriceEx} ex`
                  : ""}
              </p>
              {searchResult.priceComparison.text ? (
                <p className="order-note">{searchResult.priceComparison.text}</p>
              ) : null}
              {searchResult.warnings.length > 0 ? (
                <p className="warn-note">{searchResult.warnings.join(" ")}</p>
              ) : null}
              {searchResult.rankedOffers.length === 0 ? (
                <p className="empty">
                  No Acceptable Items match these filters. Adjust minimums or include In-Person
                  listings in Trade.
                </p>
              ) : (
                searchResult.rankedOffers.map((offer) => (
                  <ListingOfferCard key={offer.id} offer={offer} filter={filter} />
                ))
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
        </>
      ) : null}
    </dialog>
  );
}
