# Human + AI Build Log (v0.1 Format Kinks)

**Layer:** Human + Probabilistic Collaboration  
**Purpose:** Honest documentation of how human architectural direction and AI implementation worked together—and the real kinks surfaced while bootstrapping v0.1.

## What Human Judgment Drove
- **The Lore-Driven Constraint:** Rejecting glowing bedside screens (*"don't shine a light on a 3 AM thought"*) directly shaped Heinzel's zero-LED e-ink spec and the Two-Phase Salvage Pipeline.
- **Open-Source Salvage Ethos:** Flipping AI research from "competitor threat analysis" into a cooperative "parts bin & donor mechanics" scout.
- **Classroom Empathy:** Recognizing that hash-matched auto-lock, Grab-the-Wheel takeover, 16-bit Overworld themes, and arcade Attract Mode solve real friction for teachers and spark genuine curiosity in students.
- **Sequencing Discipline:** Choosing to build and stress-test `.sporos` *first* before diving into Heinzel ESP32-S3 hardware firmware.

## Real Format Kinks Caught During v0.1 Implementation
1. **Circular `rootHash` Trap:** Embedding `sporos:rootHash` inside `manifest.json` while hashing `manifest.json` inside `checksums.sha256` caused a self-hash loop. Fixed by deriving `rootHash = sha256(checksums.sha256)` so standard `sha256sum -c` passes natively.
2. **Search Index Bloat in Browsers:** Shipping SQLite WASM just to read `search.db` broke the lightweight glass-box web Reader goal. Fixed by making a compact pre-baked `search.json` inverted index the default while keeping `search.db` optional for multi-GB desktop bundles.
3. **Zero-Dep Browser ZIP Streaming:** Replaced third-party ZIP libraries with a ~150-line vanilla ES module using native `DecompressionStream('deflate-raw')` and strict `STORE` (0) validation for media files.

## What Comes Next
- Exercise `.sporos` with real research bundles (synth concepts, renewable energy classroom pack).
- Shake out `clones/` size budgets (`--lite` export) and `File.slice` byte-range streaming for large audio/video.
- Spin off `yargnad/Heinzel` to feed real 3 AM voice captures directly into `cli/sporos.mjs`.
