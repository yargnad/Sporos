# ADR-02: Salvaging RO-Crate, Kiwix & BagIt

**Status:** Accepted (v0.1)  
**Layer:** Deterministic

## Philosophy: Stand on Proven Shoulders

Rather than inventing proprietary formats from scratch, `.sporos` deliberately salvages battle-tested mechanics from three open archival ecosystems:

### 1. RO-Crate 1.1 (The Semantic Spine)
- **Flat JSON-LD `@graph`:** Every file, author, license, and cross-spore relationship (`donorPartFor`, `buildsOn`, `clarifies`, `contrastsWith`) lives in a single flat array—trivial for a force-directed UI to tether and trivial for an LLM to parse.
- **Schema.org Types & `CreateAction` Provenance:** Standard types (`Dataset`, `SoftwareSourceCode`, `ScholarlyArticle`, `Person`, `CreateAction`) avoid proprietary taxonomies and record transparent AI/tool execution lineage.
- **Fallback `index.html`:** Generated automatically by `sporos pack` so locked-down school machines without Sporos Reader can still unzip and browse the material in any plain browser.

### 2. Kiwix / OpenZIM (Offline Speed & Hygiene)
- **Zero External URLs:** No remote scripts, fonts, CDNs, or hotlinked images. A `.sporos` never phones home, never trips a school firewall, and never suffers link rot.
- **Pre-Baked Search Index (`search.json`):** Instant offline full-text search across every transcript, paper, and ADR with zero runtime indexing delay and zero SQLite WASM bloat in web browsers.

### 3. BagIt (RFC 8493) + Ed25519
- Plain-text `checksums.sha256` paired with an optional `signature.ed25519` seal enables teachers and creators to ship tamper-evident immutable lessons while allowing students to attach local sidecar notes (`.sporos.notes`).
