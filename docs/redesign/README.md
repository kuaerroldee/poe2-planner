# Prototype assets

The [offline prototype](../poe2-build-planner-redesign.html) uses local copies of Path of Exile 2 artwork by Grinding Gear Games. The PNGs are stored as downloaded. The prototype preserves their proportions and gives the notable passive a circular frame.

## Equipment, gems and passives

The [official trade item catalogue](https://www.pathofexile.com/api/trade2/data/items) supplies the names. The PoE 2 Wiki pages below identify the corresponding game icons. Some equipment bases share artwork, which explains the different filenames for the dagger and jacket.

| In the prototype | Local file | Source image |
| --- | --- | --- |
| Viper Band · [Ruby Ring](https://www.poe2wiki.net/wiki/Ruby_Ring) | [Ruby Ring](items/ruby-ring.png) | [Ruby Ring inventory icon](https://www.poe2wiki.net/images/9/9b/Ruby_Ring_inventory_icon.png) |
| Dusk Loop · [Prismatic Ring](https://www.poe2wiki.net/wiki/Prismatic_Ring) | [Prismatic Ring](items/prismatic-ring.png) | [Prismatic Ring inventory icon](https://www.poe2wiki.net/images/4/44/Prismatic_Ring_inventory_icon.png) |
| [Subterfuge Mask](https://www.poe2wiki.net/wiki/Subterfuge_Mask) anoint | [Notable passive](items/subterfuge-mask.png) | [Evasion and Energy Shield node](https://www.poe2wiki.net/images/9/91/EvasionandEnergyShieldNode_passive_skill_icon.png) |
| [Rapid Attacks I](https://www.poe2wiki.net/wiki/Rapid_Attacks_I) | [Support gem](items/rapid-attacks-i.png) | [Rapid Attacks I inventory icon](https://www.poe2wiki.net/images/6/63/Rapid_Attacks_I_inventory_icon.png) |
| Rapture Fang · [Honed Dagger](https://www.poe2wiki.net/wiki/Honed_Dagger) | [Honed Dagger](items/honed-dagger.png) | [Simple Dagger inventory icon](https://www.poe2wiki.net/images/7/71/Simple_Dagger_inventory_icon.png) |
| Equipped [Solar Amulet](https://www.poe2wiki.net/wiki/Solar_Amulet) | [Solar Amulet](items/solar-amulet.png) | [Solar Amulet inventory icon](https://www.poe2wiki.net/images/a/a9/Solar_Amulet_inventory_icon.png) |
| Mirage Shroud · [Sleek Jacket](https://www.poe2wiki.net/wiki/Sleek_Jacket) | [Sleek Jacket](items/sleek-jacket.png) | [Waxed Jacket inventory icon](https://www.poe2wiki.net/images/0/07/Waxed_Jacket_inventory_icon.png) |
| Gale Prism · [Emerald](https://www.poe2wiki.net/wiki/Emerald) | [Emerald](items/emerald.png) | [Emerald inventory icon](https://www.poe2wiki.net/images/5/57/Emerald_inventory_icon.png) |

[GGG’s rename list](https://www.pathofexile.com/forum/view-thread/3828542) maps Martial Tempo to Rapid Attacks I. The original “Piercing Dagger” was absent from the trade catalogue, so the sample uses a [Honed Dagger](https://poe2db.tw/us/Honed_Dagger). The sample gives the previously unspecified Spirit amulet a Solar Amulet base.

## Crafting materials

These files come from the [official trade catalogue of currencies](https://www.pathofexile.com/api/trade2/data/static). To refresh a file, match its filename without the extension to the catalogue entry’s `id` and fetch the `image` path from `https://web.poecdn.com`.

- The support step uses a [Greater Jeweller’s Orb](items/greater-jewellers-orb.png).
- The [Subterfuge Mask recipe](https://poe2db.tw/us/Subterfuge_Mask) uses [Diluted Liquid Ire](items/diluted-liquid-ire.png), [Concentrated Liquid Suffering](items/concentrated-liquid-suffering.png) and [Liquid Paranoia](items/liquid-paranoia.png).

## Interface

The prototype bundles Latin subsets of [Inter](inter-OFL.txt) and [Source Serif 4](source-serif-OFL.txt) under the SIL Open Font License. The compass, controls and orbital lines are inline SVG.
