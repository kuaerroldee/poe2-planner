# PoE 2 Planner redesign proposal

[Try the new plan](poe2-build-planner-redesign.html) · [Compare the original](poe2-build-planner-visual.html) · [Read the product scope](poe2-build-planner-design.md)

**Lead with the next safe upgrade, why it matters, and what it costs.** In the sample, replacing Ring 2 starts at **28 ex**. The cheapest match brings fire resistance from 64% to the 75% cap and Strength from 112 to 128, above the required 114. A player can decide whether to shop before opening a listing.

Open the HTML file locally with the adjacent `redesign/` folder in place. It runs offline using one sample character and illustrative prices, gains and alerts. **Reset** restores the initial plan. The proposal leaves the app, original prototype and locked scope intact.

Use the [in-game and trade icons](redesign/README.md) throughout the plan. Match gear by base type, so Viper Band shows the Ruby Ring and Dusk Loop shows the Prismatic Ring. For a live listing, prefer its supplied icon to preserve unique and alternate artwork. If the icon is unknown, keep the item name visible and omit the image.

## What changes on screen

At the app’s minimum window size (960 × 620), the original puts the first row about 500 pixels down. The listing table opens immediately, and the player has to scroll to see another option. At wider sizes the alerts feed also opens, repeating the same ring and price. The new view fits the full decision and two alternatives at minimum size. All four follow-up rows fit at 1280 × 840.

| Player question | Proposed answer |
| --- | --- |
| What do I do next? | One recommendation with the slot, reason, relevant stat changes and cost. **View listings** for gear or **View steps** for a change the player makes directly. |
| What else could I do? | **Up next** keeps gear, anoints, jewels, skills and passives in one queue. Show one relevant gain, one price and any blocking condition. Filtering affects only these alternatives. |
| How does this affect my build? | **Character** holds the full Snapshot and requirements. **Guide** holds the Target Build, progression notes and Milestone Bundles. Keep the Snapshot age and **Sync PoB2** close to the plan. |
| What can I afford? | Open one side panel. Compare eligible listings cheapest first. Keep the budget and watch controls beside the results. The bell opens alerts on demand. |

The trade-off is one extra click for full stats or a live feed. Keep a blocker that could invalidate the recommendation in the recommendation itself. The [visual guide](../DESIGN.md) describes the type, colours and spacing.

## Scope changes I recommend

1. **Replace the always-visible dashboard in Q14.** Remove the permanent vitals strip, expanded milestone checklist, repeated watch counts and default-open listings. Keep the information in the views above. Move preset actions into Guide and optional connections into Settings. Let a player see a plan before asking about Live Search or Discord.
2. **Split collection from equipping for Q11.** A bought bundle piece goes into a collected list. Only a complete, eligible swap changes projected character stats. For the Immortal defensive swap, the amulet is equipped. The missing armour (245 ex) and jewel (58 ex) cost **303 ex** together. Show the six-node respec separately in gold. The sample checks fire resistance and Strength first, then projects 182 Spirit with the armour against the 160 minimum.
3. **Ship the planning loop before advanced trade controls.** Start with Snapshot, Target Build, the next action, requirements and grouped milestones. Add listing prices and verification when the data exists. Bring in advanced weights, rate-limit status, watch management and Discord with their respective integrations. Keep these capabilities in scope.

## Implementation sequence

- **Current main.** Preserve profiles, Snapshot history and imports. With no Snapshot, lead with **Import character**. With no target, lead with **Add Target Build** or **Import Guide Preset**.
- **Once the Target Build and queue work lands.** Use the existing priority order of cap fixes, ready milestones, general upgrades and locked milestones. Group by bundle ID. If only a locked set remains, show the next collection step. If a required stat is unknown, explain what needs verification. Never infer safety from missing data.
- **Once trade and local changes land.** Show an actual listing price only with a matching result. Distinguish estimates from PoB2 verification. Until then, use **Review change** and omit unavailable gains and costs. Keep unverified changes visible with undo until a fresh Snapshot replaces them. A purchase is always manual.

## Review the example

- Open **View listings**, select Dusk Loop, and check how Strength changes. Set the budget below 28 ex to see the empty state. Restore the budget, mark a purchase and undo it.
- Open **Immortal defensive swap** and collect both pieces first. Character Spirit stays at 130. Fix Ring 2 and the ready set moves to the front. Apply the set together and check for 182 Spirit.
- Use **Sync PoB2** to simulate a matching Snapshot. The unverified notice clears. The prototype demonstrates the interaction only. It has no importer, trade connection, background watcher or credential storage.
