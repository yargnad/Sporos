# ADR-01: Standard ZIP Container & Derived `rootHash`

**Status:** Accepted (v0.1)  
**Layer:** Deterministic

## Decision

1. Every `.sporos` file is a standard **PKWARE ZIP** container (`application/vnd.sporos+zip`).
2. Media (`*.wav`, `*.png`, `*.jpg`, `*.pdf`) and binary databases (`search.db`) MUST use **STORE (method 0)** so readers can stream audio and textures directly without unpacking the archive. Text, JSON, Markdown, HTML, and SVG use **DEFLATE (method 8)**.
3. `checksums.sha256` hashes every entry in lexicographical path order **except** `checksums.sha256` and `signature.ed25519` (including `manifest.json` verbatim).
4. The bundle's canonical **`rootHash`** is defined deterministically as:
   ```text
   rootHash = "sha256:" + sha256_hex(bytes(checksums.sha256))
   ```

## Why We Rejected Embedding `rootHash` Inside `manifest.json`

Early v0.1 drafts placed `"sporos:rootHash"` directly inside `manifest.json`. During implementation we immediately hit a circular dependency: if `checksums.sha256` hashes `manifest.json` (which it MUST to prevent graph tampering), `manifest.json` cannot contain a hash derived from `checksums.sha256` without bespoke JSON canonicalization rules that invite subtle cross-language bugs.

By defining `rootHash = sha256(checksums.sha256)`:
- Zero circular hashing or JSON canonicalization quirks.
- Unzipping any `.sporos` lets standard Unix `sha256sum -c checksums.sha256` verify every byte with **zero Sporos software installed**.
- Forks still record provenance cleanly inside `manifest.json` via `"sporos:parentHash"`.
