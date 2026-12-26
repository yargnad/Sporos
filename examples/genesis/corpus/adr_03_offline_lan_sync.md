# ADR-03: Zero-Cloud Classroom Projector & Sidecars

**Status:** Accepted (v0.1)  
**Layer:** Deterministic

## Killing the Worst Five Minutes of Class

Modern ed-tech platforms force 30 students to log in, type 6-digit join codes, and fight flaky school internet before a lesson even starts. Sporos uses **the file itself as the join ticket**:

1. **Hash-Matched mDNS Discovery:** When a teacher opens `renewable_energy.sporos` in Broadcast Mode, their machine advertises `_sporos._tcp.local` with `hash=<rootHash>`. When a student double-clicks their local copy of the exact same file, Sporos Reader detects the hash match on LAN and snaps straight into the projector's live viewport or `attract.json` timestamp.
2. **Grab-the-Wheel Takeover:** If a student spots a fascinating spore on the projector, touching or dragging their own tablet immediately detaches them *in place* to inspect it—while a quiet **"Live"** pill lets them glide right back (or lets the teacher press **Gather** when lecture begins).
3. **Whiteboard Mode & `.sporos.notes` Sidecars:** Double-tapping empty canvas lets a student type or sketch an SVG note that crystallizes into a local **Draft Spore** stored in `topic.sporos.notes`—never mutating the teacher's sealed master file.
4. **Teacher Spotlight & Agentic Commit:** Students can flick a Draft Spore to the teacher's private Review Tray. One tap spotlights an insightful analogy (anonymized by default) onto every screen; later, an Agentic Writer can integrate standout student insights permanently into the next semester's master `.sporos`.
