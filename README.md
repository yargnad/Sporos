# Sporos (`.sporos`)

**A knowledge-first, post-quantum tamper-evident offline file format and glass-box visual Viewport.**

Double-click a `.sporos` file and a topic physically spills across your screen—clickable sources, audio seeds, collectible knowledge cards, 16-bit Overworld islands, or a 3D Astronomical Cosmos—with **NIST FIPS 205 Post-Quantum** seals and per-user profile notes overlaid at load time. Point an AI agent at the exact same file and it ingests `PRIME.md` and `corpus/` with zero parsing overhead and zero link rot.

> *Sporos* (Greek: **σπόρος**, *seed*) — born from the [Heinzel](docs/heinzel-concept.md) night-shift idea capture workflow and designed as an open, zero-lock-in container for human research, open-source salvage, and offline-first technical schools & classrooms.

---

## Why `.sporos` Exists

- **`.zip` / `.tar`** are dumb bags of files—zero context, zero hierarchy of meaning.
- **Cloud notebooks & SaaS ed-tech** require logins, phone home, track learners, charge recurring seat fees, and rot when servers shut down.
- **`.sporos`** is a standard ZIP archive with a strict semantic & cryptographic contract (borrowing RO-Crate's JSON-LD `@graph`, Kiwix's offline containment and pre-baked search, BagIt's SHA-256 manifests, and **NIST FIPS 205 `SLH-DSA`** post-quantum + **WebAuthn Passkey** seals). If every Sporos tool disappeared in 30 years, renaming any `.sporos` file to `.zip` still yields plain Markdown, audio, and offline git clones.

---

## Instant Launch & One-Line Installers (Zero App Store · Works Offline)

- **Use Online or Install as an Offline PWA (Mac, Windows, Linux, iOS, Android, Chromebooks):**
  Open **[https://yargnad.github.io/Sporos/](https://yargnad.github.io/Sporos/)** — works immediately in any browser, caches completely offline via Service Worker, registers `.sporos` file handling, and lets you install directly to your desktop/dock with **no app store gatekeeping**. Click the **Sporos logo** in the top-left corner at any time to check for updates (it lights up with a glowing **`↑`** badge when a newer version is available) or install the app.
- **macOS & Linux One-Liner (Zero Build Tools · No Node/npm Required):**
  ```bash
  curl -fsSL https://raw.githubusercontent.com/yargnad/Sporos/main/install.sh | bash
  ```
  Installs `~/Applications/Sporos Viewport.app` on macOS (or a `.desktop` launcher on Linux) and `sporos-viewport` using stock OS `python3` / `ruby` / `node`. Uninstall cleanly with `curl -fsSL https://raw.githubusercontent.com/yargnad/Sporos/main/install.sh | bash -s -- --uninstall`.
- **Windows One-Liner (PowerShell · Zero External Runtimes):**
  ```powershell
  irm https://raw.githubusercontent.com/yargnad/Sporos/main/install.ps1 | iex
  ```
  Installs into `%LOCALAPPDATA%\SporosViewport` using Windows' built-in `.NET HttpListener`, adds `sporos-viewport` to `PATH`, and creates Start Menu + Desktop shortcuts. Uninstall cleanly with `.\install.ps1 -Uninstall`.

---

## Ecosystem Architecture

| Component | Role | Status |
| --- | --- | --- |
| **`.sporos` Format (`spec/`)** | Open container spec, RO-Crate JSON-LD manifest, inter-Sporos foreign keys (`bundleId`, `linkedBundles`, `transmutation`), **Outer-Orbit Factoids (`sporos:factoids[]`)**, glass-box `stewardship.json` human attestation, **Post-Quantum & Passkey `seal.json`**, `PRIME.md`, `attract.json`, per-user profile `.sporos.notes`, and LAN sync protocol. | v0.5 Draft |
| **Post-Quantum Crypto (`lib/pqc-slh-dsa.mjs`)** | Zero-dependency **NIST FIPS 205 `SLH-DSA-SHA2-128f`** stateless pure-SHA-256 Post-Quantum signatures shared identically between Node CLI and browser **Sporos Viewport** (~35 ms offline verify). | v0.5 Working |
| **Sporos CLI (`cli/sporos.mjs`)** | Zero-dependency Node.js packager, validator, inspector, relational `graph` resolver, pedagogical `audit` + `attest-init` + `--classroom` stewardship gate, and `--pqc-sign` / `--trusted-keys` sealer/verifier. | v0.5 Working |
| **Example Bundles (`examples/`)** | `genesis.sporos` (`commons`, self-documenting meta-bundle + 16-bit theme) + **PQC-sealed**, steward-verified `classroom` pair `geometry-foundations.sporos` ↔ `everyday-geometry.sporos` (7 live cross-bundle bridges, grazing outer-orbit factoid comets, Grade A 100/100 audit). | v0.5 Built & PQC Sealed |
| **Sporos Viewport (`viewport/`)** | Free, passive, offline-first **PWA** & desktop viewer with **Spore Spill**, **Collectible Cards**, **16-Bit Overworld**, **3D Cosmos** (**WebGL2** + **Canvas2D 3D** + **Outer-Orbit Grazing Factoid Comets**), **SQL Schema**, **Logo Update-Available Indicator**, **Broken-Seal Quarantine**, **NIST FIPS 205 PQC** + **Passkey** verification, **Per-User Profile Spore Notes**, **X-Ray Mode**, offline search, **Copy PRIME**, and **Whiteboard** sidecars. | v0.5 Live |
| **One-Line Installers (`install.sh`, `install.ps1`)** | Zero-dependency per-OS desktop installers (macOS `.app` bundle, Linux `.desktop`, Windows `.NET HttpListener` + shortcuts) alongside the zero-app-store online/offline PWA. | v0.5 Live |
| **School Local AI Hub (`docs/school-hub-architecture.md`)** | On-premises campus LAN architecture (Lenovo SMB server + passive NVIDIA AI GPU) for 1–2 semester tech-school pilots—zero cloud fees, zero student data leaving campus. | Pilot Blueprint |
| **Heinzel (`docs/heinzel-concept.md`)** | Zero-screen bedside ESP32-S3 capture & voice puck feeding two-phase Night Shift scouting into `.sporos` bundles. | Parked Concept (Next Repo) |

---

## Authoring CLI Quickstart (Zero Dependencies)

Requires **Node.js 22+** only for packing/signing/auditing bundles (uses only Node built-in modules—zero `npm install` required; **end-user Sporos Viewport needs no Node.js at all**).

```bash
# 1. Generate a Post-Quantum NIST FIPS 205 (SLH-DSA-SHA2-128f) keypair
node cli/sporos.mjs keygen --pqc --out keys/school-hub --label "Metro Tech School Hub"

# 2. Pack and Post-Quantum seal classroom bundles (classroom gate enforces human stewardship)
node cli/sporos.mjs pack examples/geometry-foundations dist/geometry-foundations.sporos --pqc-sign keys/school-hub.pqc.private.json --strict
node cli/sporos.mjs pack examples/everyday-geometry dist/everyday-geometry.sporos --embed dist/geometry-foundations.sporos --pqc-sign keys/school-hub.pqc.private.json --strict

# 3. Verify integrity + Post-Quantum seal against pinned school trusted keys
node cli/sporos.mjs verify dist/everyday-geometry.sporos --trusted-keys viewport/trusted-keys.json --strict

# 4. Run a 5-pillar Syllabus Completeness & Pedagogical Stewardship Audit
node cli/sporos.mjs audit dist/everyday-geometry.sporos
node cli/sporos.mjs attest-init path/to/my-unit --steward "Ms. Rivera" --grade "Grade 9 Geometry"

# 5. Resolve inter-Sporos foreign-key bridges across multiple bundles
node cli/sporos.mjs graph dist/everyday-geometry.sporos dist/geometry-foundations.sporos dist/genesis.sporos

# 6. Run the automated test suite (including FIPS 205 PQC & rogue-key rejection)
node --test tests/cli.test.mjs

# 7. Launch the passive Sporos Viewport locally (no Node required!)
python3 -m http.server 41730 --directory viewport
```

Open **Sporos Viewport** in a browser: click **"Geometry ↔ Everyday Life"** to open the PQC-sealed `everyday-geometry.sporos` syllabus (`PQC Sealed · A` in the top bar), switch to **`Cosmos`** to watch icy-cyan **Outer-Orbit Factoid Comets** (Egyptian rope-stretchers, honeybee hexagons, suspension-bridge triangles, Chladni sand plates) swing in from neighboring disciplines to graze related topics, and click any comet to read the factoid and jump straight to the grazed spore! Open **`Seasonal Solar Panel Tilt`** to see the teacher's **"Steward's Note"** + audited AI Comprehension Check alongside the active user's **Profile Notes**, or click **`⚠ Test Broken Seal`** to watch the **"SEAL BROKEN — THROW AWAY THIS FILE"** quarantine screen trigger immediately.

### Post-Quantum Tamper-Evident Security & Pedagogical Stewardship

- **"Throw Away If Seal Broken" Quarantine:** Any single-byte edit, injected unlisted file, or broken Post-Quantum/Passkey signature immediately blocks trust with a forensic **Broken-Seal Quarantine** overlay.
- **Post-Quantum (`SLH-DSA-SHA2-128f`) + Passwordless Passkeys (`WebAuthn ES256`):** Pure-SHA-256 stateless NIST FIPS 205 seals resist quantum forgery, pinned against `trusted-keys.json` so rogue re-signing is rejected, while teachers seal with a single Touch ID / Face ID / Windows Hello / YubiKey tap (zero passwords).
- **Anti-Slop Classroom Gate:** `personal`/`commons` bundles pack freely as `Unattested`, while `classroom` bundles block packing/validation until `stewardship.json` verifies every spore's `contentSha256`, substantive human `rationale`, passed `comprehensionCheck` on AI-assisted spores, and zero open `critical` syllabus gaps.
- **Immutable Master + Local User-Profile Notes:** Student notes never alter the `.sporos` archive; they live in each user's local profile sidecar (`.sporos.notes`) and link cleanly to each `sporeId` at Viewport load time.

---

## Repository Structure

```text
Sporos/
├── spec/
│   ├── SPEC.md                        # Complete v0.4 format, linking, stewardship & PQC seal spec
│   ├── schemas/                       # JSON Schemas (Draft 2020-12): manifest, seal, stewardship, attract, leads, notes
│   └── protocol/lan-sync-v0.1.md      # Hash-matched mDNS + WebSocket classroom sync spec
├── lib/
│   └── pqc-slh-dsa.mjs                # Zero-dependency NIST FIPS 205 SLH-DSA-SHA2-128f PQC crypto
├── cli/
│   └── sporos.mjs                     # Zero-dependency pack / validate / audit / attest-init / graph / PQC keygen CLI
├── examples/
│   ├── genesis/                       # Source tree for genesis.sporos (including 16-bit /theme/)
│   ├── geometry-foundations/          # Steward-verified classroom primary-key geometry bundle
│   ├── everyday-geometry/             # Steward-verified classroom applied geometry bundle (Grade A, 100/100)
│   └── trusted-keys.json              # Pinned demo School Hub PQC public key (public only)
├── dist/                              # Pre-built PQC-sealed classroom & commons .sporos bundles
├── viewport/                          # Zero-dependency passive Sporos Viewport web app
├── docs/
│   ├── school-hub-architecture.md     # Tech-School Pilot & Lenovo/NVIDIA Local AI Hub blueprint
│   ├── format-kinks-and-decisions.md  # Format trade-offs & kinks uncovered during prototyping
│   └── heinzel-concept.md             # Parked design notes for the Heinzel night-shift device
└── tests/
    └── cli.test.mjs                   # End-to-end automated format, linking, stewardship & PQC tests
```

---

## Dual Licensing

Sporos is intentionally dual-licensed so the **file format stays maximally open for universal adoption**, while the **reference tools and Reader remain copyleft public commons**:

- **Specification, JSON Schemas, Protocols, and Example Bundles (`spec/`, `docs/`, `examples/`):** Licensed under the **MIT License** ([`LICENSE-MIT`](LICENSE-MIT)). Anyone—commercial or open source—may implement, read, write, or extend `.sporos` files freely.
- **Reference CLI, Reader, and Software Tools (`cli/`, `reader/`, `tests/`):** Licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)** ([`LICENSE-AGPL-3.0`](LICENSE-AGPL-3.0)). Improvements to the reference apps stay open for teachers, students, and tinkerers.
