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
| **`.sporos` Format (`spec/`)** | Open container spec, RO-Crate JSON-LD manifest, inter-Sporos foreign keys (`bundleId`, `linkedBundles`, `transmutation`), `PRIME.md`, `attract.json`, sidecar `.sporos.notes`, and LAN sync protocol. | v0.2 Draft |
| **Sporos CLI (`cli/sporos.mjs`)** | Zero-dependency Node.js packager, validator, inspector, relational `graph` resolver, unpacker, and Ed25519 signer/verifier. | v0.2 Working |
| **Example Bundles (`examples/`)** | `genesis.sporos` (self-documenting meta-bundle + 16-bit theme) + linked classroom pair `geometry-foundations.sporos` ↔ `everyday-geometry.sporos` (7 live cross-bundle bridges). | v0.2 Built |
| **Sporos Reader (`reader/`)** | Free, passive, read-only multi-bundle browser viewer with **Spore Spill**, Pokémon/MTG **Collectible Cards**, **16-Bit Overworld** ocean bridges, **3D Cosmos** astronomical orrery (**WebGL2** + **Canvas2D 3D** toggle), optional **SQL Schema**, **atomized hover cards**, **viewport-triggered syllabus lazy loading**, **Attract Mode**, **X-Ray Mode**, offline search, **Copy PRIME**, and **Whiteboard** sidecars. | v0.3 MVP |
| **Heinzel (`docs/heinzel-concept.md`)** | Zero-screen bedside ESP32-S3 capture & voice puck feeding two-phase Night Shift scouting into `.sporos` bundles. | Parked Concept (Next Repo) |

---

## Quickstart (Zero Dependencies)

Requires **Node.js 22+** (uses only Node built-in modules—zero `npm install` required).

```bash
# 1. Build and validate bundles (including syllabus-capsulized --embed child .sporos)
node cli/sporos.mjs pack examples/genesis dist/genesis.sporos --strict
node cli/sporos.mjs pack examples/geometry-foundations dist/geometry-foundations.sporos --strict
node cli/sporos.mjs pack examples/everyday-geometry dist/everyday-geometry.sporos --embed dist/geometry-foundations.sporos --strict

# 2. Resolve inter-Sporos foreign-key bridges across multiple bundles
node cli/sporos.mjs graph dist/everyday-geometry.sporos dist/geometry-foundations.sporos dist/genesis.sporos

# 3. Inspect a single bundle (metadata, rootHash, graph nodes, and provenance)
node cli/sporos.mjs inspect dist/everyday-geometry.sporos

# 4. Run the test suite
node --test tests/cli.test.mjs

# 5. Launch the passive Sporos Reader locally
npx --yes serve reader   # or: python3 -m http.server 8080 --directory reader
```

Open the Reader in a browser: click **"Geometry ↔ Everyday Life"** to open the capsulized `everyday-geometry.sporos` syllabus in **Cards** view, hover any card for its atomized preview, click to open the full right flyout, and pan right over the Sealed Linked Deck (or flip to **Overworld**) to watch `links/geometry-foundations.sporos` automatically lazy-load and draw live paths between related concepts.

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
│   ├── SPEC.md                        # Complete v0.1 format & ecosystem specification
│   ├── schemas/                       # JSON Schemas (Draft 2020-12) for manifest, attract, leads, notes
│   └── protocol/lan-sync-v0.1.md      # Hash-matched mDNS + WebSocket classroom sync spec
├── cli/
│   └── sporos.mjs                     # Zero-dependency pack / validate / inspect / sign / verify CLI
├── examples/
│   └── genesis/                       # Source tree for genesis.sporos (including 16-bit /theme/)
├── dist/
│   └── genesis.sporos                 # Pre-built self-documenting bundle
├── reader/                            # Zero-dependency passive Sporos Reader web app
├── docs/
│   ├── format-kinks-and-decisions.md  # Format trade-offs & kinks uncovered during v0.1 prototyping
│   └── heinzel-concept.md             # Parked design notes for the Heinzel night-shift device
└── tests/
    └── cli.test.mjs                   # End-to-end automated format & CLI tests
```

---

## Dual Licensing

Sporos is intentionally dual-licensed so the **file format stays maximally open for universal adoption**, while the **reference tools and Reader remain copyleft public commons**:

- **Specification, JSON Schemas, Protocols, and Example Bundles (`spec/`, `docs/`, `examples/`):** Licensed under the **MIT License** ([`LICENSE-MIT`](LICENSE-MIT)). Anyone—commercial or open source—may implement, read, write, or extend `.sporos` files freely.
- **Reference CLI, Reader, and Software Tools (`cli/`, `reader/`, `tests/`):** Licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)** ([`LICENSE-AGPL-3.0`](LICENSE-AGPL-3.0)). Improvements to the reference apps stay open for teachers, students, and tinkerers.
