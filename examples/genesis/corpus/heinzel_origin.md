# Heinzel & The Night Shift

**Sporos** was born because **Heinzel** needed a worthy output format.

## The Bedside Hardware Concept

Heinzel is a featureless bedside ESP32-S3 puck (I2S mic, SPI e-ink top face, tiny I2S speaker, single tactile button, haptic click—**strictly zero LEDs and zero backlight**).

- **3 AM Capture (Hold & Release):** Hold the button, mumble a half-asleep idea about a granular synth or protocol tweak, release. A subtle haptic buzz confirms local buffering or LAN handoff. Go straight back to sleep.
- **Morning Ambient Nudge:** While you sleep, an overnight agent scouts open-source prior art. By sunrise, the zero-power e-ink surface shifts from blank matte to a quiet geometric seed—reminding you over coffee that intel is waiting, without an alarm or phone screen.
- **Daytime Voice Q&A (Tap to Converse):** Tap the puck to interrogate the findings naturally over LAN STT/TTS: *"What open-source donor parts overlap with this? Pull that 2019 DSP paper and the second C++ repo, skip the rest."*

## Two-Phase Salvage Protocol

Instead of blindly scraping gigabytes overnight, the Night Shift agent splits work cleanly:

1. **Phase 1 — Overnight Recon (`leads.json`):** Read-only, text-only pointers (canonical URL/slug, SPDX license, last commit date, 2-sentence overlap rationale, and borrowable mechanic). A few kilobytes of plain text.
2. **Phase 2 — Daytime Selective Hydration:** Only after you approve specific leads does the writer fetch link-rot-proof Markdown into `corpus/`, mirror buildable code via `git clone --depth 1` into `clones/`, refresh `PRIME.md`, and seal the `.sporos` bundle.
