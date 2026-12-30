# Project Progress
Last updated: 2026-12-30 10:02 UTC (2026-12-30 18:02 PHT)

## Goal

Build `POE2Planner`, a reusable, local-first Electron desktop application (TypeScript, React/Vite, SQLite) that imports a Path of Exile 2 character via Path of Building 2 (**PoB2**), diffs gear and non-gear systems against a hybrid **Target Build** (PoB2 export plus written guide breakpoints/notes), ranks upgrades in a **Milestone Bundle**-gated value-per-currency **Upgrade Queue**, finds cheapest **Acceptable Item** listings on official PoE 2 Trade (defaulting to **Instant Buyout** with `poe.ninja` currency normalization), and runs a rate-limit-safe Live Search WebSocket watcher with OS-encrypted credentials, an illustrated **Setup Wizard**, and secret-free **Guide Presets**.

Reference docs:
- Design doc & canonical terminology: `docs/poe2-build-planner-design.md`
- Reconciled interactive visual prototype: `docs/poe2-build-planner-visual.html`
- Proposed redesign on `design/planner-redesign` — [plan](docs/poe2-build-planner-redesign.md) and [offline prototype](docs/poe2-build-planner-redesign.html)
- Agent workflow conventions: `AGENTS.md`, `docs/agents/issue-tracker.md`, `docs/agents/triage-labels.md`, `docs/agents/domain.md`

"Done" means GitHub Issues `#1`–`#9` are implemented on feature branches, validated and PR'd through `/no-mistakes`, and merged to `main`.

> **Maintenance rule:** Keep this `PROGRESS.md` updated after every meaningful step (finishing a feature, fixing a bug, making a design decision), not just at the end.

## Current Status

The redesign proposal starts from `main` at `a11e096`. The player’s priority is the next safe upgrade, its reason and cost. The sample groups linked changes and separates collecting items from applying the full set. The Electron app and original prototype are unchanged. Chromium checks covered the two Electron window sizes and three narrower layouts, including budget filtering, alerts, undo, milestone prerequisites and simulated sync.

The offline prototype now bundles [12 game and trade icons](docs/redesign/README.md). Match the image to the base item, passive or material being discussed. Verified image loading and each recommendation state offline at all five widths.

The [Trade view](docs/poe2-build-planner-redesign.html#trade) and **Edit search filters** in each listing panel support per-slot minimums, budget and listing options. **Show first → Multiple stats** ranks eligible offers by the number of preferred stats, then by rolls in the player's chosen order, then by price. The plan and alerts keep the cheapest eligible price. **Custom score (advanced)** retains the original weights and score threshold. Offline Chromium checks at five widths covered keyboard and touch reordering, slot changes, plan and alert pricing, filtered purchases, watch settings, empty results, independent resets, alternate milestone items, undo and sync.

Trade priorities now support drag and drop with a mouse or touch grip. The arrow buttons remain available. Offline Chromium checks covered reordering across seven rows, scrolling near the window edge, cancelled drags, reduced motion and touch emulation.

Issue `#1` is merged and closed on `main` (PR `#10`, commit `744ef74`). Issue `#2` is implemented, two-axis code-reviewed, fixed, and verified (typecheck, 5 test files / 43 tests, production build) on branch `feat/2-target-build-milestone-queue`, pushed to `origin` and ready to be gated into a PR with `/no-mistakes` locally on T3.

## Completed

- **Agent & Repo Configuration (`main` @ `12d3f24`)**
  - Configured GitHub issue tracker, 5 canonical triage labels, and single-context domain docs: `AGENTS.md`, `docs/agents/issue-tracker.md`, `docs/agents/triage-labels.md`, `docs/agents/domain.md`.
- **Issue `#1` — Electron app shell, OS AppData SQLite storage, and PoB2 Snapshot import (`CLOSED`, merged via PR `#10` @ `744ef74`)**
  - Project & build setup: `.gitignore`, `package.json` (`electron: "39.8.10"`, `esbuild: "^0.25.12"`), `package-lock.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `scripts/build-electron.mjs`.
  - Shared contract: `src/shared/constants.ts`, `src/shared/ipc-channels.ts`, `src/shared/planner-api.ts`.
  - PoB2 codec (`src/core/pob/`): `codec.ts`, `types.ts`, `index.ts` — URL-safe Base64 + zlib and raw `<PathOfBuilding2>` XML decoding with `MAX_POB2_INPUT_BYTES` cap and DOCTYPE/ENTITY rejection.
  - OS AppData SQLite workspace (`src/main/workspace/`): `paths.ts`, `schema.ts`, `workspace.ts`, `index.ts` — strict OS user-data directory isolation (`%LOCALAPPDATA%/POE2Planner`, `~/Library/Application Support/POE2Planner`, `$XDG_CONFIG_HOME/poe2planner` or `~/.config/poe2planner`), native `node:sqlite` (`DatabaseSync`), multi-profile persistence, and timestamped Snapshot history.
  - Electron shell & IPC: `src/main/index.ts`, `src/main/ipc.ts`, `src/preload/index.ts` (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `!app.isPackaged` dev URL guard, `will-navigate` guard, production CSP header, runtime IPC validation).
  - Renderer UI: `src/renderer/index.html`, `src/renderer/styles.css`, `src/renderer/format.ts`, `src/renderer/ModalDialog.tsx`, `src/renderer/App.tsx`, `src/renderer/main.tsx`, `src/renderer/env.d.ts` — dark-slate header, 5-vital strip with deficit highlights, live-updating Snapshot age (30s interval), Sync PoB2 and New Profile modals.
  - Tests: `tests/setup.ts`, `tests/fixtures/pob2-xml.ts`, `tests/core/pob-codec.test.ts`, `tests/main/workspace.test.ts`, `tests/main/ipc.test.ts`, `tests/renderer/app.test.tsx`.
- **Issue `#2` — Hybrid Target Build ingestion, Milestone Bundles, and unified Upgrade Queue (implemented & reviewed on `feat/2-target-build-milestone-queue`, awaiting `/no-mistakes` PR)**
  - Unified diff & Milestone Bundle engine: `src/core/pob/plan-types.ts`, `src/core/pob/diff/stats.ts`, `src/core/pob/diff/detectors.ts`, `src/core/pob/diff/plan.ts`, `src/core/pob/index.ts` — isolated fail-open detectors across equipment, active/support gems (levels/quality), Jeweller socket links (`socketCount`-aware), passive tree nodes, jewels, amulet anoints, runes/soul cores, and flasks/charms; dual-stat mod parsing; zero-valued prerequisite floors; explicit `targetKeys` and `failedModules` tracking so skipped/missing bundle members never falsely mark `"complete"`; strict priority tiers (`cap-fix` → `milestone-ready` → `general` → `milestone-locked`).
  - Versioned SQLite migrations & workspace APIs: `src/main/workspace/schema.ts` (`CURRENT_SCHEMA_VERSION = 2`, `BEGIN IMMEDIATE` `runInTransaction`, `PRAGMA user_version` `0 → 1 → 2` adding `target_builds` and `milestone_bundles` while preserving `#1` profiles and Snapshots), `src/main/workspace/workspace.ts` (`saveTargetBuild` with optional PoB2 input on metadata updates, `saveMilestoneBundle`, `deleteMilestoneBundle`, live `upgradePlan` computation).
  - Shared constants, IPC, preload, safe external links: `src/shared/constants.ts` (`PREREQ_KEYS`, bounds, `isSafeHttpUrl`), `src/shared/ipc-channels.ts`, `src/shared/planner-api.ts`, `src/main/ipc.ts` (bounds & finite checks), `src/preload/index.ts`, `src/main/index.ts` (`shell.openExternal` for `http:`/`https:` only with `.catch()`).
  - Renderer UI: `src/renderer/ui-helpers.ts`, `src/renderer/SyncModal.tsx` (Snapshot + Target Build & Notes tabs with focus restoration), `src/renderer/MilestoneBundleModal.tsx` (zero-floor support, persistent editing checkboxes), `src/renderer/UpgradeQueueView.tsx` (Milestone Bundle bar with `notes` and `matched` counts, clickable truncated header Guide URL, scrollable `role="tablist"` category filters with live counts & arrow keys, expandable `<details>`/`<summary>` rows), `src/renderer/App.tsx` (pre-Snapshot Target Build callout, Target summary in Guide Notes modal, stale profile-switch guards), `src/renderer/styles.css` (WCAG AA locked-row contrast, `summary`/`a` `:focus-visible`, token cleanup).
  - Tests (43/43 passing): `tests/fixtures/pob2-xml.ts` (paired diff fixtures), `tests/core/pob-diff.test.ts` (6), `tests/core/pob-codec.test.ts` (13), `tests/main/ipc.test.ts` (1), `tests/main/workspace.test.ts` (13, including v0→v2 migration and `user_version = 99` rejection), `tests/renderer/app.test.tsx` (10).
  - Addressed parallel Standards (24 findings, 17 resolved) and Spec (12 findings, 10 resolved) code-review reports in a follow-up fix commit on the feature branch.
- **Note on `#1` label:** Issue `#1` is `CLOSED`; the leftover `ready-for-agent` label is harmless triage history (open-issue queries filter by `--state open`).

## In Progress

- **Issue `#2` delivery via `/no-mistakes`:** All code, tests, build checks, and review fixes are complete and committed cleanly on `feat/2-target-build-milestone-queue` (no uncommitted or partial files). Stopped immediately before running `/no-mistakes` so the user can switch to their local machine (T3) and run `/no-mistakes` using their signed-in `agy` CLI + Gemini Helium (High) to open the PR (`Closes #2`).

## Next Steps

1. On your local machine (T3), pull `main` and switch to the feature branch:
   ```bash
   git fetch origin
   git checkout main && git pull --ff-only origin main
   git checkout feat/2-target-build-milestone-queue
   ```
2. Verify local `no-mistakes` + `agy` setup:
   - Run `no-mistakes doctor` and confirm `agy` is detected and `gate validation` passes.
   - Run `no-mistakes init` in the repository root if the local `no-mistakes` remote isn't configured on this machine yet.
   - Configure `~/.no-mistakes/config.yaml` with `agent: antigravity` and `agent_args_override.antigravity: ["--model", "gemini-helium-high"]` (do **not** use `agent_config` — `no-mistakes` v1.106.1 refuses it for `antigravity`).
   - CI checks and local gate commands are configured in `.github/workflows/ci.yml` (Node 22, `typecheck`, `test`, `build`) and `.no-mistakes.yaml` (`ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci`, `npm run typecheck`, `npm test && npm run build`).
3. Run `/no-mistakes` on `feat/2-target-build-milestone-queue` to validate, push, and open the PR closing `#2` (e.g., `no-mistakes axi run --closes 2 --intent "<Issue #2 intent>"`), resolve any gate findings, merge the PR into `main`, and delete the feature branch once merged.
4. Update `PROGRESS.md` on `main` to move `#2` to Completed (with its PR link and merge SHA).
5. Pick the next unblocked ticket (using a separate feature branch per ticket and pre-agreeing TDD seams before coding):
   - **Recommended critical path:** Issue `#4` — *poe.ninja economy pricing and PoE 2 Trade cheapest Acceptable Item finder* (unblocked once `#2` merges; unlocks `#5`, `#6`, `#7`, `#8`).
   - **Independent parallel option:** Issue `#3` — *Illustrated Setup Wizard, OS-encrypted credentials, and live connection testers* (already unblocked; needed for `#6` and `#7`).
   - **Remaining roadmap:** `#5` (blocked by `#4`), `#7` (blocked by `#4`, `#3`), `#8` (blocked by `#4`, `#2`), `#6` (blocked by `#5`, `#4`, `#3`), `#9` (blocked by `#8`, `#7`, `#6`).
6. Optional workflow tuning: consider updating the personal `implement` skill to skip its redundant internal `/code-review` step once `/no-mistakes` handles review + PR creation so you don't pay double review quota per ticket.

## Key Decisions

- **Electron & SQLite stack:** Pinned `electron: "39.8.10"` (bundles Node `22.22.1` with native `node:sqlite` `DatabaseSync`), React `19`, Vite `6`, Vitest `3`, `fast-xml-parser`, `esbuild` — zero native C++ rebuilds.
- **Deep backend seam:** Merged SQLite store and app service into `src/main/workspace/` (`openPlannerWorkspace` + `resolveUserDataDir`), tested against real temp-dir SQLite files.
- **Versioned SQLite migrations:** `PRAGMA user_version` (`CURRENT_SCHEMA_VERSION = 2`) wrapped in `BEGIN IMMEDIATE` via shared `runInTransaction` in `src/main/workspace/schema.ts`; future schema changes must append migrations and bump `CURRENT_SCHEMA_VERSION`.
- **OS AppData isolation:** Never store SQLite DB or secrets inside the application install directory; reject relative env path overrides.
- **Unified diff engine compatibility & safety:** `buildUpgradePlan` (`src/core/pob/`) reads anoint/rune/flask-charm data from existing `Pob2Item.rawText` and `slot` so `#1` Snapshots diff immediately post-migration. Each non-gear detector runs in `runIsolatedDetector`; `targetKeys` + `failedModules` ensure fail-open/missing Milestone Bundle members are marked `"Unverified"` rather than falsely `"complete"`.
- **Priority & gating order:** Strictly `cap-fix` → `milestone-ready` → `general` → `milestone-locked`, clearing `addressesDeficits` on locked rows and keeping rune/anoint lines out of equipment deficit matching to prevent double-crediting.
- **Electron security & CSP:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `!app.isPackaged` dev URL guard, `will-navigate` guard, runtime IPC payload validation with shared length/value bounds in `src/shared/constants.ts`, production-only CSP header in `src/main/index.ts`, and `isSafeHttpUrl` + `shell.openExternal(...).catch()` for external links.
- **UI & accessibility:** Native `<dialog>` (light-dismiss fallback), native `<details>`/`<summary>` disclosure rows (no headings inside `<summary>`), scrollable `role="tablist"` with roving `tabIndex`, arrow keys, and `aria-selected` border underline (no `aria-controls`, per Modern Web Guidance), solid contrast on locked rows (no opacity fade).
- **Standing user workflow preferences:**
  - Always create and switch to a separate branch before making code changes for `/implement`.
  - Pre-agree public interfaces and TDD seams before writing tests/code.
  - Route PR creation through `/no-mistakes` before merging to `main` (configured with `agy` + Gemini Helium High).
  - Keep `PROGRESS.md` updated after every meaningful step.
  - Whenever an action completes or you are waiting on the user, provide concrete suggested next steps.
  - Use domain terms consistently (`PoB2`, `Snapshot`, `Target Build`, `Milestone Bundle`, `Acceptable Item`, `Instant Buyout`, `Setup Wizard`, `Guide Preset`).

## Rejected Approaches

- **Running `/no-mistakes` inside the remote cloud VM:** Rejected — container has no `agy` binary or OS keyring, per-conversation VM state does not persist across chats, background CI monitor pauses when chat pauses, and `GEMINI_API_KEY` bills separately instead of using the user's Antigravity plan quota.
- **`agent_config` for `antigravity` in `~/.no-mistakes/config.yaml`:** Refused by `no-mistakes` v1.106.1; use `agent_args_override.antigravity: ["--model", "gemini-helium-high"]` instead.
- **Static `<meta>` CSP in `index.html`:** Broke Vite dev HMR; replaced with production-only HTTP header CSP in `src/main/index.ts`.
- **Undocumented `inflateRawSync` fallback and exporting `encodePob2ShareCode` from `src/core/pob/`:** Removed as scope creep / test-only helper (moved to `tests/fixtures/pob2-xml.ts`).
- **Treating missing `candidatesByKey` entries as matched in Milestone Bundles:** Rejected in code review because a throwing fail-open detector or stale bundle key could falsely flip a bundle to `"complete"`.
- **`opacity: 0.78` on locked queue items:** Failed WCAG AA contrast on `--text-3`; replaced with `--warn-border` + `--bg`.
- **Committing Matt Pocock / `no-mistakes` skills into repo `.agents/`:** Removed; user relies on personal/global skill installs.

## Known Issues

- **Node 22 `ExperimentalWarning: SQLite`:** Printed to stderr during Vitest runs; harmless informational warning from `node:sqlite`.
- **Deferred non-blocking code-review items:**
  - `src/main/workspace/` naming vs `src/main/storage/` in `docs/poe2-build-planner-design.md`.
  - Milestone Bundle keys currently operate at `passives:tree` and `gem:<group>` granularity rather than individual passive clusters or support gems.
  - 1-piece Milestone Bundles are permitted, and `Remove` bundle has no confirmation dialog yet.
  - `format.ts` uses a fixed 50% Chaos Resist caution threshold while `stats.ts` uses a target-driven floor (`min(target.chaos, 75)`).
  - Normalized `milestone_bundles` table vs Blueprint #5 inline column (stale bundles on Target swap safely show `"Unverified"`).
  - `sort_order` column in `milestone_bundles` is reserved for future reordering.
  - Packaged `app.asar` sibling check in `src/main/workspace/paths.ts` deferred to Issue `#9`.
- **Quota note:** Running both `/implement`'s internal two-axis `/code-review` and `/no-mistakes` Review runs two AI reviews per ticket.

## How to Run / Test

```bash
# Install dependencies
npm install

# Type-check
npm run typecheck

# Run full Vitest suite (once) / watch mode
npm test
npm run test:watch

# Build renderer + Electron main/preload bundles (dist/)
npm run build

# Launch Electron desktop app
npm start

# Run Vite renderer dev server standalone
npm run dev:renderer

# Check no-mistakes health and gate current feature branch (local T3)
no-mistakes doctor
no-mistakes axi run --closes 2 --intent "<Issue #2 intent>"
```
