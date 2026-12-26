# Format Kinks, Resolved v0.1 Decisions & Open Questions

The goal of working on **Sporos** before **Heinzel** is to shake out real-world kinks in the `.sporos` file format while it's still cheap to change. This living document records every format kink we catch during prototyping and how v0.1 addresses it.

---

## Kinks Caught & Resolved in v0.1

### 1. The `sporos:rootHash` Circular Hashing Problem
- **The Kink:** The original draft placed `"sporos:rootHash"` inside `manifest.json` while also stating that `checksums.sha256` hashes every internal file. If `checksums.sha256` includes `manifest.json`, embedding `rootHash` inside `manifest.json` creates a circular dependency (or requires fragile JSON canonicalization across implementations).
- **v0.1 Resolution:** `checksums.sha256` hashes every file in the ZIP **except** `checksums.sha256` and `signature.ed25519`—which includes `manifest.json` verbatim. The bundle's canonical `rootHash` is defined deterministically as `sha256(checksums.sha256)`.
- **Payoff:** Zero canonicalization bugs, and unzipping any `.sporos` lets standard Unix `sha256sum -c checksums.sha256` pass cleanly with zero Sporos tooling. Fork lineage still lives in `manifest.json` as `"sporos:parentHash"` because it references an *external* predecessor hash.

### 2. Offline Full-Text Search in a Zero-Dependency Browser Reader (`search.json` vs `search.db`)
- **The Kink:** SQLite FTS5 (`search.db`) is fantastic for multi-gigabyte desktop bundles, but requiring SQLite WASM inside the 100% client-side static web Reader adds ~1 MB of binary runtime and breaks the "glass-box, read every line of source" ethos.
- **v0.1 Resolution:** Make `search.json` (a pre-baked compact inverted index + snippets) the **recommended default** generated automatically by `sporos pack`, while keeping `search.db` (stored `STORE` / method 0) as an optional secondary index for large desktop/Tauri archives.

### 3. Zero-Dependency ZIP Reading in Browsers
- **The Kink:** Most JS ZIP libraries pull in large bundlers or Node polyfills.
- **v0.1 Resolution:** Modern browsers natively ship `DecompressionStream('deflate-raw')` and `crypto.subtle.digest('SHA-256', ...)`. Combined with strict `STORE` (0) for media and `DEFLATE` (8) for text, the reference Reader parses and verifies `.sporos` bundles in ~150 lines of readable vanilla ES module code with **zero external dependencies**.

### 4. Reproducible ZIP Packaging & `STORE` vs `DEFLATE` Hygiene
- **The Kink:** Standard `zip` CLI defaults vary by platform and often deflate PNGs/WAVs unnecessarily, preventing random-access streaming without unpacking.
- **v0.1 Resolution:** `cli/sporos.mjs pack` enforces deterministic lexicographical entry ordering, automatically picks `STORE` (method 0) for media/binary extensions (`.png`, `.jpg`, `.webp`, `.wav`, `.mp3`, `.ogg`, `.pdf`, `.db`, `.sporos`) and `DEFLATE` (method 8) for text/JSON/Markdown/SVG, and `sporos validate` explicitly checks compression methods.

### 5. Cross-Bundle Foreign Keys: Version Drift vs. Cryptographic Pinning
- **The Kink:** Linking two `.sporos` files solely by `rootHash` breaks every downstream lesson the moment a math teacher fixes a typo in `geometry-foundations.sporos`. Linking solely by filename causes collisions.
- **v0.2 Resolution:** Every bundle declares a stable logical `sporos:bundleId` (e.g., `"sporos:geometry-foundations"`), while cross-bundle references in `sporos:linkedBundles` carry `bundleId` plus an optional `pinnedRootHash` and optional `embeddedPath` (`links/*.sporos`, stored `STORE` to avoid ZIP-in-ZIP re-compression).
- **Payoff:** When both files are loaded, Readers distinguish **Exact Hash Bridges** (`bundleId` + `pinnedRootHash` match) from **Version-Compatible Bridges** (`bundleId` match after minor edits), and gracefully show a summary **Portal Spore** if the peer bundle isn't open yet.

---

## Open Format Questions to Shake Out Next

1. **Large `clones/` Snapshots vs Shareability:** Shallow `git clone --depth 1` can still add tens of megabytes (or binary test fixtures) to a `.sporos` file. Should v0.2 define a `clones` size cap warning or a `--lite` export mode that strips `clones/` while preserving `corpus/*_core.md` and commit SHAs?
2. **Audio & Video Range Streaming:** `STORE` (method 0) enables direct byte-offset seeking inside the ZIP on native Tauri/desktop clients. In pure browser drag-and-drop (`File.slice`), should the Reader stream `STORE` media via `File.slice(dataOffset, dataOffset + size)` instead of loading the entire `.sporos` into an `ArrayBuffer`? (Huge win for 200 MB classroom bundles on Chromebooks!)
3. **Key Trust & Classroom Signing:** Self-signed `signature.ed25519` proves *tamper-evidence* (integrity + consistent author key), not real-world identity. Should v0.2 support optional school/org keyrings or SSH-style TOFU ("Trust On First Use" per teacher public key)?
4. **Student Privacy on Master Commit:** When teachers promote a student's Whiteboard Draft Spore into a shared master `.sporos`, should `sporos commit-note` strip personal identifiers by default and prompt for an optional anonymized handle/class-year credit (e.g., `"Period 3, 2026"`)?
5. **16-Bit Overworld Determinism:** Right now, cluster islands are laid out deterministically from cluster names and node weights. Should creators be able to optionally pin island `(x, y)` grid coordinates in `manifest.json` (`sporos:clusters.<slug>.gridPos`) for hand-tuned classroom maps?
