import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { MilestoneBundleDefinition, UpgradeQueueItem } from "../core/pob";
import type { SlotFilterConfig } from "../core/trade";
import { DEFAULT_LEAGUE } from "../shared/constants";
import type {
  PlannerApi,
  SaveMilestoneBundleInput,
  SaveTargetBuildInput,
  WorkspaceState
} from "../shared/planner-api";
import { formatSnapshotAge } from "./format";
import { BrandMark, Icon } from "./icons";
import { MilestoneBundleModal } from "./MilestoneBundleModal";
import { ModalDialog } from "./ModalDialog";
import { SyncModal, type SyncModalTab } from "./SyncModal";
import { CharacterView } from "./views/CharacterView";
import { GuideView } from "./views/GuideView";
import { ListingDrawer } from "./views/ListingDrawer";
import { TradeEditorView } from "./views/TradeEditorView";
import { UpgradePlanView } from "./views/UpgradePlanView";

export interface AppProps {
  api: PlannerApi;
  now?: () => Date;
}

type ActiveView = "plan" | "trade" | "character" | "guide";

const AGE_REFRESH_INTERVAL_MS = 30_000;

export function App({ api, now = () => new Date() }: AppProps) {
  const [state, setState] = useState<WorkspaceState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [view, setView] = useState<ActiveView>("plan");
  const [tradeKey, setTradeKey] = useState<string>("");

  const [drawerKey, setDrawerKey] = useState<string | null>(null);
  const [searchingKey, setSearchingKey] = useState<string | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [refreshingRates, setRefreshingRates] = useState(false);

  const selectSeqRef = useRef(0);
  const profileSwitchSeqRef = useRef(0);
  const filterSeqRef = useRef(0);
  const searchSeqRef = useRef(0);
  const confirmedFiltersRef = useRef<Record<string, SlotFilterConfig>>({});
  const confirmedSeqByKeyRef = useRef<Map<string, number>>(new Map());
  const pendingByKeyRef = useRef<Map<string, { seq: number; filter: SlotFilterConfig }>>(
    new Map()
  );
  const needsReconcileRef = useRef(false);

  const resetFilterSyncRefs = useCallback((nextFilters: Record<string, SlotFilterConfig>) => {
    confirmedFiltersRef.current = { ...nextFilters };
    confirmedSeqByKeyRef.current.clear();
    pendingByKeyRef.current.clear();
    needsReconcileRef.current = false;
  }, []);

  const applyNonFilterState = useCallback(
    (nextState: WorkspaceState, startedFilterSeq: number, allowReconcile = true) => {
      if (startedFilterSeq === filterSeqRef.current && pendingByKeyRef.current.size === 0) {
        confirmedFiltersRef.current = { ...nextState.slotFilters };
        setState(nextState);
        return;
      }
      const maxConfirmedSeq = Math.max(0, ...confirmedSeqByKeyRef.current.values());
      const nextConfirmed: Record<string, SlotFilterConfig> = {};
      const mergedFilters: Record<string, SlotFilterConfig> = {};
      const staleResultKeys = new Set<string>();
      const allKeys = new Set([
        ...Object.keys(nextState.slotFilters),
        ...Object.keys(confirmedFiltersRef.current),
        ...pendingByKeyRef.current.keys()
      ]);
      for (const key of allKeys) {
        const confirmedSeq = confirmedSeqByKeyRef.current.get(key) ?? 0;
        if (startedFilterSeq < confirmedSeq) {
          staleResultKeys.add(key);
          const confirmed = confirmedFiltersRef.current[key];
          if (confirmed) nextConfirmed[key] = confirmed;
        } else if (key in nextState.slotFilters) {
          nextConfirmed[key] = nextState.slotFilters[key]!;
        }

        const pending = pendingByKeyRef.current.get(key);
        if (pending) {
          mergedFilters[key] = pending.filter;
        } else if (key in nextConfirmed) {
          mergedFilters[key] = nextConfirmed[key]!;
        }
      }
      confirmedFiltersRef.current = nextConfirmed;
      const planIsStale = startedFilterSeq < maxConfirmedSeq;
      setState((prev) => {
        if (!prev) {
          return { ...nextState, slotFilters: mergedFilters };
        }
        const mergedResults: WorkspaceState["slotSearchResults"] = {
          ...nextState.slotSearchResults
        };
        for (const key of staleResultKeys) {
          if (key in prev.slotSearchResults) {
            mergedResults[key] = prev.slotSearchResults[key]!;
          } else {
            delete mergedResults[key];
          }
        }
        return {
          ...nextState,
          slotFilters: mergedFilters,
          slotSearchResults: mergedResults,
          upgradePlan: planIsStale ? prev.upgradePlan : nextState.upgradePlan
        };
      });
      if (allowReconcile && planIsStale) {
        if (pendingByKeyRef.current.size === 0) {
          needsReconcileRef.current = false;
          const refreshSeq = selectSeqRef.current;
          const refreshFilterSeq = filterSeqRef.current;
          void api
            .getWorkspaceState()
            .then((fresh) => {
              if (refreshSeq === selectSeqRef.current) {
                applyNonFilterState(fresh, refreshFilterSeq, false);
              }
            })
            .catch(() => {
              // Keep existing state if background reconciliation fails.
            });
        } else {
          needsReconcileRef.current = true;
        }
      }
    },
    [api]
  );

  const reconcileWorkspace = useCallback(
    (seq: number) => {
      needsReconcileRef.current = false;
      const refreshFilterSeq = filterSeqRef.current;
      void api
        .getWorkspaceState()
        .then((fresh) => {
          if (seq === selectSeqRef.current) {
            applyNonFilterState(fresh, refreshFilterSeq, false);
          }
        })
        .catch(() => {
          // Keep existing state if background reconciliation fails.
        });
    },
    [api, applyNonFilterState]
  );

  const settleFilterMutation = useCallback(
    (seq: number, upgradeKey: string, filterSeq: number, nextState: WorkspaceState) => {
      if (seq !== selectSeqRef.current) return;
      const prevConfirmedSeq = confirmedSeqByKeyRef.current.get(upgradeKey) ?? 0;
      if (filterSeq > prevConfirmedSeq) {
        confirmedSeqByKeyRef.current.set(upgradeKey, filterSeq);
        const confirmed = nextState.slotFilters[upgradeKey];
        if (confirmed) {
          confirmedFiltersRef.current = {
            ...confirmedFiltersRef.current,
            [upgradeKey]: confirmed
          };
        } else {
          const nextConfirmed = { ...confirmedFiltersRef.current };
          delete nextConfirmed[upgradeKey];
          confirmedFiltersRef.current = nextConfirmed;
        }
      }
      const pending = pendingByKeyRef.current.get(upgradeKey);
      if (pending && pending.seq === filterSeq) {
        pendingByKeyRef.current.delete(upgradeKey);
      }
      if (pendingByKeyRef.current.has(upgradeKey) || filterSeq < prevConfirmedSeq) {
        return;
      }
      const maxConfirmedSeq = Math.max(0, ...confirmedSeqByKeyRef.current.values());
      if (
        pendingByKeyRef.current.size === 0 &&
        filterSeq >= maxConfirmedSeq &&
        !needsReconcileRef.current
      ) {
        confirmedFiltersRef.current = { ...nextState.slotFilters };
        setState(nextState);
        return;
      }
      const confirmedSlot = confirmedFiltersRef.current[upgradeKey];
      const nextSearchResult = nextState.slotSearchResults[upgradeKey];
      const shouldUpdateResults = !needsReconcileRef.current && Boolean(nextSearchResult);
      setState((prev) => {
        if (!prev) return nextState;
        const slotFilters = { ...prev.slotFilters };
        if (confirmedSlot) {
          slotFilters[upgradeKey] = confirmedSlot;
        } else {
          delete slotFilters[upgradeKey];
        }
        return {
          ...prev,
          upgradePlan: filterSeq >= maxConfirmedSeq ? nextState.upgradePlan : prev.upgradePlan,
          slotFilters,
          slotSearchResults: shouldUpdateResults
            ? { ...prev.slotSearchResults, [upgradeKey]: nextSearchResult! }
            : prev.slotSearchResults
        };
      });
      if (
        pendingByKeyRef.current.size === 0 &&
        (filterSeq < maxConfirmedSeq || needsReconcileRef.current)
      ) {
        reconcileWorkspace(seq);
      }
    },
    [reconcileWorkspace]
  );

  const failFilterMutation = useCallback(
    (seq: number, upgradeKey: string, filterSeq: number, errorMessage: string) => {
      if (seq !== selectSeqRef.current) return;
      const pending = pendingByKeyRef.current.get(upgradeKey);
      if (!pending || pending.seq !== filterSeq) return;
      pendingByKeyRef.current.delete(upgradeKey);
      const confirmed = confirmedFiltersRef.current[upgradeKey];
      setState((prev) => {
        if (!prev) return prev;
        const slotFilters = { ...prev.slotFilters };
        if (confirmed) {
          slotFilters[upgradeKey] = confirmed;
        } else {
          delete slotFilters[upgradeKey];
        }
        return { ...prev, slotFilters };
      });
      setActionError(errorMessage);
      if (pendingByKeyRef.current.size === 0 && needsReconcileRef.current) {
        reconcileWorkspace(seq);
      }
    },
    [reconcileWorkspace]
  );

  const [syncOpen, setSyncOpen] = useState(false);
  const [syncTab, setSyncTab] = useState<SyncModalTab>("snapshot");

  const [bundleModalOpen, setBundleModalOpen] = useState(false);
  const [editingBundle, setEditingBundle] = useState<MilestoneBundleDefinition | null>(null);

  const [profileOpen, setProfileOpen] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [profileLeague, setProfileLeague] = useState(DEFAULT_LEAGUE);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);

  const profileTitleId = useId();
  const profileNameId = useId();
  const profileLeagueId = useId();
  const profileFormId = useId();

  useEffect(() => {
    let active = true;
    api
      .getWorkspaceState()
      .then((nextState) => {
        if (!active) return;
        resetFilterSyncRefs(nextState.slotFilters);
        setState(nextState);
        // Opportunistically refresh TTL-cached Trade2 catalog and poe.ninja economy rates.
        const initialSeq = selectSeqRef.current;
        const initialFilterSeq = filterSeqRef.current;
        void api
          .refreshMarketData(nextState.activeProfileId, false)
          .then((refreshed) => {
            if (active && initialSeq === selectSeqRef.current) {
              applyNonFilterState(refreshed, initialFilterSeq);
            }
          })
          .catch(() => {
            // Keep app usable offline when Trade2 / poe.ninja cannot be reached.
          });
      })
      .catch((err: unknown) => {
        if (active) {
          setLoadError(err instanceof Error ? err.message : "Failed to load workspace.");
        }
      });
    return () => {
      active = false;
    };
  }, [api, applyNonFilterState, resetFilterSyncRefs]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setTick((prev) => prev + 1);
    }, AGE_REFRESH_INTERVAL_MS);
    return () => {
      window.clearInterval(id);
    };
  }, []);

  const openSyncModal = useCallback((initialTab: SyncModalTab = "snapshot") => {
    setSyncTab(initialTab);
    setSyncOpen(true);
  }, []);

  const closeSyncModal = useCallback(() => {
    setSyncOpen(false);
  }, []);

  const openProfileModal = useCallback(() => {
    setProfileError(null);
    setProfileOpen(true);
  }, []);

  const closeProfileModal = useCallback(() => {
    setProfileOpen(false);
    setProfileError(null);
  }, []);

  const handleSelectProfile = async (profileId: string) => {
    const switchSeq = ++profileSwitchSeqRef.current;
    setActionError(null);
    try {
      const nextState = await api.selectProfile(profileId);
      if (switchSeq === profileSwitchSeqRef.current) {
        selectSeqRef.current += 1;
        filterSeqRef.current += 1;
        searchSeqRef.current += 1;
        resetFilterSyncRefs(nextState.slotFilters);
        setState(nextState);
        setDrawerKey(null);
        setSearchingKey(null);
        setSearchError(null);
        setTradeKey("");
      }
    } catch (err: unknown) {
      if (switchSeq === profileSwitchSeqRef.current) {
        setActionError(err instanceof Error ? err.message : "Failed to switch profile.");
      }
    }
  };

  const handleCreateProfileSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const startSeq = selectSeqRef.current;
    setProfileBusy(true);
    setProfileError(null);
    try {
      const nextState = await api.createProfile({
        name: profileName,
        league: profileLeague
      });
      if (startSeq === selectSeqRef.current) {
        profileSwitchSeqRef.current += 1;
        selectSeqRef.current += 1;
        filterSeqRef.current += 1;
        searchSeqRef.current += 1;
        resetFilterSyncRefs(nextState.slotFilters);
        setState(nextState);
        setProfileName("");
        setProfileLeague(DEFAULT_LEAGUE);
        setProfileOpen(false);
        setDrawerKey(null);
        setSearchingKey(null);
        setSearchError(null);
        setTradeKey("");
      }
    } catch (err: unknown) {
      if (startSeq === selectSeqRef.current) {
        setProfileError(err instanceof Error ? err.message : "Failed to create profile.");
      }
    } finally {
      setProfileBusy(false);
    }
  };

  const handleImportSnapshot = async (
    rawInput: string
  ): Promise<{ ok: true } | { ok: false; message: string }> => {
    if (!state) return { ok: false, message: "Workspace is still loading." };
    const seq = selectSeqRef.current;
    const startedFilterSeq = filterSeqRef.current;
    const result = await api.importSnapshot(state.activeProfileId, rawInput);
    if (!result.ok) {
      return { ok: false, message: result.error.message };
    }
    if (seq === selectSeqRef.current) {
      applyNonFilterState(result.state, startedFilterSeq);
    }
    return { ok: true };
  };

  const handleSaveTargetBuild = async (
    input: SaveTargetBuildInput
  ): Promise<{ ok: true } | { ok: false; message: string }> => {
    if (!state) return { ok: false, message: "Workspace is still loading." };
    const seq = selectSeqRef.current;
    const startedFilterSeq = filterSeqRef.current;
    const result = await api.saveTargetBuild(state.activeProfileId, input);
    if (!result.ok) {
      return { ok: false, message: result.error.message };
    }
    if (seq === selectSeqRef.current) {
      applyNonFilterState(result.state, startedFilterSeq);
    }
    return { ok: true };
  };

  const handleSaveBundle = async (input: SaveMilestoneBundleInput): Promise<void> => {
    if (!state) {
      throw new Error("Workspace is still loading.");
    }
    const seq = selectSeqRef.current;
    const startedFilterSeq = filterSeqRef.current;
    const nextState = await api.saveMilestoneBundle(state.activeProfileId, input);
    if (seq === selectSeqRef.current) {
      applyNonFilterState(nextState, startedFilterSeq);
    }
  };

  const handleDeleteBundle = async (bundleId: string): Promise<void> => {
    if (!state) return;
    const seq = selectSeqRef.current;
    const startedFilterSeq = filterSeqRef.current;
    setActionError(null);
    try {
      const nextState = await api.deleteMilestoneBundle(state.activeProfileId, bundleId);
      if (seq === selectSeqRef.current) {
        applyNonFilterState(nextState, startedFilterSeq);
      }
    } catch (err: unknown) {
      if (seq === selectSeqRef.current) {
        setActionError(err instanceof Error ? err.message : "Failed to remove Milestone Bundle.");
      }
    }
  };

  const handleRefreshMarketData = async () => {
    if (!state) return;
    const seq = selectSeqRef.current;
    const startedFilterSeq = filterSeqRef.current;
    setRefreshingRates(true);
    setActionError(null);
    try {
      const nextState = await api.refreshMarketData(state.activeProfileId, true);
      if (seq === selectSeqRef.current) {
        applyNonFilterState(nextState, startedFilterSeq);
      }
    } catch (err: unknown) {
      if (seq === selectSeqRef.current) {
        setActionError(
          err instanceof Error ? err.message : "Failed to refresh Trade2 / poe.ninja data."
        );
      }
    } finally {
      setRefreshingRates(false);
    }
  };

  const handleSearchSlot = async (upgradeKey: string, force: boolean) => {
    if (!state) return;
    const seq = selectSeqRef.current;
    const startedFilterSeq = filterSeqRef.current;
    const searchSeq = ++searchSeqRef.current;
    setSearchingKey(upgradeKey);
    setSearchError(null);
    try {
      const nextState = await api.searchSlotListings(state.activeProfileId, upgradeKey, force);
      if (seq === selectSeqRef.current && searchSeq === searchSeqRef.current) {
        applyNonFilterState(nextState, startedFilterSeq);
      }
    } catch (err: unknown) {
      if (seq === selectSeqRef.current && searchSeq === searchSeqRef.current) {
        setSearchError(err instanceof Error ? err.message : "Trade2 search failed.");
      }
    } finally {
      if (seq === selectSeqRef.current && searchSeq === searchSeqRef.current) {
        setSearchingKey(null);
      }
    }
  };

  const handleSaveSlotFilter = (
    upgradeKey: string,
    patch: Partial<SlotFilterConfig>,
    fallbackFilter: SlotFilterConfig
  ) => {
    if (!state) return;
    const seq = selectSeqRef.current;
    const filterSeq = ++filterSeqRef.current;
    const baseFilter =
      pendingByKeyRef.current.get(upgradeKey)?.filter ??
      confirmedFiltersRef.current[upgradeKey] ??
      fallbackFilter;
    const nextFilter: SlotFilterConfig = {
      ...baseFilter,
      ...patch,
      minStats: patch.minStats
        ? { ...baseFilter.minStats, ...patch.minStats }
        : baseFilter.minStats,
      weights: patch.weights
        ? { ...baseFilter.weights, ...patch.weights }
        : baseFilter.weights,
      upgradeKey
    };
    pendingByKeyRef.current.set(upgradeKey, { seq: filterSeq, filter: nextFilter });
    setState((prev) =>
      prev
        ? {
            ...prev,
            slotFilters: {
              ...prev.slotFilters,
              [upgradeKey]: nextFilter
            }
          }
        : prev
    );
    void api
      .saveSlotFilter(state.activeProfileId, nextFilter)
      .then((nextState) => {
        settleFilterMutation(seq, upgradeKey, filterSeq, nextState);
      })
      .catch((err: unknown) => {
        failFilterMutation(
          seq,
          upgradeKey,
          filterSeq,
          err instanceof Error ? err.message : "Failed to save Trade filter."
        );
      });
  };

  const handleResetSlotFilter = (upgradeKey: string, defaultFilter: SlotFilterConfig) => {
    if (!state) return;
    const seq = selectSeqRef.current;
    const filterSeq = ++filterSeqRef.current;
    const currentWatch =
      pendingByKeyRef.current.get(upgradeKey)?.filter.watchEnabled ??
      confirmedFiltersRef.current[upgradeKey]?.watchEnabled ??
      state.slotFilters[upgradeKey]?.watchEnabled ??
      false;
    const optimisticReset: SlotFilterConfig = {
      ...defaultFilter,
      upgradeKey,
      watchEnabled: currentWatch
    };
    pendingByKeyRef.current.set(upgradeKey, { seq: filterSeq, filter: optimisticReset });
    setState((prev) =>
      prev
        ? {
            ...prev,
            slotFilters: {
              ...prev.slotFilters,
              [upgradeKey]: optimisticReset
            }
          }
        : prev
    );
    void api
      .resetSlotFilter(state.activeProfileId, upgradeKey)
      .then((nextState) => {
        settleFilterMutation(seq, upgradeKey, filterSeq, nextState);
      })
      .catch((err: unknown) => {
        failFilterMutation(
          seq,
          upgradeKey,
          filterSeq,
          err instanceof Error ? err.message : "Failed to reset Trade filter."
        );
      });
  };

  const handleOpenListings = (item: UpgradeQueueItem) => {
    setDrawerKey(item.key);
    setSearchError(null);
    if (!state?.slotSearchResults[item.key]) {
      void handleSearchSlot(item.key, false);
    } else {
      searchSeqRef.current += 1;
      setSearchingKey(null);
    }
  };

  const handleOpenTradeForSlot = (upgradeKey: string) => {
    setDrawerKey(null);
    setTradeKey(upgradeKey);
    setView("trade");
  };

  void tick;
  const currentTime = now();
  const loading = state === null && !loadError;
  const activeProfile = state?.profiles.find((p) => p.id === state.activeProfileId) ?? null;
  const snapshot = state?.activeSnapshot ?? null;
  const targetBuild = state?.activeTargetBuild ?? null;
  const upgradePlan = state?.upgradePlan ?? null;
  const ageText = loading ? "Loading…" : formatSnapshotAge(snapshot?.importedAt ?? null, currentTime);
  const exaltedPerDivine = state?.economyRates?.exaltedPerDivine ?? null;

  const drawerItem = drawerKey
    ? (upgradePlan?.queue.find((entry) => entry.key === drawerKey) ?? null)
    : null;
  const drawerBundle =
    drawerItem?.bundleId && upgradePlan
      ? (upgradePlan.milestoneBundles.find((b) => b.id === drawerItem.bundleId) ?? null)
      : null;

  const headingTitle =
    view === "plan"
      ? "Next upgrade"
      : view === "character"
        ? "Character"
        : view === "guide"
          ? "Build guide"
          : "Trade search";

  return (
    <div className="planner">
      <header className="bar">
        <div className="line header-inner">
          <div className="brand line">
            <BrandMark />
            <span>PoE 2 Planner</span>
          </div>
          <nav aria-label="Planner views">
            {(
              [
                ["plan", "Upgrade plan"],
                ["trade", "Trade"],
                ["character", "Character"],
                ["guide", "Guide"]
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-current={view === id ? "page" : undefined}
                onClick={() => setView(id)}
              >
                {label}
              </button>
            ))}
          </nav>
          <div className="tools line">
            {exaltedPerDivine !== null ? (
              <span className="rate-pill" title="poe.ninja economy rate">
                1 Div = {Number(exaltedPerDivine.toFixed(1))} ex
              </span>
            ) : null}
            <button
              type="button"
              className="icon-btn"
              aria-label="Refresh economy and Trade2 data"
              title="Refresh economy rates"
              disabled={loading || !state || refreshingRates}
              onClick={() => void handleRefreshMarketData()}
            >
              <Icon name="sync" />
            </button>
            <span className="header-profile">
              <select
                className="profile-select"
                aria-label="Active character profile and league"
                disabled={loading || !state}
                value={state?.activeProfileId ?? ""}
                onChange={(event) => {
                  void handleSelectProfile(event.target.value);
                }}
              >
                {loading ? <option value="">Loading profiles…</option> : null}
                {state?.profiles.map((profile) => (
                  <option key={profile.id} value={profile.id}>
                    {profile.name} · {profile.league}
                  </option>
                ))}
              </select>
              <Icon name="down" />
            </span>
            <button
              type="button"
              className="quiet"
              disabled={loading || !state}
              onClick={openProfileModal}
            >
              New Profile
            </button>
          </div>
        </div>
      </header>

      <main>
        {actionError ? (
          <div className="error-banner error-banner-row" role="alert">
            <span>{actionError}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setActionError(null)}>
              Dismiss
            </button>
          </div>
        ) : null}

        {loadError ? (
          <div className="error-banner" role="alert">
            {loadError}
          </div>
        ) : null}

        {view !== "trade" ? (
          <div className="heading line spread">
            <h1>{headingTitle}</h1>
            <div className="line sync">
              <span className="muted">{ageText}</span>
              <button
                type="button"
                className="quiet"
                disabled={loading || !state}
                onClick={() => openSyncModal("snapshot")}
              >
                <Icon name="sync" /> Sync PoB2
              </button>
            </div>
          </div>
        ) : null}

        {loading ? (
          <section className="empty-state">
            <h2>Loading workspace…</h2>
          </section>
        ) : view === "trade" ? (
          <TradeEditorView
            upgradePlan={upgradePlan}
            selectedKey={tradeKey}
            slotFilters={state?.slotFilters ?? {}}
            slotSearchResults={state?.slotSearchResults ?? {}}
            searching={searchingKey !== null}
            searchError={searchError}
            onSelectSlot={(key) => {
              searchSeqRef.current += 1;
              setSearchingKey(null);
              setTradeKey(key);
              setSearchError(null);
            }}
            onSaveFilter={handleSaveSlotFilter}
            onResetFilter={handleResetSlotFilter}
            onSearchSlot={(key, force) => void handleSearchSlot(key, force)}
            onBackToPlan={() => setView("plan")}
          />
        ) : view === "character" ? (
          <CharacterView
            snapshot={snapshot}
            history={state?.snapshotHistory ?? []}
            hardDeficits={upgradePlan?.hardDeficits ?? []}
            league={activeProfile?.league ?? DEFAULT_LEAGUE}
            now={currentTime}
            onSyncPob2={() => openSyncModal("snapshot")}
            onBackToPlan={() => setView("plan")}
          />
        ) : view === "guide" ? (
          <GuideView
            targetBuild={targetBuild}
            bundles={upgradePlan?.milestoneBundles ?? []}
            onEditTarget={() => openSyncModal("target")}
            onCreateBundle={() => {
              setEditingBundle(null);
              setBundleModalOpen(true);
            }}
            onEditBundle={(bundleId) => {
              const bundle = state?.milestoneBundles.find((b) => b.id === bundleId) ?? null;
              if (bundle) {
                setEditingBundle(bundle);
                setBundleModalOpen(true);
              }
            }}
            onDeleteBundle={(bundleId) => void handleDeleteBundle(bundleId)}
            onBackToPlan={() => setView("plan")}
          />
        ) : snapshot && targetBuild && upgradePlan ? (
          <UpgradePlanView
            upgradePlan={upgradePlan}
            onOpenListings={handleOpenListings}
            onOpenSteps={(item) => setDrawerKey(item.key)}
            onOpenTrade={handleOpenTradeForSlot}
            onOpenGuide={() => setView("guide")}
          />
        ) : snapshot ? (
          <section className="empty-state">
            <h2>Add a Target Build</h2>
            <p>
              Pair a Target Build PoB2 export with guide URL and notes to generate your
              milestone-gated upgrade plan.
            </p>
            <button type="button" className="action" onClick={() => openSyncModal("target")}>
              Load Target Build <Icon name="arrow" />
            </button>
          </section>
        ) : (
          <section className="empty-state">
            {targetBuild ? (
              <p className="gold">Target saved: {targetBuild.title}</p>
            ) : null}
            <h2>Import your character</h2>
            <p>
              In desktop Path of Building 2, import your character via GGG OAuth, then paste the
              share code or raw XML to track your Snapshot and build requirements locally.
            </p>
            <div className="line" style={{ justifyContent: "center" }}>
              <button type="button" className="action" onClick={() => openSyncModal("snapshot")}>
                <Icon name="sync" /> Sync PoB2
              </button>
              {!targetBuild ? (
                <button type="button" className="quiet" onClick={() => openSyncModal("target")}>
                  Load Target Build
                </button>
              ) : null}
            </div>
          </section>
        )}

        <footer>
          {targetBuild && view !== "guide" ? (
            <button type="button" onClick={() => setView("guide")}>
              <Icon name="book" /> {targetBuild.title}
            </button>
          ) : (
            <span>POE2Planner · Local OS AppData SQLite</span>
          )}
          <span>Read-only Trade2 · Manual purchases</span>
        </footer>
      </main>

      <ListingDrawer
        open={drawerItem !== null}
        item={drawerItem}
        bundle={drawerBundle}
        filter={drawerItem ? (state?.slotFilters[drawerItem.key] ?? null) : null}
        searchResult={drawerItem ? (state?.slotSearchResults[drawerItem.key] ?? null) : null}
        searching={drawerItem !== null && searchingKey === drawerItem.key}
        searchError={searchError}
        onClose={() => setDrawerKey(null)}
        onSearch={(key, force) => void handleSearchSlot(key, force)}
        onEditFilters={handleOpenTradeForSlot}
      />

      <SyncModal
        open={syncOpen}
        initialTab={syncTab}
        activeTargetBuild={targetBuild}
        disabled={!state}
        onClose={closeSyncModal}
        onImportSnapshot={handleImportSnapshot}
        onSaveTargetBuild={handleSaveTargetBuild}
      />

      <MilestoneBundleModal
        open={bundleModalOpen}
        editingBundle={editingBundle}
        availableUpgrades={upgradePlan?.queue ?? []}
        onClose={() => {
          setBundleModalOpen(false);
          setEditingBundle(null);
        }}
        onSave={handleSaveBundle}
      />

      <ModalDialog
        open={profileOpen}
        titleId={profileTitleId}
        title="Create Profile"
        onClose={closeProfileModal}
        footer={
          <>
            <span className="field-hint">Each profile keeps its own Snapshot history</span>
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={closeProfileModal}>
                Cancel
              </button>
              <button
                type="submit"
                form={profileFormId}
                className="btn btn-primary"
                disabled={profileBusy}
              >
                {profileBusy ? "Creating…" : "Create Profile"}
              </button>
            </div>
          </>
        }
      >
        <form id={profileFormId} onSubmit={handleCreateProfileSubmit}>
          <div className="field">
            <label htmlFor={profileNameId}>Profile name</label>
            <input
              id={profileNameId}
              type="text"
              className="input"
              value={profileName}
              onChange={(event) => setProfileName(event.target.value)}
              placeholder="e.g. KaelStorm"
              data-initial-focus=""
            />
          </div>
          <div className="field">
            <label htmlFor={profileLeagueId}>League</label>
            <input
              id={profileLeagueId}
              type="text"
              className="input"
              value={profileLeague}
              onChange={(event) => setProfileLeague(event.target.value)}
              placeholder={`e.g. ${DEFAULT_LEAGUE}`}
            />
          </div>
          {profileError ? (
            <div className="error-banner" role="alert">
              {profileError}
            </div>
          ) : null}
        </form>
      </ModalDialog>
    </div>
  );
}
