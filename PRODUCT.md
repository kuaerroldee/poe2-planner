# POE2Planner

<!-- impeccable:product-schema 1 -->

## Platform

web

The React interface runs inside a local Electron desktop app. Its initial window is 1280 × 840 and its minimum is 960 × 620.

## Users

Path of Exile 2 players following a build guide, including friends installing their own copy. A player may have only a short break between encounters to check an upgrade.

## Product purpose

Help a player choose the next worthwhile change to their character without breaking a requirement or buying a piece the guide will soon replace.

## Operating context

A **Snapshot** is the player's timestamped PoB2 export. A **Target Build** pairs a separate PoB2 export with the guide's progression notes. Compare gear, skills and passive changes together. A **Milestone Bundle** ties related changes to shared prerequisites.

## Capabilities and constraints

- Plan locally. Keep character imports independent of optional trade and Discord credentials.
- Show the source of the numbers. Distinguish estimates, verified PoB2 results and unverified local changes.
- Treat trade as read-only. The player handles purchases. A new Snapshot reconciles temporary changes.
- Keep Guide Presets independent of personal Snapshots and secrets.

## Evidence on hand

The approved redesign is documented in [docs/poe2-build-planner-redesign.md](docs/poe2-build-planner-redesign.md) and the [interactive prototype](docs/poe2-build-planner-redesign.html). [Project scope](docs/poe2-build-planner-design.md) holds the original decisions and canonical terminology, [Progress](PROGRESS.md) tracks delivery, and the [original prototype](docs/poe2-build-planner-visual.html) preserves the pre-redesign reference.

## Product principles

1. Explain why an upgrade is next and what it costs.
2. Keep requirements and coupled changes visible at the point of decision.
3. Let players compare alternatives and inspect the underlying numbers.
4. Let a player get a plan before setting up alerts.
