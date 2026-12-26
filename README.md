# Sporos (`.sporos`)

**A knowledge-first, offline-proof file format and glass-box visual reader.**

Double-click a `.sporos` file and a topic physically spills across your screen—clickable sources, audio seeds, diagrams, and guided trails, or a procedural 16-bit Overworld map. Point an AI agent at the exact same file and it ingests `PRIME.md` and `corpus/` with zero parsing overhead and zero link rot.

> *Sporos* (Greek: **σπόρος**, *seed*) — born from the [Heinzel](docs/heinzel-concept.md) night-shift idea capture workflow and designed as an open, zero-lock-in container for human research, open-source salvage, and offline-first classrooms.

---

## Why `.sporos` Exists

- **`.zip` / `.tar`** are dumb bags of files—zero context, zero hierarchy of meaning.
- **Cloud notebooks & SaaS ed-tech** require logins, phone home, track learners, and rot when links die or servers shut down.
- **`.sporos`** is a standard ZIP archive with a strict semantic contract (borrowing RO-Crate's JSON-LD `@graph`, Kiwix's offline containment and pre-baked search, and BagIt's SHA-256 integrity manifests). If every Sporos tool disappeared in 30 years, renaming any `.sporos` file to `.zip` still yields plain Markdown, audio, and offline git clones.

---

## Ecosystem Architecture

| Component | Role | Status |
| --- | --- | --- |
| **`.sporos` Format (`spec/`)** | Open container spec, RO-Crate JSON-LD manifest, inter-Sporos foreign keys (`bundleId`, `linkedBundles`, `transmutation`), glass-box `stewardship.json` human attestation & bidirectional gap audit, `PRIME.md`, `attract.json`, sidecar `.sporos.notes`, and LAN sync protocol. | v0.3 Draft |
| **Sporos CLI (`cli/sporos.mjs`)** | Zero-dependency Node.js packager, validator, inspector, relational `graph` resolver, pedagogical `audit` + `attest-init` + `--classroom` stewardship gate, unpacker, and Ed25519 signer/verifier. | v0.3 Working |
| **Example Bundles (`examples/`)** | `genesis.sporos` (`commons`, self-documenting meta-bundle + 16-bit theme) + steward-verified `classroom` pair `geometry-foundations.sporos` ↔ `everyday-geometry.sporos` (7 live cross-bundle bridges, Grade A 100/100 syllabus audit). | v0.3 Built |
| **Sporos Reader (`reader/`)** | Free, passive, read-only multi-bundle browser viewer with **Spore Spill**, Pokémon/MTG **Collectible Cards**, **16-Bit Overworld** ocean bridges, **3D Cosmos** astronomical orrery (**WebGL2** + **Canvas2D 3D** toggle), optional **SQL Schema**, **atomized hover cards**, **viewport-triggered syllabus lazy loading**, **Steward Verified** badge + **Steward's Note** drawer callouts, **Attract Mode**, **X-Ray Mode** (including `Audit` tab), offline search, **Copy PRIME**, and **Whiteboard** sidecars. | v0.3 MVP |
| **Heinzel (`docs/heinzel-concept.md`)** | Zero-screen bedside ESP32-S3 capture & voice puck feeding two-phase Night Shift scouting into `.sporos` bundles. | Parked Concept (Next Repo) |

---

## Quickstart (Zero Dependencies)

Requires **Node.js 22+** (uses only Node built-in modules—zero `npm install` required).

```bash
# 1. Build and validate bundles (classroom bundles enforce human stewardship verification)
node cli/sporos.mjs pack examples/genesis dist/genesis.sporos --strict
node cli/sporos.mjs pack examples/geometry-foundations dist/geometry-foundations.sporos --strict
node cli/sporos.mjs pack examples/everyday-geometry dist/everyday-geometry.sporos --embed dist/geometry-foundations.sporos --strict

# 2. Run a 5-pillar Syllabus Completeness & Pedagogical Stewardship Audit
node cli/sporos.mjs audit dist/everyday-geometry.sporos
node cli/sporos.mjs attest-init path/to/my-unit --steward "Ms. Rivera" --grade "Grade 9 Geometry"

# 3. Resolve inter-Sporos foreign-key bridges across multiple bundles
node cli/sporos.mjs graph dist/everyday-geometry.sporos dist/geometry-foundations.sporos dist/genesis.sporos

# 4. Inspect a single bundle (metadata, rootHash, stewardship grade, graph nodes, and provenance)
node cli/sporos.mjs inspect dist/everyday-geometry.sporos

# 5. Run the test suite
node --test tests/cli.test.mjs

# 6. Launch the passive Sporos Reader locally
npx --yes serve reader   # or: python3 -m http.server 8080 --directory reader
```

Open the Reader in a browser: click **"Geometry ↔ Everyday Life"** to open the capsulized `everyday-geometry.sporos` syllabus in **Cards** view. Notice the **`Steward Verified · A`** badge in the top bar (click it to jump straight into X-Ray → `Audit`), open **`Seasonal Solar Panel Tilt`** to see the teacher's **"Steward's Note"** and audited AI comprehension check, and pan right over the Sealed Linked Deck (or switch to **Overworld** / **Cosmos**) to watch `links/geometry-foundations.sporos` automatically lazy-load and draw live paths between related concepts.

### Pedagogical Stewardship (Anti-Slop Classroom Gate)

AI is great at heavy-lifting research, formatting, and surfacing curriculum gaps—but classroom syllabi must never be blindly AI-generated. Sporos enforces a **tiered human-in-the-loop gate**:

- **`personal` / `commons` bundles** pack freely without `stewardship.json` and display honestly as `Unattested` alongside their `SHA-256 Verified` integrity badge.
- **`classroom` bundles** (`"sporos:audience": "classroom"` or `--classroom`) **block packing and fail strict validation** unless `stewardship.json` proves:
  1. Every spore's `contentSha256` matches the exact current file bytes (post-verification edits immediately go `stale`).
  2. Every spore has a substantive human `rationale` explaining *why* it belongs in the unit.
  3. Every AI-assisted (`probabilistic`) spore has a passed creator `comprehensionCheck` proving the teacher verified and understood the material.
  4. Zero unresolved `critical` syllabus gaps remain (topics may be marked `intentionally-deferred` with an explicit human `resolutionNote`).

### Signing an Immutable `.sporos` Bundle

```bash
# Generate an Ed25519 creator keypair
node cli/sporos.mjs keygen --out keys/creator

# Pack and seal with a cryptographic signature
node cli/sporos.mjs pack examples/genesis dist/genesis.sporos --sign keys/creator.private.pem

# Verify integrity and signature
node cli/sporos.mjs verify dist/genesis.sporos --pubkey keys/creator.public.pem
```

---

## Repository Structure

```text
Sporos/
├── spec/
│   ├── SPEC.md                        # Complete v0.3 format, linking & stewardship specification
│   ├── schemas/                       # JSON Schemas (Draft 2020-12) for manifest, stewardship, attract, leads, notes
│   └── protocol/lan-sync-v0.1.md      # Hash-matched mDNS + WebSocket classroom sync spec
├── cli/
│   └── sporos.mjs                     # Zero-dependency pack / validate / audit / attest-init / graph / inspect / sign CLI
├── examples/
│   ├── genesis/                       # Source tree for genesis.sporos (including 16-bit /theme/)
│   ├── geometry-foundations/          # Steward-verified classroom primary-key geometry bundle
│   └── everyday-geometry/             # Steward-verified classroom applied geometry bundle (Grade A, 100/100)
├── dist/                              # Pre-built .sporos bundles (genesis, geometry-foundations, everyday-geometry)
├── reader/                            # Zero-dependency passive Sporos Reader web app (Spill, Cards, Overworld, 3D Cosmos, Schema, Audit)
├── docs/
│   ├── format-kinks-and-decisions.md  # Format trade-offs & kinks uncovered during prototyping
│   └── heinzel-concept.md             # Parked design notes for the Heinzel night-shift device
└── tests/
    └── cli.test.mjs                   # End-to-end automated format, linking & stewardship gate tests
```

---

## Dual Licensing

Sporos is intentionally dual-licensed so the **file format stays maximally open for universal adoption**, while the **reference tools and Reader remain copyleft public commons**:

- **Specification, JSON Schemas, Protocols, and Example Bundles (`spec/`, `docs/`, `examples/`):** Licensed under the **MIT License** ([`LICENSE-MIT`](LICENSE-MIT)). Anyone—commercial or open source—may implement, read, write, or extend `.sporos` files freely.
- **Reference CLI, Reader, and Software Tools (`cli/`, `reader/`, `tests/`):** Licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)** ([`LICENSE-AGPL-3.0`](LICENSE-AGPL-3.0)). Improvements to the reference apps stay open for teachers, students, and tinkerers.
