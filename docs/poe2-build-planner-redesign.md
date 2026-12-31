# PoE 2 Planner redesign

[Try the new plan](poe2-build-planner-redesign.html) · [Edit trade filters](poe2-build-planner-redesign.html#trade) · [Compare the original](poe2-build-planner-visual.html) · [Read the product scope](poe2-build-planner-design.md)

**Lead with the next safe upgrade, why it matters, and what it costs.** In the sample, replacing Ring 2 starts at **28 ex**. The cheapest match brings fire resistance from 64% to the 75% cap and Strength from 112 to 128, above the required 114. A player can decide whether to shop before opening a listing.

Open the HTML file locally with the adjacent `redesign/` folder in place. It runs offline using one sample character and illustrative prices, gains and alerts. **Reset** restores the initial plan. The desktop app now implements these views and Trade2/`poe.ninja` search filters (see [PROGRESS.md](../PROGRESS.md) for current delivery status); the original prototype remains intact for comparison.

Use the [in-game and trade icons](redesign/README.md) throughout the plan. Match gear by base type, so Viper Band shows the Ruby Ring and Dusk Loop shows the Prismatic Ring. For a live listing, prefer its supplied icon to preserve unique and alternate artwork. If the icon is unknown, keep the item name visible and omit the image.

## What changes on screen

At the app’s minimum window size (960 × 620), the original puts the first row about 500 pixels down. The listing table opens immediately, and the player has to scroll to see another option. At wider sizes the alerts feed also opens, repeating the same ring and price. The new view fits the full decision and two alternatives at minimum size. All four follow-up rows fit at 1280 × 840.

| Player question | Proposed answer |
| --- | --- |
| What do I do next? | One recommendation with the slot, reason, relevant stat changes and cost. **View listings** for gear or **View steps** for a change the player makes directly. |
| What else could I do? | **Up next** keeps gear, anoints, jewels, skills and passives in one queue. Show one relevant gain, one price and any blocking condition. Filtering affects only these alternatives. |
| How does this affect my build? | **Character** holds the full Snapshot and requirements. **Guide** holds the Target Build, progression notes and Milestone Bundles. Keep the Snapshot age and **Sync PoB2** close to the plan. |
| What can I afford? | **View listings** starts with the lowest price. When you prefer stats, see the price comparison in [Trade search](#trade-search). The bell shows the cheapest match for each watched slot. |
| How do I change the search? | Open **Trade** and choose a slot, or use **Edit search filters** in a listing panel to open the same editor for that slot. |

The trade-off is one extra click for full stats or a live feed. Keep a blocker that could invalidate the recommendation in the recommendation itself. The [visual guide](../DESIGN.md) describes the type, colours and spacing.

## Trade search

**Show first** defaults to **Lowest price**. Pick a single stat such as **Most Energy Shield** to move the highest rolls to the top. For more control, tick one of the two boxes below the dropdown. This disables the dropdown and the other box. Untick the active box to restore your previous sort. Each slot remembers its own settings while the preview is open.

- **Prioritize stats** opens a draggable list with two sample stats. If you already picked a stat in the dropdown, it starts first. Drag by the six-dot grip or use the arrow buttons. Drop to update the listings, or press **Esc** or release outside the list to cancel. Use **Add priority** to include another stat and × to remove one.
- **Set points per stat** lets you choose how much each stat contributes. At 0.5 points per Life, 10 Life adds 5 points. The example updates as you move a slider. Items with the most points come first. **Minimum points** excludes lower totals only while the box is ticked.

With **Prioritize stats**, items matching more of your priorities come first. Ties go to the highest roll on your first priority, then the next, then the lowest price. Each listing shows how many priorities it meets.

The price comparison uses the tied runner-up when a priority stat breaks a tie. Otherwise — when the top listing leads on matched stats, or with a single stat or **Set points per stat** — it uses the cheapest match.

**Minimum** sets the lowest acceptable value for a stat. Ring 2 always needs at least 11% fire resistance and 2 Strength. The body armour needs 30 Spirit. The plan and alerts use the cheapest item that meets every requirement.

**Max price** is in Exalted Orbs. Clear it to remove the limit. Instant Buyout is the default. **Include In-Person listings** also shows offers that need a whisper. Item level and open sockets, where applicable, are below the watch controls. Search results, upgrade prices and simulated alerts use the same filters. On narrow screens, tap the match count to jump to results.

**Reset filters** restores the selected slot and preserves its watch setting. **Reset** in the footer starts the whole preview over.

## Approved scope changes

1. **Replace the always-visible dashboard in Q14.** Remove the permanent vitals strip, expanded milestone checklist, repeated watch counts and default-open listings. Keep the information in the views above. Move preset actions into Guide and optional connections into Settings. Let a player see a plan before asking about Live Search or Discord.
2. **Split collection from equipping for Q11.** A bought bundle piece goes into a collected list. Only a complete, eligible swap changes projected character stats. For the Immortal defensive swap, the amulet is equipped. The missing armour (245 ex) and jewel (58 ex) cost **303 ex** together. Show the six-node respec separately in gold. The sample checks fire resistance and Strength first, then projects 182 Spirit with the armour against the 160 minimum.
3. **Keep detailed trade controls in Trade.** The prototype demonstrates per-slot filters with a small set of sample modifiers and offers. When the app connects to Trade2, use live stat IDs, enforce query limits and account for corruption and rune socket credit. Keep external watches and Discord optional.

## Implementation sequence

- **Current main.** Preserve profiles, Snapshot history and imports. With no Snapshot, lead with **Import character**. With no target, lead with **Add Target Build** or **Import Guide Preset**.
- **Once the Target Build and queue work lands.** Use the existing priority order of cap fixes, ready milestones, general upgrades and locked milestones. Group by bundle ID. If only a locked set remains, show the next collection step. If a required stat is unknown, explain what needs verification. Never infer safety from missing data.
- **Once trade and local changes land.** Show an actual listing price only with a matching result. Distinguish estimates from PoB2 verification. Until then, use **Review change** and omit unavailable gains and costs. Keep unverified changes visible with undo until a fresh Snapshot replaces them. A purchase is always manual.

## Review the example

- Open **View listings → Edit search filters** and choose **Show first → Most Energy Shield**. Dusk Loop moves above Viper Band. Its 54 extra Energy Shield costs 10 ex more. The plan still starts at 28 ex.
- Tick **Prioritize stats**. Each ring matches one of the two starting priorities. Drag Life above Energy Shield to see Viper Band take the lead. Untick the box to put Dusk Loop first again.
- Tick **Set points per stat**. Viper Band leads with 90 points. Raise Energy Shield from 0.5 to 1 point to give Dusk Loop 99 points and move it to the top. Untick the box to return to **Most Energy Shield**.
- Set the **Energy Shield** minimum to **54**. Only Dusk Loop remains. Check the 38 ex price and the change from 112 to 126 Strength on the plan.
- In **Trade**, reset Ring 2 filters and set **Max price** to **27.8**. No Instant Buyout matches. Enable **Include In-Person listings** to see Gloom Twirl at 20 ex. Mark it bought, undo, then reset the filters.
- Open **Immortal defensive swap** and collect both pieces first. Character Spirit stays at 130. Fix Ring 2 and the ready set moves to the front. Apply the set together and check for 182 Spirit.
- Use **Sync PoB2** to simulate a matching Snapshot. The unverified notice clears. The prototype demonstrates the interaction only. It has no importer, trade connection, background watcher or credential storage.
