import type { VerifyListingSlot } from "./Pob2ListingControls";
import { useEffect, useRef, useState } from "react";
import type { LocalOverlaySummary, UpgradePlan } from "../../core/pob";
import {
  TRADE_STAT_META,
  currencyShortLabel,
  deriveSlotTradeDefaults,
  formatPointTotal,
  formatTradeModValue,
  formatTradeStatLabel,
  normalizeCurrencyKey,
  normalizePriceToExalted,
  resolveMaxPriceEx,
  type CustomAffixFilter,
  type EconomyRatesSnapshot,
  type SlotFilterConfig,
  type SlotTradeSearchResult,
  type TradeCatalogStatEntry,
  type TradePriceCurrency,
  type TradeRankingMode,
  type TradeShowFirst,
  type TradeStatKey
} from "../../core/trade";
import {
  MAX_FILTER_ITEM_LEVEL,
  MAX_FILTER_PRICE_EX,
  MAX_FILTER_SOCKETS,
  MAX_FILTER_STAT_VALUE,
  TRADE_PRICE_CURRENCIES
} from "../../shared/constants";
import type { SnapshotSummary } from "../../shared/planner-api";
import { Icon } from "../icons";
import { findActiveCollectedPiece, formatUpgradeSlotLabel } from "../ui-helpers";
import { OfferSelectionPanel } from "./ListingDrawer";

function buildMaxPricePatch(
  currency: TradePriceCurrency,
  rawAmount: number | null,
  rates: EconomyRatesSnapshot | null
): Pick<SlotFilterConfig, "maxPriceCurrency" | "maxPriceAmount" | "maxPriceEx"> {
  if (rawAmount === null) {
    return { maxPriceCurrency: currency, maxPriceAmount: null, maxPriceEx: null };
  }
  const bounded = Math.min(MAX_FILTER_PRICE_EX, Math.max(0, rawAmount));
  if (currency === "exalted") {
    return { maxPriceCurrency: "exalted", maxPriceAmount: bounded, maxPriceEx: bounded };
  }
  const unitRate = normalizePriceToExalted(1, currency, rates);
  const maxPriceAmount =
    unitRate !== null
      ? Math.min(bounded, Math.floor((MAX_FILTER_PRICE_EX / unitRate) * 100) / 100)
      : bounded;
  const maxPriceEx = resolveMaxPriceEx(
    { maxPriceCurrency: currency, maxPriceAmount, maxPriceEx: null },
    rates
  );
  return { maxPriceCurrency: currency, maxPriceAmount, maxPriceEx };
}

export interface TradeEditorViewProps {
  upgradePlan: UpgradePlan | null;
  snapshot: SnapshotSummary | null;
  economyRates?: EconomyRatesSnapshot | null;
  localOverlay: LocalOverlaySummary | null;
  selectedKey: string;
  slotFilters: Record<string, SlotFilterConfig>;
  slotSearchResults: Record<string, SlotTradeSearchResult>;
  searching: boolean;
  searchError: string | null;
  busy?: boolean;
  livePausedKeys?: string[];
  onResumeWatch?: (key: string) => void;
  onSelectSlot: (upgradeKey: string) => void;
  onSaveFilter: (
    upgradeKey: string,
    patch: Partial<SlotFilterConfig>,
    fallbackFilter: SlotFilterConfig
  ) => void;
  onResetFilter: (upgradeKey: string, defaultFilter: SlotFilterConfig) => void;
  onSearchSlot: (upgradeKey: string, force: boolean) => void;
  onMarkBought: (upgradeKey: string, offerId: string) => void;
  onVerifyFinalists?: VerifyListingSlot;
  verificationRevision?: number;
  onSearchTradeStats?: (query: string) => Promise<TradeCatalogStatEntry[]>;
  onBackToPlan: () => void;
}

export function TradeEditorView({
  upgradePlan,
  snapshot,
  economyRates = null,
  localOverlay,
  selectedKey,
  slotFilters,
  slotSearchResults,
  searching,
  searchError,
  busy = false,
  livePausedKeys,
  onResumeWatch,
  onSelectSlot,
  onSaveFilter,
  onResetFilter,
  onSearchSlot,
  onMarkBought,
  onVerifyFinalists,
  verificationRevision,
  onSearchTradeStats,
  onBackToPlan
}: TradeEditorViewProps) {
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [hoverExampleStat, setHoverExampleStat] = useState<TradeStatKey | null>(null);
  const [minDrafts, setMinDrafts] = useState<Partial<Record<TradeStatKey, string>>>({});
  const [selectedOfferId, setSelectedOfferId] = useState<string>("");
  const [affixQuery, setAffixQuery] = useState<string>("");
  const [affixSuggestions, setAffixSuggestions] = useState<TradeCatalogStatEntry[]>([]);
  const affixSearchSeqRef = useRef(0);
  const listRef = useRef<HTMLOListElement | null>(null);
  const filtersHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const resultsHeadingRef = useRef<HTMLHeadingElement | null>(null);

  const searchableItems =
    upgradePlan?.queue.filter((i) => i.subKind === "equipment" || i.subKind === "jewel") ?? [];
  const activeKey =
    searchableItems.find((item) => item.key === selectedKey)?.key ?? searchableItems[0]?.key ?? "";

  useEffect(() => {
    setMinDrafts({});
    setHoverExampleStat(null);
    setSelectedOfferId("");
    setAffixQuery("");
    setAffixSuggestions([]);
    affixSearchSeqRef.current += 1;
  }, [activeKey]);

  useEffect(() => {
    if (!onSearchTradeStats || !affixQuery.trim()) {
      setAffixSuggestions([]);
      return;
    }
    const seq = ++affixSearchSeqRef.current;
    const timer = window.setTimeout(() => {
      void onSearchTradeStats(affixQuery)
        .then((results) => {
          if (affixSearchSeqRef.current === seq) {
            setAffixSuggestions(results);
          }
        })
        .catch(() => {
          if (affixSearchSeqRef.current === seq) {
            setAffixSuggestions([]);
          }
        });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [affixQuery, onSearchTradeStats]);

  const collectedSelected = findActiveCollectedPiece(
    localOverlay?.collectedByKey,
    upgradePlan,
    selectedKey
  );
  const equippedSelected = Boolean(
    selectedKey && localOverlay?.equippedKeys.includes(selectedKey)
  );
  const isPurchasedSelected = Boolean(selectedKey && (equippedSelected || collectedSelected));

  if (isPurchasedSelected) {
    const label = formatUpgradeSlotLabel(selectedKey);
    const showInPicker = !searchableItems.some((entry) => entry.key === selectedKey);
    return (
      <>
        <div className="heading line spread">
          <h1>Trade search</h1>
          <label className="line slot-picker">
            Slot
            <span className="filter line">
              <select
                id="trade-slot"
                aria-label="Slot"
                value={selectedKey}
                onChange={(event) => onSelectSlot(event.target.value)}
              >
                {showInPicker ? <option value={selectedKey}>{label}</option> : null}
                {searchableItems.map((entry) => (
                  <option key={entry.key} value={entry.key}>
                    {entry.slot}
                  </option>
                ))}
              </select>
              <Icon name="down" />
            </span>
          </label>
        </div>
        <section className="purchased">
          <h2>{collectedSelected ? `${collectedSelected.name} collected` : `${label} complete`}</h2>
          <p className="callout">
            {collectedSelected
              ? `${label} is collected for its Milestone Bundle · Watch paused while collected.`
              : "This slot is complete in your local plan · Watch paused while complete."}
          </p>
          <button type="button" className="text" onClick={onBackToPlan}>
            Back to upgrade plan <Icon name="arrow" />
          </button>
        </section>
      </>
    );
  }

  if (!upgradePlan || searchableItems.length === 0) {
    return (
      <div className="detail">
        <section className="empty-state">
          <h2>No searchable gear upgrades yet</h2>
          <p>
            Import a PoB2 Snapshot and Target Build to configure per-slot Trade2 search filters and
            Acceptable Item ranking.
          </p>
          <button type="button" className="quiet" onClick={onBackToPlan}>
            Back to upgrade plan <Icon name="arrow" />
          </button>
        </section>
      </div>
    );
  }

  const activeItem =
    searchableItems.find((item) => item.key === selectedKey) ?? searchableItems[0]!;
  const defaults = deriveSlotTradeDefaults(activeItem, upgradePlan.hardDeficits);
  const filter = slotFilters[activeItem.key] ?? defaults.defaultFilter;
  const searchResult = slotSearchResults[activeItem.key] ?? null;

  const updateFilter = (patch: Partial<SlotFilterConfig>) => {
    onSaveFilter(activeItem.key, patch, filter);
  };

  const toggleRankingMode = (mode: Exclude<TradeRankingMode, "">, checked: boolean) => {
    if (!checked) {
      updateFilter({ rankingMode: "" });
      return;
    }
    if (mode === "priorities") {
      let nextPriorities = filter.priorities;
      if (nextPriorities.length === 0) {
        const [a, b] = defaults.samplePriorities;
        if (filter.showFirst !== "price" && filter.showFirst !== a && a) {
          nextPriorities = [filter.showFirst, a];
        } else {
          nextPriorities = [a, b].filter((k): k is TradeStatKey => Boolean(k));
        }
      }
      updateFilter({ rankingMode: "priorities", priorities: nextPriorities });
      return;
    }
    updateFilter({ rankingMode: "score" });
  };

  const movePriority = (from: number, to: number) => {
    if (to < 0 || to >= filter.priorities.length || from === to) return;
    const next = [...filter.priorities];
    const [moved] = next.splice(from, 1);
    if (!moved) return;
    next.splice(to, 0, moved);
    updateFilter({ priorities: next });
  };

  const removePriority = (index: number) => {
    const next = filter.priorities.filter((_, i) => i !== index);
    updateFilter({ priorities: next });
  };

  const addPriority = (statKey: TradeStatKey) => {
    if (filter.priorities.includes(statKey)) return;
    updateFilter({ priorities: [...filter.priorities, statKey] });
  };

  const remainingPriorities = defaults.statKeys.filter((k) => !filter.priorities.includes(k));
  const exampleKey =
    (hoverExampleStat && defaults.statKeys.includes(hoverExampleStat)
      ? hoverExampleStat
      : null) ??
    defaults.samplePriorities[0] ??
    defaults.statKeys[0];
  const examplePoints = exampleKey
    ? Math.round(10 * (filter.weights[exampleKey] ?? 0))
    : 0;

  const orderHelpText = (() => {
    if (filter.rankingMode === "priorities") {
      if (filter.priorities.length === 0) {
        return "Showing the lowest price first until you add a priority.";
      }
      if (filter.priorities.length === 1) {
        return "Add another stat to drag them into order.";
      }
      return "Drag to reorder. Items with more of your stats come first. Ties follow your order, then price.";
    }
    if (filter.rankingMode === "score" && exampleKey) {
      return `${formatTradeModValue(exampleKey, 10)} is worth ${formatPointTotal(examplePoints)}. Highest total first.`;
    }
    return "Set a minimum to require a stat.";
  })();

  const handleRowPointerDown = (
    event: React.PointerEvent<HTMLDivElement>,
    fromIndex: number
  ) => {
    if (
      filter.priorities.length < 2 ||
      !event.isPrimary ||
      event.button !== 0 ||
      (event.target as HTMLElement).closest("button")
    ) {
      return;
    }
    if (event.pointerType === "touch" && !(event.target as HTMLElement).closest(".drag-handle")) {
      return;
    }
    const list = listRef.current;
    if (!list) return;

    event.preventDefault();
    const pointerId = event.pointerId;
    const rows = [...list.querySelectorAll<HTMLDivElement>(".priority-row")];
    list.setPointerCapture?.(pointerId);
    setDraggingIndex(fromIndex);

    let targetIndex = fromIndex;
    const onMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      const rect = list.getBoundingClientRect();
      if (
        moveEvent.clientX < rect.left ||
        moveEvent.clientX > rect.right ||
        moveEvent.clientY < rect.top ||
        moveEvent.clientY > rect.bottom
      ) {
        targetIndex = fromIndex;
        return;
      }
      let nextIndex = Math.max(0, rows.length - 1);
      for (let i = 0; i < rows.length; i += 1) {
        const rowRect = rows[i]!.getBoundingClientRect();
        if (moveEvent.clientY < rowRect.top + rowRect.height / 2) {
          nextIndex = i;
          break;
        }
      }
      targetIndex = Math.max(0, Math.min(filter.priorities.length - 1, nextIndex));
    };
    const cleanup = (commit: boolean) => {
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", onCancel);
      document.removeEventListener("keydown", onKeyDown);
      if (list.hasPointerCapture?.(pointerId)) {
        list.releasePointerCapture(pointerId);
      }
      setDraggingIndex(null);
      if (commit && targetIndex !== fromIndex) {
        movePriority(fromIndex, targetIndex);
      }
    };
    const onUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== pointerId) return;
      cleanup(true);
    };
    const onCancel = () => cleanup(false);
    const onKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === "Escape") cleanup(false);
    };

    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", onCancel);
    document.addEventListener("keydown", onKeyDown);
  };

  const results = searchResult?.rankedOffers ?? [];
  const matchCountLabel = `${results.length} ${results.length === 1 ? "match" : "matches"}`;

  return (
    <>
      <div className="heading line spread">
        <h1>Trade search</h1>
        <label className="line slot-picker">
          Slot
          <span className="filter line">
            <select
              id="trade-slot"
              aria-label="Slot"
              value={activeItem.key}
              onChange={(event) => onSelectSlot(event.target.value)}
            >
              {searchableItems.map((entry) => (
                <option key={entry.key} value={entry.key}>
                  {entry.slot}
                </option>
              ))}
            </select>
            <Icon name="down" />
          </span>
        </label>
      </div>

      <div className="trade">
        <section
          className={`editor${filter.rankingMode === "score" ? " scoring" : ""}${filter.rankingMode === "priorities" ? " multiple" : ""}`}
          aria-label={`${activeItem.slot} search filters`}
        >
          <div className="line spread trade-head">
            <h2 id="filters-title" ref={filtersHeadingRef} tabIndex={-1}>
              Stat filters
            </h2>
            <button
              type="button"
              className="jump"
              onClick={() => resultsHeadingRef.current?.scrollIntoView({ behavior: "smooth" })}
            >
              <span>{matchCountLabel}</span>
              <Icon name="down" />
            </button>
            <button
              type="button"
              className="text"
              onClick={() => {
                setMinDrafts({});
                onResetFilter(activeItem.key, defaults.defaultFilter);
              }}
            >
              Reset filters
            </button>
          </div>

          <label className="line spread preference">
            Show first
            <span className="filter line">
              <select
                id="show-first"
                aria-label="Show first"
                disabled={filter.rankingMode !== ""}
                value={filter.showFirst}
                onChange={(event) =>
                  updateFilter({ showFirst: event.target.value as TradeShowFirst })
                }
              >
                <option value="price">Lowest price</option>
                {defaults.statKeys.map((key) => {
                  const meta = TRADE_STAT_META[key];
                  const bare = meta.label.replace(" %", "");
                  const label =
                    meta.isPercent || key === "physical"
                      ? `Highest ${bare[0]!.toLowerCase()}${bare.slice(1)}`
                      : `Most ${bare}`;
                  return (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  );
                })}
              </select>
              <Icon name="down" />
            </span>
          </label>

          <div className="ranking-options" role="group" aria-label="Other ways to rank listings">
            <label
              className={`line ${filter.rankingMode === "priorities" ? "active-mode" : ""} ${filter.rankingMode === "score" ? "disabled-mode" : ""}`}
            >
              <input
                type="checkbox"
                checked={filter.rankingMode === "priorities"}
                disabled={filter.rankingMode === "score"}
                onChange={(event) => toggleRankingMode("priorities", event.target.checked)}
              />
              Prioritize stats
            </label>
            <label
              className={`line ${filter.rankingMode === "score" ? "active-mode" : ""} ${filter.rankingMode === "priorities" ? "disabled-mode" : ""}`}
            >
              <input
                type="checkbox"
                checked={filter.rankingMode === "score"}
                disabled={filter.rankingMode === "priorities"}
                onChange={(event) => toggleRankingMode("score", event.target.checked)}
              />
              Set points per stat
            </label>
          </div>

          {filter.rankingMode === "priorities" ? (
            <div id="priority-controls">
              {filter.priorities.length > 0 ? (
                <ol
                  ref={listRef}
                  className={`priorities ${draggingIndex !== null ? "dragging" : ""}`}
                  aria-label="Stat priorities"
                >
                  {filter.priorities.map((key, index) => {
                    const label = formatTradeStatLabel(key);
                    return (
                      <li key={key}>
                        <div
                          className={`priority-row ${filter.priorities.length > 1 ? "draggable" : ""} ${draggingIndex === index ? "moving" : ""}`}
                          onPointerDown={(event) => handleRowPointerDown(event, index)}
                        >
                          {filter.priorities.length > 1 ? (
                            <svg className="drag-handle" viewBox="0 0 44 44" aria-hidden="true">
                              <title>Drag {label} to reorder</title>
                              <path
                                d="M18 14h.1 M26 14h.1 M18 22h.1 M26 22h.1 M18 30h.1 M26 30h.1"
                                stroke="currentColor"
                                strokeWidth="3.5"
                                strokeLinecap="round"
                              />
                            </svg>
                          ) : null}
                          <span>{label}</span>
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label={`Move ${label} up`}
                            disabled={index === 0}
                            onClick={() => movePriority(index, index - 1)}
                          >
                            <Icon name="up" />
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label={`Move ${label} down`}
                            disabled={index === filter.priorities.length - 1}
                            onClick={() => movePriority(index, index + 1)}
                          >
                            <Icon name="down" />
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label={`Remove ${label}`}
                            onClick={() => removePriority(index)}
                          >
                            <Icon name="close" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              ) : null}
              {remainingPriorities.length > 0 ? (
                <span className="filter line add-priority">
                  <Icon name="plus" />
                  <select
                    aria-label="Add priority"
                    value=""
                    onChange={(event) => {
                      const next = event.target.value as TradeStatKey;
                      if (next) addPriority(next);
                    }}
                  >
                    <option value="" disabled>
                      Add priority
                    </option>
                    {remainingPriorities.map((key) => (
                      <option key={key} value={key}>
                        {formatTradeStatLabel(key)}
                      </option>
                    ))}
                  </select>
                  <Icon name="down" />
                </span>
              ) : null}
            </div>
          ) : null}

          {searchResult?.priceComparison.text ? (
            <p className="order-note" role="status">
              {searchResult.priceComparison.text}
            </p>
          ) : null}

          <p className="muted" id="preference-help" aria-live="polite">
            {orderHelpText}
          </p>

          <div className="thresholds">
            <div className={`mod-row muted ${filter.rankingMode === "score" ? "scoring-row" : ""}`} aria-hidden="true">
              <span>Stat</span>
              <span>Minimum</span>
              {filter.rankingMode === "score" ? <span>Points</span> : null}
            </div>
            {defaults.statKeys.map((key) => {
              const meta = TRADE_STAT_META[key];
              const floor = defaults.requiredFloors[key] ?? 0;
              const minVal = filter.minStats[key] ?? floor;
              const weight = filter.weights[key] ?? meta.defaultWeight;
              return (
                <div
                  key={key}
                  className={`mod-row ${filter.rankingMode === "score" ? "scoring-row" : ""}`}
                >
                  <label htmlFor={`min-${key}`}>{meta.label}</label>
                  <input
                    id={`min-${key}`}
                    type="number"
                    min={floor}
                    max={MAX_FILTER_STAT_VALUE}
                    step="any"
                    aria-label={`Minimum ${meta.label}`}
                    value={
                      minDrafts[key] !== undefined
                        ? minDrafts[key]
                        : minVal === 0 && floor === 0
                          ? ""
                          : String(minVal)
                    }
                    placeholder={floor > 0 ? String(floor) : "Any"}
                    onChange={(event) => {
                      const raw = event.target.value;
                      if (raw === "") {
                        setMinDrafts((prev) => ({ ...prev, [key]: "" }));
                        return;
                      }
                      const num = Number(raw);
                      if (!Number.isFinite(num)) {
                        setMinDrafts((prev) => ({ ...prev, [key]: raw }));
                        return;
                      }
                      if (num > MAX_FILTER_STAT_VALUE) {
                        setMinDrafts((prev) => ({ ...prev, [key]: String(MAX_FILTER_STAT_VALUE) }));
                        updateFilter({ minStats: { [key]: MAX_FILTER_STAT_VALUE } });
                        return;
                      }
                      setMinDrafts((prev) => ({ ...prev, [key]: raw }));
                      if (num >= floor) {
                        updateFilter({ minStats: { [key]: num } });
                      }
                    }}
                    onBlur={() => {
                      const draft = minDrafts[key];
                      if (draft === undefined) return;
                      setMinDrafts((prev) => {
                        const next = { ...prev };
                        delete next[key];
                        return next;
                      });
                      const parsed =
                        draft.trim() === ""
                          ? floor
                          : Math.min(MAX_FILTER_STAT_VALUE, Math.max(floor, Number(draft)));
                      if (Number.isFinite(parsed) && parsed !== minVal) {
                        updateFilter({ minStats: { [key]: parsed } });
                      }
                    }}
                  />
                  {filter.rankingMode === "score" ? (
                    <span className="weight">
                      <input
                        type="range"
                        min={0}
                        max={4}
                        step={0.1}
                        aria-label={`Points per ${meta.label.replace(" %", "")}`}
                        value={weight}
                        onChange={(event) => {
                          setHoverExampleStat(key);
                          updateFilter({
                            weights: { [key]: Number(event.target.value) }
                          });
                        }}
                      />
                      <span>{weight.toFixed(1)}</span>
                    </span>
                  ) : null}
                </div>
              );
            })}
            {filter.rankingMode === "score" ? (
              <label className="option">
                Minimum points
                <input
                  type="number"
                  min={0}
                  max={MAX_FILTER_STAT_VALUE}
                  step="any"
                  aria-label="Minimum points"
                  value={filter.minScore || ""}
                  placeholder="Any"
                  onChange={(event) => {
                    const parsed =
                      event.target.value === ""
                        ? 0
                        : Math.min(MAX_FILTER_STAT_VALUE, Math.max(0, Number(event.target.value)));
                    if (Number.isFinite(parsed)) updateFilter({ minScore: parsed });
                  }}
                />
              </label>
            ) : null}
          </div>

          <p className="muted">{defaults.hint}</p>

          {activeItem.targetModLines?.length ? (
            <details>
              <summary>Target PoB2 modifiers</summary>
              <ul>
                {activeItem.targetModLines.map((line, index) => (
                  <li key={`${index}-${line}`}>{line}</li>
                ))}
              </ul>
            </details>
          ) : null}

          <div className="stat-filters" role="group" aria-label="Affix filters">
            {(filter.customAffixes ?? []).length > 0 ? (
              (filter.customAffixes ?? []).map((affix) => (
                <div key={affix.statId} className="line spread">
                  <span>
                    {affix.text}
                    {affix.fromTarget ? " (Target PoB)" : ""}
                  </span>
                  <span className="line">
                    <input
                      type="number"
                      min={-MAX_FILTER_STAT_VALUE}
                      max={MAX_FILTER_STAT_VALUE}
                      step="any"
                      aria-label={`Minimum ${affix.text}`}
                      placeholder="Any"
                      value={affix.min ?? ""}
                      onChange={(event) => {
                        const raw = event.target.value;
                        const nextMin =
                          raw === ""
                            ? null
                            : Math.max(
                                -MAX_FILTER_STAT_VALUE,
                                Math.min(MAX_FILTER_STAT_VALUE, Number(raw))
                              );
                        if (nextMin !== null && !Number.isFinite(nextMin)) return;
                        const nextAffixes = (filter.customAffixes ?? []).map((entry) =>
                          entry.statId === affix.statId
                            ? { ...entry, min: nextMin, fromTarget: false }
                            : entry
                        );
                        updateFilter({ customAffixes: nextAffixes });
                      }}
                    />
                    <button
                      type="button"
                      className="text"
                      aria-label={`Remove ${affix.text}`}
                      onClick={() => {
                        const nextAffixes = (filter.customAffixes ?? []).filter(
                          (entry) => entry.statId !== affix.statId
                        );
                        updateFilter({ customAffixes: nextAffixes });
                      }}
                    >
                      ×
                    </button>
                  </span>
                </div>
              ))
            ) : null}

            {onSearchTradeStats ? (
              <div className="option">
                <label htmlFor="add-affix-search">Add affix filter</label>
                <input
                  id="add-affix-search"
                  type="search"
                  aria-label="Add affix filter"
                  placeholder="Search PoE 2 affixes (e.g. Whirling Blades)…"
                  value={affixQuery}
                  onChange={(event) => setAffixQuery(event.target.value)}
                />
                {affixSuggestions.length > 0 ? (
                  <ul aria-label="Matching affix suggestions">
                    {affixSuggestions.map((entry) => {
                      const alreadyAdded = (filter.customAffixes ?? []).some(
                        (a) => a.statId === entry.id
                      );
                      return (
                        <li key={entry.id}>
                          <button
                            type="button"
                            className="text"
                            disabled={alreadyAdded}
                            onClick={() => {
                              const nextEntry: CustomAffixFilter = {
                                statId: entry.id,
                                text: entry.text,
                                min: null,
                                fromTarget: false
                              };
                              updateFilter({
                                customAffixes: [...(filter.customAffixes ?? []), nextEntry]
                              });
                              setAffixQuery("");
                              setAffixSuggestions([]);
                            }}
                          >
                            + {entry.text}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="option">
            <label htmlFor="max-price-input">
              Max price ({currencyShortLabel(filter.maxPriceCurrency ?? "exalted")})
            </label>
            <span className="line">
              <input
                id="max-price-input"
                type="number"
                min={0}
                max={MAX_FILTER_PRICE_EX}
                step="any"
                aria-label={`Max price in ${currencyShortLabel(filter.maxPriceCurrency ?? "exalted")}`}
                value={
                  (filter.maxPriceCurrency ?? "exalted") === "exalted"
                    ? (filter.maxPriceEx ?? "")
                    : (filter.maxPriceAmount ?? "")
                }
                placeholder="Any"
                onChange={(event) => {
                  const currency: TradePriceCurrency = filter.maxPriceCurrency ?? "exalted";
                  const raw = event.target.value;
                  const parsed = raw === "" ? null : Number(raw);
                  if (parsed !== null && !Number.isFinite(parsed)) return;
                  updateFilter(buildMaxPricePatch(currency, parsed, economyRates));
                }}
              />
              <select
                aria-label="Max price currency"
                value={filter.maxPriceCurrency ?? "exalted"}
                onChange={(event) => {
                  const nextCurrency = event.target.value as TradePriceCurrency;
                  const currentCurrency: TradePriceCurrency = filter.maxPriceCurrency ?? "exalted";
                  const currentAmount =
                    currentCurrency === "exalted"
                      ? filter.maxPriceEx
                      : (filter.maxPriceAmount ?? null);
                  updateFilter(buildMaxPricePatch(nextCurrency, currentAmount, economyRates));
                }}
              >
                {TRADE_PRICE_CURRENCIES.map((currency) => (
                  <option key={currency} value={currency}>
                    {currencyShortLabel(currency)}
                  </option>
                ))}
              </select>
            </span>
          </div>
          {(() => {
            const currency: TradePriceCurrency = filter.maxPriceCurrency ?? "exalted";
            const amount = currency === "exalted" ? filter.maxPriceEx : (filter.maxPriceAmount ?? null);
            if (currency === "exalted" || amount === null) return null;
            const unitRate = normalizePriceToExalted(1, currency, economyRates);
            const eqEx = resolveMaxPriceEx(filter, economyRates);
            const short = currencyShortLabel(currency);
            return eqEx !== null && unitRate !== null ? (
              <p className="field-hint">
                ≈ {eqEx} ex (1 {short} = {unitRate} ex)
              </p>
            ) : (
              <p className="field-hint">
                Conversion rate unavailable — matching {short} listings only.
              </p>
            );
          })()}

          <label className="option">
            Match equivalent cost in other currencies
            <input
              type="checkbox"
              checked={filter.maxPriceEquivalent !== false}
              onChange={(event) => updateFilter({ maxPriceEquivalent: event.target.checked })}
            />
          </label>

          <label className="option">
            Include In-Person listings
            <input
              type="checkbox"
              checked={filter.includeInPerson}
              onChange={(event) => updateFilter({ includeInPerson: event.target.checked })}
            />
          </label>

          <label className="option">
            Watch {activeItem.slot} for matches
            <input
              type="checkbox"
              checked={filter.watchEnabled}
              onChange={(event) => updateFilter({ watchEnabled: event.target.checked })}
            />
          </label>
          {filter.watchEnabled ? (
            <>
              {filter.rankingMode !== "score" ? (
                <label className="option">
                  Minimum points (Live Alerts and points-based sorting)
                  <input type="number" min={0} max={MAX_FILTER_STAT_VALUE} step="any"
                    value={filter.minScore || ""}
                    onChange={(event) => {
                      const value = Number(event.currentTarget.value);
                      if (Number.isFinite(value)) updateFilter({ minScore: Math.min(MAX_FILTER_STAT_VALUE, Math.max(0, value)) });
                    }} />
                </label>
              ) : null}
              {(() => {
                const currency: TradePriceCurrency = filter.maxPriceCurrency ?? "exalted";
                const amount =
                  currency === "exalted" ? filter.maxPriceEx : (filter.maxPriceAmount ?? null);
                return !amount ? (
                  <p className="field-hint">
                    Set a max price above 0 {currencyShortLabel(currency)} to activate this watch.
                  </p>
                ) : null;
              })()}
              {livePausedKeys?.includes(activeItem.key) && onResumeWatch ? (
                <div className="line spread">
                  <span className="muted">Watch paused</span>
                  <button type="button" className="quiet" onClick={() => onResumeWatch(activeItem.key)}>Resume watch</button>
                </div>
              ) : null}
            </>
          ) : null}

          <details open={filter.minItemLevel > 0 || filter.minOpenSockets > 0}>
            <summary>Item level{defaults.supportsOpenSockets ? " and sockets" : ""}</summary>
            <label className="option">
              Minimum item level
              <input
                type="number"
                min={0}
                max={MAX_FILTER_ITEM_LEVEL}
                aria-label="Minimum item level"
                value={filter.minItemLevel || ""}
                placeholder="Any"
                onChange={(event) => {
                  const parsed =
                    event.target.value === ""
                      ? 0
                      : Math.min(MAX_FILTER_ITEM_LEVEL, Math.max(0, Math.floor(Number(event.target.value))));
                  if (Number.isFinite(parsed)) updateFilter({ minItemLevel: parsed });
                }}
              />
            </label>
            {defaults.supportsOpenSockets ? (
              <label className="option">
                Minimum open sockets
                <input
                  type="number"
                  min={0}
                  max={MAX_FILTER_SOCKETS}
                  aria-label="Minimum open sockets"
                  value={filter.minOpenSockets || ""}
                  placeholder="Any"
                  onChange={(event) => {
                    const parsed =
                      event.target.value === ""
                        ? 0
                        : Math.min(MAX_FILTER_SOCKETS, Math.max(0, Math.floor(Number(event.target.value))));
                    if (Number.isFinite(parsed)) updateFilter({ minOpenSockets: parsed });
                  }}
                />
              </label>
            ) : null}
          </details>
        </section>

        <section className="offers" aria-label={`${activeItem.slot} results`}>
          <div className="line spread trade-head">
            <h2 id="match-count" ref={resultsHeadingRef} tabIndex={-1} aria-live="polite">
              {matchCountLabel}
            </h2>
            <button
              type="button"
              className="jump"
              onClick={() => filtersHeadingRef.current?.scrollIntoView({ behavior: "smooth" })}
            >
              <Icon name="up" />
              <span>Edit filters</span>
            </button>
            <button
              type="button"
              className="quiet"
              disabled={searching}
              onClick={() => onSearchSlot(activeItem.key, true)}
            >
              <Icon name="sync" /> {searching ? "Searching…" : "Search Trade2"}
            </button>
          </div>
          {searchError ? (
            <div className="error-banner" role="alert">
              {searchError}
            </div>
          ) : null}
          {searchResult?.priceComparison.text ? (
            <p className="order-note" role="status">
              {searchResult.priceComparison.text}
            </p>
          ) : null}
          {searchResult?.warnings.length ? (
            <p className="warn-note">{searchResult.warnings.join(" ")}</p>
          ) : null}
          {!searchResult ? (
            <p className="empty">
              No cached offers for {activeItem.slot} yet. Click Search Trade2 to load live listings.
            </p>
          ) : results.length === 0 ? (
            <div className="empty">
              No listings match these filters.
              <p>Lower a minimum, raise your max price, or include In-Person listings.</p>
              <button
                type="button"
                className="text"
                onClick={() => {
                setMinDrafts({});
                onResetFilter(activeItem.key, defaults.defaultFilter);
              }}
              >
                Reset {activeItem.slot} filters
              </button>
            </div>
          ) : (
            <OfferSelectionPanel
              offers={results}
              filter={filter}
              upgradeKey={activeItem.key}
              snapshot={snapshot}
              selectionName="listing-page"
              selectedOfferId={selectedOfferId}
              onSelectOffer={setSelectedOfferId}
              isBundleMember={Boolean(activeItem.bundleId)}
              busy={busy}
              onMarkBought={onMarkBought}
              onVerifyFinalists={onVerifyFinalists}
              verificationRevision={verificationRevision}
            />
          )}
        </section>
      </div>
    </>
  );
}
