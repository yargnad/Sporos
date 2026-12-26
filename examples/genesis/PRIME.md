# PRIME.md — Genesis: The Architecture & Origin of `.sporos`

## 1. Core Seed & Intent

**Sporos** (`.sporos`) is an open, offline-first, knowledge-first container format and glass-box visual reader. It began as the output artifact for **Heinzel**—a zero-screen bedside night-shift capture puck for 3 AM ideas—and evolved into a portable standard for both personal open-source salvage research and zero-cloud classroom learning. Double-clicking a `.sporos` file opens an interactive visual surface (**Spore Spill** or **16-Bit Overworld**) with zero logins, zero network requests, and zero AI runtime required; feeding the same file to any AI agent immediately primes it through this document and `corpus/`.

## 2. The Unsolved Seam

Existing formats fracture the knowledge lifecycle into incompatible silos:
- **`.zip` / `.tar`** are contextually empty bags of files.
- **Cloud notebooks & SaaS ed-tech** suffer from link rot, logins, student tracking, and broken school Wi-Fi.
- **Kiwix (`.zim`)** nails offline containment and instant search, but targets frozen static mirrors rather than remixable, AI-assisted living research.
- **RO-Crate** nails semantic JSON-LD graphs and provenance, but targets institutional repositories rather than tactile visual exploration or LLM priming.

**The Seam:** Bridging RO-Crate's semantic spine, Kiwix's offline discipline, and BagIt's SHA-256 integrity into a single standard ZIP archive that is simultaneously **human-delightful on click** and **AI-ready on ingest**.

## 3. Donor Parts & Corpus Inventory

| File | Role | License | Reusable Mechanic |
| --- | --- | --- | --- |
| `seed/00_seed.md` | Seed | MIT | The original 3 AM Heinzel spark and "don't shine a light" design constraint. |
| `corpus/brief.md` | Brief | MIT | High-level synthesis of overlaps, donor parts, and the unsolved seam. |
| `corpus/adr_01_zip_container.md` | ADR | MIT | Why standard ZIP + `STORE` media + derived `rootHash = sha256(checksums.sha256)` beats custom DBs. |
| `corpus/adr_02_ro_crate_and_kiwix.md` | ADR | MIT | Exact mechanics salvaged from RO-Crate 1.1, Kiwix `.zim`, and Library of Congress BagIt. |
| `corpus/adr_03_offline_lan_sync.md` | ADR | MIT | Hash-matched zero-code classroom mDNS sync, Grab-the-Wheel takeover, and `.sporos.notes` sidecars. |
| `corpus/adr_04_baked_overworld.md` | ADR | MIT | Why 16-bit SNES overworld tiles/parallax are baked at authoring time (<150 KB) rather than generated on Chromebooks. |
| `corpus/adr_05_glass_box_xray.md` | ADR | MIT | Glass-box X-Ray Mode ("View Source") and separating Deterministic vs Probabilistic AI layers. |
| `corpus/build_log_human_ai.md` | Log | MIT | Honest engineering build log of human + AI collaboration and v0.1 format kinks caught early. |
| `corpus/heinzel_origin.md` | Source | MIT | The Heinzel bedside ESP32-S3 puck and Two-Phase Salvage Pipeline (Night Recon → Daytime Hydration). |

## 4. Graph, Tensions & Provenance Notes

- **Dual Licensing Split:** Format specs, schemas, and example bundles (`spec/`, `examples/`) are **MIT** for universal adoption; reference apps (`cli/`, `reader/`) are **AGPL-3.0** so improvements stay in the public commons.
- **Active Format Tensions (v0.1 → v0.2):**
  1. Balancing full offline `clones/` (`git clone --depth 1`) against classroom file-size budgets (`--lite` export option).
  2. Byte-range `File.slice` streaming of `STORE` audio/video on low-RAM Chromebooks.
  3. Privacy-preserving attribution when teachers promote student Whiteboard Draft Spores into master bundles.
- **Provenance:** Authored collaboratively by `#creator-yargnad` (human architect) and AI assistants (`#run-brainstorm-01`, `#run-v01-build-02`), with every deterministic integrity/packaging step clearly separated from probabilistic synthesis.
