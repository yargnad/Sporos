# The `.sporos` Format & Ecosystem Specification (v0.1)

**Status:** Draft v0.1 (Reference Implementation Verified)  
**License:** MIT (Specification & Schemas)  
**Core Components:** `.sporos` Container · **Sporos Reader** (Passive Viewer) · **Agentic Writers** (e.g., The Loom) · **Heinzel** (Edge Capture Puck)

---

## 1. Design Principles

1. **Knowledge-First Container:** A `.sporos` file is not a generic archive; it is a self-contained, human-explorable, AI-ingestible unit of research, prior art, or instruction.
2. **Link-Rot Proof & Offline-First:** Zero external URLs are fetched at view time. Every cited paper, doc, image, font, and donor repo is archived internally (following Kiwix's strict offline containment).
3. **Dual-Native (Human + AI):** Double-clicking opens an interactive visual tabletop or 16-bit Overworld for humans; pointing any LLM at `PRIME.md` and `corpus/` immediately primes an agent with zero parsing overhead.
4. **Glass-Box Inspectability:** Built strictly on open standards (ZIP, JSON-LD, Markdown, SVG, SHA-256, Ed25519) and exposes its own semantic graph, physics weights, and AI provenance via **X-Ray Mode** ("View Source").
5. **Optionally Immutable:** Creators can seal and cryptographically sign a `.sporos` while allowing learners and collaborators to attach local sidecar notes (`.sporos.notes`) or fork mutable derivatives with traceable lineage.

---

## 2. Container Layout (`.sporos`)

A `.sporos` file is a standard **ZIP** archive (`.zip`, PKWARE APPNOTE 6.3.x) with the `.sporos` extension and MIME type `application/vnd.sporos+zip`.

### Compression Rules (Read-Without-Unpacking)

To enable instant random-access streaming without extracting archives to disk:

- **Stored Uncompressed (`STORE`, method `0`):** Media files (`*.wav`, `*.mp3`, `*.ogg`, `*.png`, `*.jpg`, `*.jpeg`, `*.webp`, `*.pdf`), binary database indexes (`search.db`), and nested child bundles (`links/*.sporos`, avoiding double-compression of ZIP-in-ZIP).
- **Compressed (`DEFLATE`, method `8`):** Text, JSON, JSON-LD, Markdown, HTML, CSS, SVG, and source code files.
- **Path Hygiene:** All archive paths MUST be relative POSIX paths (`/` separator), MUST NOT start with `/` or contain `..` path traversal segments, and MUST be sorted lexicographically when computing integrity manifests.

### Directory Contract

```text
example-topic.sporos (ZIP container)
├── manifest.json            # REQUIRED: RO-Crate JSON-LD graph, weights, lineage, provenance
├── PRIME.md                 # REQUIRED: Condensed system prompt priming any LLM/agent
├── checksums.sha256         # REQUIRED: BagIt-style SHA-256 manifest of all payload entries
├── index.html               # RECOMMENDED: Minimal zero-dependency fallback viewer
├── search.json              # RECOMMENDED: Pre-baked compact offline full-text index
├── search.db                # OPTIONAL: Pre-built read-only SQLite FTS5 index (large bundles)
├── stewardship.json         # REQUIRED FOR CLASSROOM: Human attestations, comprehension checks & gap audit
├── signature.ed25519        # OPTIONAL: Detached Ed25519 signature + public key metadata
├── attract.json             # OPTIONAL: Live engine choreography for idle Attract Mode
├── leads.json               # OPTIONAL: Phase 1 recon pointers (unhydrated metadata)
├── seed/
│   ├── 00_seed.md           # RECOMMENDED: Verbatim transcript + distilled thesis
│   └── 00_seed.wav          # OPTIONAL: Raw voice capture (e.g., from Heinzel)
├── corpus/                  # Hydrated, flat, LLM-ready Markdown & local media assets
│   ├── brief.md             # Synthesis: overlaps, donor parts, and the "unsolved seam"
│   ├── *.md                 # Extracted papers, ADRs, packed donor repo cores
│   └── assets/              # Internal diagrams, figures, and SVG sketches
├── links/                   # OPTIONAL: Embedded child .sporos bundles (STORE, method 0)
│   └── geometry-foundations.sporos
├── clones/                  # OPTIONAL: Offline buildable snapshots (git clone --depth 1)
│   └── <donor-repo>/
└── theme/                   # OPTIONAL: Baked 16-bit Overworld art pack (~50–150 KB)
    ├── palette.json         # Locked 16- or 32-color UI & sprite palette
    ├── parallax_bg.png      # 320x180 layered sidescroller backdrop (STORE)
    ├── tileset.png          # 16x16 Wang/bitmask terrain tiles (STORE)
    ├── sprites.png          # 32x32 landmark sprite sheet (STORE)
    └── sprites.json         # Sprite name -> atlas coordinate map
```

### Sidecar Notes Layer (`.sporos.notes`)

To keep sealed `.sporos` bundles strictly immutable while allowing rich interaction, user highlights, Whiteboard SVG sketches, custom spore positions, and Draft Spores are saved in a sibling JSON file (`example-topic.sporos.notes`) validated against `spec/schemas/notes.schema.json`.

---

## 3. Integrity, `rootHash`, and Immutability

### Solving the Self-Hash Problem

To keep integrity verification deterministic across languages and compatible with standard Unix tools (`sha256sum -c checksums.sha256`):

1. `checksums.sha256` lists `<hex-sha256>  <relative-path>\n` (two spaces, POSIX LF, sorted lexicographically by path) for **every entry in the ZIP except `checksums.sha256` and `signature.ed25519`** (it DOES include `manifest.json` byte-for-byte).
2. The bundle's canonical **`rootHash`** is defined deterministically as:
   ```text
   rootHash = "sha256:" + sha256_hex(bytes(checksums.sha256))
   ```
3. Because `rootHash` is derived from `checksums.sha256` rather than embedded inside `manifest.json`, there is no circular self-hash, no fragile JSON canonicalization requirement, and unzipping a `.sporos` lets any OS verify integrity with `sha256sum -c checksums.sha256`.
4. Forks record their predecessor's `rootHash` inside `manifest.json` via `"sporos:parentHash"`.

### Cryptographic Seal (`signature.ed25519`)

When a creator seals an immutable bundle (`"sporos:immutable": true`), `signature.ed25519` stores a JSON envelope signing the exact bytes of `checksums.sha256`:

```json
{
  "algorithm": "ed25519",
  "signedFile": "checksums.sha256",
  "rootHash": "sha256:...",
  "publicKeyPem": "-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----\n",
  "signatureBase64": "...",
  "signedAt": "2026-12-26T20:00:00Z",
  "signer": "#creator-1"
}
```

Passive Readers verify both `checksums.sha256` (every entry's digest) and `signature.ed25519` on open and display a clear verification status (`Verified & Sealed`, `Checksum Valid`, or `Tampered / Invalid`).

---

## 4. Semantic Manifest (`manifest.json`)

`manifest.json` adopts **RO-Crate 1.1's flat JSON-LD `@graph`** and Schema.org types, extended with the `sporos:` namespace (`https://sporos.org/ns/v0.1#`).

See [`spec/schemas/manifest.schema.json`](schemas/manifest.schema.json) for full formal validation rules.

### Top-Level Fields

| Field | Required | Description |
| --- | --- | --- |
| `@context` | Yes | Array containing `"https://w3id.org/ro/crate/1.1/context"` and `{ "sporos": "https://sporos.org/ns/v0.1#" }`. |
| `sporos:specVersion` | Yes | Spec version string (`"0.1"` / `"0.2"` / `"0.3"`). |
| `sporos:bundleId` | Recommended | Stable logical identifier for inter-Sporos foreign-key linking (e.g., `"sporos:geometry-foundations"`), surviving minor edits when `rootHash` changes. |
| `sporos:audience` | Recommended | `"personal"` (default), `"classroom"` (strictly requires verified `stewardship.json`), or `"commons"`. |
| `sporos:state` | Yes | Lifecycle state: `"captured"`, `"scouted"`, `"hydrated"`, or `"dormant"`. |
| `sporos:immutable` | Yes | Boolean indicating whether the bundle is intended to be read-only/sealed. |
| `sporos:defaultView` | No | Default Reader surface: `"spill"` (default), `"overworld"`, or `"relations"`. |
| `sporos:parentHash` | No | `rootHash` of the parent `.sporos` bundle if this is a fork/derivative. |
| `sporos:linkedBundles` | No | Catalog of external or embedded `.sporos` bundles referenced by spores in this bundle (`bundleId`, `name`, optional `pinnedRootHash`, optional `embeddedPath`, `summary`). |
| `@graph` | Yes | Flat array of JSON-LD entities (root `Dataset` `"./"`, spore entities, `Person` creators, and `CreateAction` provenance runs). |

### Spore Node Extensions & Inter-Sporos Foreign Keys

Any content node in `@graph` (e.g., `DigitalDocument`, `SoftwareSourceCode`, `ScholarlyArticle`, `AudioObject`, `CreativeWork`) may define:

- `sporos:role`: `"seed"` | `"brief"` | `"adr"` | `"source"` | `"donor"` | `"note"` | `"log"`
- `sporos:weight`: Number in `[0.0, 1.0]` — higher weights pull the spore closer to the central seed in Spore Spill and give it larger prominence in Overworld.
- `sporos:cluster`: Cluster/biome slug (e.g., `"architecture"`, `"classroom"`, `"control-systems"`).
- `sporos:trailOrder`: Optional positive integer defining sequence along the creator's Guided Trail.
- `sporos:sprite`: Optional sprite key from `theme/sprites.json`.
- `sporos:summary`: Concise 1–2 sentence preview shown on hover or card focus.
- `sporos:relations`: Array of internal OR cross-bundle edges:
  - Internal edge: `{ "type": "<relation>", "target": "<@id>", "strength": 0.0..1.0, "label": "..." }`
  - Cross-bundle foreign-key edge: adds `"targetBundle": "<bundleId>"` (declared in `sporos:linkedBundles`) and optional `"transmutation": "<plain-English explanation of how the abstract concept translates into an everyday situation>"`.
  - Supported `type` values: `donorPartFor`, `inspiredBy`, `clarifies`, `contrastsWith`, `dependsOn`, `exampleOf`, `buildsOn`, `synthesizes`, `appliesInRealWorld`, `transmutes`.

### Inter-Sporos Resolution Rules

When multiple `.sporos` files are loaded simultaneously in a Reader or CLI workspace:
1. **Exact Hash Bridge:** Loaded bundle matches both `bundleId` and `pinnedRootHash` (exact immutable cryptographic pin).
2. **Version-Compatible Bridge:** Loaded bundle matches `bundleId` with a different `rootHash` (e.g., a teacher fixed a typo in `geometry-foundations.sporos` without breaking downstream lessons).
3. **Embedded Child Bundle:** If `embeddedPath` (e.g., `links/geometry-foundations.sporos`) exists inside the parent ZIP, the Reader can mount the child bundle directly from memory with zero external files.
4. **Unloaded Portal:** If the referenced bundle is not yet open, the Reader displays a lightweight **Portal Spore** using `sporos:linkedBundles[].summary` — never a broken 404 — inviting the learner to drop or load the companion `.sporos` file to expand the live relational bridge.

### Lifecycle States (`sporos:state`)

| State | Meaning | Hardware / Reader Signal |
| --- | --- | --- |
| `captured` | Raw voice/text capture logged; not yet researched. | Queued on writer daemon. |
| `scouted` | Phase 1 recon complete; `leads.json` populated with pointers only. | Heinzel e-ink displays ambient "intel ready" pattern. |
| `hydrated` | User-approved sources archived in `corpus/` & `clones/`. | Ready for full tabletop / Overworld exploration & sharing. |
| `dormant` | Archived/paused; remains searchable by future agents. | Low-priority ambient state. |

### Transparent AI Provenance (`CreateAction`)

Following RO-Crate's Workflow/Process Run pattern, every AI-assisted transformation SHOULD record a `CreateAction` node in `@graph`:

- `instrument`: Model or tool identifier (e.g., `"local:qwen-35b"`, `"human+ai:antigravity"`).
- `object`: Input entity `@id`(s).
- `result`: Output entity `@id`(s).
- `sporos:promptTemplate`: Named prompt/protocol identifier (e.g., `"salvage_scout_v1"`).
- `sporos:humanApprovedBy`: `@id` of the human reviewer who triaged or committed the output.
- `sporos:layer`: `"probabilistic"` (AI-generated/assisted) vs `"deterministic"` (scripted/verified).

---

## 5. Agent Priming (`PRIME.md`) & Two-Phase Salvage Protocol

### `PRIME.md` Contract

Every `.sporos` MUST include a concise `PRIME.md` at the archive root structured into four predictable sections:

1. **Core Seed & Intent** — 1-paragraph distillation of the idea or learning objective.
2. **The Unsolved Seam** — Where existing work stops, bloats, or walls off—and what this bundle bridges.
3. **Donor Parts & Corpus Inventory** — Mapping of internal files in `corpus/` and `clones/` to licenses and reusable mechanics.
4. **Graph, Tensions & Provenance Notes** — Open questions, competing approaches, and human/AI attribution.

### Two-Phase Research Pipeline

1. **Phase 1 — Overnight Recon (`leads.json`, Read-Only, Pointers Only):**
   - Extracts core mechanics and salvage keywords from `seed/`.
   - Queries open registries (GitHub, arXiv, docs) and stores **only** innocuous metadata (`url`, `spdxLicense`, `lastActive`, `overlapRationale`, `borrowablePart`) in `leads.json`. No binaries, PDFs, or clones.
2. **Phase 2 — Daytime Triage & Selective Hydration:**
   - Human approves specific leads (via Heinzel voice Q&A or UI).
   - Agentic writer fetches approved docs/papers into clean Markdown in `corpus/`, shallow-clones repos (`git clone --depth 1`) into `clones/`, packs core source files for LLM ingestion, rebuilds `search.json`, `PRIME.md`, and `checksums.sha256`, and optionally bakes `/theme/`.

---

## 6. Visual Surfaces, Overworld Theming, 3D Cosmos & Attract Mode

### Five View Modes

- **Spore Spill (PixelSense Mode):** High-contrast tactile dark surface. Opening one or more `.sporos` files drops each bundle's central seed as a constellation via 2D force-directed physics (`sporos:weight` controls radial gravity; `sporos:relations` creates spring tethers; cross-bundle foreign keys draw arched mycelial bridges between constellations or lazy-loading horizon portals).
- **Collectible Cards (`cards` — Pokémon / MTG Style):** Renders every spore as a tactile character/item knowledge card with Power/Weight orb, topic artwork, category type line, facts, `⚡ TRANSMUTES` abilities, energy arcs between decks, and Sealed Booster Pack portals.
- **16-Bit Overworld (`overworld`):** Deterministic 4-bit bitmask auto-tiler renders `sporos:cluster` biomes as islands using baked `theme/` PNGs (or a crisp procedural 16-bit fallback) with animated stepping-stone ocean bridges across linked archipelagos and Fog-of-War Warp Islands.
- **3D Cosmos (`cosmos` — Astronomical Orrery):** Rotatable 3D space map mapping each `.sporos` bundle to a solar system (`seed` = radiant Star, high-weight spores = Planets with Saturn-style rings for `PK` core concepts, supporting spores = Moons, **`sporos:factoids[]`** = icy-cyan **Outer-Orbit Grazing Factoids** on eccentric Keplerian comet trajectories swinging in from neighboring disciplines to graze related topics at perihelion without belonging wholly to the host solar system, `leads.json` = outer-belt Asteroids, unloaded linked syllabi = Nebula Wormholes, and cross-bundle bridges = glowing 3D warp lanes). Supports both **WebGL2** hardware shaders and a zero-WebGL **Canvas2D Projected 3D** renderer toggleable live.
- **Schema (`relations` — Optional SQL Data Dictionary):** Power-user view inspired by SQL Server Management Studio Database Diagrams, displaying draggable bundle schema cards with `PK`/`FK` rows and cross-bundle foreign-key connectors.

### X-Ray Mode ("View Source")

A single toggle exposes:

- Raw JSON-LD `@graph` node inspection and live physics force vectors (`gravity`, `spring`, `repulsion`).
- Clear visual badges separating **Deterministic** subsystems (ZIP parser, SHA-256 verifier, search index, bitmask auto-tiler) from **Probabilistic / AI** layers (`CreateAction` provenance).
- Real-time classroom LAN sync packet log when connected to a broadcast session.

### Arcade Attract Mode (`attract.json`)

An optional deterministic timeline script driving the live Reader engine when idle (muted by default). See [`spec/schemas/attract.schema.json`](schemas/attract.schema.json). Any user pointer, touch, or keyboard input immediately halts choreography and hands over control **in place** without resetting the camera.

---

## 7. Local LAN Classroom Sync

Classroom projection, hash-matched zero-code auto-join, Grab-the-Wheel takeover, Whiteboard Draft Spores, and Teacher Spotlight Broadcast are specified in [`spec/protocol/lan-sync-v0.1.md`](protocol/lan-sync-v0.1.md).

---

## 8. Pedagogical Stewardship & Bidirectional Syllabus Audit (v0.3)

**Core Rule:** *Assistant, not automation.* AI may do heavy lifting on research, formatting, and gap detection, but **AI MUST NOT silently author and seal a classroom syllabus without verified human understanding and accountability.**

### Tiered Enforcement (`sporos:audience`)
- **`personal` / `commons`:** Personal research seeds (e.g., 3 AM Heinzel captures) pack freely without `stewardship.json` and display honestly in Readers as `SHA-256 Verified` (or `Unattested Draft` if unreviewed AI spores are present).
- **`classroom` (or CLI `--classroom`):** Strictly enforces a valid, fresh **`stewardship.json`** (see [`spec/schemas/stewardship.schema.json`](schemas/stewardship.schema.json)) before packing or validating cleanly:
  1. Every spore in `@graph` MUST have an attestation entry (`human-authored` or `human-verified`) with a non-trivial human `rationale` (≥ 20 characters explaining *why* the concept belongs in the unit).
  2. Every `probabilistic` (AI-assisted) spore MUST include a passed **`comprehensionCheck`** (`prompt` + creator's own `humanResponse` + `status: "passed"`), verifying that the teacher understands the claims and can defend them in class.
  3. **Post-Verification Drift Protection (`contentSha256`):** Each attestation stores the exact SHA-256 hex digest of the spore file at verification time. If an AI or editor alters the spore text afterward without re-attesting, `sporos audit`, `sporos validate`, and **Sporos Viewport** immediately flag the attestation as **`stale`**.
  4. **Bidirectional Gap Resolution:** Every `critical` gap surfaced by the syllabus critic or deterministic linter MUST be marked `"addressed"` or `"intentionally-deferred"` with a human `resolutionNote`.

### Five-Pillar Completeness Grader (`sporos audit`)

| Pillar | Max Points | What Is Audited |
| --- | --- | --- |
| **Human Stewardship** | 30 | Fresh `contentSha256` attestations, non-trivial rationales, and passed comprehension checks on AI-assisted spores. |
| **Relational Density** | 20 | Connected knowledge graph (flags isolated orphan spores with zero internal or cross-bundle links). |
| **Real-World Grounding** | 20 | Cross-bundle links (`targetBundle`), `transmutation` explanations, or concrete applied examples. |
| **Pedagogical Progression** | 15 | Clear `seed/` thesis, structured `PRIME.md`, numbered Guided Trail (`sporos:trailOrder`), and learning objectives. |
| **Gap Resolution & Offline Hygiene** | 15 | Zero unresolved `critical` gaps, archived local context, and strict zero-external-URL containment. |

**Sporos Viewport** surfaces the resulting grade, per-spore teacher rationales, and gap decisions transparently in **X-Ray → `Audit`** and inside each spore's Reading Drawer.

---

## 9. Post-Quantum & Passkey Hybrid Sealing (`seal.json`) & Broken-Seal Quarantine (v0.4)

### Tamper-Evident "Throw Away If Seal Broken" Contract

Because classroom `.sporos` bundles are immutable, **Sporos Viewport** verifies every file digest in `checksums.sha256`, every unlisted archive entry, and every cryptographic signature in `seal.json` (and legacy `signature.ed25519`) **before trusting the bundle**:

- If **any** byte inside the bundle was modified, **any** unlisted file was injected, or **any** signature fails verification, Viewport MUST immediately display a blocking **Broken-Seal Quarantine** alarm (*"SEAL BROKEN — THROW AWAY THIS FILE"*) detailing the exact tampered files or invalid signatures, defaulting to **Discard & Close**.
- **Trusted Key Pinning (`trusted-keys.json`):** Embedding a public key inside an archive proves *internal consistency* (self-signed), not *institutional authority*. To prevent an attacker from modifying a bundle and re-signing it with their own rogue keypair, school/district Viewports pin authorized School Hub & Instructor public key fingerprints (`keyId`) in a read-only `trusted-keys.json` registry.

### Crypto-Agile Hybrid Composite Seal (`seal.json`)

See [`spec/schemas/seal.schema.json`](schemas/seal.schema.json). `seal.json` sits outside `checksums.sha256` (alongside legacy `signature.ed25519`) and covers the exact raw bytes of `checksums.sha256` (whose digest is `rootHash`). A bundle MAY carry multiple co-signatures:

1. **Post-Quantum Stateless Hash-Based Signature (`slh-dsa-sha2-128f`, NIST FIPS 205):**
   - Purely SHA-256 hash-based (no elliptic curves, no RSA, no lattice assumptions), stateless (no leaf-index reuse hazard), 32-byte public key, ~17 KB signature.
   - Verifiable offline in both the Node CLI and zero-dependency browser **Sporos Viewport**. Resistant to Shor's algorithm and quantum forgery.
2. **Passwordless Hardware Passkey (`webauthn-es256`, FIDO2 / WebAuthn):**
   - Teachers seal bundles with a single biometric or security-key tap (Touch ID, Face ID, Windows Hello, YubiKey) — **zero passwords to remember**.
   - The WebAuthn `challenge` is set directly to the bundle's `rootHash` bytes; offline verifiers reconstruct `signedBytes = authenticatorData || SHA-256(clientDataJSON)` and verify `ES256` via WebCrypto, checking that `clientDataJSON.challenge` matches `rootHash`.
   - **Combined Workflow:** In a school deployment, the teacher's hardware Passkey either unwraps their encrypted `SLH-DSA` key via WebAuthn PRF or authenticates to the school's on-prem **Local AI Hub**, which counter-signs the bundle with the institution's pinned `SLH-DSA-SHA2-128f` post-quantum key.
3. **Classical CLI Key (`ed25519`) & Reserved Lattice Slot (`ml-dsa-65`, FIPS 204):**
   - Full backwards compatibility with v0.1–v0.3 `signature.ed25519`, plus forward-compatible schema support for `ml-dsa-65`.

### Per-User Profile Spore Notes (`.sporos.notes`)

Because sealed `.sporos` bundles are immutable, student and instructor annotations live outside the archive in each user's local profile (keyed by `(profileId, bundleId, targetRootHash)` and exportable as `.sporos.notes`). At **Sporos Viewport** load time, personal `sporeNotes[]` are linked by `sporeId` and displayed directly inside each spore's drawer and badge overlay—keeping the sealed master file untouched.


