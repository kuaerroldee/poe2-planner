---
name: PoE 2 Planner
description: Approved visual language for the upgrade plan redesign.
colors:
  gold: "#e8c48a"
  spring: "#f4d6a4"
  on-gold: "#251f16"
  mint: "#8dd7b4"
  base: "#101216"
  header: "#14171c"
  panel: "#1a1d23"
  line: "#2d3139"
  edge: "#414650"
  ink: "#f2f0eb"
  body: "#c3c6ce"
  muted: "#9fa5b0"
typography:
  display:
    fontFamily: "Source Serif 4, Georgia, serif"
    fontSize: "2.45rem"
    fontWeight: 500
    lineHeight: 1.16
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "Source Serif 4, Georgia, serif"
    fontSize: "1.86rem"
    fontWeight: 500
    lineHeight: 1.16
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Source Serif 4, Georgia, serif"
    fontSize: "2rem"
    fontWeight: 500
    lineHeight: 1.16
    letterSpacing: "-0.02em"
  body:
    fontFamily: "Inter, Segoe UI, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Inter, Segoe UI, sans-serif"
    fontSize: "0.93rem"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  field: "5px"
  icon: "6px"
  button: "7px"
  feature: "14px"
spacing:
  compact: "8px"
  row: "12px"
  field: "16px"
  section: "22px"
components:
  button-primary:
    backgroundColor: "{colors.gold}"
    textColor: "{colors.on-gold}"
    rounded: "{rounded.button}"
    padding: "0 15px"
  button-primary-hover:
    backgroundColor: "{colors.spring}"
  button-quiet:
    backgroundColor: "{colors.header}"
    textColor: "{colors.ink}"
    rounded: "{rounded.button}"
    padding: "0 15px"
  button-text:
    textColor: "{colors.gold}"
  button-icon:
    textColor: "{colors.body}"
    rounded: "{rounded.icon}"
    size: "36px"
  number-input:
    backgroundColor: "{colors.base}"
    textColor: "{colors.ink}"
    rounded: "{rounded.field}"
    padding: "6px 9px"
    width: "94px"
  navigation:
    backgroundColor: "{colors.header}"
    textColor: "{colors.muted}"
  navigation-current:
    textColor: "{colors.gold}"
  recommendation:
    rounded: "{rounded.feature}"
    textColor: "{colors.ink}"
    padding: "26px 36px 26px 0"
---

# PoE 2 Planner · Approved redesign

## Overview

**Upgrade comparison**

These visual tokens govern the approved redesign shown in the [offline prototype](docs/poe2-build-planner-redesign.html) and implemented in the desktop app's Upgrade plan, Trade, Character, Guide, and listing drawer views (see [PROGRESS.md](PROGRESS.md) for implementation status).

Use [Path of Exile 2 inventory and passive icons](docs/redesign/README.md) so players recognise the same item in the plan and in the game. Preserve the image proportions, especially for tall weapons and armour.

- Engraved circles around the featured item
- Aligned prices and stat changes
- Text and icons for locked upgrades

## Colors

Brass marks the main action, selected options and keyboard focus. The primary button lightens on hover. Mint highlights improved values. On dark slate, use warm white for names and costs, pale grey for explanations and muted grey for units and supporting labels.

## Typography

Use Source Serif 4 for the wordmark, headings and featured item. Inter carries controls, row names and statistics. Limit the recommendation to a short explanation (52ch) and supporting paragraphs to 65ch.

**Tabular figures.** Use equal-width digits and right-align numeric columns so prices stay easy to compare.

## Layout

Center comparisons within 90% of the window (1016px maximum). At 1050px and below, tighten gaps and widen the column to 92%. At 830px, move the price and action below the stats. At 700px, give navigation its own line and stack each row’s price above its gain or lock state.

Keep **Show first** for price or a single stat. Place **Prioritize stats** and **Set points per stat** in a row of checkboxes just below it. Highlight the active label in brass and disable the dropdown and the other checkbox. Keep the previous dropdown choice visible and restore it when the player unticks the box. Stat minimums and budget remain available throughout.

With **Prioritize stats**, keep the rank numbers fixed while the player drags a stat. Give each grip a 44px touch target and keep the arrow buttons available for keyboard and single-tap reordering. Highlight the moving row in brass. Reorder the listings on drop. Show how many priorities each listing matches and highlight the values in priority order.

With **Set points per stat**, show the sliders, a live example and **Minimum points**. Use the price comparison described in [Trade search](docs/poe2-build-planner-redesign.md#trade-search).

At 700px and below, stack results beneath the editor, move single-stat and priority comparisons into the editor, and keep points comparisons above the results. Keep the match count visible while scrolling through filters and let players tap it to jump to results.

## Elevation & Depth

Separate flat rows with fine rules. Give item art a small drop shadow and a warmer backdrop in the recommendation. A shaded overlay and leftward shadow separate the detail drawer from the plan.

## Shapes

Use small corner radii for fields and buttons. The broader curve on the recommendation clips the engraved rings behind the illustration.

## Components

- Underline the current view. Give keyboard focus a brass outline (2px) with a clear gap (3px).
- Keep the main action beside its price. Use an outlined button for sync and text buttons for secondary links.
- On row hover, brighten the background and turn the chevron brass. Keep the full row clickable.
- Open details from the right (480px maximum). Disable the slide and button transitions when reduced motion is requested.

## Do's and Don'ts

- Do pair projected values with their starting values.
- Don't rely on color alone to show a locked upgrade.
