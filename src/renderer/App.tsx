import { GuidePresetModal } from "./GuidePresetModal";
import type { GuidePresetFilesApi } from "../shared/guide-preset-api";
import type { Pob2VerifierApi } from "../shared/pob2-verifier-api";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { MilestoneBundleDefinition, MilestoneBundleStatus, UpgradeQueueItem } from "../core/pob";
import type { SlotFilterConfig } from "../core/trade";
import { DEFAULT_LEAGUE } from "../shared/constants";
import type {
  PasteItemInput,
  PlannerApi,
  SaveMilestoneBundleInput,
  SaveTargetBuildInput,
  WorkspaceState
} from "../shared/planner-api";
import type { LiveAlertsApi, LiveAlertsState } from "../shared/live-alerts-api";
import { LiveAlertsDrawer, playAlertChime } from "./views/LiveAlertsDrawer";
import type { SetupApi, SetupState } from "../shared/setup-api";
import { SetupWizard } from "./SetupWizard";
import { formatSnapshotAge } from "./format";
import { BrandMark, Icon } from "./icons";
import { MilestoneBundleModal } from "./MilestoneBundleModal";
import { ModalDialog } from "./ModalDialog";
import { SyncModal, type SyncModalTab } from "./SyncModal";
import { findActiveCollectedPiece } from "./ui-helpers";
import { CharacterView } from "./views/CharacterView";
import { GuideView } from "./views/GuideView";
import { ListingDrawer } from "./views/ListingDrawer";
import { TradeEditorView } from "./views/TradeEditorView";
import { UpgradePlanView } from "./views/UpgradePlanView";

export interface AppProps {
  api: PlannerApi;
  setupApi?: SetupApi;
  guidePresetFiles?: GuidePresetFilesApi;
  liveAlertsApi?: LiveAlertsApi;
  pob2VerifierApi?: Pob2VerifierApi;
  now?: () => Date;
}

type ActiveView = "plan" | "trade" | "character" | "guide";

const AGE_REFRESH_INTERVAL_MS = 30_000;

function formatIpcError(err: unknown, fallback: string): string {
  const message = err instanceof Error ? err.message : fallback;
  return (
    message.replace(/^Error invoking remote method '[^']+': (?:[A-Za-z]*Error: )?/, "") ||
    fallback
  );
}

export function App({ api, setupApi, guidePresetFiles, liveAlertsApi, pob2VerifierApi, now = () => new Date() }: AppProps) {
  const [state, setState] = useState<WorkspaceState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [setupState, setSetupState] = useState<SetupState | null>(null);
  const [presetOpen, setPresetOpen] = useState(false);
  const [presetStatus, setPresetStatus] = useState("");
  const openPreset = () => { setPresetStatus(""); setPresetOpen(true); };
  const [setupOpen, setSetupOpen] = useState(false);
  const [verificationRevision, setVerificationRevision] = useState(0);
  const [liveAlertsOpen, setLiveAlertsOpen] = useState(false);
  const [liveAlertsState, setLiveAlertsState] = useState<LiveAlertsState | null>(null);
  const liveAlerts = liveAlertsState?.profileId === state?.activeProfileId ? liveAlertsState : null;
  const closeLiveAlerts = useCallback(() => setLiveAlertsOpen(false), []);
  const setupSeenRef = useRef(false);
  const [tick, setTick] = useState(0);
  const [view, setView] = useState<ActiveView>("plan");
  const [tradeKey, setTradeKey] = useState<string>("");

  const [drawerKey, setDrawerKey] = useState<string | null>(null);
  const [drawerMode, setDrawerMode] = useState<"item" | "bundle">("item");
  const [drawerBundleId, setDrawerBundleId] = useState<string | null>(null);
  const [drawerParentBundleId, setDrawerParentBundleId] = useState<string | null>(null);
  const [overlayBusy, setOverlayBusy] = useState(false);
  const [searchingKey, setSearchingKey] = useState<string | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [refreshingRates, setRefreshingRates] = useState(false);

  const selectSeqRef = useRef(0);
  const profileReqSeqRef = useRef(0);
  const filterSeqRef = useRef(0);
  const searchSeqRef = useRef(0);
  const latestFiltersRef = useRef<Record<string, SlotFilterConfig>>({});
  const filterChainRef = useRef<Promise<void>>(Promise.resolve());
  const filterInFlightRef = useRef(0);

  const exportGuidePreset = useCallback(async (profileId: string) => {
    await filterChainRef.current;
    return api.exportGuidePreset(profileId);
  }, [api]);

  const searchTradeStats = useCallback(
    (query: string) => api.searchTradeStats(query),
    [api]
  );

  const applyProfileSwitch = useCallback((nextState: WorkspaceState) => {
    profileReqSeqRef.current += 1;
    selectSeqRef.current += 1;
    filterSeqRef.current += 1;
    searchSeqRef.current += 1;
    latestFiltersRef.current = { ...nextState.slotFilters };
    filterChainRef.current = Promise.resolve();
    filterInFlightRef.current = 0;
    setState(nextState);
    setDrawerKey(null);
    setDrawerMode("item");
    setDrawerBundleId(null);
    setDrawerParentBundleId(null);
    setSearchingKey(null);
    setSearchError(null);
    setTradeKey("");
  }, []);

  const applyNonFilterState = useCallback(
    (nextState: WorkspaceState, startedFilterSeq: number) => {
      if (filterSeqRef.current === startedFilterSeq) {
        latestFiltersRef.current = { ...nextState.slotFilters };
        setState(nextState);
        return;
      }
      if (filterInFlightRef.current > 0) {
        return;
      }
      const seq = selectSeqRef.current;
      const currentFilterSeq = filterSeqRef.current;
      void api
        .getWorkspaceState()
        .then((fresh) => {
          if (seq === selectSeqRef.current && filterSeqRef.current === currentFilterSeq) {
            latestFiltersRef.current = { ...fresh.slotFilters };
            setState(fresh);
          }
        })
        .catch(() => {
          // Keep current state if refresh fails.
        });
    },
    [api]
  );

  const enqueueFilterMutation = useCallback(
    (
      seq: number,
      filterSeq: number,
      action: () => Promise<WorkspaceState>,
      errorFallback: string
    ) => {
      filterInFlightRef.current += 1;
      const run = async () => {
        try {
          const nextState = await action();
          if (seq === selectSeqRef.current && filterSeq === filterSeqRef.current) {
            latestFiltersRef.current = { ...nextState.slotFilters };
            setState(nextState);
          }
        } catch (err: unknown) {
          if (seq === selectSeqRef.current && filterSeq === filterSeqRef.current) {
            setActionError(formatIpcError(err, errorFallback));
            void api
              .getWorkspaceState()
              .then((fresh) => {
                if (seq === selectSeqRef.current && filterSeq === filterSeqRef.current) {
                  latestFiltersRef.current = { ...fresh.slotFilters };
                  setState(fresh);
                }
              })
              .catch(() => {
                // Keep error banner visible if refresh also fails.
              });
          }
        } finally {
          if (seq === selectSeqRef.current) {
            filterInFlightRef.current = Math.max(0, filterInFlightRef.current - 1);
          }
        }
      };
      filterChainRef.current = filterChainRef.current.then(run, run);
    },
    [api]
  );

  useEffect(() => {
    if (!setupApi) return;
    let active = true;
    void setupApi.getSetupState().then((settings) => {
      if (!active) return;
      setSetupState(settings);
      if (!setupSeenRef.current && !settings.complete) setSetupOpen(true);
      setupSeenRef.current = true;
    }).catch(() => {
      // The Setup button can retry if the first request fails.
    });
    return () => { active = false; };
  }, [setupApi]);

  useEffect(() => {
    if (!setupApi || !setupOpen) return;
    let active = true;
    void setupApi.getSetupState(true).then((settings) => {
      if (active) setSetupState(settings);
    }).catch(() => {
      // The league field accepts manual entry when the catalog is unavailable.
    });
    return () => { active = false; };
  }, [setupApi, setupOpen]);

  const closeSetup = useCallback(() => setSetupOpen(false), []);

  async function openSetup() {
    if (!setupApi) return;
    try {
      setSetupState(await setupApi.getSetupState());
      setupSeenRef.current = true;
      setSetupOpen(true);
    } catch {
      setActionError("Could not open Setup. Try again.");
    }
  }

  async function handleVerifyTradeSession() {
    if (!setupApi?.openTradeSession) return;
    try {
      const result = await setupApi.openTradeSession();
      if (result.status !== "ok") {
        setActionError(result.message);
      }
    } catch (error) {
      setActionError(formatIpcError(error, "Could not open the Trade2 verification window."));
    }
  }

  useEffect(() => {
    if (!liveAlertsApi) return;
    let active = true;
    let received = false;
    const unsubscribe = liveAlertsApi.subscribeLiveAlerts((update) => {
      if (!active) return;
      received = true;
      setLiveAlertsState(update.state);
      if (update.deliveredAlertId && update.state.settings.chime) playAlertChime();
    });
    void liveAlertsApi.getLiveAlerts().then((initial) => {
      if (active && !received) setLiveAlertsState(initial);
    }).catch(() => undefined);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [liveAlertsApi]);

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
        latestFiltersRef.current = { ...nextState.slotFilters };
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
  }, [api, applyNonFilterState]);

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
    const reqSeq = ++profileReqSeqRef.current;
    setActionError(null);
    try {
      const nextState = await api.selectProfile(profileId);
      if (reqSeq === profileReqSeqRef.current) {
        applyProfileSwitch(nextState);
      }
    } catch (err: unknown) {
      if (reqSeq === profileReqSeqRef.current) {
        setActionError(formatIpcError(err, "Failed to switch profile."));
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
        applyProfileSwitch(nextState);
        setProfileName("");
        setProfileLeague(DEFAULT_LEAGUE);
        setProfileOpen(false);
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
        setActionError(formatIpcError(err, "Failed to remove Milestone Bundle."));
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
          formatIpcError(err, "Failed to refresh Trade2 / poe.ninja data.")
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
        setSearchError(formatIpcError(err, "Trade2 search failed."));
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
    const profileId = state.activeProfileId;
    const baseFilter =
      latestFiltersRef.current[upgradeKey] ?? state.slotFilters[upgradeKey] ?? fallbackFilter;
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
    latestFiltersRef.current = { ...latestFiltersRef.current, [upgradeKey]: nextFilter };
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
    enqueueFilterMutation(
      seq,
      filterSeq,
      () => api.saveSlotFilter(profileId, nextFilter),
      "Failed to save Trade filter."
    );
  };

  const handleResetSlotFilter = (upgradeKey: string, defaultFilter: SlotFilterConfig) => {
    if (!state) return;
    const seq = selectSeqRef.current;
    const filterSeq = ++filterSeqRef.current;
    const profileId = state.activeProfileId;
    const currentWatch =
      latestFiltersRef.current[upgradeKey]?.watchEnabled ??
      state.slotFilters[upgradeKey]?.watchEnabled ??
      false;
    const optimisticReset: SlotFilterConfig = {
      ...defaultFilter,
      upgradeKey,
      watchEnabled: currentWatch
    };
    latestFiltersRef.current = { ...latestFiltersRef.current, [upgradeKey]: optimisticReset };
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
    enqueueFilterMutation(
      seq,
      filterSeq,
      () => api.resetSlotFilter(profileId, upgradeKey),
      "Failed to reset Trade filter."
    );
  };

  const handleOpenListings = (item: UpgradeQueueItem, parentBundleId: string | null = null) => {
    setDrawerMode("item");
    setDrawerBundleId(null);
    setDrawerParentBundleId(parentBundleId);
    setDrawerKey(item.key);
    setSearchError(null);
    if (!state?.slotSearchResults[item.key]) {
      void handleSearchSlot(item.key, false);
    } else {
      searchSeqRef.current += 1;
      setSearchingKey(null);
    }
  };

  const handleOpenBundle = (bundle: MilestoneBundleStatus) => {
    setDrawerMode("bundle");
    setDrawerBundleId(bundle.id);
    setDrawerParentBundleId(null);
    setDrawerKey(null);
    setSearchError(null);
  };

  const handleCloseDrawer = () => {
    setDrawerKey(null);
    setDrawerBundleId(null);
    setDrawerParentBundleId(null);
    setDrawerMode("item");
  };

  const handleOpenTradeForSlot = (upgradeKey: string) => {
    handleCloseDrawer();
    setTradeKey(upgradeKey);
    setView("trade");
  };

  const runOverlayAction = async (
    action: (profileId: string) => Promise<WorkspaceState>,
    errorFallback: string,
    onSuccess?: (nextState: WorkspaceState) => void,
    reportErrorInDrawer = false
  ) => {
    if (!state) return;
    const seq = selectSeqRef.current;
    const startedFilterSeq = filterSeqRef.current;
    setOverlayBusy(true);
    setActionError(null);
    try {
      const nextState = await action(state.activeProfileId);
      if (seq === selectSeqRef.current) {
        applyNonFilterState(nextState, startedFilterSeq);
        onSuccess?.(nextState);
      }
    } catch (err: unknown) {
      if (reportErrorInDrawer) throw err;
      if (seq === selectSeqRef.current) {
        setActionError(formatIpcError(err, errorFallback));
      }
    } finally {
      setOverlayBusy(false);
    }
  };

  const handleMarkBought = async (upgradeKey: string, offerId: string) => {
    await runOverlayAction(
      (profileId) => api.markListingBought(profileId, { upgradeKey, offerId }),
      "Failed to record purchase.",
      (nextState) => {
        const collectedPiece = findActiveCollectedPiece(
          nextState.localOverlay.collectedByKey,
          nextState.upgradePlan,
          upgradeKey
        );
        if (collectedPiece) {
          setDrawerMode("bundle");
          setDrawerBundleId(collectedPiece.bundleId);
          setDrawerParentBundleId(null);
          setDrawerKey(null);
        } else {
          handleCloseDrawer();
        }
      }
    );
  };

  const handlePasteItem = async (
    input: PasteItemInput
  ): Promise<{ ok: true } | { ok: false; message: string; candidateKeys?: string[] }> => {
    if (!state) return { ok: false, message: "Workspace is still loading." };
    const seq = selectSeqRef.current;
    const startedFilterSeq = filterSeqRef.current;
    const result = await api.pasteItem(state.activeProfileId, input);
    if (!result.ok) {
      return {
        ok: false,
        message: result.error.message,
        candidateKeys: result.error.candidateKeys
      };
    }
    if (seq === selectSeqRef.current) {
      applyNonFilterState(result.state, startedFilterSeq);
      if (result.bundleId) {
        setDrawerMode("bundle");
        setDrawerBundleId(result.bundleId);
        setDrawerParentBundleId(null);
        setDrawerKey(null);
      }
    }
    return { ok: true };
  };

  const handleCompleteStep = async (upgradeKey: string) => {
    await runOverlayAction(
      (profileId) => api.completeUpgradeStep(profileId, upgradeKey),
      "Failed to mark step complete.",
      () => handleCloseDrawer()
    );
  };

  const handleApplyBundle = async (bundleId: string) => {
    await runOverlayAction(
      (profileId) => api.applyMilestoneBundle(profileId, bundleId),
      "Failed to apply Milestone Bundle.",
      () => handleCloseDrawer()
    );
  };

  const handleUndoLast = async () => {
    await runOverlayAction(
      (profileId) => api.undoLastLocalChange(profileId),
      "Failed to undo local change."
    );
  };

  const handleRevertLocal = async () => {
    await runOverlayAction(
      (profileId) => api.revertLocalChanges(profileId),
      "Failed to revert local changes.",
      () => handleCloseDrawer()
    );
  };

  void tick;
  const currentTime = now();
  const loading = state === null && !loadError;
  const onVerifyFinalists = pob2VerifierApi && state
    ? (snapshotId: string, upgradeKey: string) =>
      pob2VerifierApi.verifyFinalists({ profileId: state.activeProfileId, snapshotId, upgradeKey })
    : undefined;

  const activeProfile = state?.profiles.find((p) => p.id === state.activeProfileId) ?? null;
  const snapshot = state?.activeSnapshot ?? null;
  const targetBuild = state?.activeTargetBuild ?? null;
  const upgradePlan = state?.upgradePlan ?? null;
  const localOverlay = state?.localOverlay ?? null;
  const ageText = loading ? "Loading…" : formatSnapshotAge(snapshot?.importedAt ?? null, currentTime);
  const exaltedPerDivine = state?.economyRates?.exaltedPerDivine ?? null;

  const drawerItem =
    drawerMode === "item" && drawerKey
      ? (upgradePlan?.queue.find((entry) => entry.key === drawerKey) ?? null)
      : null;
  const drawerBundle =
    drawerMode === "bundle" && drawerBundleId && upgradePlan
      ? (upgradePlan.milestoneBundles.find((b) => b.id === drawerBundleId) ?? null)
      : drawerItem?.bundleId && upgradePlan
        ? (upgradePlan.milestoneBundles.find((b) => b.id === drawerItem.bundleId) ?? null)
        : null;
  const latestOverlayChange =
    localOverlay?.changes[localOverlay.changes.length - 1] ?? null;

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
            {liveAlertsApi ? (
              <button type="button" className="icon-btn live-alert-bell"
                aria-label={liveAlerts?.unreadCount ? `Live Alerts, ${liveAlerts.unreadCount} unread` : "Live Alerts"}
                aria-haspopup="dialog"
                onClick={() => {
                  setLiveAlertsOpen(true);
                  void liveAlertsApi.markLiveAlertsRead().catch(() => setActionError("Could not mark alerts as read."));
                }}>
                <Icon name="bell" />
                {liveAlerts?.unreadCount ? <span aria-hidden="true">{Math.min(99, liveAlerts.unreadCount)}{liveAlerts.unreadCount > 99 ? "+" : ""}</span> : null}
              </button>
            ) : null}
            <button type="button" className="quiet" aria-haspopup="dialog" disabled={loading || !state}
              onClick={openPreset}>Preset</button>
            {setupApi ? <button type="button" className="quiet" disabled={loading || !state}
              onClick={() => void openSetup()}>Setup</button> : null}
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
        {presetStatus ? <div className="notice" role="status">{presetStatus}</div> : null}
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

        {liveAlerts?.session === "challenge" ? (
          <div className="notice" role="alert">
            <span>Trade2 requires Cloudflare verification. Live Search watches are paused.</span>
            {setupApi?.openTradeSession ? (
              <span className="notice-actions">
                <button type="button" className="text" onClick={() => void handleVerifyTradeSession()}>
                  Verify Trade2 Session
                </button>
              </span>
            ) : setupApi ? (
              <span className="notice-actions">
                <button type="button" className="text" onClick={() => void openSetup()}>
                  Open Setup Wizard
                </button>
              </span>
            ) : null}
          </div>
        ) : liveAlerts?.session === "expired" ? (
          <div className="notice" role="alert">
            <span>Trade2 session expired. Live Search watches are paused.</span>
            {setupApi ? (
              <span className="notice-actions">
                <button type="button" className="text" onClick={() => void openSetup()}>
                  Open Setup Wizard
                </button>
              </span>
            ) : null}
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

        {localOverlay?.hasChanges && (view === "plan" || view === "character") ? (
          <div className="notice" role="status">
            <span>
              {latestOverlayChange ? `${latestOverlayChange.label} · ` : ""}
              {localOverlay.changeCount}{" "}
              {localOverlay.changeCount === 1
                ? "unverified local change"
                : "unverified local changes"}
            </span>
            <span className="notice-actions">
              <button
                type="button"
                className="text"
                disabled={overlayBusy}
                onClick={() => void handleUndoLast()}
              >
                Undo last
              </button>
              <button
                type="button"
                className="text"
                disabled={overlayBusy}
                onClick={() => void handleRevertLocal()}
              >
                Revert
              </button>
              <button
                type="button"
                className="text"
                onClick={() => openSyncModal("snapshot")}
              >
                Sync PoB2
              </button>
            </span>
          </div>
        ) : null}

        {loading ? (
          <section className="empty-state">
            <h2>Loading workspace…</h2>
          </section>
        ) : view === "trade" ? (
          <TradeEditorView
            onVerifyFinalists={onVerifyFinalists}
            verificationRevision={verificationRevision}
            upgradePlan={upgradePlan}
            snapshot={snapshot}
            economyRates={state?.economyRates ?? null}
            onSearchTradeStats={searchTradeStats}
            livePausedKeys={liveAlerts?.pausedKeys}
            onResumeWatch={liveAlertsApi ? (key) => {
              void liveAlertsApi.resumeLiveWatch(key).catch(() => setActionError("Could not resume the watch."));
            } : undefined}
            localOverlay={localOverlay}
            selectedKey={tradeKey}
            slotFilters={state?.slotFilters ?? {}}
            slotSearchResults={state?.slotSearchResults ?? {}}
            searching={searchingKey !== null}
            searchError={searchError}
            busy={overlayBusy}
            onSelectSlot={(key) => {
              searchSeqRef.current += 1;
              setSearchingKey(null);
              setTradeKey(key);
              setSearchError(null);
            }}
            onSaveFilter={(key, patch, fallback) => {
              setTradeKey(key);
              handleSaveSlotFilter(key, patch, fallback);
            }}
            onResetFilter={(key, defaultFilter) => {
              setTradeKey(key);
              handleResetSlotFilter(key, defaultFilter);
            }}
            onSearchSlot={(key, force) => {
              setTradeKey(key);
              void handleSearchSlot(key, force);
            }}
            onMarkBought={(key, offerId) => void handleMarkBought(key, offerId)}
            onBackToPlan={() => setView("plan")}
          />
        ) : view === "character" ? (
          <CharacterView
            snapshot={snapshot}
            history={state?.snapshotHistory ?? []}
            hardDeficits={upgradePlan?.hardDeficits ?? []}
            league={activeProfile?.league ?? DEFAULT_LEAGUE}
            now={currentTime}
            unverified={Boolean(localOverlay?.unverified)}
            onSyncPob2={() => openSyncModal("snapshot")}
            onBackToPlan={() => setView("plan")}
          />
        ) : view === "guide" ? (
          <GuideView
            targetBuild={targetBuild}
            bundles={upgradePlan?.milestoneBundles ?? []}
            onEditTarget={() => openSyncModal("target")}
            onOpenPreset={openPreset}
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
            onOpenSteps={(item) => {
              setDrawerMode("item");
              setDrawerBundleId(null);
              setDrawerParentBundleId(null);
              setDrawerKey(item.key);
            }}
            onOpenBundle={handleOpenBundle}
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
        onVerifyFinalists={onVerifyFinalists}
        verificationRevision={verificationRevision}
        open={(drawerMode === "bundle" && drawerBundle !== null) || drawerItem !== null}
        mode={drawerMode}
        item={drawerItem}
        bundle={drawerBundle}
        snapshot={snapshot}
        economyRates={state?.economyRates ?? null}
        filter={drawerItem ? (state?.slotFilters[drawerItem.key] ?? null) : null}
        searchResult={drawerItem ? (state?.slotSearchResults[drawerItem.key] ?? null) : null}
        searching={drawerItem !== null && searchingKey === drawerItem.key}
        searchError={searchError}
        busy={overlayBusy}
        onBack={
          drawerMode === "item" && drawerParentBundleId
            ? () => {
                setDrawerMode("bundle");
                setDrawerBundleId(drawerParentBundleId);
                setDrawerParentBundleId(null);
                setDrawerKey(null);
              }
            : undefined
        }
        onClose={handleCloseDrawer}
        onSearch={(key, force) => void handleSearchSlot(key, force)}
        onEditFilters={handleOpenTradeForSlot}
        onOpenMemberListings={(memberKey) => {
          const memberItem = upgradePlan?.queue.find((entry) => entry.key === memberKey);
          if (memberItem) {
            handleOpenListings(memberItem, drawerBundle?.id ?? null);
          }
        }}
        onMarkBought={(key, offerId) => void handleMarkBought(key, offerId)}
        onCompleteStep={(key) => void handleCompleteStep(key)}
        onApplyBundle={(bundleId) => void handleApplyBundle(bundleId)}
      />

      {liveAlertsApi ? (
        <LiveAlertsDrawer
          api={liveAlertsApi}
          open={liveAlertsOpen}
          state={liveAlerts}
          waitingKeys={upgradePlan?.queue.filter((item) => !item.collected).map((item) => item.key) ?? []}
          onClose={closeLiveAlerts}
          onSetup={() => {
            closeLiveAlerts();
            void openSetup();
          }}
          onVerifyTradeSession={setupApi?.openTradeSession ? () => {
            void handleVerifyTradeSession();
          } : undefined}
          onBought={(id) => runOverlayAction(() => liveAlertsApi.markLiveAlertBought(id), "Failed to record purchase.", undefined, true)}
        />
      ) : null}

      {setupApi && setupOpen && setupState && activeProfile ? (
        <SetupWizard
          key={activeProfile.id}
          api={setupApi}
          onChoosePob2Installation={pob2VerifierApi?.chooseInstallation}
          initial={setupState}
          profileId={activeProfile.id}
          initialLeague={activeProfile.league}
          onClose={closeSetup}
          onSaved={(nextState, installation) => {
            if (installation.pob2Directory !== setupState.pob2Directory || installation.luaJitPath !== setupState.luaJitPath) {
              setVerificationRevision((previous) => previous + 1);
            }
            closeSetup();
            if (nextState.profiles.find((profile) => profile.id === activeProfile.id)?.league === activeProfile.league) {
              applyNonFilterState(nextState, filterSeqRef.current);
            } else {
              applyProfileSwitch(nextState);
              const seq = selectSeqRef.current;
              const filterSeq = filterSeqRef.current;
              void api.refreshMarketData(activeProfile.id, false).then((refreshed) => {
                if (seq === selectSeqRef.current) applyNonFilterState(refreshed, filterSeq);
              }).catch(() => {
                // The selected league stays available offline.
              });
            }
          }}
        />
      ) : null}

      {presetOpen && state && activeProfile ? (
        <GuidePresetModal
          key={activeProfile.id}
          profile={activeProfile}
          profiles={state.profiles}
          exportPreset={exportGuidePreset}
          files={guidePresetFiles}
          onClose={() => setPresetOpen(false)}
          onImport={async (raw, destination) => {
            await filterChainRef.current;
            const result = await api.importGuidePreset(raw, destination);
            if (result.ok) {
              applyProfileSwitch(result.state);
              setVerificationRevision((revision) => revision + 1);
              setPresetOpen(false);
              setView("guide");
              setPresetStatus("Guide Preset imported.");
            }
            return result;
          }}
        />
      ) : null}

      <SyncModal
        open={syncOpen}
        initialTab={syncTab}
        activeSnapshot={snapshot}
        activeTargetBuild={targetBuild}
        upgradePlan={upgradePlan}
        localOverlay={localOverlay}
        disabled={!state}
        onClose={closeSyncModal}
        onImportSnapshot={handleImportSnapshot}
        onPasteItem={handlePasteItem}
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
