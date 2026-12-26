# ADR-05: Glass-Box X-Ray Mode ("View Source")

**Status:** Accepted (v0.1)  
**Layer:** Deterministic

## Making the Platform Itself a Teachable Artifact

An entire generation of programmers got hooked because early web browsers let you right-click any page and hit **View Source**. Modern apps buried everything behind minified bundles, opaque APIs, and black-box AI magic.

Sporos is intentionally a **glass-box platform**:

- **`genesis.sporos` Ships Built-In:** The very first bundle inside Sporos Reader is this file—driving the arcade **Attract Mode** demo and teaching students how and why the tool works.
- **Zero-Dependency Reference Code:** Both `cli/sporos.mjs` and `reader/*.js` use plain ES modules and native Web/Node APIs (`DecompressionStream`, `WebCrypto`, HTML5 Canvas) so a high-school CS student can open any file and read every line without decoding a 400-package bundler graph.
- **X-Ray Mode (`X` hotkey):** Toggling X-Ray overlays the live canvas with:
  1. Raw JSON-LD `@graph` properties for any focused or hovered spore.
  2. Live 2D physics force vectors (radial weight gravity, spring tether tension, repulsion).
  3. **Deterministic vs. Probabilistic Badges:** Explicitly separating verified deterministic math (SHA-256 integrity, ZIP parsing, FTS search, bitmask tiling) from probabilistic AI steps (`CreateAction` synthesis & scouting).
  4. Classroom LAN sync packet telemetry.

Teaching young builders where deterministic engineering ends and probabilistic AI begins is one of the highest-leverage lessons in modern computing.
