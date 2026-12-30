import { useEffect, useId, useState, type FormEvent } from "react";
import type { MilestoneBundleDefinition, MilestoneBundlePrerequisites, UpgradeQueueItem } from "../core/pob";
import type { SaveMilestoneBundleInput } from "../shared/planner-api";
import { ModalDialog } from "./ModalDialog";

export interface MilestoneBundleModalProps {
  open: boolean;
  editingBundle: MilestoneBundleDefinition | null;
  availableUpgrades: UpgradeQueueItem[];
  onClose: () => void;
  onSave: (input: SaveMilestoneBundleInput) => Promise<void>;
}

interface PrereqFieldDef {
  key: keyof MilestoneBundlePrerequisites;
  label: string;
  placeholder: string;
}

const PREREQ_FIELDS: readonly PrereqFieldDef[] = [
  { key: "minSpirit", label: "Min Spirit", placeholder: "160" },
  { key: "minFireResist", label: "Min Fire %", placeholder: "75" },
  { key: "minColdResist", label: "Min Cold %", placeholder: "75" },
  { key: "minLightningResist", label: "Min Light %", placeholder: "75" },
  { key: "minChaosResist", label: "Min Chaos %", placeholder: "0" },
  { key: "minStr", label: "Min Str", placeholder: "114" },
  { key: "minDex", label: "Min Dex", placeholder: "180" },
  { key: "minInt", label: "Min Int", placeholder: "150" }
];

type PrereqDraft = Partial<Record<keyof MilestoneBundlePrerequisites, string>>;

function prereqsToDraft(prereqs: MilestoneBundlePrerequisites | undefined): PrereqDraft {
  const draft: PrereqDraft = {};
  for (const field of PREREQ_FIELDS) {
    const val = prereqs?.[field.key];
    draft[field.key] = val !== undefined ? String(val) : "";
  }
  return draft;
}

export function MilestoneBundleModal({
  open,
  editingBundle,
  availableUpgrades,
  onClose,
  onSave
}: MilestoneBundleModalProps) {
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [prereqDraft, setPrereqDraft] = useState<PrereqDraft>({});
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const titleId = useId();
  const formId = useId();
  const nameId = useId();
  const notesId = useId();

  useEffect(() => {
    if (!open) return;
    setName(editingBundle?.name ?? "");
    setNotes(editingBundle?.notes ?? "");
    setPrereqDraft(prereqsToDraft(editingBundle?.prerequisites));
    setSelectedKeys(new Set(editingBundle?.memberKeys ?? []));
    setError(null);
  }, [open, editingBundle]);

  const toggleKey = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    const prerequisites: MilestoneBundlePrerequisites = {};
    for (const field of PREREQ_FIELDS) {
      const raw = prereqDraft[field.key]?.trim() ?? "";
      if (!raw) continue;
      const num = Number(raw);
      if (!Number.isFinite(num) || num < 0) {
        setError(`${field.label} must be a non-negative number.`);
        return;
      }
      prerequisites[field.key] = num;
    }

    setBusy(true);
    try {
      const input: SaveMilestoneBundleInput = {
        name,
        notes,
        prerequisites,
        memberKeys: [...selectedKeys]
      };
      if (editingBundle?.id) {
        input.id = editingBundle.id;
      }
      await onSave(input);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save Milestone Bundle.");
    } finally {
      setBusy(false);
    }
  };

  const optionMap = new Map<string, string>();
  for (const item of availableUpgrades) {
    optionMap.set(item.key, item.title);
  }
  for (const key of editingBundle?.memberKeys ?? []) {
    if (!optionMap.has(key)) {
      optionMap.set(key, `${key} (not in pending queue)`);
    }
  }
  const options = [...optionMap.entries()];

  return (
    <ModalDialog
      open={open}
      titleId={titleId}
      title={editingBundle ? "Edit Milestone Bundle" : "Create Milestone Bundle"}
      onClose={onClose}
      footer={
        <>
          <span className="field-hint">Locked pieces wait until prerequisite floors are met</span>
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" form={formId} className="btn btn-primary" disabled={busy}>
              {busy ? "Saving…" : "Save Bundle"}
            </button>
          </div>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor={nameId}>Bundle name</label>
          <input
            id={nameId}
            type="text"
            className="input"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Immortal Defensive Swap"
            data-initial-focus=""
          />
        </div>
        <div className="field">
          <label htmlFor={notesId}>Bundle notes (optional)</label>
          <textarea
            id={notesId}
            className="input"
            rows={2}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Why these pieces must be equipped together"
          />
        </div>

        <fieldset className="bundle-fieldset">
          <legend>Prerequisite floors</legend>
          <div className="prereq-grid">
            {PREREQ_FIELDS.map((field) => {
              const inputId = `${formId}-${field.key}`;
              return (
                <div className="field prereq-field" key={field.key}>
                  <label htmlFor={inputId}>{field.label}</label>
                  <input
                    id={inputId}
                    type="number"
                    min={0}
                    className="input num"
                    value={prereqDraft[field.key] ?? ""}
                    onChange={(event) =>
                      setPrereqDraft((prev) => ({ ...prev, [field.key]: event.target.value }))
                    }
                    placeholder={field.placeholder}
                  />
                </div>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="bundle-fieldset">
          <legend>Grouped upgrade pieces</legend>
          {options.length === 0 ? (
            <p className="muted-note">No remaining upgrades detected between Snapshot and Target Build.</p>
          ) : (
            <div className="member-checklist">
              {options.map(([key, label]) => (
                <label key={key} className="check-row">
                  <input
                    type="checkbox"
                    checked={selectedKeys.has(key)}
                    onChange={() => toggleKey(key)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          )}
        </fieldset>

        {error ? (
          <div className="error-banner" role="alert">
            {error}
          </div>
        ) : null}
      </form>
    </ModalDialog>
  );
}
