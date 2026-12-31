import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
// Direct module import avoids pulling node:zlib from src/core/pob/codec.ts into Vite's browser bundle.
import { parsePastedItem } from "../core/pob/paste-item";
import type { LocalOverlaySummary, UpgradePlan } from "../core/pob";
import type {
  PasteItemInput,
  SaveTargetBuildInput,
  SnapshotSummary,
  TargetBuildSummary
} from "../shared/planner-api";
import { ModalDialog } from "./ModalDialog";
import { formatUpgradeSlotLabel, handleTabListKeyDown } from "./ui-helpers";

export type SyncModalTab = "snapshot" | "paste" | "target";

export interface SyncModalProps {
  open: boolean;
  initialTab: SyncModalTab;
  activeSnapshot: SnapshotSummary | null;
  activeTargetBuild: TargetBuildSummary | null;
  upgradePlan: UpgradePlan | null;
  localOverlay: LocalOverlaySummary | null;
  disabled: boolean;
  onClose: () => void;
  onImportSnapshot: (rawInput: string) => Promise<{ ok: true } | { ok: false; message: string }>;
  onPasteItem: (
    input: PasteItemInput
  ) => Promise<{ ok: true } | { ok: false; message: string; candidateKeys?: string[] }>;
  onSaveTargetBuild: (
    input: SaveTargetBuildInput
  ) => Promise<{ ok: true } | { ok: false; message: string }>;
}

const SYNC_TABS: readonly SyncModalTab[] = ["snapshot", "paste", "target"];

export function SyncModal({
  open,
  initialTab,
  activeSnapshot,
  activeTargetBuild,
  upgradePlan,
  localOverlay,
  disabled,
  onClose,
  onImportSnapshot,
  onPasteItem,
  onSaveTargetBuild
}: SyncModalProps) {
  const [tab, setTab] = useState<SyncModalTab>(initialTab);
  const [snapshotInput, setSnapshotInput] = useState("");
  const [snapshotError, setSnapshotError] = useState<string | null>(null);
  const [snapshotBusy, setSnapshotBusy] = useState(false);

  const [pasteInput, setPasteInput] = useState("");
  const [pasteSlot, setPasteSlot] = useState("");
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [pasteBusy, setPasteBusy] = useState(false);

  const [targetTitle, setTargetTitle] = useState("");
  const [targetInput, setTargetInput] = useState("");
  const [guideUrl, setGuideUrl] = useState("");
  const [guideNotes, setGuideNotes] = useState("");
  const [targetError, setTargetError] = useState<string | null>(null);
  const [targetBusy, setTargetBusy] = useState(false);

  const wasOpenRef = useRef(false);
  const activeTargetRef = useRef(activeTargetBuild);
  activeTargetRef.current = activeTargetBuild;

  const titleId = useId();
  const snapshotTabId = useId();
  const pasteTabId = useId();
  const targetTabId = useId();
  const snapshotInputId = useId();
  const snapshotFormId = useId();
  const pasteInputId = useId();
  const pasteSlotId = useId();
  const pasteFormId = useId();
  const targetTitleId = useId();
  const targetInputId = useId();
  const guideUrlId = useId();
  const guideNotesId = useId();
  const targetFormId = useId();

  const tabRefs = useRef<Partial<Record<SyncModalTab, HTMLButtonElement | null>>>({});
  const snapshotTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pasteTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const targetTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!justOpened) return;

    const currentTarget = activeTargetRef.current;
    setTab(initialTab);
    setSnapshotInput("");
    setSnapshotError(null);
    setPasteInput("");
    setPasteSlot("");
    setPasteError(null);
    setTargetError(null);
    setTargetTitle(currentTarget?.title ?? "");
    setTargetInput("");
    setGuideUrl(currentTarget?.guideUrl ?? "");
    setGuideNotes(currentTarget?.guideNotes ?? "");

    queueMicrotask(() => {
      if (initialTab === "target") {
        targetTextareaRef.current?.focus();
      } else if (initialTab === "paste") {
        pasteTextareaRef.current?.focus();
      } else {
        snapshotTextareaRef.current?.focus();
      }
    });
  }, [open, initialTab]);

  const parsedPreview = useMemo(() => {
    if (!pasteInput.trim()) return null;
    return parsePastedItem(pasteInput);
  }, [pasteInput]);

  const pasteCandidateKeys = useMemo(() => {
    if (!parsedPreview || !parsedPreview.ok) return [];
    if (parsedPreview.item.isJewel) {
      const queueKeys =
        upgradePlan?.queue.filter((i) => i.subKind === "jewel").map((i) => i.key) ?? [];
      if (queueKeys.length > 0) return queueKeys;
      return activeSnapshot?.jewels.map((j) => `jewel:${j.nodeId}`) ?? [];
    }
    return parsedPreview.item.inferredSlots.map((slot) =>
      slot.startsWith("Flask ") || slot.startsWith("Charm ")
        ? `flask-charm:${slot}`
        : `gear:${slot}`
    );
  }, [parsedPreview, upgradePlan, activeSnapshot]);

  useEffect(() => {
    if (pasteCandidateKeys.length === 1) {
      setPasteSlot(pasteCandidateKeys[0]!);
    } else if (pasteCandidateKeys.length > 0 && !pasteCandidateKeys.includes(pasteSlot)) {
      const inQueue = upgradePlan?.queue.find((q) => pasteCandidateKeys.includes(q.key));
      setPasteSlot(inQueue?.key ?? pasteCandidateKeys[0]!);
    } else if (pasteCandidateKeys.length === 0) {
      setPasteSlot("");
    }
  }, [pasteCandidateKeys, pasteSlot, upgradePlan]);

  const selectedPasteBundle = useMemo(() => {
    if (!pasteSlot || !upgradePlan) return null;
    return (
      upgradePlan.milestoneBundles.find(
        (b) => b.status !== "complete" && b.members.some((m) => m.upgradeKey === pasteSlot)
      ) ?? null
    );
  }, [pasteSlot, upgradePlan]);

  const handleClose = () => {
    setSnapshotError(null);
    setPasteError(null);
    setTargetError(null);
    onClose();
  };

  const handleSnapshotSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSnapshotBusy(true);
    setSnapshotError(null);
    try {
      const result = await onImportSnapshot(snapshotInput);
      if (!result.ok) {
        setSnapshotError(result.message);
        return;
      }
      setSnapshotInput("");
      onClose();
    } catch (err: unknown) {
      setSnapshotError(err instanceof Error ? err.message : "Failed to import PoB2 Snapshot.");
    } finally {
      setSnapshotBusy(false);
    }
  };

  const handlePasteSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPasteBusy(true);
    setPasteError(null);
    try {
      const result = await onPasteItem({
        rawText: pasteInput,
        targetUpgradeKey: pasteSlot || undefined
      });
      if (!result.ok) {
        setPasteError(result.message);
        return;
      }
      setPasteInput("");
      setPasteSlot("");
      onClose();
    } catch (err: unknown) {
      setPasteError(err instanceof Error ? err.message : "Failed to paste item.");
    } finally {
      setPasteBusy(false);
    }
  };

  const handleTargetSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setTargetBusy(true);
    setTargetError(null);
    try {
      const result = await onSaveTargetBuild({
        rawInput: targetInput,
        title: targetTitle,
        guideUrl,
        guideNotes
      });
      if (!result.ok) {
        setTargetError(result.message);
        return;
      }
      setTargetInput("");
      onClose();
    } catch (err: unknown) {
      setTargetError(err instanceof Error ? err.message : "Failed to save Target Build.");
    } finally {
      setTargetBusy(false);
    }
  };

  const modalTitle =
    tab === "snapshot"
      ? "Sync PoB2 Snapshot"
      : tab === "paste"
        ? "Paste Item (Ctrl+C)"
        : "Target Build & Notes";

  return (
    <ModalDialog
      open={open}
      titleId={titleId}
      title={modalTitle}
      onClose={handleClose}
      footer={
        tab === "snapshot" ? (
          <>
            <span className="field-hint">Stored locally in OS AppData SQLite</span>
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={handleClose}>
                Cancel
              </button>
              <button
                type="submit"
                form={snapshotFormId}
                className="btn btn-primary"
                disabled={snapshotBusy || disabled}
              >
                {snapshotBusy ? "Importing…" : "Import Snapshot"}
              </button>
            </div>
          </>
        ) : tab === "paste" ? (
          <>
            <span className="field-hint">
              {selectedPasteBundle
                ? `Collects for ${selectedPasteBundle.name} without changing stats yet`
                : "Equips into local overlay until next PoB2 Snapshot"}
            </span>
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={handleClose}>
                Cancel
              </button>
              <button
                type="submit"
                form={pasteFormId}
                className="btn btn-primary"
                disabled={pasteBusy || disabled || !activeSnapshot}
              >
                {pasteBusy
                  ? "Saving…"
                  : selectedPasteBundle
                    ? "Collect for Bundle"
                    : "Equip Item"}
              </button>
            </div>
          </>
        ) : (
          <>
            <span className="field-hint">
              {activeTargetBuild
                ? "Leave PoB2 export blank to update URL or notes only"
                : "Paired PoB2 export + guide notes"}
            </span>
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={handleClose}>
                Cancel
              </button>
              <button
                type="submit"
                form={targetFormId}
                className="btn btn-primary"
                disabled={targetBusy || disabled}
              >
                {targetBusy ? "Saving…" : "Save Target Build"}
              </button>
            </div>
          </>
        )
      }
    >
      <div
        className="segmented modal-tabs"
        role="tablist"
        aria-label="Sync mode"
        onKeyDown={(event) => {
          handleTabListKeyDown(event, SYNC_TABS, tab, setTab, (next) => {
            tabRefs.current[next]?.focus();
          });
        }}
      >
        <button
          ref={(el) => {
            tabRefs.current.snapshot = el;
          }}
          id={snapshotTabId}
          type="button"
          className="seg-btn"
          role="tab"
          aria-selected={tab === "snapshot"}
          tabIndex={tab === "snapshot" ? 0 : -1}
          onClick={() => {
            setTab("snapshot");
            setPasteError(null);
            setTargetError(null);
          }}
        >
          Import PoB2 Snapshot
        </button>
        <button
          ref={(el) => {
            tabRefs.current.paste = el;
          }}
          id={pasteTabId}
          type="button"
          className="seg-btn"
          role="tab"
          aria-selected={tab === "paste"}
          tabIndex={tab === "paste" ? 0 : -1}
          onClick={() => {
            setTab("paste");
            setSnapshotError(null);
            setTargetError(null);
          }}
        >
          Paste Item
        </button>
        <button
          ref={(el) => {
            tabRefs.current.target = el;
          }}
          id={targetTabId}
          type="button"
          className="seg-btn"
          role="tab"
          aria-selected={tab === "target"}
          tabIndex={tab === "target" ? 0 : -1}
          onClick={() => {
            setTab("target");
            setSnapshotError(null);
            setPasteError(null);
          }}
        >
          Target Build &amp; Notes
        </button>
      </div>

      <div role="tabpanel" aria-labelledby={snapshotTabId} hidden={tab !== "snapshot"}>
        <form id={snapshotFormId} onSubmit={handleSnapshotSubmit}>
          <div className="field">
            <label htmlFor={snapshotInputId}>PoB2 share code or XML</label>
            <textarea
              ref={snapshotTextareaRef}
              id={snapshotInputId}
              className="input mono"
              rows={5}
              value={snapshotInput}
              onChange={(event) => setSnapshotInput(event.target.value)}
              placeholder="Paste URL-safe Base64 share code or <PathOfBuilding2> XML"
              data-initial-focus={tab === "snapshot" ? "" : undefined}
            />
            <span className="field-hint">
              Importing a fresh PoB2 Snapshot replaces any unverified local changes.
            </span>
          </div>
          {localOverlay?.hasChanges ? (
            <div className="paste-preview">
              <strong>Pending local changes ({localOverlay.changeCount})</strong>
              <ol className="reconcile-list">
                {localOverlay.changes.map((change) => (
                  <li key={change.id}>{change.label}</li>
                ))}
              </ol>
            </div>
          ) : null}
          {snapshotError ? (
            <div className="error-banner" role="alert">
              {snapshotError}
            </div>
          ) : null}
        </form>
      </div>

      <div role="tabpanel" aria-labelledby={pasteTabId} hidden={tab !== "paste"}>
        <form id={pasteFormId} onSubmit={handlePasteSubmit}>
          <div className="field">
            <label htmlFor={pasteInputId}>PoE 2 item block (Ctrl+C)</label>
            <textarea
              ref={pasteTextareaRef}
              id={pasteInputId}
              className="input mono"
              rows={6}
              value={pasteInput}
              onChange={(event) => {
                setPasteInput(event.target.value);
                if (pasteError) setPasteError(null);
              }}
              placeholder={"Item Class: Rings\nRarity: Rare\nViper Band\nRuby Ring\n--------\n..."}
              data-initial-focus={tab === "paste" ? "" : undefined}
            />
            <span className="field-hint">
              Hover an item in game and press Ctrl+C, then paste it here to equip or collect it.
            </span>
          </div>
          {parsedPreview?.ok ? (
            <div className="paste-preview">
              <strong>
                {parsedPreview.item.name}
                {parsedPreview.item.baseType &&
                parsedPreview.item.baseType !== parsedPreview.item.name
                  ? ` · ${parsedPreview.item.baseType}`
                  : ""}
              </strong>
              <small>
                {parsedPreview.item.rarity}
                {parsedPreview.item.itemLevel > 0 ? ` · ilvl ${parsedPreview.item.itemLevel}` : ""}
                {parsedPreview.item.totalSockets > 0
                  ? ` · ${parsedPreview.item.openSockets}/${parsedPreview.item.totalSockets} open sockets`
                  : ""}
                {parsedPreview.item.corrupted ? " · Corrupted" : ""}
              </small>
            </div>
          ) : parsedPreview && !parsedPreview.ok ? (
            <div className="error-banner" role="alert">
              {parsedPreview.error.message}
            </div>
          ) : null}
          {pasteCandidateKeys.length > 0 ? (
            <div className="field">
              <label htmlFor={pasteSlotId}>Target slot</label>
              <select
                id={pasteSlotId}
                className="input"
                value={pasteSlot}
                onChange={(event) => {
                  setPasteSlot(event.target.value);
                  if (pasteError) setPasteError(null);
                }}
              >
                {pasteCandidateKeys.map((key) => (
                  <option key={key} value={key}>
                    {formatUpgradeSlotLabel(key)}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          {!activeSnapshot ? (
            <p className="field-hint">Import a PoB2 Snapshot before pasting an item.</p>
          ) : null}
          {pasteError ? (
            <div className="error-banner" role="alert">
              {pasteError}
            </div>
          ) : null}
        </form>
      </div>

      <div role="tabpanel" aria-labelledby={targetTabId} hidden={tab !== "target"}>
        <form id={targetFormId} onSubmit={handleTargetSubmit}>
          <div className="field">
            <label htmlFor={targetTitleId}>Target name (optional)</label>
            <input
              id={targetTitleId}
              type="text"
              className="input"
              value={targetTitle}
              onChange={(event) => setTargetTitle(event.target.value)}
              placeholder="e.g. Peuget2 Immortal Whirling Blades"
            />
          </div>
          <div className="field">
            <label htmlFor={targetInputId}>Target Build PoB2 share code or XML</label>
            <textarea
              ref={targetTextareaRef}
              id={targetInputId}
              className="input mono"
              rows={4}
              value={targetInput}
              onChange={(event) => setTargetInput(event.target.value)}
              placeholder={
                activeTargetBuild
                  ? "Leave blank to keep existing Target Build PoB2 export"
                  : "Paste Target Build share code or <PathOfBuilding2> XML"
              }
              data-initial-focus={tab === "target" ? "" : undefined}
            />
          </div>
          <div className="field">
            <label htmlFor={guideUrlId}>Guide URL</label>
            <input
              id={guideUrlId}
              type="text"
              className="input mono"
              value={guideUrl}
              onChange={(event) => setGuideUrl(event.target.value)}
              placeholder="https://poe.ninja/poe2/pob/31d08"
            />
          </div>
          <div className="field">
            <label htmlFor={guideNotesId}>Progression &amp; Milestone Bundle notes</label>
            <textarea
              id={guideNotesId}
              className="input"
              rows={4}
              value={guideNotes}
              onChange={(event) => setGuideNotes(event.target.value)}
              placeholder="Notes on caps, breakpoints, and coordinated multi-piece swaps"
            />
          </div>
          {targetError ? (
            <div className="error-banner" role="alert">
              {targetError}
            </div>
          ) : null}
        </form>
      </div>
    </ModalDialog>
  );
}
