# PoE 2 Build Planner & Trade Optimizer — Design Document

`POE2Planner` is a reusable, local-first Electron desktop application built in TypeScript (Node + React/Vite + SQLite) that imports a player's current Path of Exile 2 character via Path of Building 2 (**PoB2**), diffs its weapons, armor, jewelry, skills, support gems, sockets, jewels, anoints, runes, flasks/charms, and passive tree against a hybrid **Target Build** (PoB2 export plus written guide breakpoints), ranks every upgrade in a milestone-gated value-per-currency queue, finds the cheapest **Acceptable Item** listings on official PoE 2 Trade (defaulting to **Instant Buyout** with `poe.ninja` currency normalization and open rune-socket credit), and runs a rate-limit-safe background Live Search WebSocket watcher that delivers gated alerts in-app and via Discord webhook while keeping each friend's credentials OS-encrypted in local AppData with an illustrated **Setup Wizard** and secret-free shareable **Guide Presets**. See the reconciled interactive prototype at [docs/poe2-build-planner-visual.html](poe2-build-planner-visual.html).

## Terms

- **PoB2**: Path of Building 2, the desktop build planner that imports PoE 2 characters via official GGG OAuth and calculates exact DPS, EHP, resistances, Spirit, and attribute requirements. *Avoid:* `PoB1`, `generic planner`.
- **Snapshot**: A timestamped export of your current character's gear, skills, jewels, and passive tree used as the baseline for upgrade planning. *Avoid:* `live character`, `profile dump`.
- **Target Build**: The reference gear, skills, passive tree, and progression breakpoints from the guide you are following. *Avoid:* `endgame dream gear`.
- **Milestone Bundle**: A group of items, gems, or passive changes from a guide (such as the Immortal defensive swap) that must be equipped together so the build stays functional. *Avoid:* `single-slot upgrade`.
- **Acceptable Item**: A PoE 2 Trade listing that meets a slot's minimum stat, resistance, attribute, Spirit, and open-affix rules within your budget cap. *Avoid:* `exact guide copy`, `mirror-tier`.
- **Instant Buyout**: A PoE 2 Asynchronous Trade listing hosted in a seller's Merchant Tab (via hideout NPC Ange) that can be purchased immediately even if the seller is offline. *Avoid:* `manual whisper`, `auction house`.
- **Setup Wizard**: The first-run and Settings interface that guides each user step by step through obtaining, entering, and testing optional credentials (`POESESSID`, Discord webhook) and choosing their active PoE 2 league. *Avoid:* `manual dotfile setup`.
- **Guide Preset**: A secret-free exportable JSON file containing a Target Build PoB2, Milestone Bundles, and tuned slot stat weights that friends can import without sharing personal Snapshots or tokens. *Avoid:* `full workspace backup`.

## Why

The user is actively playing Path of Exile 2 and wants to extract their current character (including weapons, gear, and skills), compare it against the build guide they are following—specifically Peuget2's `[1.0] Immortal One Button Whirling Blades` Shadow (Infiltrator) build, tracked via the up-to-date PoB2 character snapshot (`https://poe.ninja/poe2/pob/31d08`) alongside the Mobalytics Immortal Version progression notes (`https://mobalytics.gg/poe-2/builds/pueget2-shadow-league-starter#c81bc723-60d4-42bc-acf2-59b5ed7b2fe1-current-character-0`)—and generate the most efficient step-by-step upgrade plan to reach the guide's setup. That plan must locate the cheapest acceptable equipment on the official PoE 2 Trade site and optionally monitor trade listings to alert the player when a bargain goes on sale. In addition, the tool must be reusable so friends can install their own copy and use it with their own PoE 2 accounts through a clean, approachable UI that guides them through obtaining and entering any required tokens or credentials.

## Locked decisions

### 1. Application shape: local desktop dashboard + background trade watcher (Q1)

**Decision:** Build a local browser-style dashboard paired with an integrated background trade watcher (later refined in Q15–Q16 to ship as an Electron desktop app with system tray).

| Option | User experience | Technical correctness | Risk | Cost |
| --- | --- | --- | --- | --- |
| A: Local CLI + scripts paired with agent sessions | mixed | good | good | good |
| **B: Local web dashboard + background trade watcher** | **good** | **good** | **mixed** | **good** |
| C: Pure agent workflow with no custom app | mixed | poor | mixed | mixed |

Option B gives the best in-session ergonomics while playing PoE 2—live gear diffs, DPS/EHP deltas, interactive trade tables, and watch toggles live in one visual workspace instead of terminal commands and chat transcripts. Its weakest axis is **risk**: maintaining a visual dashboard alongside PoE 2 patch changes creates more UI and schema maintenance surface than minimal scripts. Option A lost on **user experience** (bouncing between terminal, chat, PoB2, and trade tabs during gameplay). Option C lost on **technical correctness** (risk of hallucinated combat/resist math without deterministic parsing), **risk** (no dedicated rate-limit-aware live watcher), and **cost** (repeated LLM token spend re-parsing raw character dumps).

### 2. Character extraction bridge: Path of Building 2 official API import (Q2)

**Decision:** Import the active character into **PoB2** using PoB2's built-in official GGG OAuth API integration, then paste or import the exported PoB2 share code or XML into `POE2Planner` as a timestamped **Snapshot**.

| Option | User experience | Technical correctness | Risk | Cost |
| --- | --- | --- | --- | --- |
| **A: Import into PoB2 via built-in official API, then pass PoB2 share code or XML into our planner** | **mixed** | **good** | **good** | **good** |
| B: Fetch directly from GGG or `poe.ninja` endpoints using `POESESSID` or public profile lookups | good | mixed | poor | good |
| C: Copy equipped items from in-game clipboard (`Ctrl+C`) plus manual skill and passive tree notes | poor | mixed | good | good |

Option A produces complete gear, skill/support gems, jewels, passive tree nodes, and PoB2's own computed `<PlayerStats>` without asking the user to hand over `POESESSID` just to read their character. Its weakest axis is **user experience**: refreshing a **Snapshot** takes a brief manual Import and Export click in PoB2 rather than a single automated button inside our app. Option B lost on **risk** (`POESESSID` cookie expiry, GGG endpoint restrictions, and undocumented profile APIs) and **technical correctness** (raw JSON lacks PoB2's calculated combat stats). Option C lost on **user experience** (tedious item-by-item copying) and **technical correctness** (omits passive tree allocations and complete gem link states).

### 3. Target Build ingestion: hybrid PoB2 export + guide notes (Q3)

**Decision:** Ingest each **Target Build** as a hybrid pair: an authoritative PoB2 share code or XML (such as Peuget2's `https://poe.ninja/poe2/pob/31d08` imported via PoB2 or copied from the page) for exact target gear, skills, and passive tree, paired with a guide URL or pasted progression notes (such as Mobalytics' Immortal Version section) for upgrade order, breakpoints, and **Milestone Bundles**.

| Option | User experience | Technical correctness | Risk | Cost |
| --- | --- | --- | --- | --- |
| **A: Hybrid (PoB2 export for exact stats + guide URL or pasted notes for progression and breakpoints)** | **mixed** | **good** | **good** | **good** |
| B: Direct web guide URL scraping only (Maxroll, Mobalytics, `poe.ninja`) | good | mixed | poor | mixed |
| C: PoB2 export only (diff purely against target XML, ignoring guide prose) | mixed | mixed | good | good |

Option A combines apples-to-apples XML diffing with the guide author's real-world upgrade sequencing, mandatory breakpoints, and defensive transition warnings. Its weakest axis is **user experience**: initial guide setup asks for both a PoB2 code and any progression notes (mitigated for friends via shareable **Guide Presets** in Q18). Option B lost on **risk** (Cloudflare challenges and site markup churn break scrapers), **technical correctness** (no unified combat math across differing site schemas), and **cost** (browser scraping or LLM parsing overhead). Option C lost on **technical correctness** (drops leveling/mid-budget priorities and multi-item transition warnings that XML alone omits).

### 4. Combat math & candidate scoring engine: two-stage XML + optional Headless PoB2 verifier (Q4)

**Decision:** Run fast local XML diffing and stat-weight scoring by default, with an optional local **Headless PoB2** verifier for trade finalists. In the Setup Wizard, choose a trusted `PathOfBuilding-PoE2` checkout (or its `src` folder) and LuaJIT executable. Use **Verify finalists** in the listing drawer or Trade editor to evaluate up to 12 ranked listings against the imported Snapshot; verified rows show PoB2 DPS, EHP, resistance, attribute and Spirit deltas. Optimistic local changes are not the baseline. Verification runs one bounded subprocess at a time and caches successful results for the app session by Snapshot, slot, item and runtime.

If verification is unavailable or fails, the local estimate remains usable. **Copy Item for PoB2** copies available item data for pasting into desktop PoB2; if item data is missing, copying is unavailable and refreshing listings may restore it. Weapon slots and jewels on weapon-set passives are evaluated in their own set. If the main skill group excludes that set, the listing is skipped for a manual PoB2 check. Restart the app after manually editing PoB2 Lua files, since the runtime cache identity tracks the executable, wrapper, manifest and Git revision rather than all source files.

| Option | User experience | Technical correctness | Risk | Cost |
| --- | --- | --- | --- | --- |
| **A: Two-stage (fast XML diff & stat-weight scoring + optional Headless PoB2 verifier on top finalists + copy-to-PoB2 fallback)** | **good** | **good** | **mixed** | **good** |
| B: Always run Headless PoB2 as the sole calculation engine for every diff and trade listing | good | good | poor | mixed |
| C: Pure XML parsing and stat-weight heuristics only (no LuaJIT runtime) | good | mixed | good | good |

Option A keeps the dashboard responsive and patch-resilient while still delivering exact PoB2 simulation on finalists where non-linear interactions matter (such as Shadow Darkness, crit/attack-speed scaling on Whirling Blades, and Immortal low-life defensive synergies). Its weakest axis is **risk**: maintaining an optional LuaJIT + `PathOfBuilding-PoE2` integration can lag on fresh PoE 2 patch days, though the fallback guarantees the app stays usable. Option B lost on **risk** (hard runtime dependency that breaks the entire app on patch day and complicates friend installs) and **cost** (high CPU latency evaluating dozens of raw listings). Option C lost on **technical correctness** (linear stat weights misrank weapon and defensive synergies).

### 5. Upgrade efficiency ranking: milestone-gated value-per-currency (Q5)

**Decision:** Order the upgrade queue by enforcing hard build gates first—elemental and chaos resistance caps, attribute requirements, Spirit floors, and bundled multi-piece transitions (**Milestone Bundles**, such as Peuget2's Immortal defensive setup)—and ranking remaining upgrades within each stage by DPS/EHP gain per normalized currency spent.

| Option | User experience | Technical correctness | Risk | Cost |
| --- | --- | --- | --- | --- |
| **A: Milestone-gated value-per-currency (hard floors + Milestone Bundles first, then gain per currency)** | **mixed** | **good** | **good** | **good** |
| B: Pure gain-per-currency across all slots with red badges on broken caps | good | mixed | poor | good |
| C: Fixed guide slot checklist strictly in order | good | mixed | mixed | good |

Option A prevents bricking multi-item combos or burning currency on temporary rares right before a Milestone Bundle replaces them, while still surfacing cheap high-leverage wins first inside each stage. Its weakest axis is **user experience**: loading a new guide involves reviewing or tagging Milestone Bundles once (which is amortized across friends through **Guide Presets**). Option B lost on **risk** (high likelihood of half-converting into a combo and breaking defenses) and **technical correctness** (ignores interdependent slot unlocks). Option C lost on **technical correctness** and **risk** (misses undervalued bargains on later slots that deliver far more power per Divine).

### 6. PoE 2 Trade integration & live monitoring: direct Trade2 API + optional local `POESESSID` WebSockets (Q6)

**Decision:** Query `https://www.pathofexile.com/api/trade2/search/poe2/{league}` and `/api/trade2/fetch/...` directly for on-demand cheapest-acceptable scans (strictly honoring `X-Rate-Limit-Ip`, `X-Rate-Limit-Account`, and `Retry-After` headers with a fail-fast wait cap, and failing fast without retrying or recording a rate-limit penalty on `cf-mitigated: challenge`). In the desktop app, do not attach a raw saved `POESESSID` cookie to unauthenticated search/fetch requests; once signed in via the built-in `persist:trade2` Chromium browser session ([Q17B](#deferred)), run search, fetch (with `redirect: "error"` and `credentials: "include"`), and Live Search WebSockets (`wss://www.pathofexile.com/api/trade2/live/poe2/{league}/{search_id}`) through that session (never sending credentials to public `/api/trade2/data/*` catalog endpoints or `poe.ninja`), keeping manual `POESESSID` as an optional fallback for Live Search WebSockets. All trade automation is strictly read-only alerting and listing inspection—never automated whispering, buying, or in-game macro execution.

| Option | User experience | Technical correctness | Risk | Cost |
| --- | --- | --- | --- | --- |
| **A: Direct Trade2 API for on-demand scans + optional local `POESESSID` for WebSocket live searches (read-only alerting)** | **good** | **good** | **mixed** | **good** |
| B: On-demand and periodic HTTP polling against `/api/trade2/search` only (no `POESESSID`, no WebSockets) | mixed | mixed | mixed | mixed |
| C: Generate pre-filled official PoE 2 Trade URLs for browser tabs only (no automated API calls) | poor | mixed | good | good |

Option A delivers unified in-app cheapest-acceptable tables plus sub-second live sale alerts with minimal ongoing HTTP traffic once WebSocket streams are open. Its weakest axis is **risk**: `POESESSID` grants full PoE account access (mitigated via OS-encrypted `safeStorage`, strict local AppData isolation, and never logging or transmitting the token outside `pathofexile.com`), and GGG enforces strict rate limits and a ~20 concurrent Live Search cap (mitigated in Q10). Option B lost across **user experience**, **technical correctness**, and **cost** (underpriced Instant Buyout gear sells before periodic polls fire, while continuous polling consumes IP rate-limit budget). Option C lost on **user experience** (juggling 8+ browser tabs) and **technical correctness** (no automated DPS/EHP ranking or unified price normalization).

### 7. Acceptable Item query generation: constraint floors + weighted-sum search with inline sliders (Q7)

**Decision:** Automatically derive per-slot Trade2 search payloads from the Snapshot-vs-Target diff: hard minimum floors for required resistances, attributes, Spirit, item level, and socket/corruption constraints, paired with a PoE 2 Trade `weight` (weighted-sum) stat group built from the target slot's offensive/defensive mods. Sync live stat IDs from `/api/trade2/data/stats`, expose inline UI sliders to adjust max budget, minimum weighted score, and individual mod weights, and provide an "Open on Trade2" link for manual escape-hatch editing.

| Option | User experience | Technical correctness | Risk | Cost |
| --- | --- | --- | --- | --- |
| **A: Auto-generated constraint + weighted-sum search with editable UI sliders + live stats sync** | **good** | **good** | **mixed** | **good** |
| B: Strict tier-relaxed templates stepping exact target mods down (80%, 65%, 50%) | good | poor | good | mixed |
| C: Manual Trade2 search URL import only | poor | good | good | good |

Option A uncovers genuinely cheap equivalent rares (such as cross-element resistance swaps or different offensive affix combinations that produce equal DPS) without requiring manual Trade2 query crafting. Its weakest axis is **risk**: mapping PoB2 mod strings to `/api/trade2/data/stats` IDs can miss brand-new or rephrased patch mods, mitigated by syncing the live Trade2 stats catalog and offering one-click "Open on Trade2" editing. Option B lost on **technical correctness** (misses cross-mod substitutions) and **cost** (multiple stepped HTTP queries per slot burn rate-limit budget). Option C lost on **user experience** (forces users to hand-build every slot's search filters).

### 8. Listing eligibility & pricing: Instant Buyout default + currency normalization + rune-socket credit (Q8)

**Decision:** Default Trade2 queries to **Instant Buyout** (Merchant Tab / Ange asynchronous listings) with a one-click per-slot toggle to include In-Person whisper listings; normalize all listing prices (Exalted, Chaos, Divine, etc.) into a single comparison currency via `poe.ninja`'s public PoE 2 economy API (cached locally); and credit open rune sockets as flexible resistance/attribute capacity when checking whether an item satisfies hard floors.

| Option | User experience | Technical correctness | Risk | Cost |
| --- | --- | --- | --- | --- |
| **A: Default to Instant Buyout with per-slot In-Person toggle + `poe.ninja` price normalization + open rune-socket credit** | **good** | **mixed** | **good** | **good** |
| B: All online listings combined sorted by normalized price, flagging old cheap In-Person listings as price-fixers | mixed | good | mixed | good |
| C: Raw Trade2 default sort across all online listings without normalization or open-socket credit | poor | poor | good | good |

Option A guarantees that top recommended listings are immediately purchasable via Ange without whispering AFK sellers or letting In-Person price-fixers corrupt the price floor, while normalized pricing and open-socket credit expose true bargains. Its weakest axis is **technical correctness**: defaulting to Instant Buyout can exclude a cheaper In-Person listing on thin-supply chase uniques, which the per-slot In-Person toggle cleanly restores on demand. Option B lost on **user experience** (whisper friction against unresponsive sellers) and **risk** (price-fixer heuristics can misclassify real snipes vs bait). Option C lost on **user experience** and **technical correctness** (mixed currencies and uncounted sockets misrank bargains).

### 9. Background watcher guardrails & alert gating (Q10)

**Decision:** Cap concurrent active Live Search WebSocket watches at a conservative ceiling (default 6 slots, user-configurable up to 12, leaving comfortable headroom below GGG's ~20 account limit for browser tabs), respect all `X-Rate-Limit-*` response headers with exponential backoff, fire alerts only when a newly listed item beats both the slot's price ceiling and minimum upgrade score (deduplicated by listing item ID with per-seller cooldown), and auto-pause a slot's watch once the user marks that slot upgraded or imports a superseding Snapshot.

| Option | User experience | Technical correctness | Risk | Cost |
| --- | --- | --- | --- | --- |
| **A: Capped slots (default 6, max 12) + price & score gate + item-ID dedup & seller cooldown + auto-pause on upgrade** | **good** | **good** | **good** | **good** |
| B: Watch all slots simultaneously with a 5-minute batched Discord digest | mixed | poor | mixed | good |
| C: Forward every raw WebSocket hit immediately to Discord with manual start/stop only | poor | mixed | mixed | good |

Option A is **best on every axis; it costs nothing here**. Option B lost on **technical correctness** (underpriced Instant Buyout gear sells in seconds, making 5-minute digests stale on arrival) and **risk** (watching 12+ slots crowds GGG's concurrent connection cap). Option C lost on **user experience** (notification spam on high-volume slots like rings and daggers), **technical correctness** (alerts on items that do not actually improve the character), and **risk** (burst `/api/trade2/fetch` calls and Discord webhook rate limits).

### 10. Post-purchase refresh loop: optimistic local equip + Snapshot reconciliation (Q11)

> **Updated by approved redesign:** For **Milestone Bundles**, collection is separated from equipping until all pieces and prerequisites are ready. See [docs/poe2-build-planner-redesign.md](poe2-build-planner-redesign.md).

**Decision:** Allow clicking **Mark Bought** on any trade listing (or pasting an in-game `Ctrl+C` item block) to immediately apply the item to local character state, recomputing cross-slot resistance, attribute, and Spirit deficits plus remaining Trade2 filters in real time. Display a clear **Unverified local changes — Sync PoB2** indicator until the next PoB2 **Snapshot** import reconciles and replaces local optimistic edits cleanly.

| Option | User experience | Technical correctness | Risk | Cost |
| --- | --- | --- | --- | --- |
| **A: Optimistic local equip + PoB2 Snapshot reconciliation with visible sync badge** | **good** | **good** | **mixed** | **good** |
| B: PoB2 Snapshot-only source of truth (re-import PoB2 after every purchase) | mixed | good | good | good |
| C: Checklist-only tracking (hide bought slots without recalculating deficits) | good | poor | mixed | good |

Option A makes multi-slot shopping sessions fluid: buying one high-resistance piece instantly relaxes constraints and lowers prices across remaining armor slots without alt-tabbing through PoB2 after each trade. Its weakest axis is **risk**: optimistic local state can temporarily drift from the real character if the player also swaps runes, gems, or passives in-game, which the persistent "Sync PoB2" pill surfaces clearly. Option B lost on **user experience** (heavy re-import friction mid-shopping spree). Option C lost on **technical correctness** and **risk** (stale deficits cause overpaying for redundant resistances or missing dropped attribute requirements).

### 11. Core tech stack & local database: TypeScript full-stack + SQLite (Q12)

**Decision:** Implement `POE2Planner` as a unified TypeScript codebase—Node backend (running inside Electron's Node runtime per Q16), React + Vite renderer UI, and local SQLite persistence (`node:sqlite` where bundled Node >= 22.5, or fallback SQLite driver verified against the chosen Electron release). Retain `.env.local` solely as a gitignored developer override; end-user credentials are managed via the OS-encrypted **Setup Wizard** (Q17–Q18).

| Option | User experience | Technical correctness | Risk | Cost |
| --- | --- | --- | --- | --- |
| **A: TypeScript full-stack (Node backend + React/Vite UI + SQLite)** | **good** | **good** | **good** | **good** |
| B: Python FastAPI backend + SQLite + React/Vite frontend | mixed | good | mixed | good |
| C: TypeScript full-stack storing state in plain JSON files instead of SQLite | good | mixed | mixed | good |

Option A is **best on every axis; it costs nothing here**. A single TypeScript runtime shares item, Snapshot, Trade2 query, and alert types across parser, watcher, IPC, and React UI, while SQLite provides atomic concurrent storage between background WebSocket alert writes and user UI edits. Option B lost on **user experience** and **risk** (dual Python + Node runtimes complicate dev setup and desktop packaging). Option C lost on **technical correctness** and **risk** (concurrent UI and watcher writes risk file corruption and complicate alert history/dedup queries).

### 12. Upgrade scope: unified efficiency queue across gear, skills, sockets, passives, anoints, and jewels (Q13)

**Decision:** Diff and rank non-gear upgrades—active/support gems, gem levels and quality, 4- and 5-link Jeweller's Orb sockets, passive tree nodes, jewels, amulet anoints (Distilled Emotions), runes/soul cores, and flasks/charms—inside the same unified value-per-currency queue as weapons, armor, and jewelry, pricing currency-based upgrades from `poe.ninja`'s economy feed so cheap high-impact wins always surface ahead of costly rare upgrades.

| Option | User experience | Technical correctness | Risk | Cost |
| --- | --- | --- | --- | --- |
| **A: Unified efficiency queue covering gear, gems, sockets, passives, jewels, anoints, runes, and flasks/charms** | **good** | **good** | **mixed** | **good** |
| B: Gear-first trade queue + separate static checklists for gems and passive tree | good | mixed | good | good |
| C: Equipment only (leave gems and passive trees to desktop PoB2) | mixed | poor | good | good |

Option A prevents spending multiple Divines on a marginal gear upgrade when an inexpensive Jeweller's Orb, support gem, rune, or amulet anoint yields far greater DPS or survivability. Its weakest axis is **risk**: pricing and diffing PoE 2 socket tiers, Distilled Emotion anoint recipes, and passive-tree changes adds game-data surfaces that can shift across patches, so each non-gear diff module must be isolated and fail open if a patch renames an item. Option B lost on **technical correctness** (fails to compare cheap non-gear power spikes against gear cost). Option C lost on **user experience** and **technical correctness** (omits skills, which the user explicitly requested).

### 13. Friend distribution model: packaged desktop app per friend (Q15)

**Decision:** Distribute `POE2Planner` as a packaged local desktop application installed on each friend's own PC (with system tray so the trade watcher keeps running while gaming). Every friend runs on their own residential IP against GGG's `X-Rate-Limit-Ip` limits and keeps their own local SQLite database and credentials strictly on their own machine.

| Option | User experience | Technical correctness | Risk | Cost |
| --- | --- | --- | --- | --- |
| A: Self-contained local release zip + `start.bat` / `start.sh` launcher | mixed | good | good | good |
| **B: Packaged desktop app per friend (installer with system tray and embedded window)** | **good** | **good** | **mixed** | **good** |
| C: Shared hosted web server for all friends | good | poor | poor | poor |

Option B delivers zero-terminal, double-click installability and background tray operation for non-technical friends while preserving per-user IP rate limits and local-only secrets. Its weakest axis is **risk**: shipping native Windows/macOS installers introduces build-pipeline complexity and unsigned-binary SmartScreen/Gatekeeper warnings unless signed. Option A lost on **user experience** (console windows, zip extraction, and keeping a browser tab around instead of a tray app). Option C lost across **technical correctness** (shared server IP triggers cross-user GGG rate-limit throttling), **risk** (holding friends' `POESESSID` cookies centrally is a severe account-security liability), and **cost** (ongoing hosting expense).

### 14. Desktop shell: Electron (Q16)

**Decision:** Package the TypeScript + React/Vite + SQLite application using **Electron**, running the Node backend, PoB2 XML parser, Trade2 API client, Live Search WebSocket watcher, system tray, and OS-encrypted credential storage (`safeStorage`) natively in one TypeScript codebase.

| Option | User experience | Technical correctness | Risk | Cost |
| --- | --- | --- | --- | --- |
| **A: Electron (native Node backend, SQLite, WebSockets, `safeStorage`, single TypeScript codebase)** | **good** | **good** | **good** | **mixed** |
| B: Tauri v2 + Node sidecar (native WebView2, Rust shell managing bundled Node sidecar) | good | mixed | mixed | good |

Option A keeps the entire application in TypeScript/Node with direct `safeStorage` access, consistent Chromium rendering, mature tray menus, and clean Windows/macOS packaging without Rust-to-Node IPC glue. Its weakest axis is **cost**: Electron's bundled Chromium uses more idle RAM (~150 MB) and a larger installer (~120 MB) than Tauri's native WebView2 while PoE 2 is running. Option B lost on **technical correctness** and **risk** (maintaining a Rust shell plus Node sidecar lifecycle, IPC serialization, and cross-compilation from WSL2 adds failure modes).

### 15. In-app Setup Wizard & credential security: illustrated manual token entry + OS-encrypted storage (Q17)

**Decision (extended by [Q17B](#deferred) for Cloudflare verification):** Build an illustrated, step-by-step **Setup Wizard** (also accessible from Settings) that keeps character import credential-free via PoB2, clearly marks `POESESSID` (needed only for Live Search WebSockets) and Discord webhook URL (needed only for Discord alerts) as optional, provides visual step-by-step instructions to copy `POESESSID` from the user's own logged-in browser and create a Discord webhook, includes one-click **Test Connection** validators, masks stored tokens in the UI, and encrypts secrets at rest via Electron `safeStorage` (Windows DPAPI / macOS Keychain / Linux libsecret). Support `.env.local` only as a local developer override.

| Option | User experience | Technical correctness | Risk | Cost |
| --- | --- | --- | --- | --- |
| **A: Illustrated Setup Wizard (manual token entry only) + live Test buttons + OS-encrypted `safeStorage`** | **mixed** | **good** | **good** | **good** |
| B: Illustrated Setup Wizard + optional in-app `pathofexile.com` sign-in window to auto-capture `POESESSID` | good | mixed | mixed | good |
| C: Simple Settings form storing plain-text tokens in SQLite/config without walkthrough or testers | poor | mixed | poor | good |

Option A works reliably across Steam, Epic, and GGG logins with 2FA and Cloudflare Turnstile because friends authenticate in their own real browser, and earns maximum trust because users never enter a Path of Exile password inside our app. Its weakest axis is **user experience**: opening browser DevTools once to copy `POESESSID` takes roughly a minute even with illustrated steps. Option B lost on **technical correctness** (embedded Electron login windows can hit Cloudflare Turnstile or third-party OAuth friction) and **risk** (higher trust sensitivity asking friends to log into PoE inside a third-party binary). Option C lost on **user experience**, **technical correctness** (silent auth failures without live validators), and **risk** (plain-text `POESESSID` on disk).

### 16. Secret isolation, multi-profile storage, and shareable Guide Presets (Q18)

**Decision:** Store the SQLite database and `safeStorage`-encrypted credential blobs strictly inside the OS user-data directory (`%LOCALAPPDATA%/POE2Planner` on Windows, `~/Library/Application Support/POE2Planner` on macOS, `~/.config/poe2planner` on Linux—never inside the app install directory). Schema-design SQLite for multiple character/guide/league profiles per install, with secret-free **Guide Preset** JSON export and import.

Open **Guide Preset** from the top bar or Guide. With a Target Build present, the modal previews version 1 JSON for copying or saving. It includes the Target Build PoB2 export and title, guide URL and progression notes, Milestone Bundles with prerequisites and members, and per-slot tuned stat weights and Exalted Orb budget defaults. Profile identity, personal Snapshots, credentials, Live Search watch state and alert history are excluded. Shareable fields are checked for recognizable credentials; remove any flagged material before sharing.

Paste preset JSON or open a UTF-8 JSON file of up to 16 MB, choose an existing profile or enter a name and league for a new one, and review the destination before confirming. Import validates the complete preset and Target Build before writing, then replaces the destination's Target Build, Milestone Bundles, and slot weights and budgets (resetting each imported slot's max price currency to Exalted, equivalent matching on, and custom affixes cleared so new target affixes derive cleanly) in one transaction. Personal Snapshot history, credentials, watch settings, alerts and existing ranking preferences stay local. Slots without saved settings start in weighted scoring mode when they receive tuned weights. Sync PoB2 or undo unverified local changes before replacing an existing guide.

| Option | User experience | Technical correctness | Risk | Cost |
| --- | --- | --- | --- | --- |
| **A: OS AppData isolation + multi-profile SQLite + secret-free Guide Preset JSON export/import** | **good** | **good** | **good** | **good** |
| B: Portable app-folder storage (SQLite and secrets inside install directory) | mixed | good | poor | good |
| C: Single-profile OS AppData isolation without Guide Preset export | mixed | good | good | good |

Option A is **best on every axis; it costs nothing here**. Option B lost on **user experience** and **risk** (copying or zipping an install folder for a friend easily leaks personal `POESESSID` cookies and Discord webhooks). Option C lost on **user experience** (each friend playing the same guide would have to manually recreate Milestone Bundles and slot weights).

## Routine choices

- **Live alert delivery channels (Q9):** Deliver live trade alerts through both **(A) the in-dashboard live alert feed + audio chime** (with one-click Open on Trade2 and Copy Whisper) and **(B) a Discord webhook** sending rich embeds (item mods, normalized price, DPS/EHP delta, and direct Trade2 link) so alerts reach the player while gaming fullscreen or away from the app window.
- **Dashboard workspace layout & visual craft (Q14 + visual feedback v2; superseded by [docs/poe2-build-planner-redesign.md](poe2-build-planner-redesign.md) and [DESIGN.md](../DESIGN.md)):** Use a calm, modern dark-slate **queue-first command center** guided by Impeccable and Taste UX principles—avoiding stacked header bars, badge soup, and nested card clutter. Structure the screen into: (1) a compact top bar (profile/league switcher, Sync PoB2, Setup Wizard, Guide Preset export/import, and Alerts drawer toggle with unread count); (2) a deficit-focused 5-vital strip (DPS, EHP, Resistances, Attributes, Spirit) plus an unobtrusive "Unverified local changes — Sync PoB2" pill when optimistic edits exist; (3) a sleek Milestone Bundle bar; (4) the prioritized unified Upgrade Queue where each row shows only essential decision info at rest and expands inline with tabbed progressive disclosure (**Best Acceptable Listings** vs **Tune Filters & Watch**); and (5) a responsive collapsible right **Live Alerts** drawer.

## Architecture & Implementation Blueprint

To ensure an implementer can build `POE2Planner` without referring back to the grill session, the system splits into six clear modules inside the Electron + TypeScript monorepo:

1. **PoB2 Codec & Diff Engine (`src/core/pob/`)**
   - Decodes PoB2 share codes via URL-safe Base64 (`-`→`+`, `_`→`/`, padding) + `zlib.inflateSync` into `<PathOfBuilding2>` XML, and also imports raw `.xml` exports.
   - Extracts `<Build>` metadata, `<PlayerStats>` (DPS, EHP, Life/ES, elemental & chaos resistances, Str/Dex/Int, Spirit), `<Items>` & active `<ItemSet>` slots, `<Skills>` active/support gem groups (levels, quality, socket counts), `<Tree>` allocated passive nodes & jewel sockets, and `<Notes>`.
   - Produces a unified diff across equipment, gems/sockets, jewels, passive nodes, anoints, runes, and flasks/charms, respecting user-confirmed **Milestone Bundles** (bundled items/gems/nodes that cannot be partially recommended).
   - Supports optimistic local mutations (**Mark Bought** from a fetched Trade2 item or pasted `Ctrl+C` PoE 2 item text) layered atop the latest imported Snapshot until a fresh PoB2 Snapshot replaces the layer.
2. **Two-Stage Scoring & Optional Headless PoB2 Verifier (`src/core/scoring/`)**
   - Stage 1 (default, instant): Computes hard-floor compliance (elemental/chaos resists, attributes, Spirit, crediting open rune sockets with configurable rune defaults) and linear weighted-sum scores per slot normalized by `poe.ninja` currency rates.
   - Stage 2: See [the optional Headless PoB2 verifier decision](#4-combat-math--candidate-scoring-engine-two-stage-xml--optional-headless-pob2-verifier-q4).
3. **Trade2 Client, Catalog Sync & Economy Cache (`src/core/trade/`)**
   - Syncs `/api/trade2/data/leagues`, `/api/trade2/data/stats`, and `/api/trade2/data/items` on startup (cached in SQLite with TTL) so mod-to-stat-ID mapping stays current after patches.
   - Syncs `poe.ninja`'s public PoE 2 economy feed (cached in SQLite with TTL) for cross-currency normalization (Exalted ↔ Chaos ↔ Divine).
   - Builds `/api/trade2/search/{league}` JSON payloads with `Instant Buyout` status filter by default (per-slot toggle for In-Person online listings), hard stat/socket/ilvl/corruption floors, unique target filters (`query.name`, `query.type` when distinct from `name`, and `rarity: "unique"`, omitting unrelated `weight` groups outside `score` mode), custom/target affix filters (`customAffixes` on `SlotFilterConfig`, auto-derived from unique targets' PoB2 `targetModLines` keeping roll `min` for `"to Level of all ... Skills"` mods and supplemented via read-only `searchTradeStats` catalog lookup; merged into `and` filters taking the stricter `min` on overlapping stat IDs, enforced locally in `matching()` — averaging `"Adds # to #"` ranges and preserving `-#` signs — and persisted as `undefined` while untouched so Target PoB2 updates stay linked; explicit edits or removals persist until **Reset filters** or **Guide Preset** import), multi-currency Max Price caps (`exalted`, `divine`, `chaos` with `maxPriceEquivalent` defaulting to `true` — omitting `option` with the `poe.ninja` Exalted cap when equivalent matching is on and rates are available, or sending `option` + `max` for exact-currency or unavailable non-exalted rates), and a weighted-sum `weight` group; fetches top matches via `/api/trade2/fetch/{ids}?query={search_id}`.
   - In the desktop app (`src/main/index.ts`), `Trade2Client` uses `sessionFetchFn` (`persist:trade2` Chromium `session.fetch` with `credentials: "include"` and `redirect: "error"`) when the built-in browser session is active, and unauthenticated Node `fetch` otherwise (without attaching raw `Cookie: POESESSID`; `Trade2Client` retains optional `getSession` support for callers that pass it). Never sends session credentials to `/api/trade2/data/*` or `poe.ninja`. Throws `TradeAuthError` on authenticated HTTP 401/403, enforces per-request timeouts through response body reads (`15_000` ms default; `8_000` ms cap on leagues), and redacts session values from errors.
   - Enforces a shared rate limiter driven by GGG's `X-Rate-Limit-Ip`, `X-Rate-Limit-Ip-State`, `X-Rate-Limit-Account`, `X-Rate-Limit-Account-State`, and `Retry-After` headers with per-scope queues (keeping cross-scope `-State` penalties), canceled HTTP 429 bodies, jittered backoff, `AbortSignal`-cancellable waits, and a fail-fast `maxWaitMs` cap (`60_000` default, `15_000` in the desktop app). Throws `TradeCloudflareError` immediately (body canceled, 0 retries, no rate-limit penalty) when a response carries `cf-mitigated: challenge`.
4. **Live Search WebSocket Watcher & Alert Dispatcher (`src/core/watcher/`)**
   - Connects to `wss://www.pathofexile.com/api/trade2/live/poe2/{league}/{search_id}`. When the `persist:trade2` browser session is active, `LiveAlertsService` prefers it over manual `POESESSID` and opens sockets through the sandboxed hidden WebSocket bridge preload (`src/preload/trade-live-bridge.ts`, staged to `dist/preload/trade-live-bridge.cjs`). Otherwise, connects with the user's `safeStorage`-decrypted `POESESSID` via Node `ws` (`src/main/live-alerts/socket.ts`) using `Origin: https://www.pathofexile.com` and `DEFAULT_TRADE_USER_AGENT`.
   - Enforces a hard active-watch ceiling (default 6, configurable up to 12), batches incoming item IDs through the central rate-limited `/api/trade2/fetch/` queue, scores each hit against the slot's price ceiling (honoring `maxPriceCurrency` and `maxPriceEquivalent`, falling back to exact-currency matching when non-exalted rates are unavailable) and minimum upgrade score, deduplicates by item ID + per-seller cooldown in SQLite, and auto-pauses watches when the slot is marked upgraded. Exposes connecting counts (`pendingCount`) and `lastError` (omitted when zero, empty, expired, or challenged) in the Live Alerts drawer, expires the session on HTTP 401/403 from WebSocket handshakes, live-search creation, or item-fetch batches, and pauses all watches with `session: "challenge"` (no retry, no rate-limit penalty) on `cf-mitigated: challenge` until the user re-verifies.
   - Dispatches passing alerts simultaneously to the renderer via Electron IPC (alert feed + subtle audio chime) and to the configured Discord webhook URL (rich embed with item mods, normalized price or listed currency/amount when unavailable, estimated delta, Instant Buyout badge, and direct `pathofexile.com/trade2` link).
5. **Local Storage & Encrypted Secrets (`src/main/storage/`)**
   - Resolves `app.getPath('userData')` (`%LOCALAPPDATA%/POE2Planner` on Windows, `~/.config/poe2planner` on Linux, `~/Library/Application Support/POE2Planner` on macOS).
   - SQLite schema tables: `profiles` (multi-character/league), `snapshots` (timestamped PoB2 XML + parsed summary + optimistic overlay JSON), `target_builds` (PoB2 XML, guide URL, notes, Milestone Bundles, slot weight overrides), `trade_catalog_cache`, `economy_rates`, `slot_watches` (query spec, price ceiling, min score, active flag, search_id), `alert_history` (dedup keys, seller cooldowns, payloads), and `encrypted_secrets` (ciphertext blobs from Electron `safeStorage.encryptString`).
   - See [Guide Presets](#16-secret-isolation-multi-profile-storage-and-shareable-guide-presets-q18) for the sharing and import contract.
6. **Electron Main, Tray & Renderer UI (`src/main/`, `src/renderer/`)**
   - Electron main process exposes a typed preload `contextBridge` API (no Node integration in renderer, strict CSP). System tray icon shows active watch count and lets users open the window, pause/resume all watches, or quit cleanly.
   - First-run launches the 3-step **Setup Wizard**: (1) Active League + PoB2 character import & Target Build / Guide Preset loader; (2) Optional Live Alerts (recommended **Trade2 browser session** with **Sign in & Verify Trade2** / **Verify Trade2 Session** and **Sign out**, plus optional manual `POESESSID` fallback with illustrated browser DevTools copy steps, masked input, live Test Connection, and security notice on rotating via `pathofexile.com` logout); (3) Optional Discord Webhook (illustrated Discord channel webhook steps, masked URL, live Send Test Embed button).

## Verified facts

- **PoB2 character import & share format:** Path of Building 2 (`PathOfBuildingCommunity/PathOfBuilding-PoE2`) natively imports online PoE 2 characters via GGG's official OAuth 2.1 flow (requiring public character privacy settings) and encodes share strings as URL-safe Base64 over zlib-compressed `<PathOfBuilding2>` XML containing `<Build>`, `<PlayerStats>`, `<Tree>`, `<Items>`, `<Skills>`, and `<Notes>`.
- **Headless PoB2 calculation:** `PathOfBuilding-PoE2` ships `HeadlessWrapper.lua`, runnable via `LuaJIT`, exposing `loadBuildFromXML(...)` and `build.calcsTab:BuildOutput()` for programmatic DPS, EHP, and affix trade-weight calculation.
- **Target build reference & `poe.ninja` constraints:** The user's guide is Peuget2's `[1.0] Immortal One Button Whirling Blades` Shadow (Infiltrator) build (`https://poe.ninja/poe2/pob/31d08` for the latest character PoB2; Mobalytics Immortal Version for progression notes). `poe.ninja` exposes a public, supported economy API for currency/item rates, whereas its builds/PoB endpoints are undocumented and behind Cloudflare (users copy the PoB code or import via PoB2 rather than scraping `poe.ninja`).
- **PoE 2 Trade API & Live Search:** PoE 2 Trade uses `/api/trade2/search/{league}` (POST), `/api/trade2/fetch/{ids}?query={search_id}` (GET), and `wss://www.pathofexile.com/api/trade2/live/poe2/{league}/{search_id}` (WebSocket). Live Search WebSockets require `Cookie: POESESSID=...`, `Origin: https://www.pathofexile.com`, and a `User-Agent` header (missing headers return HTTP 403), enforce strict `X-Rate-Limit-Ip` / `X-Rate-Limit-Account` headers, cap concurrent live streams at ~20 per account, and may return HTTP 429 `cf-mitigated: challenge` to raw Node `ws` upgrades (handled via the `persist:trade2` Chromium bridge; see [Q17B](#deferred)).
- **PoE 2 Asynchronous Trade (Instant Buyout):** PoE 2 supports Instant Buyout listings via Merchant Stash Tabs and the hideout NPC Ange (purchasable even when the seller is offline) alongside traditional online In-Person whisper listings.
- **Developer workstation environment:** Verified on this WSL2 host (`Linux 6.18.58.1-microsoft-standard-WSL2`): Node `v26.13.1` (built-in `node:sqlite`, native `fetch`, native `WebSocket`), `npm 11.20.0`, `pnpm`, and `Python 3.14.4` are installed; `luajit` is not currently installed.

## Risks

- **`POESESSID` exposure, session expiry, or Cloudflare challenges:** `POESESSID` grants full Path of Exile account access and invalidates whenever the user logs out or GGG rotates sessions. *Mitigation:* Store manual tokens exclusively via Electron `safeStorage` in OS AppData, mask in UI, never log or include in exports, redact from trade error messages, clearly mark Live Search optional, isolate the built-in browser session in `persist:trade2` (cleared on **Sign out**: `cookies`, `localstorage`, and `cachestorage`), mark Live Search expired with a `"Session expired. Sign in via Verify Trade2 Session or update POESESSID in Setup Wizard."` banner (or `"Session expired. Update POESESSID in Setup Wizard."` when the browser session window is unavailable) on HTTP 401/403 from WebSocket handshakes, live-search creation, or live-watch item-fetch batches, transition Live Search to `session: "challenge"` with a **Verify Trade2 Session** banner on `cf-mitigated: challenge`, and surface a Setup Wizard rejection error on authenticated on-demand search/fetch HTTP 401/403.
- **GGG Trade API rate limits and ToS boundaries:** Aggressive searching or too many WebSockets can trigger temporary IP/account blocks, and any automated whispering/buying risks account bans. *Mitigation:* Enforce header-driven rate limiting with backoff, cap watches at 6 default / 12 max, keep every friend on their own local IP, and maintain a strict read-only boundary (alerts and links only; never auto-whisper or auto-buy).
- **PoE 2 patch-day schema churn:** Patches can rename stats, gems, Distilled Emotion anoints, or break `HeadlessWrapper.lua` until PoB2 updates. *Mitigation:* Sync `/api/trade2/data/stats` dynamically, isolate each non-gear diff module so unknown entries fail open, keep Headless PoB2 optional with instant XML + copy-to-PoB2 fallback, and provide "Open on Trade2" links on every slot.
- **Electron bundled Node version vs `node:sqlite`:** Electron embeds a specific Node.js version that lags standalone Node 26. *Mitigation:* Pin an Electron version embedding Node >= 22.14 (where `node:sqlite` is built in) during project scaffolding, or fall back cleanly to `better-sqlite3` with `electron-rebuild` verified in CI.
- **Unsigned Windows/macOS installer friction:** Friends installing an unsigned Electron build will see Windows SmartScreen or macOS Gatekeeper warnings. *Mitigation:* Publish reproducible GitHub Release artifacts with SHA-256 checksums and clear first-launch instructions for friends (code signing can be added later if distributing publicly).
- **Optimistic local equip drift:** Local "Mark Bought" edits can diverge from actual in-game stats if the player also changes runes, passives, or gems. *Mitigation:* Display a persistent "Unverified local changes — Sync PoB2" pill in the top vitals strip and overwrite the optimistic layer wholesale on the next PoB2 Snapshot import.
- **Instant Buyout blind spots on rare chase uniques:** Defaulting to Instant Buyout can hide cheaper In-Person listings on thin-supply uniques. *Mitigation:* Include an obvious per-slot "Include In-Person" toggle right inside each expanded slot panel.

## Deferred

No grill questions were deferred. The following optional v2+ enhancements were intentionally kept out of v1 scope and can be reopened if needed:

- **Optional in-app `pathofexile.com` sign-in window (Q17B — implemented for Cloudflare verification):** Implemented in `src/main/trade-session/trade-session.ts` with a persistent `persist:trade2` Chromium partition, visible **Sign in & Verify Trade2** window, Chromium-backed `session.fetch`, and a sandboxed hidden WebSocket bridge preload (`src/preload/trade-live-bridge.ts`) because `pathofexile.com` can return HTTP 429 `cf-mitigated: challenge` to raw Node `ws` Live Search upgrades. Manual `POESESSID` entry remains available as a fallback.
- **Telegram bot alert channel (Q9C):** Reopen if any friend prefers Telegram over Discord webhooks.
- **Paid code signing & automated Electron auto-updater:** Reopen if `POE2Planner` grows beyond a trusted friend group to public distribution.
- **Bundled LuaJIT / `PathOfBuilding-PoE2` runtime inside the installer:** Reopen if friends want zero-setup Headless PoB2 verification out of the box without pointing Settings to a local PoB2 installation.

## Open threads

All discussion threads closed with decisions:

- **Q3 thread (Target Build links):** Resolved — established Peuget2's `poe.ninja/poe2/pob/31d08` and Mobalytics Immortal Version guide as the reference Target Build driving hybrid ingestion, Milestone Bundles, and prototype data.
- **Q14 thread (Friend reusability request):** Resolved — expanded into Round 6–7 decisions Q15–Q18 (Electron desktop packaging, illustrated Setup Wizard with `safeStorage`, OS AppData isolation, and secret-free Guide Presets).
- **Visual thread (Impeccable & Taste UX redesign):** Resolved — visual v2 overhauled layout hierarchy, visual restraint, progressive disclosure, and the 3-step Setup Wizard, and is exported alongside this document at [docs/poe2-build-planner-visual.html](poe2-build-planner-visual.html).
