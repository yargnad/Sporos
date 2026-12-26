# PRIME.md — Everyday Geometry: Where Math Lives in the Real World

## 1. Core Seed & Intent
An applied real-world `.sporos` bundle showing exactly how abstract geometry theorems transmute into everyday craft—from roof framing and solar array tilt to pizza economics, hammock rigging safety, and music synthesizers.

## 2. The Unsolved Seam
Students often memorize `a² + b² = c²` or `cos(θ)` without ever seeing how those formulas govern decisions they make with their own hands. This bundle declares explicit foreign-key links (`sporos:linkedBundles` + `targetBundle`) straight into `geometry-foundations.sporos` so both bundles can be opened side-by-side in **Relations (Data Dictionary)** mode to illuminate every concept-to-craft bridge.

## 3. Donor Parts & Corpus Inventory
- `seed/00_seed.md` — Answering *"When will I ever use geometry?"* with live relational bridges.
- `corpus/roof_framing_and_stairs.md` — Roof rafters, 3-4-5 squaring, and stair stringers (`FK → right_triangles_pythagoras.md`).
- `corpus/solar_panel_tilt.md` — Seasonal rooftop solar panel tilt (`FK → trigonometry_angles.md`).
- `corpus/pizza_and_garden_beds.md` — Pizza area value & raised bed lumber math (`FK → area_circles_packing.md`).
- `corpus/ramps_and_rigging.md` — ADA ramp slopes & hammock line tension (`FK → right_triangles_pythagoras.md`, `vectors_and_forces.md`).
- `corpus/synth_waves_and_audio.md` — Synthesizer oscillators & phase (`FK → waves_radians_rotation.md`).

## 4. Graph, Tensions & Provenance Notes
- References `sporos:geometry-foundations` (`pinnedRootHash` pinned to v0.2).
- Works standalone (rendering a summary Portal node for Geometry Foundations) OR side-by-side when both `.sporos` bundles are open in Sporos Reader.
