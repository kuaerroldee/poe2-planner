import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { SaveTargetBuildInput, TargetBuildSummary } from "../shared/planner-api";
import { ModalDialog } from "./ModalDialog";
import { handleTabListKeyDown } from "./ui-helpers";

export type SyncModalTab = "snapshot" | "target";

export interface SyncModalProps {
  open: boolean;
  initialTab: SyncModalTab;
  activeTargetBuild: TargetBuildSummary | null;
  disabled: boolean;
  onClose: () => void;
  onImportSnapshot: (rawInput: string) => Promise<{ ok: true } | { ok: false; message: string }>;
  onSaveTargetBuild: (
    input: SaveTargetBuildInput
  ) => Promise<{ ok: true } | { ok: false; message: string }>;
}

const SYNC_TABS: readonly SyncModalTab[] = ["snapshot", "target"];

export function SyncModal({
  open,
  initialTab,
  activeTargetBuild,
  disabled,
  onClose,
  onImportSnapshot,
  onSaveTargetBuild
}: SyncModalProps) {
  const [tab, setTab] = useState<SyncModalTab>(initialTab);
  const [snapshotInput, setSnapshotInput] = useState("");
  const [snapshotError, setSnapshotError] = useState<string | null>(null);
  const [snapshotBusy, setSnapshotBusy] = useState(false);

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
  const targetTabId = useId();
  const snapshotInputId = useId();
  const snapshotFormId = useId();
  const targetTitleId = useId();
  const targetInputId = useId();
  const guideUrlId = useId();
  const guideNotesId = useId();
  const targetFormId = useId();

  const tabRefs = useRef<Partial<Record<SyncModalTab, HTMLButtonElement | null>>>({});
  const snapshotTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const targetTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!justOpened) return;

    const currentTarget = activeTargetRef.current;
    setTab(initialTab);
    setSnapshotInput("");
    setSnapshotError(null);
    setTargetError(null);
    setTargetTitle(currentTarget?.title ?? "");
    setTargetInput("");
    setGuideUrl(currentTarget?.guideUrl ?? "");
    setGuideNotes(currentTarget?.guideNotes ?? "");

    // Move focus after tab state updates so reopening on a different tab focuses the visible input.
    queueMicrotask(() => {
      if (initialTab === "target") {
        targetTextareaRef.current?.focus();
      } else {
        snapshotTextareaRef.current?.focus();
      }
    });
  }, [open, initialTab]);

  const handleClose = () => {
    setSnapshotError(null);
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

  const modalTitle = tab === "snapshot" ? "Sync PoB2 Snapshot" : "Target Build & Notes";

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
            setTargetError(null);
          }}
        >
          Import PoB2 Snapshot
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
              Character import uses PoB2&apos;s official GGG OAuth — no account cookies required.
            </span>
          </div>
          {snapshotError ? (
            <div className="error-banner" role="alert">
              {snapshotError}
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
