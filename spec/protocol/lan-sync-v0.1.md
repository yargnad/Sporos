# Classroom LAN Sync Protocol (v0.1 Draft)

**Goal:** Turn Sporos Reader into a zero-cloud, zero-login, zero-join-code interactive classroom projector and collaborative tabletop over local Wi-Fi.

---

## 1. Hash-Matched Discovery (Zero Join Codes)

1. When a teacher opens a `.sporos` bundle in **Broadcast Mode**, the host starts a local WebSocket server and advertises an mDNS / DNS-SD service:
   - **Service Type:** `_sporos._tcp.local`
   - **TXT Records:**
     - `v=0.1`
     - `hash=<rootHash>` (canonical `sha256:<hex>` of `checksums.sha256`)
     - `port=<wsPort>`
     - `host=<optional-room-label>`
2. When a student opens their local copy of the same `.sporos` file, Sporos Reader computes its `rootHash` and checks `_sporos._tcp.local` for a matching `hash`.
3. **Auto-Lock:** On match, the student's Reader skips the title screen and connects to `ws://<host-ip>:<port>/sync`, snapping directly to the projector's live viewport, active spore, or `attract.json` loop offset.
4. **Offline Fallback:** If no host matches (e.g., studying at home), the Reader opens in normal solo mode with zero error banners.

---

## 2. Message Envelope

All WebSocket frames are UTF-8 JSON objects:

```json
{
  "type": "sync.camera",
  "seq": 42,
  "sentAtMs": 1766779200000,
  "payload": {}
}
```

### Host → Client Messages

| Message `type` | Payload | Behavior |
| --- | --- | --- |
| `sync.attract` | `{ "loopOffsetMs": 18420, "running": true }` | Snaps newly opened tablets to the projector's deterministic `attract.json` frame. |
| `sync.camera` | `{ "x": 120, "y": -45, "zoom": 1.3, "view": "overworld" }` | Smoothly glides tethered clients to the host camera. Ignored while client is detached. |
| `sync.focus` | `{ "sporeId": "corpus/brief.md", "trailStep": 2 }` | Opens or highlights the active spore card for tethered clients. |
| `sync.gather` | `{ "reason": "lecture_start" }` | Gently pulls free-roaming students back into tethered formation without clearing local `.sporos.notes`. |
| `note.spotlight` | `{ "noteId": "draft-7", "title": "...", "body": "...", "svgPaths": [...], "x": 40, "y": -20, "authorLabel": "Anonymous" }` | Broadcasts a teacher-approved student Draft Spore onto all class screens in real time. |
| `theme.sprite` | `{ "sporeId": "draft-7", "pngBase64": "...", "size": 32 }` | Optional Live Server Mode push of a generated 16×16 or 32×32 icon (≤ 2 KB) for a dynamic spore. |

### Client → Host Messages

| Message `type` | Payload | Behavior |
| --- | --- | --- |
| `client.hello` | `{ "rootHash": "sha256:...", "clientHandle": "optional" }` | Handshake verifying bundle hash match. |
| `note.submit` | `{ "noteId": "draft-7", "title": "...", "body": "...", "svgPaths": [...], "linkedSporeIds": [...] }` | Student flicks a Whiteboard Draft Spore to the teacher's private Review Tray. |

---

## 3. Interaction Semantics

- **Grab-the-Wheel Takeover:** Any touch, drag, pinch, or spore click on a tethered student screen immediately sets `tethered = false` in place—letting curiosity win without losing the frame. A subtle **"Live"** pill appears to re-tether with one tap.
- **Privacy by Default:** Student notes submitted via `note.submit` are never broadcast directly peer-to-peer; they land in the teacher's Review Tray first, and `note.spotlight` defaults `authorLabel` to `"Anonymous"` unless the teacher explicitly opts to show a handle/class credit.
- **Master Commit (Post-Class or Triggered):** Promoting a spotlighted Draft Spore into the master mutable `.sporos` is handled exclusively by an Agentic Writer (never by the passive Reader), which archives the note/SVG into `corpus/`, updates `@graph` edges and weights, refreshes `PRIME.md`, logs a `CreateAction`, and regenerates `checksums.sha256`.
