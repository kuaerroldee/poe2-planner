# POE2Planner progress

Updated 2027-01-02 (PHT)

POE2Planner is a local-first desktop planner for Path of Exile 2. It aims to help a player follow a guide, keep build requirements intact and choose the best upgrade for their budget. The project is complete when GitHub issues #1–#9 have been implemented, validated and merged into `main`.

## Current status

**Trade2 reliability fix merged in [PR #23](https://github.com/kuaerroldee/poe2-planner/pull/23) at `131d154`.** No-mistakes (Antigravity — Gemini Helium High) and GitHub Actions passed. Fresh Windows artifacts from [Build desktop artifacts run #53170617702](https://github.com/kuaerroldee/poe2-planner/actions/runs/53170617702) are verified in `release/windows/` and ready for live Trade2 Search, Watch, and Discord re-testing.

**Issue #9 merged in [PR #21](https://github.com/kuaerroldee/poe2-planner/pull/21) at `652c543`.** No-mistakes (Antigravity — Gemini Helium High) and GitHub Actions passed.

**Issue #8 merged in [PR #20](https://github.com/kuaerroldee/poe2-planner/pull/20) at `5b86879`.** No-mistakes and GitHub Actions passed.

**Issue #7 merged in [PR #19](https://github.com/kuaerroldee/poe2-planner/pull/19) at `3ea9de8`.** No-mistakes and GitHub Actions passed. **Issue #6 merged in [PR #18](https://github.com/kuaerroldee/poe2-planner/pull/18) at `c1ffab6`.**

**[PR #16](https://github.com/kuaerroldee/poe2-planner/pull/16) merged into `main` at `06e0b40`, closing Issue #5.** **[PR #15](https://github.com/kuaerroldee/poe2-planner/pull/15) merged at `570b919`, closing Issue #4.** **[PR #13](https://github.com/kuaerroldee/poe2-planner/pull/13) merged at `bdad083` and [PR #14](https://github.com/kuaerroldee/poe2-planner/pull/14) aligned Issues #4/#5 and `AGENTS.md` at `f49bbfd`.**

**The Electron app** now implements PoB2 Snapshot and Target Build import, Milestone Bundles, `poe.ninja` economy pricing, rate-limited Trade2 search, the redesigned workspace, optimistic local equip and Snapshot reconciliation, the Setup Wizard, and Live Search with optional Discord delivery, backed by SQLite `v5`. The optional Headless PoB2 verifier adds exact finalist deltas and a Copy Item for PoB2 fallback. Guide Presets share Target Builds, Milestone Bundles and tuned slot defaults while keeping personal data local. Desktop packaging, system tray controls, and friend installation setup are complete. All roadmap issues (#1–#9) are closed and merged into `main`.

The [product scope](docs/poe2-build-planner-design.md) and [original prototype](docs/poe2-build-planner-visual.html) remain intact. The [redesign plan](docs/poe2-build-planner-redesign.md), [product principles](PRODUCT.md), [visual guide](DESIGN.md) and [asset sources](docs/redesign/README.md) describe the approved redesign.

> Update this file after each feature, fix or design decision. Record what changed, why, what was verified and what remains open so work can resume without the chat.

## Where to resume

**Next step.** All roadmap issues (#1–#9) are closed and merged into `main`. Core Windows smoke testing passed (`Sync PoB2` Snapshot import, `%LOCALAPPDATA%\POE2Planner` persistence, tray lifecycle, Setup **Test Connection**, and Discord **Send Test**). The three Trade2 search/watch reliability bugs surfaced in Step 4 were fixed and merged in [PR #23](https://github.com/kuaerroldee/poe2-planner/pull/23) (`131d154`), and fresh Windows builds from [Build desktop artifacts run #53170617702](https://github.com/kuaerroldee/poe2-planner/actions/runs/53170617702) (`windows-2022` and `ubuntu-24.04` succeeded; `macos-15` was cancelled in queue) are downloaded and SHA-256 verified in `release/windows/` (`POE2Planner-0.1.0-windows-x64-portable.exe` `b7c33af14897c3c5a893b5464783def46e297b6d6ff6e983d8646e4dd67df45a`, `POE2Planner-0.1.0-windows-x64-setup.exe` `8649b2d9f7b8181589ad94fb08ba0d5719f1b3faf5742e855c3fa1ec4e163571`). Quit any older Windows tray instance, launch the rebuilt artifact in `release/windows/`, and re-test live **Search Trade2**, **Watch** (`Live Alerts`), and **Discord** embeds. Optional follow-ups: update [SetupWizard.tsx](src/renderer/SetupWizard.tsx) `POESESSID` copy (`setup-wizard-poesessid-copy`), test optional Windows Headless PoB2 + LuaJIT (`Verify finalists`), and optionally publish a `v0.1.0` GitHub Release (combining/renaming per-platform `SHA256SUMS.txt` files if attaching multiple OSes).

1. **Aligned #4 and #5 with the redesign.** Issues [#4](https://github.com/kuaerroldee/poe2-planner/issues/4) (closed via PR #15) and [#5](https://github.com/kuaerroldee/poe2-planner/issues/5) (closed via PR #16) match [PR #13](https://github.com/kuaerroldee/poe2-planner/pull/13). [AGENTS.md](AGENTS.md) points implementation and review sessions to [the redesign plan](docs/poe2-build-planner-redesign.md) and [interactive prototype](docs/poe2-build-planner-redesign.html).
2. **Keep upgrade order and listing order separate.** Start with `buildUpgradePlan` in [plan.ts](src/core/pob/diff/plan.ts) and [UpgradePlanView.tsx](src/renderer/views/UpgradePlanView.tsx). Preserve requirement fixes and milestone locks when adding damage and effective HP gains per unit of currency. Within a slot, apply hard requirements before ranking offers. Use the cheapest eligible offer for plan and alert prices. Omit unavailable prices and flag unknown requirements.
3. **Issues #4 and #5 are implemented and tested with mocked responses.** See [Issue #4 notes](#issue-4--economy-pricing-trade2-acceptable-item-finder--redesigned-ui) and [Issue #5 notes](#issue-5--optimistic-local-equip-paste-item--snapshot-reconciliation).

No open roadmap issues remain. All issues (#1–#9) are closed and merged into `main`.

## Redesign decisions and fixes · PR #13

### From the dashboard to one recommendation

- **`e97ccba` — Start with the player's decision.** Created `design/planner-redesign` from `a11e096`. The old layout repeated the same listing and price, and pushed the first upgrade about 500 px down at 960 × 620. The player asked to see “my next safe upgrade, why it matters, and its cost.” The new **Upgrade plan** shows one recommendation with the slot, reason, before/after stats and price. **View listings** opens gear offers. **View steps** explains materials and actions for anoints and skills.
- **Keep alternatives easy to scan.** **Up next** shows one gain, cost and any blocker for each alternative. Its type filter leaves the recommendation visible. The full Snapshot lives in **Character**, the Target Build and bundles in **Guide**, and optional watches behind the bell and settings. Keep critical requirements, Snapshot age, **Sync PoB2** and unverified changes visible on the plan.
- **Collect linked pieces before applying them.** The sample lets a player buy armour and a jewel separately without changing character stats. Apply the set and six passive changes together only after all pieces and prerequisites are ready. Keep the passive refund cost in gold separate from the item prices in Exalted Orbs (ex). Purchases are manual. **Undo last** reverses a pending change and a simulated matching Snapshot clears the unverified notice.
- **`22edbb4` — Make items recognizable.** Replaced stand-in illustrations with 12 local PoE 2 icons for gear, a passive, a gem and materials. Match by base type, e.g. Viper Band uses Ruby Ring and Dusk Loop uses Prismatic Ring. Updated the sample to Honed Dagger, Solar Amulet and Rapid Attacks I. Prefer the listing's own icon when live data is available. Keep the item name visible when art is unknown. Bundled Inter and Source Serif 4 support the dark slate layout with brass selections and mint gains.

### Trade search and ranking

| Change | Decision and behavior to preserve |
| --- | --- |
| `fa63d13` | Players could not find the stat filters. Added **Trade** to navigation and **Edit search filters** to the listing drawer. Both open the same editor for Ring 2, Main hand, Body armour or Jewel. Edit minimums, max price, listing type, watch, item level and applicable open sockets alongside matching offers. |
| `95ed18a` | Raw weights were hard to interpret. **Show first** defaults to **Lowest price** and offers single-stat choices such as **Most Energy Shield**. Show the extra benefit and price. A preference can move a listing up without excluding cheaper matches. |
| `6b1d0d5` | Added a way to prefer several stats without calculating points. Rank by the number of preferred stats matched, then compare rolls in the player's chosen order, then prefer the lower price. Show the match count and values in that order. |
| `b3125c8` | Added mouse and touch dragging, fixed rank numbers, a 44 px grip, preview, edge scrolling and arrow buttons for keyboard or tap. Commit the new order on drop. Escape or releasing outside the list cancels it. **Add priority** and × edit the list. |
| `43e1db3` | Merged `main` through PR #12 into the redesign branch. Resolved the timestamp and status conflicts in `PROGRESS.md`, preserving the app and redesign history. App source and tests matched `main`. |
| `c34531b`, `7af2893` | The first no-mistakes review caught a misleading price comparison. The player chose the **tied runner-up** when a stat breaks a tie. Other comparisons use the cheapest eligible match. Fixed drag preview positioning for rows of different heights and updated `.impeccable/design.json` with the Trade tab and the 900, 700 and 385 px breakpoints. Documented the price rule and opened PR #13. |
| `8c05a1c` | Replaced **Multiple stats** and **Custom score** in the dropdown with the visible **Prioritize stats** and **Set points per stat** checkboxes. Checking either disables the dropdown and the other box. Unticking restores the previous dropdown sort. Each slot remembers its priorities, points and filters independently during the session. |
| `1cea47d`, `bdad083` | Ran no-mistakes again and updated the same PR. Corrected the narrow-screen notes. At 700 px and below, single-stat and priority comparisons appear in the editor, points comparisons above results, and the match count jumps to results. The reviewed commit passed CI and merged into `main`. |

**How the controls interact.** On first use, **Prioritize stats** supplies two editable sample priorities so dragging works immediately. A previously selected single stat starts first. Clearing the list keeps the box checked and temporarily sorts by price. **Set points per stat** shows sliders, a live example based on the slider being adjusted, and **Minimum points**. Each roll contributes its value times its points per unit. The highest total wins. The points threshold applies only while checked.

In the HTML, `matching()` applies eligibility rules and returns offers in price order. `orderedMatches()` ranks those offers for browsing. The plan, remaining bundle cost and alerts use the cheapest eligible offers. Required minimums stay active in every mode. Ring 2 needs at least 11% fire resistance and 2 Strength. Body armour needs 30 Spirit. Instant Buyout is the default. **Reset filters** affects one slot and preserves its watch. The footer **Reset** restores the entire sample.

### Verification and examples to repeat

Both no-mistakes runs reached `checks-passed` after review, testing, documentation, lint and CI. The final [build-test job](https://github.com/kuaerroldee/poe2-planner/actions/runs/52761293997/job/163302419295) passed type checking, 47 app tests across five files and the production build. The [PR evidence](https://github.com/kuaerroldee/poe2-planner/pull/13) separately records offline Chromium checks, screenshots and zero external requests or browser errors. The temporary browser scripts were never committed.

Open the local HTML and start each example from **Reset**. These values come from the sample data.

| Try this | Expected result |
| --- | --- |
| Open **Upgrade plan** at 960 × 620 and 1280 × 840. | Ring 2 starts at 28 ex. Viper Band takes fire resistance from 64% to the 75% cap and Strength from 112 to 128, clearing 114. Two alternatives fit at minimum size and all four at the larger size. |
| Choose **View listings → Edit search filters → Show first → Most Energy Shield**. Tick **Prioritize stats** and drag Life above Energy Shield. Untick it. | Dusk Loop leads at 38 ex, then Viper Band leads, then Dusk Loop returns. The plan still starts at 28 ex. Switching slots and back preserves the order. |
| Tick **Set points per stat** for Ring 2. Raise Energy Shield from 0.5 to 1, then set **Minimum points** to 98. | Dusk Loop rises from 72 to 99 points, ahead of Viper Band at 90. Only Dusk Loop qualifies at 98. Unticking restores both offers. |
| In **Trade → Body armour**, include In-Person offers. Tick **Prioritize stats** and add Fire resistance after Energy Shield and Evasion. | Dread Veil (285 ex) and Mirage Shroud (245 ex) both match 3/3. Energy Shield breaks the tie. Show **40 ex more**. Blight Coat (185 ex) matches 2/3, so its 100 ex gap would misstate the cost of the tie-break. |
| Set Ring 2's Energy Shield minimum to 54. Reset filters, cap the price at 27.8 ex, then include In-Person offers. | The first filter moves the plan and watched price to 38 ex. The price cap alone yields no Instant Buyout offers. Enabling In-Person reveals Gloom Twirl at 20 ex. Recording a purchase pauses the watch. Undo restores it. |
| Open **Immortal defensive swap**. Collect Mirage Shroud (245 ex) and Gale Prism (58 ex), then fix Ring 2 and apply the set. Simulate **Sync PoB2**. | The Solar Amulet is equipped. The other items cost 303 ex plus 28,400 gold for six passive changes. Spirit stays at 130 while collecting. Ring 2 unlocks the swap. Applying it raises Spirit to 182 against the 160 requirement. Sync clears the notice. |

Additional checks covered the 728, 390 and 320 px layouts, wrapping at 260 px, dragging across seven priorities, cancelled drops, edge scrolling, reduced motion, touch and keyboard controls.

## Completed app and repository work

The original scope and visual prototype landed in `16f6fd3`. Repository conventions followed in `12d3f24`. We started this handoff in `633f761` after the first app feature merged. See [AGENTS.md](AGENTS.md), [GitHub issue tracking](docs/agents/issue-tracker.md), [triage labels](docs/agents/triage-labels.md) and [domain terminology](docs/agents/domain.md). Use `gh issue list --state open` to check live work. Closed issues #1 and #2 still carry the historical `ready-for-agent` label.

### Issue #1 · Electron, profiles and PoB2 Snapshots

[PR #10](https://github.com/kuaerroldee/poe2-planner/pull/10) merged `260172a` and the review fixes in `acc200a` at `744ef74`, closing #1.

- The TypeScript app uses Electron 39.8.10, React 19, Vite 6, Vitest 3, esbuild and fast-xml-parser. Electron provides Node 22.22.1 and native `node:sqlite` (`DatabaseSync`), avoiding a native module rebuild. [package.json](package.json) and [the Electron build script](scripts/build-electron.mjs) define the build.
- [The PoB2 codec](src/core/pob/codec.ts) accepts URL-safe Base64 with zlib or raw `<PathOfBuilding2>` XML. It caps input and inflated data at 10 MiB and rejects DOCTYPE and ENTITY declarations. Review removed the undocumented `inflateRawSync` fallback and kept the share-code encoder in [test fixtures](tests/fixtures/pob2-xml.ts).
- [The workspace](src/main/workspace/workspace.ts) stores profiles and timestamped Snapshots. [User data paths](src/main/workspace/paths.ts) default to `%LOCALAPPDATA%/POE2Planner`, `~/Library/Application Support/POE2Planner`, or `$XDG_CONFIG_HOME/poe2planner` (fallback `~/.config/poe2planner`). Ignore relative overrides and keep data and secrets outside the installation directory.
- [App.tsx](src/renderer/App.tsx) provides the profile selector, New Profile and Sync PoB2 dialogs, the five-vital strip with highlighted deficits, and Snapshot age refreshed every 30 seconds.

### Continuous integration

[PR #11](https://github.com/kuaerroldee/poe2-planner/pull/11) merged at `a11e096`. Added the [GitHub Actions workflow](.github/workflows/ci.yml) and [local no-mistakes commands](.no-mistakes.yaml) in `a09a732`. Pinned the actions by commit and limited the job to 15 minutes in `d70b76d`. Updated the earlier CI notes in `65f0205`. The `build-test` job runs on pull requests and pushes to `main`.

### Issue #2 · Target Builds, Milestone Bundles and Upgrade Queue

[PR #12](https://github.com/kuaerroldee/poe2-planner/pull/12) merged at `a359853`, closing #2. The feature landed in `baf49e6`. Each profile can pair a PoB2 target with a guide URL, written notes and prerequisites.

- [The detectors](src/core/pob/diff/detectors.ts) cover equipment, active and support gem levels and quality, socket counts, passives, jewels, anoints, runes, soul cores, flasks and charms. They reuse `Pob2Item.rawText` and `slot` so older Snapshots work after migration. [Stat parsing](src/core/pob/diff/stats.ts) handles dual-stat modifiers and excludes rune and anoint text from equipment credit.
- [Workspace migrations](src/main/workspace/schema.ts) advance SQLite `user_version` from 0 to 1 to 2, preserving existing profiles and Snapshots. Version 2 adds `target_builds` and `milestone_bundles`. Append migrations to `MIGRATIONS` so `CURRENT_SCHEMA_VERSION` tracks the last entry. Each runs in a `BEGIN IMMEDIATE` transaction. The workspace provides `saveTargetBuild` with optional PoB2 input on metadata updates, `saveMilestoneBundle`, `deleteMilestoneBundle` and the computed `upgradePlan`.
- [SyncModal](src/renderer/SyncModal.tsx) separates Snapshot import from Target Build and Notes. [MilestoneBundleModal](src/renderer/MilestoneBundleModal.tsx) supports zero-valued prerequisites and preserves selected members while editing. The queue shows bundle notes, matched counts, category counts and expandable rows. The queue header links to the guide when its URL is valid. Before the first Snapshot, a saved Target Build appears with a summary and access to Guide Notes.
- `f6a8a57` addressed 17 of 24 standards findings and 10 of 12 specification findings. In `08e9d04`, review fixes covered socket-link target keys, weapon rune aliases, summaries after applying locks, shared `BASE_SCORES`, stale profile switches during creation and stale Target titles on XML replacement. Regression tests accompanied the fixes. `6965191` updated the rune comment and test counts.

The 47 app tests cover the [codec](tests/core/pob-codec.test.ts) (13), [diff engine](tests/core/pob-diff.test.ts) (9), [workspace](tests/main/workspace.test.ts) (13), [IPC](tests/main/ipc.test.ts) (1) and [renderer](tests/renderer/app.test.tsx) (11). Workspace tests use temporary SQLite files, exercise migration from version 0 to 2 and reject a newer schema such as version 99.

### Issue #4 · Economy pricing, Trade2 Acceptable Item finder & redesigned UI

Merged via [PR #15](https://github.com/kuaerroldee/poe2-planner/pull/15) into `main` at `570b919` (branched from `f49bbfd`), closing Issue #4.

- **Trade2 & `poe.ninja` engine (`src/core/trade/`):**
  - [rate-limiter.ts](src/core/trade/rate-limiter.ts): `TradeRateLimiter` with multi-bucket `X-Rate-Limit-Ip`/`Account` + `-State` pacing, `Retry-After` and jittered exponential backoff on HTTP 429, and injected `clock`/`sleep`/`random`.
  - [client.ts](src/core/trade/client.ts): `Trade2Client` syncing Trade2 leagues/stats/items, `poe.ninja` PoE 2 exchange categories (tolerating optional 404s), POST `/api/trade2/search/poe2/{league}` + batched `/api/trade2/fetch/` (max 10 IDs/batch), currency normalization returning `null` on unknown rates, strict `https://web.poecdn.com/` `iconUrl` validation, and Instant Buyout detection across `method: "instant" | "securable"`, `status: "securable"`, and numeric Merchant Tab `fee > 0`.
  - [scoring.ts](src/core/trade/scoring.ts) & [types.ts](src/core/trade/types.ts): `deriveSlotTradeDefaults`, `clampFilterToRequiredFloors`, `buildTrade2SearchPayload` (`securable` Instant Buyout default vs `available` Include In-Person, omitting server-side `weight` `group.value.min` when a positively weighted stat is unmapped so `matching()` enforces `minScore` locally), open-socket rune / Soul Core of Azcapa credit for armor (refused on weapons), `matching()` (pure eligibility + `minScore` only in `score` mode, price-ordered — sole price source for plan/bundles/alerts), `orderedMatches()` (**Show first**, **Prioritize stats**, **Set points per stat**), and `computePriceComparison()` (tied runner-up when a priority stat breaks a tie, cheapest eligible match otherwise).
- **PoB2 diff engine updates (`src/core/pob/`):** Added `baseType`, `estimatedCostEx`, `priceSource`, `materials`, and optional `pricing` input to `buildUpgradePlan` in [plan.ts](src/core/pob/diff/plan.ts) (ranks by heuristic `priorityScore` per normalized currency within a priority tier until Issue #7 supplies PoB2 DPS/EHP deltas, while preserving `cap-fix` → `milestone-ready` → `general` → `milestone-locked` and omitting unavailable prices as `null`), updated [detectors.ts](src/core/pob/diff/detectors.ts) to omit `materialNames` when any target rune line is unrecognized so partial `poe-ninja` totals are not reported, and resolved `review-7` (`incompleteBundles` now checks `failedModules.has(mod)`).
- **SQLite `v2 → v3` migration, IPC, and security:** Appended migration `v3` (`CURRENT_SCHEMA_VERSION = 3`) in [schema.ts](src/main/workspace/schema.ts) adding `trade_catalog_cache`, `economy_rates_cache`, `slot_trade_filters`, and `slot_trade_results_cache`. Updated [workspace.ts](src/main/workspace/workspace.ts) with injectable `tradeClient`, TTL caching (24h catalog, 30m economy, 5m slot search), immediate re-evaluation and price re-normalization of cached raw offers against the latest `economyRates` (preserving `watchEnabled` on reset, clamping `minStats >= requiredFloors`). Synced [constants.ts](src/shared/constants.ts), [ipc-channels.ts](src/shared/ipc-channels.ts), [planner-api.ts](src/shared/planner-api.ts), [preload/index.ts](src/preload/index.ts), and [ipc.ts](src/main/ipc.ts). Updated [main/index.ts](src/main/index.ts) `backgroundColor` to `#101216` and `PRODUCTION_CSP` `img-src` to `'self' data: https://web.poecdn.com`.
- **Redesigned renderer UI (`src/renderer/`):** Replaced `UpgradeQueueView.tsx` with [UpgradePlanView.tsx](src/renderer/views/UpgradePlanView.tsx), [ListingDrawer.tsx](src/renderer/views/ListingDrawer.tsx) (with `web.poecdn.com` → local base-type PNG → omit `onError` fallback), [TradeEditorView.tsx](src/renderer/views/TradeEditorView.tsx) (including narrow-screen `<=700px` sticky `.jump` buttons, `.editor .order-note` parity, local draft strings on required-floor stat minimum inputs, and resetting the worked-example stat on slot change), [CharacterView.tsx](src/renderer/views/CharacterView.tsx), and [GuideView.tsx](src/renderer/views/GuideView.tsx), styled via [styles.css](src/renderer/styles.css) with bundled Inter / Source Serif 4 fonts and 12 local PoE 2 PNGs in `src/renderer/assets/`. Serialized filter saves in [App.tsx](src/renderer/App.tsx) (`filterChainRef`, `filterInFlightRef`, `latestFiltersRef`) alongside `filterSeqRef`/`searchSeqRef` to guard against stale out-of-order responses.
- **Verification:** `npm test` (8 files / 85 tests passing: `trade-rate-limiter` 8, `trade-client` 8, `trade-scoring` 9, `pob-codec` 13, `pob-diff` 13, `workspace` 17, `ipc` 1, `renderer/app` 16).

### Issue #5 · Optimistic local equip, Paste Item & Snapshot reconciliation

[PR #16](https://github.com/kuaerroldee/poe2-planner/pull/16) merged at `06e0b40`, closing #5. The no-mistakes pipeline passed and the local feature branch was deleted after syncing `main`.

- **In-game `Ctrl+C` item parser (`src/core/pob/paste-item.ts`):** `parsePastedItem` parses `Item Class`, `Rarity`, `name`, `baseType`, `Item Level`, PoE 2 `Sockets:` (`openSockets` minus socketed rune/soul-core lines), `Corrupted`, base `Spirit: N`, implicits, enchants (`Allocates <Notable>`), runes, and explicits; rejects empty, unrecognized, and unidentified blocks; infers PoB2 slots and outputs PoB2-compatible `rawText`.
- **Optimistic overlay engine (`src/core/pob/overlay.ts`, `diff/stats.ts`, `diff/plan.ts`, `plan-types.ts`):** Event-sourced local changes (`equip-standalone`, `collect-bundle-piece`, `apply-bundle`, `complete-step`) replay deterministically atop the verified **Snapshot**. Standalone equips apply exact net stat deltas (tracking resistance `overCap`, attributes, `spirit.total`/`unreserved`, flat Life/ES, and optional `dpsDelta`/`ehpDelta`) without double-counting `Spirit: N` property headers alongside `+N to Spirit` mods; invalid overlay keys (blank gear/flask-charm slots, non-`^\d+$` or unsafe-integer `jewel:` node IDs, unrecognized prefixes) no-op. Collecting **Milestone Bundle** pieces isolates `projectedSnapshot` until all collectible pieces (`gear:`, `jewel:`, `flask-charm:`) are ready and projected post-swap prerequisites pass (surfacing `unmetPostSwap` in `allUnmet` and marking the bundle `locked` when post-swap checks fail); `apply-bundle` removes all collected entries for that bundle (pruning removed members without equipping them), equips pieces still in `memberKeys`, and updates `passives:tree` atomically. `equip-standalone` and `complete-step` also clear stale `collectedByKey` entries. Passive respec refund counts and level-scaled gold estimates stay strictly separate from Exalted currency.
- **SQLite `v3 → v4` migration & IPC:** Added `local_overlay_changes` table (`CURRENT_SCHEMA_VERSION = 4`) in [schema.ts](src/main/workspace/schema.ts), extracted `readProfilePlanState(profileId)` in [workspace.ts](src/main/workspace/workspace.ts), validated `targetUpgradeKey` bounds in [ipc.ts](src/main/ipc.ts), and wired 6 new `PlannerApi` methods (`markListingBought`, `pasteItem`, `completeUpgradeStep`, `applyMilestoneBundle`, `undoLastLocalChange`, `revertLocalChanges`). `completeUpgradeStep` refuses individual completion of incomplete bundle members, `markListingBought` avoids fabricating `"Rare"` rarity for unknown listing rarities, duplicate overlay writes no-op (`markListingBought` for the same offer/completed key, `completeUpgradeStep` when already completed, consecutive identical `pasteItem` `rawText` for the same target/mode, and `applyMilestoneBundle` when already `complete`), and `importSnapshot` atomically clears the profile's overlay rows. Remaining slots' Trade2 `requiredFloors` re-derive automatically from `projectedSnapshot`.
- **Redesigned UI (`src/renderer/`):** Deduplicated incomplete **Milestone Bundles** in [UpgradePlanView.tsx](src/renderer/views/UpgradePlanView.tsx) (showing `Ready` / `Collecting` / `Locked`, `Prices pending` when missing `ex` prices, and gold estimate separately); extracted shared `OfferSelectionPanel` (labeled `(local estimate)`), added flat Life / Energy Shield deltas to `buildOfferPreviewLines`, and added bundle collect/drilldown mode with `Back` arrow, `aria-label` disambiguation, and `Mark complete` in [ListingDrawer.tsx](src/renderer/views/ListingDrawer.tsx); added `.purchased` view keeping the `Slot` picker usable in [TradeEditorView.tsx](src/renderer/views/TradeEditorView.tsx); added `findActiveCollectedPiece` in [ui-helpers.ts](src/renderer/ui-helpers.ts) so [TradeEditorView.tsx](src/renderer/views/TradeEditorView.tsx) and [App.tsx](src/renderer/App.tsx) only treat pieces belonging to active incomplete bundles as collected; added **`Paste Item`** tab with live preview (clearing `pasteError` on input/slot edits) + pending-change reconciliation list in [SyncModal.tsx](src/renderer/SyncModal.tsx); added **`Unverified local changes`** `.notice` banner (`Undo last`, `Revert`, `Sync PoB2`) and shared `runOverlayAction` helper in [App.tsx](src/renderer/App.tsx); and labeled projected stats in [CharacterView.tsx](src/renderer/views/CharacterView.tsx). Renderer files import `paste-item.ts` / `overlay.ts` directly to avoid pulling `node:zlib` from `codec.ts` into Vite's browser bundle.
- **Verification & review:** Two-axis `/code-review` (Standards + Spec) ran in parallel against `main...HEAD` (`18fd2b5`); all actionable findings were fixed (IPC `targetUpgradeKey` length cap, `completeUpgradeStep` bundle guard, non-hardcoded listing rarity, `allCollectibleReady` scope, hero `Prices pending` / `Collecting` badges, `(local estimate)` labels, `DESIGN.md` tokens, `OfferSelectionPanel` / `formatUpgradeSlotLabel` / `runOverlayAction` deduplication, and Trade2 floor-recalculation test). True PoB2 DPS/EHP deltas and `% increased` scaling remain deferred to Issue #7. `npm run typecheck` (0 errors), `npm test` (**10 files / 97 tests passed**: `paste-item` 5, `pob-overlay` 5, `pob-codec` 13, `pob-diff` 13, `trade-rate-limiter` 8, `trade-client` 8, `trade-scoring` 9, `workspace` 18, `ipc` 1, `renderer/app` 17), and `npm run build` (clean Vite + esbuild build).

### Issue #3 · Setup Wizard

[PR #17](https://github.com/kuaerroldee/poe2-planner/pull/17) merged at `7587c54`, closing #3. The local feature branch was removed after syncing `main`.

- The three-step Setup Wizard opens on first run and from the top bar. It sets the active profile's Trade league (typed freely, or picked from the Trade2 list when one is loaded, so an unavailable or incomplete catalog never blocks Setup), discards cached listings when that league changes, checks the optional local PoB2 and LuaJIT paths, and provides illustrated walkthroughs and on-demand tests for optional Live Search and Discord credentials.
- The main process saves encrypted credentials using Electron `safeStorage` in OS AppData. It rejects Linux's `basic_text` backend. An unpackaged build can read `POESESSID` and `DISCORD_WEBHOOK_URL` from the gitignored `.env.local`, which takes precedence over saved credentials. The renderer receives credential status and only handles new drafts in the masked form inputs. A saved credential can be removed in Setup. The Trade2 connection test shares the app's Trade2 rate limiter.
- Standards and spec review led to independent Trade2 league loading, native dialog focus restoration, a draft keyed to its profile, shared validation limits, and clearer path and unavailable-storage checks. The PoB2 check verifies the wrapper and executable paths. Running PoB2 to evaluate builds is Issue #7.
- `npm run typecheck`, `npm test` (11 suites, 111 tests), and `npm run build` passed. An isolated Electron 39 smoke test at 960 × 620 covered first-run setup, Linux `basic_text` refusal, completion after skipping credentials, persistence across restart, reopening, and focus restoration. Connection checks use mocked responses in tests. The live Trade2 settings endpoint returned HTTP 401 without a session.

### Issue #6 · Live Search and alerts

Implemented on `feat/6-live-search-alerts` from `main` at `7587c54`, after approval of the watcher, SQLite and renderer seams.

- Live Search runs in Electron's main process, uses the Setup Wizard session and the Trade2 rate limiter, and pauses on HTTP 401/403 until the credential changes. It enforces a configurable ceiling of 6 watches by default and 12 at most.
- SQLite v5 persists alert history, listing deduplication, the 60-second seller cooldown, and watch pauses after purchases or equipped-slot changes in a superseding Snapshot. A pause lasts until the player resumes it. Alerts stay in the feed across Snapshot imports unless their equipped slot changed. **Mark Bought** dismisses that slot's alerts. Alerts reuse the Acceptable Item filters and require a price below budget and weighted points above the alert floor.
- The live query is deliberately broader than the manual search: it omits the weighted-score floor and the Physical DPS minimum (Trade2 would apply them to different numbers than the local gate does), and caps price without naming a currency so listings in other currencies can qualify. The local gate applies all three.
- New watches wait briefly before creating a search, so filter typing does not spend search quota. A heartbeat detects half-open sockets, and an ordinary reconnect keeps listings already received.
- The bell opens a right-hand Live Alerts drawer with unread count, watch limit, optional chime, and purchase and dismissal actions. An expired session also shows an app-level notice that opens the Setup Wizard. The cheapest alert for each slot appears first, with other matches available underneath. Discord embeds include normalized price, trade method, estimated equipment stat changes, and the Trade2 link.
- Standards and Spec review led to respecting WebSocket retry headers and Discord 429 delays, exposing estimated stat changes, accepting Exalted listings without economy rates, and improving drawer focus and purchase feedback. Watches follow the active profile. A superseding Snapshot pauses repaired slots while unaffected watches reconcile normally.
- `npm run typecheck`, `npm test` (14 suites, 126 tests), and `npm run build` passed. An isolated Electron smoke test at 960 × 620 covered drawer launch, setup guidance when credentials are unavailable, changing the cap, and focus restoration. Authenticated WebSocket and Discord delivery behavior was verified with mocked transports.

### Issue #7 · Headless PoB2 finalist verification

Implemented on `feat/7-headless-pob2-verifier` from `c1ffab6` after approval of the subprocess, state and listing seams. See the [verifier decision](docs/poe2-build-planner-design.md#4-combat-math--candidate-scoring-engine-two-stage-xml--optional-headless-pob2-verifier-q4) for its behavior and fallback.

- Standards and Spec review led to binary request framing for CRLF Snapshots, native module lookup rooted at the selected checkout, atomic installation approval on Setup save, better cache invalidation, catalyst quality preservation, and rejection of Snapshots that PoB2 could not load.
- Pipeline review aligned the Copy item text with PoB2's Trade importer (marked-up property names, jewel sockets, granted skills and flagged modifiers) and counted minion DPS. Previously saved Setup paths are validated and adopted when available, including on a later verification attempt if initially unavailable.
- The Milestone Bundle note differs for estimates and verified rows.
- `npm run typecheck`, `npm test` (16 suites, 152 tests), and `npm run build` passed. Linux smoke tests used PoB2 v0.28.0 with the LuaJIT runtime from upstream's test image. The direct subprocess verified a CRLF Snapshot and rejected an unsupported tree. A built Electron run exercised Setup approval, imported Snapshot and Target Build, a simulated Trade2 listing and the real PoB2 calculation. Native Windows and macOS runtimes were not exercised.

### Issue #8 · Guide Preset

- Merged via PR #20 after passing no-mistakes and GitHub Actions. Live Electron validation used synthetic stored credentials because the test environment lacked a secure OS keyring.
- Added the Guide Preset modal and transactional import; see the [Guide Preset contract](docs/poe2-build-planner-design.md#16-secret-isolation-multi-profile-storage-and-shareable-guide-presets-q18).
- Typecheck, production build, and all 176 tests across 17 files passed with LuaJIT enabled. A Linux Electron smoke test verified the file round-trip and cancellation with controlled dialog selections.

### Issue #9 · Desktop distribution

- Close and minimize send the dashboard to the tray while the Live Search service remains active. The tray opens the dashboard, shows connected watch count, pauses or resumes the session, and cleans up live sockets, the PoB2 verifier and SQLite on quit. When paused from the tray, the **Live Alerts** drawer surfaces the session pause and offers **Resume All Watches** without altering saved slot watch settings.
- The locked Electron runtime builds Windows x64 installer and portable artifacts, macOS Intel and Apple Silicon disk images, and a Linux x64 AppImage. The build stages compiled output and desktop icons and writes SHA-256 manifests for distributable files.
- Merged via [PR #21](https://github.com/kuaerroldee/poe2-planner/pull/21) at `652c543` after passing no-mistakes (Antigravity — Gemini Helium High) and GitHub Actions, closing Issue #9.
- The Linux smoke test opens the extracted AppImage, verifies minimize, close, second-launch recovery, SQLite persistence in isolated XDG config, and real GNOME Keyring encryption and decryption across relaunches. The AppImage checksum matched, and its ASAR excludes developer files. Pre-review typecheck, production build, and 187 tests across 19 files passed with LuaJIT enabled; the review fix added the drawer pause test (188 tests across 19 files; 177 passed and 11 skipped here without LuaJIT). See the [friend installation and build guide](README.md).
- [Build desktop artifacts run #53093418545](https://github.com/kuaerroldee/poe2-planner/actions/runs/53093418545) succeeded across `windows-2022`, `macos-15`, and `ubuntu-24.04`. Downloaded `POE2Planner-windows` to `release/windows/` and verified both `POE2Planner-0.1.0-windows-x64-portable.exe` (`c22ab78ccc0b504ef975d873da6b1bc5b338f4433da0d0fbe8cc6a398dba092c`) and `POE2Planner-0.1.0-windows-x64-setup.exe` (`1c3845cb0b35c80230508842e577f951194e199ebf9d938c918124389a6e87f1`) against `SHA256SUMS.txt` (`sha256sum -c`: OK). Windows live runtime smoke testing is deferred.

### Post-release · Trade2 search & Live Watch reliability (PR #23)

- Merged via [PR #23](https://github.com/kuaerroldee/poe2-planner/pull/23) at `131d154` (after [PR #22](https://github.com/kuaerroldee/poe2-planner/pull/22) at `8710d18`) following no-mistakes (Antigravity — Gemini Helium High) and GitHub Actions.
- Fixed fail-fast `TradeRateLimiter` (`maxWaitMs: 15_000` in main, per-scope queues, `Retry-After` and `X-Rate-Limit-*-State` penalty tracking, `AbortSignal`, 429 body cancel), authenticated `Trade2Client` (Node `fetch`, `POESESSID` with `redirect: "error"` only on Trade2 search/fetch, shared `validPoeSession` in `src/shared/setup-api.ts`, mid-body request timeouts, JSON error details, `error.cause` unwrapping, `TradeAuthError` on 401/403), visible `pendingCount` and `lastError` in `LiveAlertsDrawer` (plus `TradeAuthError` session expiry on both `createLiveSearch` and `onItems`), and IPC/custom error prefix stripping in `App.tsx`.
- Verification: typecheck, 19 test files passing (including new TDD and review regression tests), live localhost HTTP/WebSocket & Electron 39.8.10 UI/IPC tests in the pipeline (`01MB92EX54G59KAD4T87AV45Z3`), and SHA-256-verified Windows rebuild in `release/windows/` from [run #53170617702](https://github.com/kuaerroldee/poe2-planner/actions/runs/53170617702) (`windows-2022` and `ubuntu-24.04` succeeded; `macos-15` was cancelled in queue). Live authenticated `pathofexile.com` Search/Watch/Discord re-testing on Windows is next.

### Post-release · Cloudflare challenge handling & Trade2 browser session (`fix/trade2-cloudflare-session`)

- **Root cause diagnosed live against `pathofexile.com`:** HTTP 429 responses on Live Search WebSockets (`wss://www.pathofexile.com/api/trade2/live/poe2/...`) and unauthenticated-or-challenged probes carried `cf-mitigated: challenge` (`Just a moment...` HTML), not GGG rate-limit headers. Previously `TradeRateLimiter` and `createLiveWatcher` retried those responses in a loop (`Trade2 rate limit exceeded for "search" after 4 attempts` / `Retrying in 2s…`).
- **Fail-fast challenge detection:** Added `isCloudflareChallenge` and `TradeCloudflareError` in [rate-limiter.ts](src/core/trade/rate-limiter.ts) (cancels body, 0 retries, no rate-limit penalty). Extended `WatchStatus["session"]` with `"challenge"` in [watcher.ts](src/core/watcher/watcher.ts) and [live-alerts-api.ts](src/shared/live-alerts-api.ts) to stop all watches immediately until the user re-verifies.
- **Built-in Trade2 browser session (Q17B):** Added [trade-session.ts](src/main/trade-session/trade-session.ts) (`persist:trade2` partition) and sandboxed bridge preload [trade-live-bridge.ts](src/preload/trade-live-bridge.ts) (compiled in [build-electron.mjs](scripts/build-electron.mjs)), wired into `Trade2Client` (`sessionFetchFn` + `hasBrowserSession`), `SetupService` (`openTradeSession`, `clearTradeSession`), `LiveAlertsService`, IPC, and preload. In Electron main, unauthenticated manual `Search Trade2` no longer attaches raw `Cookie: POESESSID`; once signed in via **Sign in & Verify Trade2**, search, fetch, and Live Search WebSockets all run through Chromium's `persist:trade2` session.
- **UI:** Added **Sign in & Verify Trade2** / **Sign out** in [SetupWizard.tsx](src/renderer/SetupWizard.tsx) (Step 2) and Cloudflare verification banners + **Verify Trade2 Session** buttons in [App.tsx](src/renderer/App.tsx) and [LiveAlertsDrawer.tsx](src/renderer/views/LiveAlertsDrawer.tsx).
- **Status:** Implemented and tested locally on `fix/trade2-cloudflare-session`; rebuild/package on Windows and live-verify **Sign in & Verify Trade2** + **Live Alerts** next.

## App decisions to preserve

- **Queue order.** `cap-fix` → `milestone-ready` → `general` → `milestone-locked`. Clear `addressesDeficits` on locked rows so an unavailable piece cannot appear to solve a requirement.
- **Missing evidence.** Each non-gear detector runs in isolation. A missing candidate can mean a detector failed or the target changed. Use `targetKeys` and `failedModules` to mark such members **Unverified**. Assuming that every absent candidate was already equipped could falsely complete a bundle.
- **Electron boundaries.** [The main process](src/main/index.ts) enables context isolation and sandboxing, disables Node integration, guards navigation and accepts the dev server URL only when unpackaged. A static CSP meta tag broke Vite hot reload, so the app sets a production response header. External links go through `isSafeHttpUrl` and `shell.openExternal` with error handling.
- **IPC changes.** Keep [shared constants](src/shared/constants.ts), [channels](src/shared/ipc-channels.ts), [API types](src/shared/planner-api.ts), [preload](src/preload/index.ts) and [handlers](src/main/ipc.ts) in sync. Setup and Live Alerts keep their channels and API types together in [setup-api.ts](src/shared/setup-api.ts) and [live-alerts-api.ts](src/shared/live-alerts-api.ts). Validate lengths, finite numbers, bounds and `PREREQ_KEYS` in the main process.
- **Accessibility.** Keep native dialogs with focus restoration, expandable `details` rows and arrow-key navigation with roving focus on the category tabs. The original opacity reduction failed contrast checks. Locked rows now use a solid background and warning border.

## Known issues and deferred work

- Bundle keys currently represent a whole passive tree or gem group (`passives:tree`, `gem:<group>`). Individual clusters and supports lack separate keys. Single-piece bundles are allowed, removal has no confirmation, and `sort_order` is reserved for later reordering.
- [format.ts](src/renderer/format.ts) warns below 50% Chaos resistance. The diff engine caps a positive Target Build requirement at 75% and raises it to meet any higher minimum from an incomplete bundle. The two can disagree.
- The implementation uses `src/main/workspace/` and a separate `milestone_bundles` table. The original blueprint refers to `src/main/storage/` and an inline column. Setup settings and credential ciphertext share the `setup_settings` entry in `app_state`, not the blueprint's `encrypted_secrets` table. Live alerts use `live_alert_history` and `live_watch_pauses`, not the blueprint's `alert_history` and `slot_watches`. The desktop bootstrap checks the whole install directory, including filesystem aliases, before opening SQLite.
- The Live Search message shapes (`new`, and `result` as a token or list) and Trade2's handling of a price cap without a currency are covered only by mocks and have not been confirmed against an authenticated Trade2 session.
- Node 22 can print an experimental SQLite warning during Vitest. The warning alone does not indicate a test failure.

## Working agreements

Use a separate branch for each implementation ticket. Agree on public interfaces and how to test them before writing tests or code. Keep the vocabulary consistent across the app, tests and documentation. Update this file after meaningful work and state the next step when handing off or waiting for input.

Route PRs through `/no-mistakes` before merging. If Codex is the requested pipeline provider, check its profile first and use Terra (`gpt-6.1-terra`) with `high` effort. The earlier remote VM lacked the Antigravity CLI and OS keyring, so validation ran locally using the existing plan. A Gemini API key would bill separately. Personal skills stay outside the repository. Running both the internal review in `/implement` and the pipeline review uses two review passes. Consolidating them remains an optional workflow improvement.

## How to run and test the Electron app

Use Node 22 to match CI. Run these commands from the repository root. Local desktop launches need the Electron binary. CI skips that download.

```bash
npm ci
npm run typecheck
npm test
npm run build
```

`npm start` builds and opens Electron. `npm run dev:renderer` starts Vite for the renderer alone. `npm run test:watch` runs Vitest interactively.

### Validating a feature branch

Commit the intended changes on the feature branch first. Check the current branch and any active run before starting another. Include `--closes` only for a ticket the PR fully resolves. PR #13 was a design proposal and left #3–#9 open.

```bash
no-mistakes doctor
no-mistakes axi
no-mistakes axi run --closes "<issue-number>" --intent "<issue intent>"
```

If the pipeline creates commits, follow the `branch_sync.next_action` from `no-mistakes axi status`. Run `no-mistakes axi sync` when offered before making follow-up changes. Both PR #13 runs used that step to bring the reviewed commits back into the local branch. A `checks-passed` result means the PR is ready for human review. Verify the actual merge before cleaning up the feature branch.

On a new machine, run `no-mistakes init` if the local gate remote is missing. Confirm `gate validation` passes in `no-mistakes doctor`. The PR #13 runs used the local Antigravity CLI (`agy`, Gemini Helium High). In `~/.no-mistakes/config.yaml`, no-mistakes v1.106.1 accepted `agent_args_override.antigravity: ["--model", "gemini-helium-high"]` and rejected `agent_config.antigravity`. The repository config runs `ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci`, `npm run typecheck`, then `npm test && npm run build`.
