# Sporos School Local AI Hub & Tech-School Pilot Architecture

> **Field-Test Goal:** Deploy a self-contained, zero-cloud, zero-subscription **Local AI Inference Hub** (e.g., an SMB Lenovo server equipped with a passive-cooled NVIDIA AI GPU) at a local technical / trade school or community college for a **1–2 semester pilot**—proving how teachers can co-author verified, relational `.sporos` syllabi while students explore them on existing low-end lab PCs or Chromebooks via the passive **Sporos Viewport**.

---

## 1. Why Technical & Trade Schools Are the Ideal Pilot

Trade and technical programs (carpentry, solar/electrical, HVAC, CNC machining, welding, automotive diagnostics, robotics) already teach **relational, transmutable knowledge**—where abstract math and physics immediately drive physical craft and safety:

- **No Cloud Lock-In or Recurring Per-Seat SaaS Fees:** One local server box in the school's closet serves the entire campus LAN with zero monthly token bills and zero vendor shutdown risk.
- **FERPA & Privacy by Physics:** Student questions, profile notes, and instructor drafts never leave the school's local network.
- **Runs on Existing Hardware:** All heavy AI reasoning stays on the central Lenovo + NVIDIA GPU hub. Student laptops, lab terminals, and Chromebooks run only the zero-dependency passive **Sporos Viewport** (`viewport/`).

---

## 2. Two-Tier Campus Topology

```text
┌────────────────────────────────────────────────────────────────────────────┐
│  CAMPUS LAN (Zero External Cloud Dependency)                               │
│                                                                            │
│  ┌──────────────────────────────────────────────────────────────────────┐  │
│  │  CENTRAL SCHOOL AI HUB ("The Lyceum" — Lenovo SMB Server +           │  │
│  │  Passive NVIDIA AI GPU, e.g., L4 / L40S / RTX 4000 Ada)              │  │
│  │                                                                      │  │
│  │  • Local Open-Weights LLM Inference (vLLM / Ollama / llama.cpp)      │  │
│  │  • Autonomous Research & Citation Assembly (Two-Phase Salvage)       │  │
│  │  • Inter-Sporos Foreign-Key Linking & Transmutation Discovery        │  │
│  │  • Bidirectional 5-Pillar Syllabus Completeness Grader               │  │
│  │  • Teacher Comprehension Quiz Generator (Anti-Slop Gate)             │  │
│  │  • Hardware-Protected Institution PQC Signing Key                    │  │
│  │    (NIST FIPS 205 SLH-DSA-SHA2-128f + WebAuthn Passkey Auth)         │  │
│  │  • Read-Only .sporos Syllabus Library + Pinned trusted-keys.json     │  │
│  └───────────────┬──────────────────────────────────────┬───────────────┘  │
│                  │                                      │                  │
│     (1) Instructor taps Passkey             (2) Passive HTTP/LAN Sync      │
│     (Touch ID / Windows Hello / YubiKey)        serves immutable .sporos   │
│     → completes comprehension check             + pinned trusted-keys.json │
│     → Hub counter-signs with PQC key                    │                  │
│                  ▼                                      ▼                  │
│  ┌──────────────────────────────┐     ┌─────────────────────────────────┐  │
│  │  INSTRUCTOR WORKSTATION      │     │  STUDENT CHROMEBOOKS / LAB PCS  │  │
│  │  • Co-authors unit with Hub  │     │  • Passive Sporos Viewport      │  │
│  │  • Zero passwords (Passkey)  │     │  • Verifies SHA-256 + PQC Seal  │  │
│  │  • Projects Live Classroom   │     │    offline in ~35 ms            │  │
│  │    Overworld / Cards / 3D    │     │  • Quarantines broken seals!    │  │
│  └──────────────────────────────┘     │  • Loads student's personal     │  │
│                                       │    .sporos.notes profile layer  │  │
│                                       │    linked by sporeId at load    │  │
│                                       └─────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Security Model: Stopping "WarGames" Tampering Without Burdening Teachers

A school IT director's first question is: *"How do we stop a sharp student from editing a `.sporos` bundle or forging grades/lessons—and how do we avoid forcing teachers to manage PGP keys or complex passwords?"*

### Layer A — Passwordless Teacher Passkeys (WebAuthn / FIDO2)
- Instructors authenticate to the School AI Hub and co-sign syllabus approvals using **hardware-backed Passkeys** (Touch ID, Face ID, Windows Hello, or a $25 USB-C YubiKey).
- The teacher never memorizes a password or touches a `.pem` file. Their Passkey signs the exact bundle `rootHash` (`webauthn-es256`) directly, and authenticates the Hub to apply the school's Post-Quantum counter-signature.

### Layer B — Post-Quantum Institution Seal (`NIST FIPS 205 SLH-DSA-SHA2-128f`)
- Classical elliptic curves (`ECDSA` / `Ed25519`) are vulnerable to future cryptographically relevant quantum computers (Shor's algorithm).
- The School Hub seals every approved classroom `.sporos` bundle with a **stateless, pure-SHA-256 Post-Quantum signature (`slh-dsa-sha2-128f`)** inside `seal.json`.
- **Key Pinning (`trusted-keys.json`):** The school's public PQC key (32 bytes!) is pinned into the campus **Sporos Viewport** deployment. Even if a student alters a file, recomputes `checksums.sha256`, *and* generates their own rogue keypair to re-sign `seal.json`, every campus Viewport rejects the unpinned key immediately.

### Layer C — "Throw Away If Seal Broken" Quarantine
- Whenever **Sporos Viewport** opens any `.sporos` bundle, it verifies every entry in `checksums.sha256`, checks for injected unlisted files, verifies `stewardship.json` spore hashes, and validates the FIPS 205 Post-Quantum seal (~35 ms in pure browser JS).
- If **even one byte** was tampered with, Viewport immediately halts with a full-screen **`⚠ CRYPTOGRAPHIC SEAL BROKEN — THROW AWAY THIS FILE`** quarantine modal listing exact forensic failures and defaulting to **Discard & Close**.

---

## 4. Immutable Master Files + Per-User Profile Note Overlays

Because sealed `.sporos` files are strictly read-only, students never edit the `.sporos` archive itself:

1. Each student has a personal profile sidecar (stored locally in their browser profile or synced to their campus home directory as `<bundle>.<profileId>.notes` following [`spec/schemas/notes.schema.json`](../spec/schemas/notes.schema.json)).
2. When a student adds a study note or shop-lab reminder on a specific spore (e.g., `corpus/solar_panel_tilt.md`), it is stored in their profile's `sporeNotes[]` bound to `{ bundleId, targetRootHash, sporeId }`.
3. Every time the student opens that `.sporos` file in **Sporos Viewport**, their personal notes automatically link to each matching spore at load time and appear directly inside the spore's drawer—while the master `.sporos` file stays 100% sealed and bit-identical across the entire school.

---

## 5. 1–2 Semester Tech-School Pilot Playbook

### Live 5-Minute Pitch Demo (For Department Chair & IT Director)
1. **Open `everyday-geometry.sporos` in `Sporos Viewport` (`Cards` → `Overworld` → `3D Cosmos`):** Show how carpentry roof framing, solar tilt, ADA ramps, and synth audio link directly via live bridges to `geometry-foundations.sporos` (lazy-loaded on demand).
2. **Show the Anti-Slop Stewardship Gate:** Click **`PQC Sealed · A`** → inspect **X-Ray → `Audit`** and open **`Seasonal Solar Panel Tilt`** to show the teacher's **"Steward's Note"** and audited AI Comprehension Check.
3. **Show Per-User Profile Notes:** Switch **`Profile`** in the dock between **`Alex (Student)`** and **`Ms. Rivera (Instructor)`** while viewing a spore—watch each person's private notes swap live without modifying a byte of the sealed `.sporos` file.
4. **Run the "WarGames" Tamper Test:** Click **`⚠ Test Broken Seal`** — watch Viewport simulate an unauthorized 1-byte edit + forged `checksums.sha256`, catch the broken NIST FIPS 205 Post-Quantum signature in ~35 ms, and slam shut the **`SEAL BROKEN — THROW AWAY THIS FILE`** quarantine screen.

### Pilot Scope (Semester 1 → Semester 2)
- **Hardware:** 1× Lenovo SMB AI Server with passive NVIDIA AI GPU (e.g., L4 24GB or L40S 48GB) on campus LAN + 1 USB hardware security key per participating instructor.
- **Semester 1 (1–2 Trade Courses):** Co-author 4–6 linked `.sporos` modules (e.g., *Shop Math Foundations* ↔ *Carpentry Framing*, *Electrical/Solar*, *Welding & Load Vectors*) with instructors completing the human comprehension checks and rationales.
- **Semester 2 (Cross-Department Linking):** Link a second trade department's bundles to the same *Shop Math Foundations* primary-key bundle so students visually discover how the exact same geometry and physics power multiple trades.
