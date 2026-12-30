# Prototype assets

The [offline prototype](../poe2-build-planner-redesign.html) uses locally bundled Latin subsets of [Inter](inter-OFL.txt) and [Source Serif 4](source-serif-OFL.txt), both under the SIL Open Font License. The compass, controls and orbital lines are inline SVG.

[Item illustrations](items.png) were created with built-in ImageGen for this proposal. Each 512-pixel square holds one illustration. They are illustrative stand-ins for the planner and do not identify exact in-game items.

<details>
<summary>Creation prompt</summary>

```text
Use case: stylized-concept
Asset type: one transparent 3 by 2 inventory icon sprite sheet for a dark fantasy RPG build planner.
Composition: horizontal landscape 1536 x 1024 canvas, 3 equal columns and 2 equal rows of perfectly aligned invisible 512 x 512 pixel square cells. Exactly SIX separate objects centered at x = 1/6, 1/2, and 5/6 of the width and y = 1/4 and 3/4 of the height. Keep each object entirely within the central 76% of its own square with wide empty safe margins. A uniform optical scale, each object as tall as its neighbors. Isolated objects, clean silhouettes, even spacing.
TOP ROW from left to right:
1. A thick, lavishly carved antique gold finger ring with an enormous vivid blood red faceted oval ruby in claw mount, close dramatic tilted three-quarter angle, hole in band clearly visible, intense pinpoint highlight on ruby facets. Hero object.
2. An engraved gold amulet pendant on a short delicate looping chain with one luminous oval verdant turquoise stone, front view.
3. A complex pointed violet faceted skill gem set in fine slender sculpted gold mounts, brilliant amethyst core.
BOTTOM ROW from left to right:
4. A slender elegant silver steel dagger with antique gold crossguard and dark leather hilt, sweeping diagonally from lower left to upper right.
5. A dark steel blue and antique gold breastplate body armour with sculpted pauldrons, seen from front, without wearer, no helmet.
6. A luminous intense emerald green cut jewel, long octagonal crystal with brilliant reflective angled planes, unmounted, tilted.
Style: original, exquisitely hand-painted high-fidelity dark medieval fantasy game equipment item illustrations. Rich brushed metalwork, restrained intricate engravings, deep colored transparent crystal interiors, polished highlights, dramatic chiaroscuro rim lighting to read clearly on near-black UI. Bold readable silhouettes at 42 pixels and fine craftsmanship at 138 pixels. Keep colors rich and materials realistic, no cartoon outlines.
Backdrop: fully alpha transparent everywhere outside objects, including through the ring and chain. No glow clouds, flames, cast shadows, texture, scenery, pedestals, separators, tile backgrounds, frames, labels, numbers, letters, words, borders, gridlines, backing squares, logos or watermarks. Original designs only.
```

</details>

<details>
<summary>Final transparency edit</summary>

```text
Use case: background-extraction
Image 1 edit target: a six-piece fantasy equipment inventory sprite sheet on an unwanted whitish backdrop.
Remove every bit of the white background and all outer shadows. Return real cutouts on a truly transparent background. This includes the center of the ring and between links of the chain. Empty pixels must have ZERO alpha, transparent black #00000000, no white haze, no white matte and no white dust. These will be placed on a matte black interface, so use black under the transparency, keep their edges sharp and dark. Keep all six objects as high-contrast luminous full-color gold and jewel-tone objects exactly as they are, and keep their current 3-column, 2-row positions and identical 1536 x 1024 image size. Preserve the original spacing and transparent padding entirely. No text, no frames, no backgrounds, no shadows.
```

</details>
