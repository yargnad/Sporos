# Heinzel — Bedside Night-Shift Capture & Voice Puck (Parked Concept)

> **Status:** Parked for its own dedicated repository once the `.sporos` v0.1 file format, packager, and passive Reader kinks are worked out.  
> **Origin:** Heinzel spawned the `.sporos` ecosystem during the initial brainstorm on capturing 3 AM epiphanies without waking up to a phone screen.

---

## 1. The Core Myth & Design Law

Named after the *Heinzelmännchen* of Cologne—house spirits who finished the city's craftwork overnight while people slept, and vanished the moment someone shone a light on them.

**Design Law:** *Don't shine a light on a 3 AM thought, or you lose both the thought and your sleep.*

- **Zero LEDs, zero backlight.** Completely dark and dead in a bedroom at 3:15 AM.
- **Passive e-ink top face:** Invisible in the dark, crisp in morning daylight. Displays an ambient visual indicator (abstract monochrome seed / topographic ripple that subtly densifies as unread `scouted` `.sporos` bundles accumulate) so you don't forget you had a 3 AM idea.
- **Optional gentle escalation:** If a `scouted` `.sporos` sits untouched for 48 hours, The Loom can trigger a single soft daytime chime at a configured morning hour or nudge the desktop workspace.

---

## 2. Target Hardware (Dumb Edge Node)

Lightweight ESP32-S3 bedside puck offloading all intelligence over LAN to **The Loom**:

- **MCU:** ESP32-S3 (Wi-Fi + local flash ring buffer if LAN/hub is offline)
- **Audio Input:** I2S MEMS microphone
- **Audio Output:** I2S amp + tiny speaker (e.g., MAX98357A) for daytime voice Q&A
- **Display:** Small SPI e-ink panel (zero backlight, zero-power state retention)
- **Interaction:** Single tactile push-to-talk button + subtle haptic motor
- **Optional PixelSense Trigger:** Passive NFC tag in the puck's base so setting Heinzel on a desktop NFC pad automatically spills the latest `scouted` `.sporos` onto the screen.

*(Day-one software prototype can bypass custom hardware using a blind hardware-button voice shortcut on a phone pushing raw WAV/Opus into the same Night Shift queue.)*

---

## 3. Dual-Mode Interaction

1. **3 AM Mode (Hold & Release):** Hold the single button, ramble the half-asleep idea, release. Tiny haptic confirmation buzz. Complete silence. Audio streams (or buffers locally) into The Loom's Night Shift queue.
2. **Daytime Mode (Tap to Converse):** Tap the button over coffee. Opens a local push-to-talk STT/TTS loop with `loom.local` to interrogate the overnight research naturally:
   - *"What open-source donor parts overlap with this?"*
   - *"Grab that 2019 DSP paper and the second C++ repo, skip the rest."*

---

## 4. Handoff to `.sporos` (Two-Phase Salvage Pipeline)

Heinzel acts purely as the trigger and voice interface for `.sporos` creation:

1. **Capture (`sporos:state = "captured"`):** Saves `seed/00_seed.wav` and verbatim transcript `seed/00_seed.md`.
2. **Phase 1 Overnight Recon (`sporos:state = "scouted"`):** Read-only, text-only salvage scout writes innocuous pointers (`leads.json`: URL/slug, SPDX license, last active date, overlap rationale, borrowable mechanic). Updates Heinzel's e-ink density.
3. **Phase 2 Daytime Triage & Hydration (`sporos:state = "hydrated"`):** User approves specific leads by voice. The Loom hydrates `corpus/` (clean Markdown + packed donor repo core), `clones/` (`git clone --depth 1`), rebuilds `PRIME.md`, `search.json`, `checksums.sha256`, and optional `/theme/`, producing a portable `.sporos` bundle.

---

## 5. Next Steps (When Spinning Off `yargnad/Heinzel`)

- Finalize button gesture mapping (3 AM hold-to-dump vs daytime tap-to-chat vs time-of-day guard).
- Define the local HTTP/MQTT Night Shift ingestion endpoint on The Loom.
- Build the day-one phone shortcut prototype feeding directly into `cli/sporos.mjs`.
- Design the ESP32-S3 schematic, enclosure, and e-ink procedural bitmap renderer.
