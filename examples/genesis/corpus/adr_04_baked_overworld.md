# ADR-04: Baked 16-Bit Overworld Art Packs

**Status:** Accepted (v0.1)  
**Layer:** Deterministic

## Why Not Run an Image Model Inside Sporos Reader?

A *Super Mario World* style overworld map is a natural visual metaphor for a knowledge graph: topic clusters become islands/biomes, spores become clickable landmarks, and `sporos:trailOrder` becomes the classic branching dotted path.

However, bundling a local image diffusion model inside the passive Reader would destroy the "Acrobat Reader" promise—requiring gigabytes of weights and crushing a $150 school Chromebook.

## The Split: Bake Once, Auto-Tile Deterministically

1. **Bake at Authoring Time (`theme/`):** True 16-bit pixel art is genuinely tiny—an entire bespoke theme (`palette.json`, a `320x180` parallax backdrop, `16x16` terrain tileset, and `32x32` landmark sprite sheet) fits in **under 150 KB** of uncompressed `STORE` PNGs inside the `.sporos` file.
2. **Deterministic Bitmask Auto-Tiling at 60 FPS:** Sporos Reader reads `sporos:cluster` and `sporos:weight` from `manifest.json`, paints crisp coastlines around each biome using classic 4-bit Wang bitmasking (`image-rendering: pixelated`), places landmark sprites, and connects Guided Trail stops with dotted paths—with **zero AI running on the student's device**.
3. **Always Optional:** Creators set `sporos:defaultView` (`"spill"` or `"overworld"`), and any reader or teacher can flip between high-contrast **Spore Spill** and **16-Bit Overworld** with a single click.
