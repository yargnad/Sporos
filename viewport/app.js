/**
 * Sporos Viewport (v0.4) — Post-Quantum Tamper-Evident Multi-Bundle Offline Viewer
 * Features:
 *   - 5 Visual Modes: Spore Spill | Collectible Cards | 16-Bit Overworld | 3D Cosmos (WebGL2 + Canvas2D 3D) | SQL Schema
 *   - Post-Quantum (NIST FIPS 205 SLH-DSA-SHA2-128f) + WebAuthn Passkey Seal Verification & Trusted Key Pinning
 *   - Blocking Broken-Seal Quarantine ("Throw Away If Seal Broken") + Live IT Pilot Tamper Simulator
 *   - Per-User Profile Spore Notes loaded at Viewport load time without mutating immutable .sporos files
 *   - Pedagogical Stewardship Audit, Attract Mode, Glass-Box X-Ray, Offline Search, Copy PRIME, Whiteboard Sidecars
 * License: AGPL-3.0
 */

import { loadSporosBuffer, querySearchIndex, buildTamperedDemoBuffer } from './zip-reader.js';
import { sealRootHashWithPasskey, isWebAuthnSupported } from './passkey.js';
import { renderMarkdown } from './markdown.js';
import { SporePhysics } from './physics.js';
import { OverworldRenderer } from './overworld.js';
import { RelationsDiagram, resolveWorkspaceBridges, sporeKey } from './relations.js';
import { CardsView } from './cards.js';
import { CosmosView } from './cosmos.js';
import {
  SPOROS_THEMES,
  getActiveTheme,
  applyTheme,
  initSavedTheme,
  validateCustomSkin,
  exportActiveThemeJson,
} from './themes.js';
import { loadHandoffBundleForViewport } from './packager.js';

const glCanvas = document.getElementById('cosmos-gl-canvas');
const canvas = document.getElementById('tabletop-canvas');
const ctx = canvas.getContext('2d');

const dom = {
  quarantineBanner: document.getElementById('quarantine-banner'),
  btnQuarantineDiscard: document.getElementById('btn-quarantine-discard'),
  titleOverlay: document.getElementById('title-overlay'),
  countdownLabel: document.getElementById('countdown-label'),
  countdownFill: document.getElementById('countdown-fill'),
  btnOpenGenesis: document.getElementById('btn-open-genesis'),
  btnDemoRelations: document.getElementById('btn-demo-relations'),
  btnRunAttract: document.getElementById('btn-run-attract'),
  fileInput: document.getElementById('file-input'),
  bundleTitle: document.getElementById('bundle-title'),
  verifyBadge: document.getElementById('verify-badge'),
  btnViewSpill: document.getElementById('btn-view-spill'),
  btnViewCards: document.getElementById('btn-view-cards'),
  btnViewOverworld: document.getElementById('btn-view-overworld'),
  btnViewCosmos: document.getElementById('btn-view-cosmos'),
  btnViewRelations: document.getElementById('btn-view-relations'),
  cosmosControls: document.getElementById('cosmos-controls'),
  btnEngineWebgl: document.getElementById('btn-engine-webgl'),
  btnEngine2d: document.getElementById('btn-engine-2d'),
  btnCosmosOrbit: document.getElementById('btn-cosmos-orbit'),
  btnCosmosPan: document.getElementById('btn-cosmos-pan'),
  btnCosmosPause: document.getElementById('btn-cosmos-pause'),
  btnTrailPrev: document.getElementById('btn-trail-prev'),
  btnTrailNext: document.getElementById('btn-trail-next'),
  trailLabel: document.getElementById('trail-label'),
  btnRespill: document.getElementById('btn-respill'),
  btnXray: document.getElementById('btn-xray'),
  searchInput: document.getElementById('search-input'),
  searchResults: document.getElementById('search-results'),
  btnCopyPrime: document.getElementById('btn-copy-prime'),
  btnExportNotes: document.getElementById('btn-export-notes'),
  notesCount: document.getElementById('notes-count'),
  workspaceDock: document.getElementById('workspace-dock'),
  bundleChips: document.getElementById('bundle-chips'),
  profileSelect: document.getElementById('profile-select'),
  btnThemePicker: document.getElementById('btn-theme-picker'),
  themePillSwatches: document.getElementById('theme-pill-swatches'),
  themePillName: document.getElementById('theme-pill-name'),
  themePopover: document.getElementById('theme-popover'),
  themeList: document.getElementById('theme-list'),
  skinFileInput: document.getElementById('skin-file-input'),
  btnExportSkin: document.getElementById('btn-export-skin'),
  btnGlidePortal: document.getElementById('btn-glide-portal'),
  btnLoadGeoPair: document.getElementById('btn-load-geo-pair'),
  btnDemoTamper: document.getElementById('btn-demo-tamper'),
  hoverCard: document.getElementById('hover-card'),
  hcBadge: document.getElementById('hc-badge'),
  hcPower: document.getElementById('hc-power'),
  hcTitle: document.getElementById('hc-title'),
  hcSummary: document.getElementById('hc-summary'),
  hcAttrs: document.getElementById('hc-attrs'),
  hcTransmute: document.getElementById('hc-transmute'),
  readerDrawer: document.getElementById('reader-drawer'),
  drawerMeta: document.getElementById('drawer-meta'),
  drawerTitle: document.getElementById('drawer-title'),
  drawerBody: document.getElementById('drawer-body'),
  drawerProfileNotes: document.getElementById('drawer-profile-notes'),
  pnHeading: document.getElementById('pn-heading'),
  pnList: document.getElementById('pn-list'),
  pnInput: document.getElementById('pn-input'),
  pnAddBtn: document.getElementById('pn-add-btn'),
  drawerLinks: document.getElementById('drawer-links'),
  btnCloseDrawer: document.getElementById('btn-close-drawer'),
  xrayPanel: document.getElementById('xray-panel'),
  xrayContent: document.getElementById('xray-content'),
  xrayActions: document.getElementById('xray-actions'),
  btnPasskeySeal: document.getElementById('btn-passkey-seal'),
  btnXrayTamper: document.getElementById('btn-xray-tamper'),
  xrayTabs: [...document.querySelectorAll('.xray-tab')],
  transmutationBar: document.getElementById('transmutation-bar'),
  transmutationRoute: document.getElementById('transmutation-route'),
  transmutationText: document.getElementById('transmutation-text'),
  attractBanner: document.getElementById('attract-banner'),
  attractCaption: document.getElementById('attract-caption'),
  tabletopHint: document.getElementById('tabletop-hint'),
  brokenSealModal: document.getElementById('broken-seal-modal'),
  bsSubtitle: document.getElementById('bs-subtitle'),
  bsReasons: document.getElementById('bs-reasons'),
  bsInspect: document.getElementById('bs-inspect'),
  bsDiscard: document.getElementById('bs-discard'),
  wbModal: document.getElementById('whiteboard-modal'),
  wbTitle: document.getElementById('wb-title'),
  wbBody: document.getElementById('wb-body'),
  wbSketch: document.getElementById('wb-sketch'),
  wbClearSketch: document.getElementById('wb-clear-sketch'),
  wbCancel: document.getElementById('wb-cancel'),
  wbSave: document.getElementById('wb-save'),
  btnBrandUpdate: document.getElementById('btn-brand-update'),
  brandUpdateBadge: document.getElementById('brand-update-badge'),
  updateModal: document.getElementById('update-modal'),
  btnCloseUpdate: document.getElementById('btn-close-update'),
  updVersionPill: document.getElementById('upd-version-pill'),
  updStatusPill: document.getElementById('upd-status-pill'),
  updSummary: document.getElementById('upd-summary'),
  btnPwaInstall: document.getElementById('btn-pwa-install'),
  btnSwApply: document.getElementById('btn-sw-apply'),
  btnCheckUpdate: document.getElementById('btn-check-update'),
  linkLatestRelease: document.getElementById('link-latest-release'),
  updPwaHint: document.getElementById('upd-pwa-hint'),
  toast: document.getElementById('toast'),
  dropVeil: document.getElementById('drop-veil'),
};

const APP_VERSION = '0.7.0';

const physics = new SporePhysics();
const overworld = new OverworldRenderer();
const relations = new RelationsDiagram();
const cardsView = new CardsView();
const cosmos = new CosmosView(glCanvas);

const BUNDLE_COLORS = ['#e5a246', '#5da88c', '#d9774a', '#6ba3be', '#c78d6b'];

const DEFAULT_PROFILES = [
  { id: 'student-alex', name: 'Alex (Student)', role: 'student' },
  { id: 'instructor-rivera', name: 'Ms. Rivera (Instructor)', role: 'instructor' },
];

const state = {
  trustedKeys: [],
  trustedInstitution: 'Unpinned Local Mode',
  profiles: [...DEFAULT_PROFILES],
  activeProfileId: 'student-alex',
  sporeNotes: [],         // Per-spore personal notes for (activeProfileId, activeBundle)
  pendingQuarantine: null, // { bundle, replace, switchView, startAttract, keepCamera }
  passkeyCoSeals: new Map(), // rootHash -> webauthn-es256 signatureRecord
  bundles: [],
  activeBundleId: null,
  resolved: { bridges: [], referencedKeys: new Set(), foreignKeys: new Set(), unloadedPortals: [] },
  spillPortals: [],
  portalCharge: new Map(),
  loadingPortals: new Set(),
  view: 'spill',
  cosmosDragMode: 'orbit', // 'orbit' | 'pan'
  xray: false,
  xrayTab: 'node',
  selectedKey: null,
  hoveredKey: null,
  selectedBridgeId: null,
  hoveredBridgeId: null,
  highlightTether: null,
  trailNodes: [],
  trailIndex: -1,
  draftSpores: [],
  lanLog: [],
  lanSeq: 1,
  camera: { x: 0, y: 0, zoom: 1, targetX: 0, targetY: 0, targetZoom: 1 },
  titleVisible: true,
  titleIdleStart: performance.now(),
  attractActive: false,
  attractStart: 0,
  attractFiredSteps: new Set(),
  // Pointer state
  draggingNode: null,
  draggingCard: null,
  cardDragOffset: { x: 0, y: 0 },
  panning: false,
  pointerMoved: false,
  pointerDownPos: { x: 0, y: 0 },
  lastPointerPos: { x: 0, y: 0 },
  pointerScreenPos: { x: 0, y: 0 },
  pendingWbWorld: { x: 0, y: 0 },
  wbPaths: [],
  wbDrawing: false,
  wbCurrentD: '',
};

let width = window.innerWidth;
let height = window.innerHeight;
let dpr = Math.min(window.devicePixelRatio || 1, 2);

function resize() {
  width = window.innerWidth;
  height = window.innerHeight;
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(width * dpr);
  canvas.height = Math.floor(height * dpr);
}
window.addEventListener('resize', resize);
resize();

function getActiveBundle() {
  return state.bundles.find((b) => b.bundleId === state.activeBundleId) || state.bundles[0] || null;
}

function getBundleById(bundleId) {
  return state.bundles.find((b) => b.bundleId === bundleId) || null;
}

function screenToWorld(sx, sy) {
  return {
    x: (sx - width / 2 - state.camera.x) / state.camera.zoom,
    y: (sy - height / 2 - state.camera.y) / state.camera.zoom,
  };
}

function worldToScreen(wx, wy) {
  return {
    x: wx * state.camera.zoom + width / 2 + state.camera.x,
    y: wy * state.camera.zoom + height / 2 + state.camera.y,
  };
}

let toastTimer = null;
function showToast(msg) {
  dom.toast.textContent = msg;
  dom.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => dom.toast.classList.add('hidden'), 3200);
}

function logLanPacket(type, payload) {
  state.lanLog.unshift({ type, seq: state.lanSeq++, sentAtMs: Date.now(), payload });
  if (state.lanLog.length > 14) state.lanLog.pop();
  if (state.xray && state.xrayTab === 'lan') updateXrayPanel();
}

// ============================================================================
// Multi-Bundle Workspace, Broken-Seal Quarantine & Syllabus Lazy-Loading
// ============================================================================
function showBrokenSealQuarantine(bundle, mountOpts) {
  state.pendingQuarantine = { bundle, ...mountOpts };
  dom.bsSubtitle.textContent = `File "${bundle.filename}" (${bundle.rootEntity.name || bundle.bundleId}) failed tamper-evident verification in Sporos Viewport.`;
  dom.bsReasons.innerHTML = '';
  const reasons = bundle.sealFailureReasons.length > 0
    ? bundle.sealFailureReasons
    : ['Cryptographic seal or SHA-256 integrity check failed.'];
  for (const r of reasons) {
    const li = document.createElement('li');
    li.textContent = r;
    dom.bsReasons.appendChild(li);
  }
  dom.brokenSealModal.classList.remove('hidden');
}

function mountVerifiedOrQuarantinedBundle(bundle, { replace = false, switchView = null, startAttract = false, keepCamera = false } = {}) {
  if (replace) {
    state.bundles = [bundle];
    state.portalCharge.clear();
  } else {
    const idx = state.bundles.findIndex((b) => b.bundleId === bundle.bundleId);
    if (idx >= 0) state.bundles[idx] = bundle;
    else state.bundles.push(bundle);
  }
  state.activeBundleId = bundle.bundleId;
  rebuildWorkspace({ switchView, startAttract, keepCamera });
  return bundle;
}

async function addSporosBuffer(buf, filename, { replace = false, switchView = null, startAttract = false, keepCamera = false } = {}) {
  try {
    const bundle = await loadSporosBuffer(buf, filename, { trustedKeys: state.trustedKeys });
    if (bundle.sealBroken) {
      stopAttractMode();
      dismissTitleScreen();
      showBrokenSealQuarantine(bundle, { replace, switchView, startAttract, keepCamera });
      return null;
    }
    return mountVerifiedOrQuarantinedBundle(bundle, { replace, switchView, startAttract, keepCamera });
  } catch (err) {
    console.error(err);
    showToast(`Failed to open .sporos: ${err.message}`);
    return null;
  }
}

function removeBundleFromWorkspace(bundleId) {
  if (state.bundles.length <= 1) {
    showToast('Keep at least one .sporos bundle open.');
    return;
  }
  state.bundles = state.bundles.filter((b) => b.bundleId !== bundleId);
  if (state.activeBundleId === bundleId) state.activeBundleId = state.bundles[0].bundleId;
  if (state.selectedKey?.startsWith(`${bundleId}::`)) closeDrawer();
  state.portalCharge.delete(bundleId);
  rebuildWorkspace();
}

function rebuildWorkspace({ switchView = null, startAttract = false, keepCamera = false } = {}) {
  const active = getActiveBundle();
  if (!active) return;

  state.resolved = resolveWorkspaceBridges(state.bundles);
  physics.loadWorkspace(state.bundles);
  relations.build(state.bundles);
  cardsView.buildWorkspace(state.bundles, state.resolved);
  overworld.buildWorkspace(state.bundles, state.resolved);
  cosmos.buildWorkspace(state.bundles, state.resolved, state.draftSpores);

  // Place Horizon Portals in Spore Spill off to the right edge so panning right auto-loads them
  state.spillPortals = state.resolved.unloadedPortals.map((portal, idx) => ({
    portal,
    bundleId: portal.bundleId,
    name: portal.name || portal.bundleId,
    summary: portal.summary || 'Pan into view or click to unlock linked syllabus.',
    x: 680,
    y: (idx - (state.resolved.unloadedPortals.length - 1) / 2) * 180,
    radius: 50,
  }));

  loadActiveProfileSidecar(active);

  state.trailNodes = active.spores
    .filter((s) => Number.isInteger(s['sporos:trailOrder']))
    .sort((a, b) => a['sporos:trailOrder'] - b['sporos:trailOrder'])
    .map((entity) => ({ bundleId: active.bundleId, entity }));
  state.trailIndex = -1;
  updateTrailLabel();

  // Topbar title, Quarantine banner, & Post-Quantum + Stewardship badge summary
  const allVerified = state.bundles.every((b) => b.integrityStatus === 'verified' || b.integrityStatus === 'verified-sealed');
  const anyBroken = state.bundles.some((b) => b.sealBroken);
  const anyStale = state.bundles.some((b) => b.audit?.stewardStatus === 'stale');
  const anyFailedClassroom = state.bundles.some((b) => b.audit?.enforceClassroom && !b.audit?.classroomGatePassed);
  const allStewardVerified = state.bundles.every((b) => b.audit?.stewardStatus === 'steward-verified');
  const allPqcTrusted = state.bundles.every((b) => b.sealReport?.status === 'verified-pqc-trusted');
  const allPqcValid = state.bundles.every((b) => b.sealReport?.quantumSafe && b.sealReport?.status?.startsWith('verified-pqc'));

  dom.quarantineBanner.classList.toggle('hidden', !anyBroken);

  dom.bundleTitle.textContent = state.bundles.length > 1
    ? `${state.bundles.length} Linked Bundles`
    : (active.rootEntity.name || active.filename);

  dom.verifyBadge.className = 'verify-badge';
  if (anyBroken) {
    dom.verifyBadge.textContent = 'SEAL BROKEN!';
    dom.verifyBadge.classList.add('bad');
    dom.verifyBadge.title = 'QUARANTINE: Cryptographic seal or SHA-256 verification failed. Click for forensics.';
  } else if (anyStale) {
    dom.verifyBadge.textContent = 'Stale Attestation!';
    dom.verifyBadge.classList.add('warn');
    dom.verifyBadge.title = 'A spore changed after human verification. Click to inspect Audit.';
  } else if (anyFailedClassroom) {
    dom.verifyBadge.textContent = 'Unattested Classroom!';
    dom.verifyBadge.classList.add('warn');
    dom.verifyBadge.title = 'Classroom bundle has incomplete human stewardship attestation. Click to inspect Audit.';
  } else if (allVerified && allPqcTrusted && allStewardVerified) {
    dom.verifyBadge.textContent = state.bundles.length > 1
      ? `${state.bundles.length} PQC Sealed`
      : `PQC Sealed · ${active.audit.grade}`;
    dom.verifyBadge.classList.add('ok');
    dom.verifyBadge.title = `NIST FIPS 205 SLH-DSA Post-Quantum Trusted Seal (${active.sealReport.verifyMs}ms) + Human Steward Verified (${active.audit.score}/100, Grade ${active.audit.grade}). Click for Audit.`;
  } else if (allVerified && allPqcValid) {
    dom.verifyBadge.textContent = `PQC Sealed`;
    dom.verifyBadge.classList.add('ok');
    dom.verifyBadge.title = `NIST FIPS 205 SLH-DSA Post-Quantum Seal verified (${active.sealReport.verifyMs}ms). Click for Audit.`;
  } else if (allVerified && allStewardVerified) {
    dom.verifyBadge.textContent = state.bundles.length > 1
      ? `${state.bundles.length} Steward Verified`
      : `Steward Verified · ${active.audit.grade}`;
    dom.verifyBadge.classList.add('ok');
    dom.verifyBadge.title = `Human-verified (${active.audit.score}/100, Grade ${active.audit.grade}) + SHA-256 verified. Click for Audit report.`;
  } else if (allVerified) {
    dom.verifyBadge.textContent = state.bundles.length > 1 ? `All ${state.bundles.length} Verified` : 'SHA-256 Verified';
    dom.verifyBadge.classList.add('ok');
    dom.verifyBadge.title = `SHA-256 verified · Audience: ${active.audit?.audience || 'personal'} (${active.audit?.stewardStatus || 'unattested'}). Click for Audit report.`;
  } else {
    dom.verifyBadge.textContent = 'Unverified';
    dom.verifyBadge.title = 'Missing checksums.sha256. Click to inspect Audit.';
  }

  renderWorkspaceDock();

  const desiredView = switchView || state.view;
  setView(desiredView, { silent: true, keepCamera });

  logLanPacket('client.hello', {
    bundles: state.bundles.map((b) => b.bundleId),
    bridges: state.resolved.bridges.length,
    unloadedPortals: state.resolved.unloadedPortals.length,
    profile: state.activeProfileId,
    view: state.view,
  });

  if (startAttract && active.attract) beginAttractMode();
  updateXrayPanel();
  updateTransmutationBar();
}

function renderWorkspaceDock() {
  dom.bundleChips.innerHTML = '';
  state.bundles.forEach((b, idx) => {
    const chip = document.createElement('div');
    chip.className = `bundle-chip ${b.bundleId === state.activeBundleId ? 'active' : ''}`;
    const dot = document.createElement('span');
    dot.className = 'bundle-chip-dot';
    dot.style.background = BUNDLE_COLORS[idx % BUNDLE_COLORS.length];
    const lbl = document.createElement('span');
    lbl.textContent = `${b.rootEntity.name || b.filename} (${b.spores.length})`;
    chip.appendChild(dot);
    chip.appendChild(lbl);

    chip.addEventListener('click', () => {
      stopAttractMode();
      state.activeBundleId = b.bundleId;
      state.trailNodes = b.spores
        .filter((s) => Number.isInteger(s['sporos:trailOrder']))
        .sort((a, c) => a['sporos:trailOrder'] - c['sporos:trailOrder'])
        .map((entity) => ({ bundleId: b.bundleId, entity }));
      state.trailIndex = -1;
      updateTrailLabel();
      renderWorkspaceDock();
      updateXrayPanel();
      if (state.view === 'cosmos') {
        cosmos.flyToSystem(b.bundleId);
      } else if (state.view === 'cards') {
        const deck = cardsView.decks.find((d) => d.bundleId === b.bundleId);
        if (deck) {
          state.camera.targetX = 0;
          state.camera.targetY = -(deck.y + 150) * state.camera.targetZoom;
        }
      }
    });

    if (state.bundles.length > 1) {
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'bundle-chip-remove';
      rm.textContent = '×';
      rm.title = `Close ${b.filename}`;
      rm.addEventListener('click', (e) => {
        e.stopPropagation();
        removeBundleFromWorkspace(b.bundleId);
      });
      chip.appendChild(rm);
    }
    dom.bundleChips.appendChild(chip);
  });

  // Show "→ Pan to Linked Portal" chip whenever an unloaded syllabus portal sits just beyond the horizon
  const firstPortal = state.resolved.unloadedPortals[0];
  if (firstPortal) {
    dom.btnGlidePortal.textContent = `→ Pan to ${firstPortal.name}`;
    dom.btnGlidePortal.classList.remove('hidden');
  } else {
    dom.btnGlidePortal.classList.add('hidden');
  }

  const hasEveryday = Boolean(getBundleById('sporos:everyday-geometry'));
  dom.btnLoadGeoPair.style.display = hasEveryday ? 'none' : '';
}

async function fetchAndAddBundled(filename, opts = {}) {
  const res = await fetch(`./${filename}`);
  if (!res.ok) throw new Error(`Could not fetch ./${filename} (HTTP ${res.status})`);
  const buf = await res.arrayBuffer();
  return addSporosBuffer(buf, filename, opts);
}

/**
 * Syllabus-Capsulized Demo: opens ONLY everyday-geometry.sporos in Cards view.
 * Geometry Foundations stays dormant inside links/geometry-foundations.sporos until
 * the learner pans its Sealed Booster Portal into view (or clicks it)!
 */
async function loadEverydaySyllabusDemo({ replace = true } = {}) {
  stopAttractMode();
  dismissTitleScreen();
  closeDrawer();
  await fetchAndAddBundled('everyday-geometry.sporos', { replace, switchView: 'cards' });
  showToast('Opened Everyday Geometry (capsulized syllabus) — pan right to unlock linked Geometry Foundations!');
}

async function loadCompanionPortal(portal, { silentFail = false } = {}) {
  if (!portal || state.loadingPortals.has(portal.bundleId) || getBundleById(portal.bundleId)) return;
  state.loadingPortals.add(portal.bundleId);
  try {
    // 1. Check embedded child .sporos stored inside parent ZIP under links/ (STORE)
    const source = getBundleById(portal.sourceBundleId);
    if (portal.embeddedPath && source?.entries.has(portal.embeddedPath)) {
      const childBytes = source.entries.get(portal.embeddedPath).data;
      const ab = childBytes.buffer.slice(childBytes.byteOffset, childBytes.byteOffset + childBytes.byteLength);
      await addSporosBuffer(ab, portal.embeddedPath.split('/').pop(), { replace: false });
      showToast(`Lazy-loaded embedded syllabus: ${portal.name} — live bridges connected!`);
      return;
    }
    // 2. Try fetching sibling suggestedFile beside Reader
    if (portal.suggestedFile) {
      try {
        await fetchAndAddBundled(portal.suggestedFile, { replace: false });
        showToast(`Lazy-loaded linked syllabus: ${portal.name} — live bridges connected!`);
        return;
      } catch { /* fall through */ }
    }
    if (!silentFail) {
      showToast(`Select "${portal.suggestedFile || portal.bundleId + '.sporos'}" to link live`);
      dom.fileInput.click();
    }
  } finally {
    state.loadingPortals.delete(portal.bundleId);
    state.portalCharge.delete(portal.bundleId);
  }
}

/**
 * Checks whether any unloaded syllabus portal has entered the active inner viewport.
 * If so, charges its radial progress ring (~650ms) and automatically lazy-loads the bundle!
 */
function tickPortalAutoLoad(dtMs) {
  if (state.titleVisible || state.attractActive || state.view === 'relations') return;
  const padX = Math.min(110, width * 0.1);
  const padY = Math.min(95, height * 0.12);

  let screenAnchors = [];
  if (state.view === 'cosmos') {
    screenAnchors = cosmos.getScreenPortalAnchors();
  } else {
    let anchors = [];
    if (state.view === 'cards') anchors = cardsView.getPortalAnchors();
    else if (state.view === 'overworld') anchors = overworld.getPortalAnchors();
    else if (state.view === 'spill') anchors = state.spillPortals;
    screenAnchors = anchors.map((a) => {
      const sp = worldToScreen(a.x, a.y);
      return { bundleId: a.bundleId, portal: a.portal, sx: sp.x, sy: sp.y };
    });
  }

  for (const a of screenAnchors) {
    if (state.loadingPortals.has(a.bundleId)) continue;
    const inView = a.sx > padX && a.sx < width - padX && a.sy > padY && a.sy < height - padY;
    const prev = state.portalCharge.get(a.bundleId) || 0;
    if (inView) {
      const next = Math.min(1, prev + dtMs / 650);
      state.portalCharge.set(a.bundleId, next);
      if (next >= 1) {
        loadCompanionPortal(a.portal, { silentFail: true });
      }
    } else if (prev > 0) {
      state.portalCharge.set(a.bundleId, Math.max(0, prev - dtMs / 350));
    }
  }
}

function glideToFirstPortal() {
  stopAttractMode();
  if (state.view === 'cosmos') {
    if (cosmos.portals[0]) cosmos.flyToPortal(cosmos.portals[0]);
    return;
  }
  let anchors = [];
  if (state.view === 'cards') anchors = cardsView.getPortalAnchors();
  else if (state.view === 'overworld') anchors = overworld.getPortalAnchors();
  else if (state.view === 'spill') anchors = state.spillPortals;
  else {
    const p = state.resolved.unloadedPortals[0];
    if (p) loadCompanionPortal(p);
    return;
  }
  const first = anchors[0];
  if (!first) return;
  const z = Math.min(state.camera.targetZoom, 0.9);
  state.camera.targetZoom = z;
  state.camera.targetX = -first.x * z;
  state.camera.targetY = -first.y * z;
}

function dismissTitleScreen() {
  state.titleVisible = false;
  dom.titleOverlay.classList.add('hidden');
}

// ============================================================================
// Atomized Floating Hover Preview Card (Icon -> Hover Card -> Click Flyout)
// ============================================================================
function updateHoverCard() {
  if (!state.hoveredKey || state.draggingNode || state.draggingCard || state.panning || state.titleVisible || state.attractActive) {
    dom.hoverCard.classList.add('hidden');
    return;
  }

  if (state.hoveredKey.startsWith('factoid::')) {
    const body = cosmos.bodyByKey.get(state.hoveredKey);
    if (!body || !body.factoid) {
      dom.hoverCard.classList.add('hidden');
      return;
    }
    const f = body.factoid;
    dom.hcBadge.textContent = `OUTER FACTOID · ${(body.domain || 'NEIGHBOR').toUpperCase()}`;
    dom.hcPower.textContent = `COMET e=${(body.eccentricity || 0.62).toFixed(2)}`;
    dom.hcTitle.textContent = `✦ ${body.name}`;
    dom.hcSummary.textContent = f.fact || 'Grazing outer-orbit factoid from a neighboring domain.';

    dom.hcAttrs.innerHTML = '';
    const fAttrs = [
      'OUTER ORBIT',
      body.domain || 'Neighbor Domain',
      body.bundleName,
    ].filter(Boolean);
    for (const a of fAttrs) {
      const span = document.createElement('span');
      span.className = 'hc-attr';
      span.textContent = a;
      dom.hcAttrs.appendChild(span);
    }

    if (f.bridgeNote) {
      dom.hcTransmute.textContent = `⚡ ${f.bridgeNote}`;
      dom.hcTransmute.classList.remove('hidden');
    } else {
      dom.hcTransmute.classList.add('hidden');
    }
  } else {
    const [bundleId, sporeId] = state.hoveredKey.split('::');
    const bundle = getBundleById(bundleId);
    const entity = bundle?.spores.find((s) => s['@id'] === sporeId);
    if (!bundle || !entity) {
      dom.hoverCard.classList.add('hidden');
      return;
    }

    const role = entity['sporos:role'] || 'source';
    const weight = typeof entity['sporos:weight'] === 'number' ? entity['sporos:weight'] : 0.6;
    const cluster = entity['sporos:cluster'] || 'general';
    const clusterLabel = bundle.manifest['sporos:clusters']?.[cluster]?.label || cluster;
    const layer = entity['sporos:layer'] || 'deterministic';

    const linkedBridges = state.resolved.bridges.filter(
      (br) => br.fromKey === state.hoveredKey || br.toKey === state.hoveredKey
    );
    const internalCount = (entity['sporos:relations'] || []).filter((r) => !r.targetBundle).length;

    dom.hcBadge.textContent = `${role} · ${clusterLabel}`;
    dom.hcPower.textContent = `PWR ${Math.round(weight * 100)}`;
    dom.hcTitle.textContent = entity.name || sporeId;
    dom.hcSummary.textContent = entity['sporos:summary'] || 'Click to open the full knowledge brief.';

    dom.hcAttrs.innerHTML = '';
    const attrs = [
      layer.toUpperCase(),
      entity['sporos:trailOrder'] ? `TRAIL #${entity['sporos:trailOrder']}` : null,
      `${internalCount + linkedBridges.length} LINK${internalCount + linkedBridges.length === 1 ? '' : 'S'}`,
      state.bundles.length > 1 ? bundle.rootEntity.name : null,
    ].filter(Boolean);
    for (const a of attrs) {
      const span = document.createElement('span');
      span.className = 'hc-attr';
      span.textContent = a;
      dom.hcAttrs.appendChild(span);
    }

    if (linkedBridges.length > 0) {
      const br = linkedBridges[0];
      dom.hcTransmute.textContent = `⚡ ${br.transmutation || `${br.relationType} → ${br.toSporeName}`}`;
      dom.hcTransmute.classList.remove('hidden');
    } else {
      dom.hcTransmute.classList.add('hidden');
    }
  }

  // Position smartly beside cursor without colliding with edges or open drawer
  const cardW = 282;
  const cardH = 210;
  const drawerOpen = !dom.readerDrawer.classList.contains('hidden');
  const maxRight = drawerOpen ? width - 488 : width - 16;
  let left = state.pointerScreenPos.x + 22;
  let top = state.pointerScreenPos.y - 24;
  if (left + cardW > maxRight) left = state.pointerScreenPos.x - cardW - 22;
  if (left < 16) left = 16;
  if (top + cardH > height - 20) top = height - cardH - 20;
  if (top < 74) top = 74;

  dom.hoverCard.style.left = `${Math.round(left)}px`;
  dom.hoverCard.style.top = `${Math.round(top)}px`;
  dom.hoverCard.classList.remove('hidden');
}

// ============================================================================
// View Mode, Trail, Focus & Drawer
// ============================================================================
function syncCosmosHud() {
  dom.cosmosControls.classList.toggle('hidden', state.view !== 'cosmos');
  dom.btnEngineWebgl.classList.toggle('active', cosmos.engine === 'webgl2');
  dom.btnEngine2d.classList.toggle('active', cosmos.engine === 'canvas2d');
  dom.btnCosmosOrbit.classList.toggle('active', state.cosmosDragMode === 'orbit');
  dom.btnCosmosPan.classList.toggle('active', state.cosmosDragMode === 'pan');
  if (!cosmos.webglAvailable) {
    dom.btnEngineWebgl.disabled = true;
    dom.btnEngineWebgl.title = 'WebGL2 unavailable on this GPU — using Canvas2D 3D';
  }
  dom.btnCosmosPause.textContent = cosmos.paused ? '▶ Orbits' : '⏸ Orbits';
  dom.btnCosmosPause.classList.toggle('active', cosmos.paused);
  if (glCanvas) {
    glCanvas.style.display = (state.view === 'cosmos' && cosmos.engine === 'webgl2') ? 'block' : 'none';
  }
  dom.tabletopHint.textContent = state.view === 'cosmos'
    ? 'Drag to Orbit · Space/Shift+Drag, Pan mode, or two-finger scroll to Pan 3D · Pinch or +/- to Zoom · Double-tap blank space for Whiteboard'
    : 'Drag or two-finger scroll to pan · Pinch or +/- to zoom · Double-tap blank space for Whiteboard note · Press X for X-Ray';
}

function setView(mode, { silent = false, keepCamera = false } = {}) {
  state.view = mode;
  dom.btnViewSpill.classList.toggle('active', mode === 'spill');
  dom.btnViewCards.classList.toggle('active', mode === 'cards');
  dom.btnViewOverworld.classList.toggle('active', mode === 'overworld');
  dom.btnViewCosmos.classList.toggle('active', mode === 'cosmos');
  dom.btnViewRelations.classList.toggle('active', mode === 'relations');
  syncCosmosHud();

  if (!keepCamera && !state.selectedKey) {
    if (mode === 'cosmos') {
      cosmos.resetCamera(state.bundles.length);
    } else if (mode === 'cards') {
      state.camera.targetX = 0;
      state.camera.targetY = 20;
      state.camera.targetZoom = state.bundles.length > 1 ? 0.72 : 0.92;
    } else if (mode === 'overworld') {
      state.camera.targetX = 0;
      state.camera.targetY = 6;
      state.camera.targetZoom = state.bundles.length > 1 ? 0.72 : 0.88;
    } else if (mode === 'relations') {
      state.camera.targetX = 0;
      state.camera.targetY = 16;
      state.camera.targetZoom = state.bundles.length >= 3 ? 0.82 : 0.96;
    } else {
      state.camera.targetX = 0;
      state.camera.targetY = 0;
      state.camera.targetZoom = state.bundles.length > 1 ? 0.85 : 1.0;
    }
  }

  if (!silent) {
    logLanPacket('sync.camera', {
      x: Math.round(state.camera.targetX),
      y: Math.round(state.camera.targetY),
      zoom: Number(state.camera.targetZoom.toFixed(2)),
      view: mode,
    });
  }
  updateTransmutationBar();
}

function setXray(enabled) {
  state.xray = enabled;
  dom.btnXray.classList.toggle('btn-xray-active', enabled);
  dom.xrayPanel.classList.toggle('hidden', !enabled);
  dom.tabletopHint.style.display = enabled ? 'none' : '';
  if (enabled) updateXrayPanel();
  updateTransmutationBar();
}

function updateTrailLabel() {
  const total = state.trailNodes.length;
  const current = state.trailIndex >= 0 ? state.trailIndex + 1 : 0;
  dom.trailLabel.textContent = `Trail ${current}/${total}`;
}

function focusSpore(sporeId, { bundleId = null, zoom = 1.05, openCard = true } = {}) {
  const targetBundle = bundleId ? getBundleById(bundleId) : getActiveBundle();
  if (!targetBundle) return;
  const entity = targetBundle.spores.find((s) => s['@id'] === sporeId);
  if (!entity) return;

  const key = sporeKey(targetBundle.bundleId, sporeId);
  state.selectedKey = key;
  state.selectedBridgeId = null;
  dom.hoverCard.classList.add('hidden');
  cardsView.bringToFront(key);

  const tIdx = state.trailNodes.findIndex((t) => t.bundleId === targetBundle.bundleId && t.entity['@id'] === sporeId);
  if (tIdx >= 0) {
    state.trailIndex = tIdx;
    updateTrailLabel();
  }

  const drawerShift = openCard ? -Math.min(220, width * 0.175) : 0;
  if (state.view === 'cosmos') {
    cosmos.flyToBody(key);
  } else if (state.view === 'cards') {
    const c = cardsView.cardByKey.get(key);
    if (c) {
      const z = openCard ? Math.max(1.16, Math.min(zoom, 1.24)) : Math.min(zoom, 1.0);
      state.camera.targetZoom = z;
      state.camera.targetX = -(c.x + c.w / 2) * z + drawerShift;
      state.camera.targetY = -(c.y + c.h / 2) * z;
    }
  } else if (state.view === 'relations') {
    const rr = relations.rowRects.get(key);
    if (rr && openCard) {
      const z = Math.min(state.camera.targetZoom, 0.94);
      state.camera.targetZoom = z;
      state.camera.targetX = -(rr.x + rr.w / 2) * z + drawerShift;
      state.camera.targetY = -(rr.y + rr.h / 2) * z;
    }
  } else if (state.view === 'overworld') {
    const lm = overworld.landmarkByKey.get(key) || overworld.landmarkById.get(sporeId);
    if (lm) {
      const z = Math.min(zoom, 0.95);
      state.camera.targetZoom = z;
      state.camera.targetX = -lm.x * z + drawerShift;
      state.camera.targetY = -lm.y * z;
    }
  } else {
    const node = physics.nodeByKey.get(key);
    if (node) {
      state.camera.targetZoom = zoom;
      state.camera.targetX = -node.x * zoom + drawerShift;
      state.camera.targetY = -node.y * zoom;
    }
  }

  if (openCard) openDrawerForSpore(targetBundle, entity);
  logLanPacket('sync.focus', { bundleId: targetBundle.bundleId, sporeId, trailStep: entity['sporos:trailOrder'] ?? null });
  updateXrayPanel();
  updateTransmutationBar();
}

function openDrawerForSpore(bundle, entity) {
  const id = entity['@id'];
  const key = sporeKey(bundle.bundleId, id);
  const rawMd = (bundle.getText(id) || '').replace(/^#\s+[^\n]+\n+/, '');
  const entry = bundle.entries.get(id);
  const layer = entity['sporos:layer'] || 'deterministic';

  const att = bundle.audit?.attestationBySporeId?.get(id) || null;
  const stewardTag = att?.status === 'human-verified'
    ? { text: 'Steward Verified ✓', cls: 'deterministic' }
    : att?.status === 'stale'
      ? { text: 'Stale Attestation ⚠', cls: 'probabilistic' }
      : bundle.audit?.enforceClassroom
        ? { text: 'Unattested ⚠', cls: 'probabilistic' }
        : null;

  const sporeProfileNotes = getSporeNotesFor(bundle, id);

  dom.drawerMeta.innerHTML = '';
  const tags = [
    { text: bundle.rootEntity.name || bundle.bundleId, cls: '' },
    { text: entity['sporos:role'] || 'spore', cls: '' },
    { text: `PWR ${Math.round((entity['sporos:weight'] ?? 0.5) * 100)}`, cls: '' },
    { text: layer, cls: layer },
    stewardTag,
    sporeProfileNotes.length > 0 ? { text: `✎ ${sporeProfileNotes.length} Profile Note${sporeProfileNotes.length === 1 ? '' : 's'}`, cls: 'human' } : null,
    entry ? { text: `${entry.method === 0 ? 'STORE' : 'DEFLATE'} · ${(entry.uncompressedSize / 1024).toFixed(1)} KB`, cls: '' } : null,
  ].filter(Boolean);

  for (const t of tags) {
    const span = document.createElement('span');
    span.className = `tag ${t.cls}`.trim();
    span.textContent = t.text;
    dom.drawerMeta.appendChild(span);
  }

  dom.drawerTitle.textContent = entity.name || id;
  dom.drawerBody.innerHTML = renderMarkdown(rawMd);

  if (att && (att.rationale || att.status === 'stale')) {
    const box = document.createElement('div');
    const isWarn = att.status !== 'human-verified';
    box.className = `steward-note ${isWarn ? 'warn' : ''}`.trim();

    const hdr = document.createElement('div');
    hdr.className = 'steward-note-header';
    const stewardName = bundle.audit?.steward?.name || att.stewardId || 'Steward';
    const leftLbl = document.createElement('span');
    leftLbl.textContent = isWarn
      ? `Steward Review (${att.status})`
      : `Steward's Note`;
    const rightLbl = document.createElement('span');
    rightLbl.textContent = isWarn ? 'Hash Drift / Pending' : `Verified by ${stewardName}`;
    hdr.appendChild(leftLbl);
    hdr.appendChild(rightLbl);
    box.appendChild(hdr);

    if (att.rationale) {
      const p = document.createElement('p');
      p.className = 'steward-note-body';
      p.textContent = att.rationale;
      box.appendChild(p);
    }

    if (att.comprehensionCheck && att.comprehensionCheck.status === 'passed') {
      const det = document.createElement('details');
      det.className = 'steward-check';
      const sum = document.createElement('summary');
      sum.textContent = '✓ AI Audited — Steward Comprehension Check';
      det.appendChild(sum);
      const qa = document.createElement('div');
      qa.className = 'steward-check-qa';
      const qEl = document.createElement('div');
      qEl.textContent = `Q: ${att.comprehensionCheck.prompt}`;
      const aEl = document.createElement('div');
      aEl.textContent = `A: ${att.comprehensionCheck.humanResponse}`;
      qa.appendChild(qEl);
      qa.appendChild(aEl);
      det.appendChild(qa);
      box.appendChild(det);
    }

    dom.drawerBody.prepend(box);
  }

  renderSporeProfileNotes(bundle, id);

  dom.drawerLinks.innerHTML = '';
  const chips = [];

  for (const rel of entity['sporos:relations'] || []) {
    if (rel.targetBundle) {
      const peer = getBundleById(rel.targetBundle);
      const targetSpore = peer?.spores.find((s) => s['@id'] === rel.target);
      chips.push({
        crossBundle: true,
        label: `⚡ ${rel.type} → ${peer ? (targetSpore?.name || rel.target) : `Unlock ${rel.targetBundle}`}`,
        onClick: async () => {
          stopAttractMode();
          if (peer) {
            focusSpore(rel.target, { bundleId: peer.bundleId });
          } else {
            const cat = (bundle.linkedBundles || []).find((lb) => lb.bundleId === rel.targetBundle);
            if (cat) {
              await loadCompanionPortal({ ...cat, sourceBundleId: bundle.bundleId });
              focusSpore(rel.target, { bundleId: rel.targetBundle });
            }
          }
        },
      });
    } else {
      const target = bundle.spores.find((s) => s['@id'] === rel.target);
      chips.push({
        crossBundle: false,
        label: `${rel.type} → ${target?.name || rel.target}`,
        onClick: () => { stopAttractMode(); focusSpore(rel.target, { bundleId: bundle.bundleId }); },
      });
    }
  }

  for (const br of state.resolved.bridges) {
    if (br.toKey === key) {
      chips.push({
        crossBundle: true,
        label: `← ${br.fromBundleName}: ${br.fromSporeName}`,
        onClick: () => { stopAttractMode(); focusSpore(br.fromSporeId, { bundleId: br.fromBundleId }); },
      });
    }
  }

  for (const other of bundle.spores) {
    for (const rel of other['sporos:relations'] || []) {
      if (!rel.targetBundle && rel.target === id) {
        chips.push({
          crossBundle: false,
          label: `← ${rel.type}: ${other.name || other['@id']}`,
          onClick: () => { stopAttractMode(); focusSpore(other['@id'], { bundleId: bundle.bundleId }); },
        });
      }
    }
  }

  if (chips.length === 0) {
    dom.drawerLinks.style.display = 'none';
  } else {
    dom.drawerLinks.style.display = 'flex';
    for (const c of chips) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `link-chip ${c.crossBundle ? 'cross-bundle' : ''}`.trim();
      btn.textContent = c.label;
      btn.addEventListener('click', c.onClick);
      dom.drawerLinks.appendChild(btn);
    }
  }

  dom.readerDrawer.classList.remove('hidden');
}

function openDrawerForDraft(draft) {
  dom.drawerProfileNotes.classList.add('hidden');
  dom.drawerMeta.innerHTML = `<span class="tag human">SIDE-CAR DRAFT SPORE</span><span class="tag">.sporos.notes</span>`;
  dom.drawerTitle.textContent = draft.title || 'Draft Spore';
  const svgMarkup = (draft.svgPaths && draft.svgPaths.length > 0)
    ? `<svg viewBox="0 0 420 140" style="width:100%;height:140px;background:#0e0c0a;border-radius:8px;border:1px solid rgba(236,224,206,0.12);margin-top:0.8rem;">${
        draft.svgPaths.map((p) => `<path d="${p.d}" fill="none" stroke="${p.stroke || '#e5a246'}" stroke-width="${p.strokeWidth || 2.5}" stroke-linecap="round" stroke-linejoin="round"/>`).join('')
      }</svg>`
    : '';
  dom.drawerBody.innerHTML = `${renderMarkdown(draft.body || '*No text note attached.*')}${svgMarkup}`;
  dom.drawerLinks.style.display = 'flex';
  dom.drawerLinks.innerHTML = '';

  const simBtn = document.createElement('button');
  simBtn.type = 'button';
  simBtn.className = 'link-chip';
  simBtn.textContent = 'Flick to Teacher Review Tray (Simulate LAN)';
  simBtn.addEventListener('click', () => {
    logLanPacket('note.submit', { noteId: draft.id, title: draft.title, strokes: draft.svgPaths?.length || 0 });
    showToast('Simulated note.submit sent to Teacher Review Tray (see X-Ray → LAN)');
  });
  dom.drawerLinks.appendChild(simBtn);
  dom.readerDrawer.classList.remove('hidden');
}

function openDrawerForFactoid(body) {
  const f = body.factoid;
  if (!f) return;
  state.selectedKey = body.key;
  state.selectedBridgeId = null;
  dom.hoverCard.classList.add('hidden');
  dom.drawerProfileNotes.classList.add('hidden');

  dom.drawerMeta.innerHTML = '';
  const tags = [
    { text: 'OUTER-ORBIT FACTOID', cls: 'human' },
    { text: body.domain || 'Neighboring Domain', cls: '' },
    { text: `ECCENTRICITY e=${(body.eccentricity || 0.62).toFixed(2)}`, cls: '' },
    { text: body.bundleName || body.bundleId, cls: '' },
  ];
  for (const t of tags) {
    const span = document.createElement('span');
    span.className = `tag ${t.cls}`.trim();
    span.textContent = t.text;
    dom.drawerMeta.appendChild(span);
  }

  dom.drawerTitle.textContent = `✦ ${body.name}`;

  const bundle = getBundleById(body.bundleId);
  const targetEntity = body.targetSpore ? bundle?.spores.find((s) => s['@id'] === body.targetSpore) : null;
  const mdParts = [
    `> **Why it orbits the outer edge:** This impactful factoid belongs primarily to **${body.domain || 'a neighboring discipline'}**, but its eccentric trajectory dips right into the gravitational neighborhood of **${body.bundleName}** without living wholly inside its solar system.`,
    '',
    f.fact || '',
  ];
  if (f.bridgeNote) {
    mdParts.push('', '### Why This Connection Matters', '', f.bridgeNote);
  }
  dom.drawerBody.innerHTML = renderMarkdown(mdParts.join('\n'));

  dom.drawerLinks.innerHTML = '';
  if (targetEntity) {
    dom.drawerLinks.style.display = 'flex';
    const jumpBtn = document.createElement('button');
    jumpBtn.type = 'button';
    jumpBtn.className = 'link-chip cross-bundle';
    jumpBtn.textContent = `Jump to Grazed Spore: ${targetEntity.name || targetEntity['@id']} →`;
    jumpBtn.addEventListener('click', () => {
      stopAttractMode();
      focusSpore(targetEntity['@id'], { bundleId: body.bundleId });
    });
    dom.drawerLinks.appendChild(jumpBtn);
  } else {
    dom.drawerLinks.style.display = 'none';
  }

  dom.readerDrawer.classList.remove('hidden');
  updateXrayPanel();
  updateTransmutationBar();
}

function closeDrawer() {
  state.selectedKey = null;
  state.selectedBridgeId = null;
  dom.readerDrawer.classList.add('hidden');
  updateXrayPanel();
  updateTransmutationBar();
}

// ============================================================================
// Transmutation Callout Bar
// ============================================================================
function updateTransmutationBar() {
  if (state.attractActive || state.xray) {
    dom.transmutationBar.classList.add('hidden');
    dom.tabletopHint.style.display = state.xray ? 'none' : '';
    return;
  }
  const activeBridgeId = state.hoveredBridgeId || state.selectedBridgeId;
  const activeKey = state.hoveredKey || state.selectedKey;

  let bridge = null;
  if (activeBridgeId) {
    bridge = state.resolved.bridges.find((b) => b.id === activeBridgeId) || null;
  } else if (activeKey) {
    bridge = state.resolved.bridges.find((b) => b.fromKey === activeKey || b.toKey === activeKey) || null;
  }

  if (!bridge) {
    dom.transmutationBar.classList.add('hidden');
    dom.tabletopHint.style.display = '';
    return;
  }

  const badge = bridge.status === 'exact-hash' ? 'EXACT HASH BRIDGE' :
                bridge.status === 'version-compatible' ? 'VERSION-COMPATIBLE' :
                'LINKED PORTAL';
  dom.transmutationRoute.textContent = `${bridge.fromSporeName}  —[${bridge.relationType}]→  ${bridge.toSporeName}  ·  ${badge}`;
  dom.transmutationText.textContent = bridge.transmutation || bridge.label;
  dom.transmutationBar.classList.remove('hidden');
  dom.tabletopHint.style.display = 'none';
}

// ============================================================================
// Arcade Attract Mode (attract.json)
// ============================================================================
function beginAttractMode() {
  const active = getActiveBundle();
  if (!active?.attract) return;
  dismissTitleScreen();
  dom.hoverCard.classList.add('hidden');
  state.attractActive = true;
  state.attractStart = performance.now();
  state.attractFiredSteps.clear();
  state.highlightTether = null;
  dom.transmutationBar.classList.add('hidden');
  dom.attractBanner.classList.remove('hidden');
  dom.attractCaption.textContent = 'ATTRACT MODE — Live engine choreography from attract.json';
  logLanPacket('sync.attract', { loopOffsetMs: 0, running: true });
}

function stopAttractMode() {
  if (!state.attractActive) return;
  state.attractActive = false;
  state.highlightTether = null;
  dom.attractBanner.classList.add('hidden');
  if (physics.gathered) physics.ejectFromSeed();
}

function tickAttractMode(now) {
  const active = getActiveBundle();
  if (state.titleVisible && active?.attract) {
    const timeout = active.attract.idleTimeoutMs || 12000;
    const elapsed = now - state.titleIdleStart;
    const pct = Math.min(100, (elapsed / timeout) * 100);
    const secs = Math.max(0, Math.ceil((timeout - elapsed) / 1000));
    dom.countdownFill.style.width = `${pct}%`;
    dom.countdownLabel.textContent = `Attract Mode crossfade in ${secs}s…`;
    if (elapsed >= timeout) beginAttractMode();
    return;
  }

  if (!state.attractActive || !active?.attract) return;
  const script = active.attract;
  const elapsed = now - state.attractStart;
  const loopOffset = elapsed % script.loopDurationMs;

  if (elapsed >= script.loopDurationMs) {
    state.attractStart = now - loopOffset;
    state.attractFiredSteps.clear();
  }

  script.steps.forEach((step, idx) => {
    if (loopOffset >= step.atMs && !state.attractFiredSteps.has(idx)) {
      state.attractFiredSteps.add(idx);
      if (step.caption) dom.attractCaption.textContent = step.caption;

      if (step.action === 'ejectSeed') {
        closeDrawer();
        setView('spill', { silent: true });
        setXray(false);
        state.camera.targetX = 0;
        state.camera.targetY = 0;
        state.camera.targetZoom = 1;
        physics.ejectFromSeed();
      } else if (step.action === 'focusSpore' && step.target) {
        focusSpore(step.target, { bundleId: active.bundleId, zoom: step.zoom || 1.12, openCard: true });
      } else if (step.action === 'clearFocus') {
        closeDrawer();
        state.highlightTether = null;
        state.camera.targetX = 0;
        state.camera.targetY = 0;
        state.camera.targetZoom = 1;
      } else if (step.action === 'highlightTether') {
        state.highlightTether = {
          from: sporeKey(active.bundleId, step.from),
          to: sporeKey(active.bundleId, step.to),
        };
      } else if (step.action === 'setView' && step.mode) {
        setView(step.mode);
      } else if (step.action === 'toggleXRay') {
        setXray(Boolean(step.enabled));
        if (step.enabled && step.durationMs) {
          setTimeout(() => { if (state.attractActive) setXray(false); }, step.durationMs);
        }
      } else if (step.action === 'gatherToSeed') {
        closeDrawer();
        setXray(false);
        state.highlightTether = null;
        state.camera.targetX = 0;
        state.camera.targetY = 0;
        state.camera.targetZoom = 1;
        physics.gatherToSeed();
      }
    }
  });
}

// ============================================================================
// Glass-Box X-Ray Inspector Panel
// ============================================================================
function updateXrayPanel() {
  if (!state.xray) return;
  const active = getActiveBundle();
  if (!active) return;

  dom.xrayActions.classList.toggle('hidden', state.xrayTab !== 'audit');

  if (state.xrayTab === 'node') {
    const key = state.hoveredKey || state.selectedKey;
    if (key && key.startsWith('factoid::')) {
      const fBody = cosmos.bodyByKey.get(key);
      dom.xrayContent.textContent = fBody
        ? `// Outer-Orbit Factoid Comet (${fBody.bundleId})\n// pos=(${fBody.x.toFixed(1)}, ${fBody.y.toFixed(1)}, ${fBody.z.toFixed(1)}) e=${(fBody.eccentricity || 0.62).toFixed(2)}\n\n` + JSON.stringify(fBody.factoid, null, 2)
        : JSON.stringify(active.rootEntity, null, 2);
      return;
    }
    const node = key ? physics.nodeByKey.get(key) : null;
    const entity = node ? node.entity : active.rootEntity;
    const vecLine = node
      ? `// Live Physics Forces (${node.bundleId})\n// pos=(${node.x.toFixed(1)}, ${node.y.toFixed(1)}) vel=(${node.vx.toFixed(2)}, ${node.vy.toFixed(2)})\n// gravity=(${node.forces.gx.toFixed(2)}, ${node.forces.gy.toFixed(2)}) spring=(${node.forces.sx.toFixed(2)}, ${node.forces.sy.toFixed(2)})\n\n`
      : '';
    dom.xrayContent.textContent = vecLine + JSON.stringify(entity, null, 2);
  } else if (state.xrayTab === 'audit') {
    const ordered = [active, ...state.bundles.filter((b) => b.bundleId !== active.bundleId)];
    const reports = ordered.map((b) => {
      const localPasskey = state.passkeyCoSeals.get(b.rootHash) || null;
      return {
        bundleId: b.bundleId,
        name: b.rootEntity.name || b.filename,
        cryptographicSeal: {
          status: b.sealReport?.status || 'unsigned',
          quantumSafe: Boolean(b.sealReport?.quantumSafe),
          pinnedInstitution: b.sealReport?.pinned ? state.trustedInstitution : null,
          verifyMs: b.sealReport?.verifyMs ?? 0,
          sealBroken: Boolean(b.sealBroken),
          failureReasons: b.sealFailureReasons || [],
          signatures: [
            ...(b.sealReport?.signatures || []),
            ...(localPasskey ? [{
              algorithm: localPasskey.algorithm,
              quantumSafe: false,
              keyId: localPasskey.keyId,
              signer: localPasskey.signer,
              verified: true,
              pinned: false,
              sessionPasskeyCoSeal: true,
            }] : []),
          ],
        },
        audience: b.audit?.audience || 'personal',
        gradeLevel: b.audit?.gradeLevel || null,
        steward: b.audit?.steward || null,
        stewardStatus: b.audit?.stewardStatus || 'unattested',
        classroomGatePassed: b.audit?.classroomGatePassed ?? true,
        completenessGrade: b.audit ? `${b.audit.grade} (${b.audit.score}/100)` : null,
        pillars: b.audit?.pillars || null,
        learningObjectives: b.audit?.learningObjectives || [],
        gaps: b.audit?.gaps || [],
        gateErrors: b.audit?.gateErrors || [],
        spores: (b.audit?.sporeStatuses || []).map((s) => ({
          sporeId: s.sporeId,
          layer: s.layer,
          status: s.status,
          sha256Fresh: s.fresh,
          aiComprehension: s.comprehensionCheck?.status || null,
        })),
      };
    });
    dom.xrayContent.textContent = JSON.stringify(ordered.length === 1 ? reports[0] : reports, null, 2);
  } else if (state.xrayTab === 'bridges') {
    dom.xrayContent.textContent = JSON.stringify({
      openBundles: state.bundles.map((b) => ({ bundleId: b.bundleId, name: b.rootEntity.name, rootHash: b.rootHash })),
      lazyLoadPortals: state.resolved.unloadedPortals.map((p) => ({
        bundleId: p.bundleId,
        name: p.name,
        embeddedInZip: p.hasEmbedded,
      })),
      foreignKeyBridges: state.resolved.bridges.map((br) => ({
        from: `${br.fromBundleId}::${br.fromSporeId}`,
        relation: br.relationType,
        to: `${br.toBundleId}::${br.toSporeId}`,
        resolution: br.status,
      })),
    }, null, 2);
  } else if (state.xrayTab === 'container') {
    dom.xrayContent.textContent = JSON.stringify({
      activeBundle: active.filename,
      bundleId: active.bundleId,
      sizeBytes: active.totalBytes,
      rootHash: active.rootHash,
      integrityStatus: active.integrityStatus,
      sealStatus: active.sealReport?.status || 'unsigned',
      activeUserProfile: getActiveProfile(),
      zipEntries: active.stats,
      loadedWorkspaceCount: state.bundles.length,
      cosmos3D: cosmos.getTelemetry(),
    }, null, 2);
  } else if (state.xrayTab === 'provenance') {
    const allProv = state.bundles.flatMap((b) => b.provenance.map((p) => ({ bundle: b.bundleId, ...p })));
    dom.xrayContent.textContent = JSON.stringify(allProv, null, 2);
  } else if (state.xrayTab === 'lan') {
    dom.xrayContent.textContent = JSON.stringify({
      protocol: '_sporos._tcp.local (v0.4 hash-matched mDNS + Local AI Hub)',
      activeHash: active.rootHash,
      recentFrames: state.lanLog,
    }, null, 2);
  }
}

// ============================================================================
// User Profile Sidecar Notes (.sporos.notes v0.4) — Linked by Spore at Load Time
// ============================================================================
function getActiveProfile() {
  return state.profiles.find((p) => p.id === state.activeProfileId) || state.profiles[0];
}

function profileStorageKey(profileId, bundleId) {
  return `sporos.profile.v04.${profileId}.${bundleId || 'default'}`;
}

function getDefaultSeedSporeNotes(profileId, bundleId) {
  if (bundleId === 'sporos:everyday-geometry') {
    if (profileId === 'student-alex') {
      return [
        {
          id: 'seed-alex-1',
          sporeId: 'corpus/solar_panel_tilt.md',
          body: 'Shop lab reminder: test 40° vs 55° tilt on the portable PV rig during Friday carpentry/electrical lab.',
          createdAt: '2026-12-26T18:00:00Z',
        },
        {
          id: 'seed-alex-2',
          sporeId: 'corpus/roof_framing_and_stairs.md',
          body: 'Used the 3-4-5 tape trick on my shed base frame—saved 20 minutes vs hunting for a framing square.',
          createdAt: '2026-12-26T18:05:00Z',
        },
      ];
    }
    if (profileId === 'instructor-rivera') {
      return [
        {
          id: 'seed-rivera-1',
          sporeId: 'corpus/solar_panel_tilt.md',
          body: 'Instructor cue: ask students to estimate cos(60°) mentally (= 0.5) before pulling out calculators.',
          createdAt: '2026-12-26T17:30:00Z',
        },
      ];
    }
  }
  return [];
}

function loadProfileSidecarForBundle(profileId, bundle) {
  if (!bundle) return { sporeNotes: [], draftSpores: [] };
  const key = profileStorageKey(profileId, bundle.bundleId);
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        sporeNotes: Array.isArray(parsed.sporeNotes) ? parsed.sporeNotes : [],
        draftSpores: Array.isArray(parsed.draftSpores) ? parsed.draftSpores : [],
      };
    }
  } catch { /* ignore */ }
  return {
    sporeNotes: getDefaultSeedSporeNotes(profileId, bundle.bundleId),
    draftSpores: [],
  };
}

function saveProfileSidecarForBundle(profileId, bundle, data) {
  if (!bundle) return;
  const key = profileStorageKey(profileId, bundle.bundleId);
  try {
    localStorage.setItem(key, JSON.stringify({
      schemaVersion: '0.4',
      bundleId: bundle.bundleId,
      targetRootHash: bundle.rootHash,
      profile: getActiveProfile(),
      updatedAt: new Date().toISOString(),
      sporeNotes: data.sporeNotes || [],
      draftSpores: data.draftSpores || [],
    }));
  } catch { /* ignore */ }
}

function loadActiveProfileSidecar(bundle) {
  const data = loadProfileSidecarForBundle(state.activeProfileId, bundle);
  state.sporeNotes = data.sporeNotes;
  state.draftSpores = data.draftSpores;
  updateNotesBadgeCount();
}

function saveLocalSidecar() {
  const active = getActiveBundle();
  if (!active) return;
  saveProfileSidecarForBundle(state.activeProfileId, active, {
    sporeNotes: state.sporeNotes,
    draftSpores: state.draftSpores,
  });
  updateNotesBadgeCount();
}

function updateNotesBadgeCount() {
  dom.notesCount.textContent = String(state.sporeNotes.length + state.draftSpores.length);
}

function getSporeNotesFor(bundle, sporeId) {
  if (!bundle) return [];
  const data = bundle.bundleId === state.activeBundleId
    ? { sporeNotes: state.sporeNotes }
    : loadProfileSidecarForBundle(state.activeProfileId, bundle);
  return data.sporeNotes.filter((n) => n.sporeId === sporeId);
}

function renderSporeProfileNotes(bundle, sporeId) {
  const profile = getActiveProfile();
  dom.drawerProfileNotes.classList.remove('hidden');
  dom.pnHeading.textContent = `${profile.name} — Notes on This Spore`;
  dom.pnList.innerHTML = '';

  const notes = getSporeNotesFor(bundle, sporeId);
  if (notes.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'pn-empty';
    empty.textContent = `No personal notes from ${profile.name} on this spore yet.`;
    dom.pnList.appendChild(empty);
  } else {
    for (const note of notes) {
      const row = document.createElement('div');
      row.className = 'pn-item';
      const txt = document.createElement('span');
      txt.textContent = note.body;
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'pn-item-del';
      del.title = 'Remove personal note';
      del.textContent = '✕';
      del.addEventListener('click', () => {
        const current = loadProfileSidecarForBundle(state.activeProfileId, bundle);
        current.sporeNotes = current.sporeNotes.filter((n) => n.id !== note.id);
        saveProfileSidecarForBundle(state.activeProfileId, bundle, current);
        if (bundle.bundleId === state.activeBundleId) {
          state.sporeNotes = current.sporeNotes;
          updateNotesBadgeCount();
        }
        renderSporeProfileNotes(bundle, sporeId);
      });
      row.appendChild(txt);
      row.appendChild(del);
      dom.pnList.appendChild(row);
    }
  }
  dom.pnInput.value = '';
  dom.pnInput.dataset.bundleId = bundle.bundleId;
  dom.pnInput.dataset.sporeId = sporeId;
}

function renderProfileSelect() {
  dom.profileSelect.innerHTML = '';
  for (const p of state.profiles) {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.name;
    if (p.id === state.activeProfileId) opt.selected = true;
    dom.profileSelect.appendChild(opt);
  }
}

function openWhiteboardAt(worldX, worldY) {
  state.panning = false;
  state.draggingNode = null;
  state.draggingCard = null;
  state.wbDrawing = false;
  state.pendingWbWorld = { x: worldX, y: worldY };
  state.wbPaths = [];
  dom.wbTitle.value = '';
  dom.wbBody.value = '';
  dom.wbSketch.innerHTML = '';
  dom.wbModal.classList.remove('hidden');
  setTimeout(() => dom.wbTitle.focus(), 30);
}
function closeWhiteboard() {
  state.wbDrawing = false;
  state.panning = false;
  state.draggingNode = null;
  state.draggingCard = null;
  if (document.activeElement && dom.wbModal.contains(document.activeElement)) {
    document.activeElement.blur();
  }
  dom.wbModal.classList.add('hidden');
}

dom.wbModal.addEventListener('click', (e) => {
  if (e.target === dom.wbModal) closeWhiteboard();
});

dom.wbSketch.addEventListener('pointerdown', (e) => {
  state.wbDrawing = true;
  dom.wbSketch.setPointerCapture(e.pointerId);
  const rect = dom.wbSketch.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * 420;
  const y = ((e.clientY - rect.top) / rect.height) * 140;
  state.wbCurrentD = `M ${x.toFixed(1)} ${y.toFixed(1)}`;
  const pathEl = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  pathEl.setAttribute('fill', 'none');
  pathEl.setAttribute('stroke', '#e5a246');
  pathEl.setAttribute('stroke-width', '2.5');
  pathEl.setAttribute('stroke-linecap', 'round');
  pathEl.setAttribute('stroke-linejoin', 'round');
  pathEl.setAttribute('d', state.wbCurrentD);
  dom.wbSketch.appendChild(pathEl);
});
dom.wbSketch.addEventListener('pointermove', (e) => {
  if (!state.wbDrawing) return;
  const rect = dom.wbSketch.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * 420;
  const y = ((e.clientY - rect.top) / rect.height) * 140;
  state.wbCurrentD += ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
  const last = dom.wbSketch.lastElementChild;
  if (last) last.setAttribute('d', state.wbCurrentD);
});
dom.wbSketch.addEventListener('pointerup', (e) => {
  try { dom.wbSketch.releasePointerCapture(e.pointerId); } catch {}
  if (!state.wbDrawing) return;
  state.wbDrawing = false;
  if (state.wbCurrentD) state.wbPaths.push({ d: state.wbCurrentD, stroke: '#e5a246', strokeWidth: 2.5 });
});
dom.wbSketch.addEventListener('pointercancel', (e) => {
  try { dom.wbSketch.releasePointerCapture(e.pointerId); } catch {}
  state.wbDrawing = false;
});
dom.wbClearSketch.addEventListener('click', () => { state.wbPaths = []; dom.wbSketch.innerHTML = ''; });
dom.wbCancel.addEventListener('click', closeWhiteboard);
dom.wbSave.addEventListener('click', () => {
  const title = dom.wbTitle.value.trim() || `Note #${state.draftSpores.length + 1}`;
  state.draftSpores.push({
    id: `draft-${Date.now()}`,
    title,
    body: dom.wbBody.value.trim(),
    x: state.pendingWbWorld.x,
    y: state.pendingWbWorld.y,
    svgPaths: [...state.wbPaths],
    createdAt: new Date().toISOString(),
  });
  saveLocalSidecar();
  closeWhiteboard();
  showToast(`Saved "${title}" into ${getActiveProfile().name}'s local profile`);
});

dom.btnExportNotes.addEventListener('click', () => {
  const active = getActiveBundle();
  if (!active) return;
  const profile = getActiveProfile();
  const payload = {
    schemaVersion: '0.4',
    bundleId: active.bundleId,
    targetRootHash: active.rootHash,
    profile,
    updatedAt: new Date().toISOString(),
    sporeNotes: state.sporeNotes,
    draftSpores: state.draftSpores,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${active.filename}.${profile.id}.notes`;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast(`Exported ${state.sporeNotes.length} spore note(s) & ${state.draftSpores.length} whiteboard note(s) for ${profile.name}`);
});

// ============================================================================
// Spore Spill Renderer (Multi-Constellation + Lazy-Loading Horizon Portals)
// ============================================================================
function drawSporeSpill(timeMs) {
  const activeTheme = getActiveTheme();
  const isLight = activeTheme.mode === 'light';
  const pal = activeTheme.canvas;

  ctx.save();
  const grad = ctx.createRadialGradient(width / 2, height * 0.45, 40, width / 2, height * 0.45, Math.max(width, height) * 0.74);
  grad.addColorStop(0, pal.spillBg?.[0] || '#211c17');
  grad.addColorStop(0.55, pal.spillBg?.[1] || '#151210');
  grad.addColorStop(1, pal.spillBg?.[2] || '#0d0b0a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  ctx.translate(width / 2 + state.camera.x, height / 2 + state.camera.y);
  ctx.scale(state.camera.zoom, state.camera.zoom);

  const multi = physics.constellations.size > 1;
  for (const con of physics.constellations.values()) {
    ctx.save();
    ctx.strokeStyle = state.xray ? 'rgba(93, 168, 140, 0.28)' : (pal.spillRing || 'rgba(236, 224, 206, 0.05)');
    ctx.lineWidth = 1;
    ctx.setLineDash(state.xray ? [5, 5] : []);
    for (const r of (multi ? [100, 195] : [120, 230, 350])) {
      ctx.beginPath();
      ctx.arc(con.cx, con.cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (multi) {
      ctx.setLineDash([]);
      ctx.font = '700 10.5px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = con.color;
      ctx.fillText(con.label.toUpperCase(), con.cx, con.cy - 210);
    }
    ctx.restore();
  }

  // Internal + Live Cross-Bundle Bridges
  for (const edge of physics.edges) {
    const a = edge.source;
    const b = edge.target;
    const isHi =
      (state.highlightTether &&
        ((state.highlightTether.from === a.key && state.highlightTether.to === b.key) ||
         (state.highlightTether.to === a.key && state.highlightTether.from === b.key))) ||
      state.selectedKey === a.key || state.selectedKey === b.key ||
      state.hoveredKey === a.key || state.hoveredKey === b.key;

    const curveFactor = edge.crossBundle ? 0.16 : 0.08;
    const mx = (a.x + b.x) / 2 - (b.y - a.y) * curveFactor;
    const my = (a.y + b.y) / 2 + (b.x - a.x) * curveFactor;

    ctx.save();
    if (edge.crossBundle) ctx.setLineDash([7, 4]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(mx, my, b.x, b.y);
    ctx.strokeStyle = edge.crossBundle
      ? (isHi ? (pal.spillBridgeHi || '#f7d674') : (pal.spillBridge || 'rgba(229, 162, 70, 0.56)'))
      : (isHi ? (pal.spillEdgeHi || 'rgba(229, 162, 70, 0.78)') : (pal.spillEdge || 'rgba(236, 224, 206, 0.14)'));
    ctx.lineWidth = edge.crossBundle ? (isHi ? 2.8 : 1.9) : (isHi ? 2.1 : 1.25);
    ctx.stroke();
    ctx.restore();

    if (isHi) {
      ctx.font = '600 10px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = edge.crossBundle ? (pal.spillBridgeHi || '#f7d674') : (pal.spillLabelSel || '#f3c97d');
      ctx.fillText(edge.label, mx, my - 5);
    }
  }

  // Horizon tethers to unloaded syllabus portals
  for (const br of state.resolved.bridges) {
    if (br.status !== 'portal') continue;
    const a = physics.nodeByKey.get(br.fromKey);
    const p = state.spillPortals.find((sp) => sp.bundleId === br.toBundleId);
    if (!a || !p) continue;
    ctx.save();
    ctx.setLineDash([5, 6]);
    ctx.strokeStyle = 'rgba(107, 163, 190, 0.52)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.restore();
  }

  // Spore medallions
  const pulse = 0.5 + 0.5 * Math.sin(timeMs * 0.003);
  for (const node of physics.nodes) {
    const isSelected = state.selectedKey === node.key;
    const isHovered = state.hoveredKey === node.key;
    const hasFK = state.resolved.foreignKeys.has(node.key);
    const hasPK = state.resolved.referencedKeys.has(node.key);

    ctx.save();
    ctx.translate(node.x, node.y);

    if (state.xray && !node.isSeed) {
      drawVector(ctx, 0, 0, node.forces.gx * 34, node.forces.gy * 34, '#e5a246');
      drawVector(ctx, 0, 0, node.forces.sx * 48, node.forces.sy * 48, '#5da88c');
      drawVector(ctx, 0, 0, node.forces.rx * 28, node.forces.ry * 28, '#d9774a');
    }

    ctx.shadowColor = isLight ? 'rgba(30, 40, 60, 0.16)' : 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = isSelected ? 22 : 12;
    ctx.shadowOffsetY = 6;

    if (isSelected || node.isSeed) {
      ctx.beginPath();
      ctx.arc(0, 0, node.radius + (isSelected ? 7 : 5 + pulse * 3), 0, Math.PI * 2);
      ctx.strokeStyle = isSelected ? 'rgba(229, 162, 70, 0.78)' : 'rgba(229, 162, 70, 0.34)';
      ctx.lineWidth = isSelected ? 2.2 : 1.4;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(0, 0, node.radius, 0, Math.PI * 2);
    if (node.isSeed) {
      const sg = ctx.createRadialGradient(-10, -10, 4, 0, 0, node.radius);
      sg.addColorStop(0, '#f7d674');
      sg.addColorStop(0.55, '#e5a246');
      sg.addColorStop(1, '#8c511a');
      ctx.fillStyle = sg;
    } else {
      const ng = ctx.createRadialGradient(-8, -8, 2, 0, 0, node.radius);
      ng.addColorStop(0, isHovered || isSelected ? (pal.spillNodeHover || '#332d26') : (pal.spillNodeBg?.[0] || '#26211c'));
      ng.addColorStop(1, pal.spillNodeBg?.[1] || '#171411');
      ctx.fillStyle = ng;
    }
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.lineWidth = isSelected ? 2.4 : (isLight ? 2.0 : 1.5);
    ctx.strokeStyle = node.isSeed ? '#f9e39d' : node.color;
    ctx.stroke();

    if (!node.isSeed) {
      ctx.beginPath();
      ctx.arc(0, -4, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = node.color;
      ctx.fill();
    }

    ctx.font = node.isSeed ? '700 10.5px ui-monospace, SFMono-Regular, monospace' : '600 9.5px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = node.isSeed ? '#17120c' : (pal.spillNodeTag || '#d8cfc2');
    ctx.fillText(node.isSeed ? 'SEED' : (hasPK ? 'CORE' : hasFK ? 'LINK' : (node.role || '').toUpperCase()), 0, node.isSeed ? 4 : 11);

    if (node.trailOrder !== null && !multi) {
      ctx.beginPath();
      ctx.arc(node.radius * 0.72, -node.radius * 0.72, 10, 0, Math.PI * 2);
      ctx.fillStyle = pal.spillNodeBg?.[0] || '#151210';
      ctx.fill();
      ctx.strokeStyle = node.color;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = pal.spillLabel || '#f2ebe0';
      ctx.font = '700 9px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText(String(node.trailOrder), node.radius * 0.72, -node.radius * 0.72 + 3);
    }

    const label = node.name.length > 26 ? node.name.slice(0, 24) + '…' : node.name;
    ctx.font = isSelected ? '600 11.5px ui-sans-serif, system-ui, sans-serif' : '500 10.5px ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = isSelected ? (pal.spillLabelSel || '#f6d48a') : (pal.spillLabel || '#e6ddd0');
    ctx.fillText(label, 0, node.radius + 16);

    if (state.xray) {
      ctx.font = '9px ui-monospace, SFMono-Regular, monospace';
      ctx.fillStyle = node.layer === 'deterministic' ? '#2c9b72' : (node.layer === 'probabilistic' ? '#d9881c' : '#2f82b0');
      ctx.fillText(`${node.layer.toUpperCase()} · w=${node.weight}`, 0, -node.radius - 8);
    }

    ctx.restore();
  }

  // Horizon Portal Nodes (Lazy-Loading Linked Syllabi)
  for (const p of state.spillPortals) {
    const charge = state.portalCharge.get(p.bundleId) || 0;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.beginPath();
    ctx.arc(0, 0, 44, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(22, 30, 36, 0.88)';
    ctx.fill();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = charge > 0 ? '#f7d674' : '#6ba3be';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.setLineDash([]);

    if (charge > 0) {
      ctx.strokeStyle = '#f7d674';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, 50, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, charge));
      ctx.stroke();
    }

    ctx.fillStyle = '#9dd0e8';
    ctx.font = '700 9.5px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(charge > 0 ? 'UNLOCKING…' : 'PORTAL', 0, -4);
    ctx.fillStyle = '#f2ebe0';
    ctx.font = '600 11px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(p.name, 0, 14);
    ctx.restore();
  }

  // Student Whiteboard Draft Spores
  for (const draft of state.draftSpores) {
    ctx.save();
    ctx.translate(draft.x, draft.y);
    ctx.rotate(-0.02);
    ctx.fillStyle = '#25201a';
    ctx.strokeStyle = '#d9774a';
    ctx.lineWidth = 1.5;
    roundRect(ctx, -62, -26, 124, 52, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#d9774a';
    ctx.font = '700 9px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('DRAFT SPORE', 0, -9);
    ctx.fillStyle = '#f2ebe0';
    ctx.font = '500 11px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(draft.title.length > 18 ? draft.title.slice(0, 16) + '…' : draft.title, 0, 9);
    ctx.restore();
  }

  ctx.restore();
}

function drawVector(c, x1, y1, dx, dy, color) {
  const len = Math.hypot(dx, dy);
  if (len < 3) return;
  const scale = len > 70 ? 70 / len : 1;
  const x2 = x1 + dx * scale;
  const y2 = y1 + dy * scale;
  c.save();
  c.strokeStyle = color;
  c.lineWidth = 1.5;
  c.beginPath();
  c.moveTo(x1, y1);
  c.lineTo(x2, y2);
  c.stroke();
  c.fillStyle = color;
  c.beginPath();
  c.arc(x2, y2, 2.5, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

function roundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

// ============================================================================
// Animation Loop
// ============================================================================
let lastTime = performance.now();
function loop(now) {
  const dtMs = Math.min(48, now - lastTime);
  const dt = Math.min(2, dtMs / 16.67);
  lastTime = now;

  tickAttractMode(now);
  tickPortalAutoLoad(dtMs);

  state.camera.x += (state.camera.targetX - state.camera.x) * 0.12;
  state.camera.y += (state.camera.targetY - state.camera.y) * 0.12;
  state.camera.zoom += (state.camera.targetZoom - state.camera.zoom) * 0.12;

  if (state.bundles.length > 0 && state.view === 'spill') {
    physics.step(dt);
  }

  ctx.save();
  ctx.scale(dpr, dpr);
  if (state.bundles.length > 0 && state.view === 'cosmos') {
    cosmos.render(ctx, width, height, dpr, state, dtMs * 0.001, now, state.portalCharge);
  } else if (state.bundles.length > 0 && state.view === 'cards') {
    cardsView.render(ctx, width, height, state.camera, state, now, state.portalCharge);
  } else if (state.bundles.length > 0 && state.view === 'relations') {
    relations.render(ctx, width, height, state.camera, state);
  } else if (state.bundles.length > 0 && state.view === 'overworld') {
    overworld.render(ctx, width, height, state.camera, state.bundles, state, now, state.portalCharge);
  } else {
    drawSporeSpill(now);
  }
  ctx.restore();

  if (state.xray && state.xrayTab === 'node' && state.hoveredKey) {
    updateXrayPanel();
  }

  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// ============================================================================
// Pointer, Pinch-to-Zoom, 3D Cosmos Pan, Double-Tap Whiteboard & Keyboard
// ============================================================================
const activeTouchPointers = new Map(); // pointerId -> { x, y }
let lastTouchPinchDist = 0;
let lastTouchMid = null;
let lastGestureScale = 1;
let lastBlankTap = { time: 0, x: 0, y: 0 };
let lastWhiteboardOpenAt = 0;
let capturedPointerId = null;

function zoomAtScreenPoint(factor, sx, sy) {
  if (!Number.isFinite(factor) || factor <= 0) return;
  if (state.view === 'cosmos') {
    // factor > 1 means zoom IN (smaller camera distance)
    cosmos.zoomBy(1 / factor);
  } else {
    const oldZoom = state.camera.targetZoom;
    const newZoom = Math.max(0.35, Math.min(2.8, oldZoom * factor));
    const wx = (sx - width / 2 - state.camera.targetX) / oldZoom;
    const wy = (sy - height / 2 - state.camera.targetY) / oldZoom;
    state.camera.targetZoom = newZoom;
    state.camera.targetX = sx - width / 2 - wx * newZoom;
    state.camera.targetY = sy - height / 2 - wy * newZoom;
  }
}

function isBlankCanvasPoint(sx, sy) {
  const w = screenToWorld(sx, sy);
  if (state.view === 'cosmos') {
    return !cosmos.hitTest(sx, sy, null) && !cosmos.hitTestPortal(sx, sy);
  }
  if (state.view === 'cards') {
    return !cardsView.hitTest(w.x, w.y, state) && !cardsView.hitTestPortal(w.x, w.y);
  }
  if (state.view === 'relations') {
    return (
      !relations.hitTestRow(w.x, w.y) &&
      !relations.hitTestHeader(w.x, w.y) &&
      !relations.hitTestBridge(w.x, w.y) &&
      !relations.hitTestPortalAction(w.x, w.y)
    );
  }
  if (state.view === 'overworld') {
    return !overworld.hitTest(w.x, w.y) && !overworld.hitTestPortal(w.x, w.y) && !hitTestDraft(w.x, w.y);
  }
  return !physics.hitTest(w.x, w.y) && !hitTestSpillPortal(w.x, w.y) && !hitTestDraft(w.x, w.y);
}

function tryOpenWhiteboardAtScreen(sx, sy) {
  if (state.bundles.length === 0 || state.titleVisible) return false;
  if (!dom.wbModal.classList.contains('hidden')) return false;
  const now = performance.now();
  if (now - lastWhiteboardOpenAt < 450) return false;
  if (!isBlankCanvasPoint(sx, sy)) return false;

  lastWhiteboardOpenAt = now;
  lastBlankTap = { time: 0, x: 0, y: 0 };
  stopAttractMode();
  const w = screenToWorld(sx, sy);
  openWhiteboardAt(w.x, w.y);
  return true;
}

function clearPointerCaptureSafe(pointerId) {
  if (pointerId === null || pointerId === undefined) return;
  try {
    if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
  } catch { /* ignore */ }
  if (capturedPointerId === pointerId) capturedPointerId = null;
}

function hitTestDraft(worldX, worldY) {
  for (let i = state.draftSpores.length - 1; i >= 0; i--) {
    const d = state.draftSpores[i];
    if (Math.abs(worldX - d.x) <= 64 && Math.abs(worldY - d.y) <= 30) return d;
  }
  return null;
}

function hitTestSpillPortal(wx, wy) {
  for (const p of state.spillPortals) {
    if (Math.hypot(wx - p.x, wy - p.y) <= p.radius + 8) return p;
  }
  return null;
}

canvas.addEventListener('contextmenu', (e) => {
  if (state.view === 'cosmos') e.preventDefault();
});

canvas.addEventListener('pointerdown', (e) => {
  stopAttractMode();
  dom.hoverCard.classList.add('hidden');
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const w = screenToWorld(sx, sy);

  if (e.pointerType === 'touch') {
    activeTouchPointers.set(e.pointerId, { x: sx, y: sy });
    if (activeTouchPointers.size === 2) {
      const pts = [...activeTouchPointers.values()];
      lastTouchPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      lastTouchMid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      state.panning = false;
      state.draggingNode = null;
      state.draggingCard = null;
      return;
    }
  }

  state.pointerMoved = false;
  state.pointerDownPos = { x: sx, y: sy };
  state.lastPointerPos = { x: sx, y: sy };
  state.activePointerId = e.pointerId;
  state.dragPanInCosmos =
    state.cosmosDragMode === 'pan' ||
    e.shiftKey ||
    e.altKey ||
    Boolean(state.spaceHeld) ||
    e.button === 2 ||
    e.button === 1;

  if (state.view === 'relations') {
    const hdr = relations.hitTestHeader(w.x, w.y);
    if (hdr) {
      state.draggingCard = hdr;
      state.cardDragOffset = { x: w.x - hdr.x, y: w.y - hdr.y };
      return;
    }
  } else if (state.view === 'spill') {
    const hit = physics.hitTest(w.x, w.y);
    if (hit) {
      state.draggingNode = hit;
      hit.dragging = true;
      return;
    }
  }

  state.panning = true;
});

canvas.addEventListener('pointermove', (e) => {
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  state.pointerScreenPos = { x: sx, y: sy };
  const w = screenToWorld(sx, sy);

  // Two-finger touchscreen pinch-to-zoom + pan
  if (e.pointerType === 'touch' && activeTouchPointers.has(e.pointerId)) {
    activeTouchPointers.set(e.pointerId, { x: sx, y: sy });
    if (activeTouchPointers.size === 2) {
      const pts = [...activeTouchPointers.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      if (lastTouchPinchDist > 4 && dist > 4) {
        zoomAtScreenPoint(dist / lastTouchPinchDist, mid.x, mid.y);
      }
      if (lastTouchMid) {
        const mdx = mid.x - lastTouchMid.x;
        const mdy = mid.y - lastTouchMid.y;
        if (state.view === 'cosmos') cosmos.panBy(mdx, mdy);
        else {
          state.camera.x += mdx;
          state.camera.y += mdy;
          state.camera.targetX = state.camera.x;
          state.camera.targetY = state.camera.y;
        }
      }
      lastTouchPinchDist = dist;
      lastTouchMid = mid;
      return;
    }
  }

  if (Math.hypot(sx - state.pointerDownPos.x, sy - state.pointerDownPos.y) > 4) {
    state.pointerMoved = true;
    // Capture pointer only once an actual drag begins so bare double-taps never lose dblclick
    if ((state.panning || state.draggingNode || state.draggingCard) && capturedPointerId !== e.pointerId) {
      try {
        canvas.setPointerCapture(e.pointerId);
        capturedPointerId = e.pointerId;
      } catch { /* ignore */ }
    }
  }

  if (state.draggingCard) {
    relations.moveCard(state.draggingCard, w.x - state.cardDragOffset.x, w.y - state.cardDragOffset.y);
    return;
  }
  if (state.draggingNode) {
    state.draggingNode.x = w.x;
    state.draggingNode.y = w.y;
    return;
  }
  if (state.panning) {
    const dx = sx - state.lastPointerPos.x;
    const dy = sy - state.lastPointerPos.y;
    if (state.view === 'cosmos') {
      const usePan =
        state.dragPanInCosmos ||
        state.cosmosDragMode === 'pan' ||
        e.shiftKey ||
        e.altKey ||
        Boolean(state.spaceHeld) ||
        Boolean(e.buttons & 2) ||
        Boolean(e.buttons & 4);
      if (usePan) cosmos.panBy(dx, dy);
      else cosmos.orbitBy(dx, dy);
    } else {
      state.camera.x += dx;
      state.camera.y += dy;
      state.camera.targetX = state.camera.x;
      state.camera.targetY = state.camera.y;
    }
    state.lastPointerPos = { x: sx, y: sy };
    return;
  }

  let nextKey = null;
  let nextBridge = null;
  let pointerCursor = 'grab';

  if (state.view === 'cosmos') {
    const bodyHit = cosmos.hitTest(sx, sy, state.hoveredKey);
    const portalHit = !bodyHit ? cosmos.hitTestPortal(sx, sy) : null;
    nextKey = (bodyHit && (bodyHit.entity || bodyHit.factoid)) ? bodyHit.key : null;
    pointerCursor = (bodyHit || portalHit) ? 'pointer' : ((state.cosmosDragMode === 'pan' || state.spaceHeld) ? 'move' : 'grab');
  } else if (state.view === 'cards') {
    const cardHit = cardsView.hitTest(w.x, w.y, state);
    const portalHit = !cardHit ? cardsView.hitTestPortal(w.x, w.y) : null;
    nextKey = cardHit ? cardHit.key : null;
    pointerCursor = (cardHit || portalHit) ? 'pointer' : 'grab';
  } else if (state.view === 'relations') {
    const rowHit = relations.hitTestRow(w.x, w.y);
    const bridgeHit = !rowHit ? relations.hitTestBridge(w.x, w.y) : null;
    const hdrHit = !rowHit && !bridgeHit ? relations.hitTestHeader(w.x, w.y) : null;
    const portalHit = !rowHit && !bridgeHit ? relations.hitTestPortalAction(w.x, w.y) : null;
    nextKey = rowHit && rowHit.card.kind !== 'portal' ? rowHit.row.key : null;
    nextBridge = bridgeHit ? bridgeHit.id : null;
    pointerCursor = (rowHit || bridgeHit || portalHit) ? 'pointer' : (hdrHit ? 'move' : 'grab');
  } else if (state.view === 'overworld') {
    const lmHit = overworld.hitTest(w.x, w.y);
    const portalHit = !lmHit ? overworld.hitTestPortal(w.x, w.y) : null;
    const draftHit = !lmHit && !portalHit ? hitTestDraft(w.x, w.y) : null;
    nextKey = lmHit ? lmHit.key : null;
    pointerCursor = (lmHit || portalHit || draftHit) ? 'pointer' : 'grab';
  } else {
    const hit = physics.hitTest(w.x, w.y);
    const portalHit = !hit ? hitTestSpillPortal(w.x, w.y) : null;
    const draftHit = !hit && !portalHit ? hitTestDraft(w.x, w.y) : null;
    nextKey = hit ? hit.key : null;
    pointerCursor = (hit || portalHit || draftHit) ? 'pointer' : 'grab';
  }

  canvas.style.cursor = pointerCursor;
  if (nextKey !== state.hoveredKey || nextBridge !== state.hoveredBridgeId) {
    state.hoveredKey = nextKey;
    state.hoveredBridgeId = nextBridge;
    updateTransmutationBar();
    if (state.xray) updateXrayPanel();
  }
  updateHoverCard();
});

canvas.addEventListener('pointerleave', () => {
  state.hoveredKey = null;
  state.hoveredBridgeId = null;
  dom.hoverCard.classList.add('hidden');
  updateTransmutationBar();
});

function resetDragState(pointerId) {
  clearPointerCaptureSafe(pointerId);
  activeTouchPointers.delete(pointerId);
  if (activeTouchPointers.size < 2) {
    lastTouchPinchDist = 0;
    lastTouchMid = null;
  }
  if (state.draggingNode) {
    state.draggingNode.dragging = false;
    state.draggingNode = null;
  }
  state.draggingCard = null;
  state.panning = false;
  state.dragPanInCosmos = false;
}

canvas.addEventListener('pointercancel', (e) => {
  resetDragState(e.pointerId);
});

canvas.addEventListener('pointerup', async (e) => {
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const w = screenToWorld(sx, sy);

  clearPointerCaptureSafe(e.pointerId);
  if (e.pointerType === 'touch') {
    activeTouchPointers.delete(e.pointerId);
    if (activeTouchPointers.size < 2) {
      lastTouchPinchDist = 0;
      lastTouchMid = null;
    }
  }

  if (state.draggingCard) { state.draggingCard = null; return; }
  if (state.draggingNode) {
    const node = state.draggingNode;
    node.dragging = false;
    state.draggingNode = null;
    if (!state.pointerMoved) focusSpore(node.id, { bundleId: node.bundleId });
    return;
  }

  if (state.panning) {
    state.panning = false;
    state.dragPanInCosmos = false;
    if (!state.pointerMoved && e.button === 0) {
      // Trackpad-friendly double-tap detector on blank space (works every single time!)
      const now = performance.now();
      const isSecondBlankTap =
        now - lastBlankTap.time < 380 &&
        Math.hypot(sx - lastBlankTap.x, sy - lastBlankTap.y) <= 28;
      if (isSecondBlankTap && tryOpenWhiteboardAtScreen(sx, sy)) {
        return;
      }

      if (state.view === 'cosmos') {
        const bodyHit = cosmos.hitTest(sx, sy, state.hoveredKey);
        if (bodyHit) {
          if (bodyHit.entity) {
            focusSpore(bodyHit.id, { bundleId: bodyHit.bundleId });
          } else if (bodyHit.factoid) {
            cosmos.flyToBody(bodyHit.key);
            openDrawerForFactoid(bodyHit);
          } else if (bodyHit.lead) {
            showToast(`Outer Belt Lead: ${bodyHit.lead.title} (${bodyHit.lead.spdxLicense || bodyHit.lead.kind})`);
          }
          return;
        }
        const pHit = cosmos.hitTestPortal(sx, sy);
        if (pHit) { await loadCompanionPortal(pHit.portal); return; }
        lastBlankTap = { time: now, x: sx, y: sy };
        closeDrawer();
      } else if (state.view === 'cards') {
        const cardHit = cardsView.hitTest(w.x, w.y, state);
        if (cardHit) { focusSpore(cardHit.id, { bundleId: cardHit.bundleId }); return; }
        const pHit = cardsView.hitTestPortal(w.x, w.y);
        if (pHit) { await loadCompanionPortal(pHit.portal); return; }
        lastBlankTap = { time: now, x: sx, y: sy };
        closeDrawer();
      } else if (state.view === 'relations') {
        const rowHit = relations.hitTestRow(w.x, w.y);
        if (rowHit) {
          if (rowHit.card.kind === 'portal') await loadCompanionPortal(rowHit.card.portal);
          else focusSpore(rowHit.row.sporeId, { bundleId: rowHit.row.bundleId });
          return;
        }
        const bridgeHit = relations.hitTestBridge(w.x, w.y);
        if (bridgeHit) { state.selectedBridgeId = bridgeHit.id; state.selectedKey = null; updateTransmutationBar(); return; }
        const pHit = relations.hitTestPortalAction(w.x, w.y);
        if (pHit) { await loadCompanionPortal(pHit); return; }
        lastBlankTap = { time: now, x: sx, y: sy };
        closeDrawer();
      } else if (state.view === 'overworld') {
        const lmHit = overworld.hitTest(w.x, w.y);
        if (lmHit) { focusSpore(lmHit.id, { bundleId: lmHit.bundleId }); return; }
        const pHit = overworld.hitTestPortal(w.x, w.y);
        if (pHit) { await loadCompanionPortal(pHit.portal); return; }
        const draftHit = hitTestDraft(w.x, w.y);
        if (draftHit) { openDrawerForDraft(draftHit); return; }
        lastBlankTap = { time: now, x: sx, y: sy };
      } else {
        const hit = physics.hitTest(w.x, w.y);
        if (hit) { focusSpore(hit.id, { bundleId: hit.bundleId }); return; }
        const pHit = hitTestSpillPortal(w.x, w.y);
        if (pHit) { await loadCompanionPortal(pHit.portal); return; }
        const draftHit = hitTestDraft(w.x, w.y);
        if (draftHit) { openDrawerForDraft(draftHit); return; }
        lastBlankTap = { time: now, x: sx, y: sy };
      }
    }
  }
});

canvas.addEventListener('dblclick', (e) => {
  const rect = canvas.getBoundingClientRect();
  tryOpenWhiteboardAtScreen(e.clientX - rect.left, e.clientY - rect.top);
});

// Native Safari macOS trackpad pinch-to-zoom support
canvas.addEventListener('gesturestart', (e) => {
  e.preventDefault();
  lastGestureScale = e.scale || 1;
}, { passive: false });

canvas.addEventListener('gesturechange', (e) => {
  e.preventDefault();
  stopAttractMode();
  const scale = e.scale || 1;
  const ratio = lastGestureScale > 0 ? scale / lastGestureScale : 1;
  lastGestureScale = scale;
  const rect = canvas.getBoundingClientRect();
  const sx = (e.clientX ? e.clientX - rect.left : width / 2);
  const sy = (e.clientY ? e.clientY - rect.top : height / 2);
  zoomAtScreenPoint(ratio, sx, sy);
}, { passive: false });

function handleViewportWheel(e) {
  e.preventDefault();
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;

  const modeScale = e.deltaMode === 1 ? 16 : (e.deltaMode === 2 ? 320 : 1);
  const dx = e.deltaX * modeScale;
  const dy = e.deltaY * modeScale;

  // 1. Check pinch-to-zoom FIRST with ZERO deadzone!
  // On 120Hz MacBook Pro M3 Chrome trackpads, pinch fires wheel with ctrlKey=true
  // and very small fractional deltaY (often 0.2 - 1.1px per frame).
  const isPinch = e.ctrlKey || e.metaKey;
  if (isPinch) {
    if (dy === 0) return;
    stopAttractMode();
    const clamped = Math.max(-120, Math.min(120, dy));
    const factor = Math.exp(-clamped * 0.012);
    zoomAtScreenPoint(factor, sx, sy);
    return;
  }

  // Tiny noise floor for non-pinch scroll
  if (Math.hypot(dx, dy) < 0.15) return;
  stopAttractMode();

  // 2. Real discrete physical mouse wheel detents (line mode or exact ±100/±120 steps)
  // zoom smoothly without hijacking fast vertical MacBook trackpad swipes!
  const isDiscreteMouseWheel =
    e.deltaMode !== 0 ||
    (dx === 0 && Math.abs(dy) >= 100 && (Math.abs(dy % 100) < 0.01 || Math.abs(dy % 120) < 0.01));

  if (isDiscreteMouseWheel) {
    const clamped = Math.max(-120, Math.min(120, dy));
    const factor = Math.exp(-clamped * 0.0018);
    zoomAtScreenPoint(factor, sx, sy);
  } else {
    // 3. Smooth two-finger trackpad pan across 2D views AND 3D Cosmos space!
    const panX = Math.max(-85, Math.min(85, dx));
    const panY = Math.max(-85, Math.min(85, dy));
    if (state.view === 'cosmos') {
      cosmos.panBy(-panX * 1.15, -panY * 1.15);
    } else {
      state.camera.targetX -= panX;
      state.camera.targetY -= panY;
    }
  }
}

canvas.addEventListener('wheel', handleViewportWheel, { passive: false });

// Also prevent accidental browser page-zoom when pinching over floating HUD pills
window.addEventListener('wheel', (e) => {
  if (!(e.ctrlKey || e.metaKey)) return;
  if (e.target === canvas) return;
  if (e.target.closest?.('.reader-drawer, .xray-panel, .whiteboard-card, .update-card, .broken-seal-card')) return;
  handleViewportWheel(e);
}, { passive: false });

// Toolbar & Keyboard bindings
dom.btnOpenGenesis.addEventListener('click', () => { dismissTitleScreen(); physics.ejectFromSeed(); });
dom.btnDemoRelations.addEventListener('click', () => loadEverydaySyllabusDemo({ replace: true }));
dom.btnLoadGeoPair.addEventListener('click', () => loadEverydaySyllabusDemo({ replace: false }));
dom.btnGlidePortal.addEventListener('click', glideToFirstPortal);
dom.btnRunAttract.addEventListener('click', () => beginAttractMode());
dom.btnViewSpill.addEventListener('click', () => { stopAttractMode(); setView('spill'); });
dom.btnViewCards.addEventListener('click', () => { stopAttractMode(); setView('cards'); });
dom.btnViewOverworld.addEventListener('click', () => { stopAttractMode(); setView('overworld'); });
dom.btnViewCosmos.addEventListener('click', () => { stopAttractMode(); setView('cosmos'); });
dom.btnViewRelations.addEventListener('click', () => { stopAttractMode(); setView('relations'); });
dom.btnEngineWebgl.addEventListener('click', () => {
  if (!cosmos.setEngine('webgl2')) {
    showToast('WebGL2 unavailable on this browser — staying on Canvas2D 3D');
  }
  syncCosmosHud();
  updateXrayPanel();
});
dom.btnEngine2d.addEventListener('click', () => {
  cosmos.setEngine('canvas2d');
  syncCosmosHud();
  updateXrayPanel();
});
dom.btnCosmosOrbit.addEventListener('click', () => {
  state.cosmosDragMode = 'orbit';
  syncCosmosHud();
  showToast('3D Drag Mode: Orbit (two-finger scroll, Shift+Drag, or WASD pans freely)');
});
dom.btnCosmosPan.addEventListener('click', () => {
  state.cosmosDragMode = 'pan';
  syncCosmosHud();
  showToast('3D Drag Mode: Free Pan — drag to fly between star systems');
});
dom.btnCosmosPause.addEventListener('click', () => {
  cosmos.paused = !cosmos.paused;
  syncCosmosHud();
});
dom.btnRespill.addEventListener('click', () => {
  stopAttractMode();
  closeDrawer();
  if (state.view === 'relations') {
    relations.savedPositions.clear();
    relations.build(state.bundles);
  } else if (state.view === 'spill') {
    physics.ejectFromSeed();
  } else if (state.view === 'cosmos') {
    cosmos.resetCamera(state.bundles.length);
  }
  setView(state.view);
});
dom.btnXray.addEventListener('click', () => { stopAttractMode(); setXray(!state.xray); });
dom.btnCloseDrawer.addEventListener('click', () => { stopAttractMode(); closeDrawer(); });

dom.btnTrailNext.addEventListener('click', () => {
  stopAttractMode();
  if (state.trailNodes.length === 0) return;
  state.trailIndex = (state.trailIndex + 1) % state.trailNodes.length;
  const item = state.trailNodes[state.trailIndex];
  focusSpore(item.entity['@id'], { bundleId: item.bundleId });
});
dom.btnTrailPrev.addEventListener('click', () => {
  stopAttractMode();
  if (state.trailNodes.length === 0) return;
  state.trailIndex = (state.trailIndex - 1 + state.trailNodes.length) % state.trailNodes.length;
  const item = state.trailNodes[state.trailIndex];
  focusSpore(item.entity['@id'], { bundleId: item.bundleId });
});

dom.xrayTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    dom.xrayTabs.forEach((t) => t.classList.remove('active'));
    tab.classList.add('active');
    state.xrayTab = tab.dataset.xrayTab;
    updateXrayPanel();
  });
});

dom.verifyBadge.addEventListener('click', () => {
  stopAttractMode();
  state.xrayTab = 'audit';
  dom.xrayTabs.forEach((t) => t.classList.toggle('active', t.dataset.xrayTab === 'audit'));
  setXray(true);
});

dom.btnCopyPrime.addEventListener('click', async () => {
  if (state.bundles.length === 0) return;
  const combinedPrime = state.bundles.length === 1
    ? state.bundles[0].primeText
    : state.bundles.map((b) => `# [BUNDLE: ${b.bundleId}]\n\n${b.primeText}`).join('\n\n---\n\n');
  try {
    await navigator.clipboard.writeText(combinedPrime);
    showToast(state.bundles.length > 1
      ? `Copied combined PRIME.md (${state.bundles.length} linked bundles) to clipboard!`
      : 'Copied PRIME.md to clipboard — ready to paste into any AI!');
  } catch {
    showToast('Clipboard unavailable — open PRIME.md via search.');
  }
});

// Multi-bundle offline search
dom.searchInput.addEventListener('input', () => {
  const q = dom.searchInput.value.trim();
  if (!q || state.bundles.length === 0) { dom.searchResults.classList.add('hidden'); return; }
  const allHits = [];
  for (const b of state.bundles) {
    if (!b.searchIndex) continue;
    for (const hit of querySearchIndex(b.searchIndex, q)) allHits.push({ ...hit, bundle: b });
  }
  allHits.sort((a, b) => b.score - a.score);
  const top = allHits.slice(0, 8);

  dom.searchResults.innerHTML = '';
  if (top.length === 0) {
    dom.searchResults.innerHTML = '<div class="search-item"><div class="search-item-snippet">No matching spores found offline.</div></div>';
  } else {
    for (const hit of top) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'search-item';
      const prefix = state.bundles.length > 1 ? `[${hit.bundle.rootEntity.name}] ` : '';
      btn.innerHTML = `<div class="search-item-title">${prefix}${hit.title}</div><div class="search-item-snippet">${hit.snippet}</div>`;
      btn.addEventListener('click', () => {
        stopAttractMode();
        dom.searchResults.classList.add('hidden');
        dom.searchInput.value = '';
        if (hit.id === 'PRIME.md') {
          openDrawerForSpore(hit.bundle, {
            '@id': 'PRIME.md', name: 'PRIME.md — Agent Priming Brief',
            'sporos:role': 'prime', 'sporos:cluster': 'root', 'sporos:weight': 1.0, 'sporos:layer': 'probabilistic',
          });
        } else {
          focusSpore(hit.id, { bundleId: hit.bundle.bundleId });
        }
      });
      dom.searchResults.appendChild(btn);
    }
  }
  dom.searchResults.classList.remove('hidden');
});

document.addEventListener('click', (e) => {
  if (!e.target.closest('.search-wrap')) dom.searchResults.classList.add('hidden');
});

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
  if (state.attractActive) { stopAttractMode(); return; }
  if (e.code === 'Space') {
    e.preventDefault();
    state.spaceHeld = true;
    if (state.view === 'cosmos') canvas.style.cursor = 'move';
    return;
  }
  const k = e.key.toLowerCase();
  if (k === 'x') setXray(!state.xray);
  else if (e.key === 'Escape') { closeDrawer(); closeWhiteboard(); }
  else if (e.key === '+' || e.key === '=') zoomAtScreenPoint(1.18, width / 2, height / 2);
  else if (e.key === '-' || e.key === '_') zoomAtScreenPoint(1 / 1.18, width / 2, height / 2);
  else if (e.key === 'ArrowRight') dom.btnTrailNext.click();
  else if (e.key === 'ArrowLeft') dom.btnTrailPrev.click();
  else if (state.view === 'cosmos') {
    if (k === 'w') cosmos.panBy(0, 64);
    else if (k === 's') cosmos.panBy(0, -64);
    else if (k === 'a') cosmos.panBy(64, 0);
    else if (k === 'd') cosmos.panBy(-64, 0);
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'Space') {
    state.spaceHeld = false;
    if (state.view === 'cosmos' && !state.panning) {
      canvas.style.cursor = state.cosmosDragMode === 'pan' ? 'move' : 'grab';
    }
  }
});

window.addEventListener('blur', () => {
  state.spaceHeld = false;
  resetDragState(capturedPointerId);
});

dom.fileInput.addEventListener('change', async (e) => {
  const files = [...(e.target.files || [])];
  if (files.length === 0) return;
  stopAttractMode();
  dismissTitleScreen();
  for (const file of files) {
    const buf = await file.arrayBuffer();
    await addSporosBuffer(buf, file.name, { replace: false });
  }
  showToast(`Loaded ${files.length} .sporos bundle(s) into workspace`);
  dom.fileInput.value = '';
});

window.addEventListener('dragover', (e) => { e.preventDefault(); dom.dropVeil.classList.remove('hidden'); });
window.addEventListener('dragleave', (e) => { if (e.relatedTarget === null) dom.dropVeil.classList.add('hidden'); });
window.addEventListener('drop', async (e) => {
  e.preventDefault();
  dom.dropVeil.classList.add('hidden');
  const files = [...(e.dataTransfer?.files || [])];
  if (files.length === 0) return;
  stopAttractMode();
  dismissTitleScreen();
  for (const file of files) {
    const buf = await file.arrayBuffer();
    await addSporosBuffer(buf, file.name, { replace: false });
  }
  showToast(`Added ${files.length} .sporos bundle(s) into workspace`);
});

// ============================================================================
// v0.4 Event Wiring: Broken-Seal Quarantine, Passkeys, Profile Switcher & Notes
// ============================================================================
function addPersonalNoteToOpenSpore() {
  const text = dom.pnInput.value.trim();
  const bundleId = dom.pnInput.dataset.bundleId;
  const sporeId = dom.pnInput.dataset.sporeId;
  if (!text || !bundleId || !sporeId) return;
  const bundle = getBundleById(bundleId);
  if (!bundle) return;

  const current = loadProfileSidecarForBundle(state.activeProfileId, bundle);
  current.sporeNotes.push({
    id: `note-${Date.now()}`,
    sporeId,
    body: text,
    createdAt: new Date().toISOString(),
  });
  saveProfileSidecarForBundle(state.activeProfileId, bundle, current);
  if (bundle.bundleId === state.activeBundleId) {
    state.sporeNotes = current.sporeNotes;
    updateNotesBadgeCount();
  }
  renderSporeProfileNotes(bundle, sporeId);
  showToast(`Saved note to ${getActiveProfile().name}'s profile (immutable .sporos untouched)`);
}

dom.pnAddBtn.addEventListener('click', addPersonalNoteToOpenSpore);
dom.pnInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    addPersonalNoteToOpenSpore();
  }
});

dom.profileSelect.addEventListener('change', () => {
  state.activeProfileId = dom.profileSelect.value;
  const active = getActiveBundle();
  if (active) {
    loadActiveProfileSidecar(active);
    if (state.selectedKey) {
      const [bId, sId] = state.selectedKey.split('::');
      const b = getBundleById(bId);
      const ent = b?.spores.find((s) => s['@id'] === sId);
      if (b && ent) openDrawerForSpore(b, ent);
    }
    updateXrayPanel();
    showToast(`Switched Viewport profile to ${getActiveProfile().name} — personal notes loaded`);
  }
});

async function runTamperDemo() {
  const active = getActiveBundle();
  if (!active) return;
  stopAttractMode();
  dismissTitleScreen();
  const { buffer, alteredSpore } = await buildTamperedDemoBuffer(active);
  showToast(`Simulating unauthorized edit to ${alteredSpore}…`);
  await addSporosBuffer(buffer, `TAMPERED-${active.filename}`, { replace: false, keepCamera: true });
}

dom.btnDemoTamper.addEventListener('click', runTamperDemo);
dom.btnXrayTamper.addEventListener('click', runTamperDemo);

dom.bsDiscard.addEventListener('click', () => {
  state.pendingQuarantine = null;
  dom.brokenSealModal.classList.add('hidden');
  showToast('Discarded broken .sporos file — clean workspace preserved.');
});

dom.bsInspect.addEventListener('click', () => {
  const pending = state.pendingQuarantine;
  state.pendingQuarantine = null;
  dom.brokenSealModal.classList.add('hidden');
  if (!pending) return;
  mountVerifiedOrQuarantinedBundle(pending.bundle, pending);
  state.xrayTab = 'audit';
  dom.xrayTabs.forEach((t) => t.classList.toggle('active', t.dataset.xrayTab === 'audit'));
  setXray(true);
});

dom.btnQuarantineDiscard.addEventListener('click', () => {
  const broken = state.bundles.filter((b) => b.sealBroken);
  for (const b of broken) {
    state.bundles = state.bundles.filter((x) => x !== b);
  }
  if (state.bundles.length === 0) {
    fetchAndAddBundled('everyday-geometry.sporos', { replace: true, switchView: 'cards' });
  } else {
    state.activeBundleId = state.bundles[0].bundleId;
    rebuildWorkspace();
  }
  showToast('Quarantined broken bundle discarded.');
});

dom.btnPasskeySeal.addEventListener('click', async () => {
  const active = getActiveBundle();
  if (!active || !active.rootHash) return;
  if (!isWebAuthnSupported()) {
    showToast('WebAuthn Passkeys require HTTPS or localhost with a platform authenticator.');
    return;
  }
  try {
    const profile = getActiveProfile();
    const sigRecord = await sealRootHashWithPasskey(active.rootHash, { signerName: profile.name });
    state.passkeyCoSeals.set(active.rootHash, sigRecord);
    updateXrayPanel();
    showToast(`Passwordless Passkey seal verified for ${profile.name} (WebAuthn ES256 over rootHash)!`);
  } catch (err) {
    showToast(`Passkey seal: ${err.message}`);
  }
});

// ============================================================================
// v0.5 Logo Update Indicator, Offline PWA Install & LaunchQueue (.sporos)
// ============================================================================
let deferredInstallPrompt = null;
let waitingSwReg = null;
let availableRemoteRelease = null;

function compareSemver(a, b) {
  const pa = String(a || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function isStandalonePwa() {
  return window.matchMedia?.('(display-mode: standalone)')?.matches || window.navigator.standalone === true;
}

function syncUpdateUi() {
  if (!dom.btnBrandUpdate) return;
  const hasSwUpdate = Boolean(waitingSwReg?.waiting);
  const hasRemoteUpdate = Boolean(availableRemoteRelease && compareSemver(availableRemoteRelease.version, APP_VERSION) > 0);
  const hasUpdate = hasSwUpdate || hasRemoteUpdate;

  dom.btnBrandUpdate.classList.toggle('has-update', hasUpdate);
  dom.brandUpdateBadge.classList.toggle('hidden', !hasUpdate);
  dom.updVersionPill.textContent = `v${APP_VERSION}`;

  if (hasSwUpdate) {
    const label = hasRemoteUpdate ? `Update Ready (v${availableRemoteRelease.version})` : 'Offline Update Ready';
    dom.btnBrandUpdate.title = `Sporos Viewport — ${label}. Click to reload & update.`;
    dom.updStatusPill.textContent = `↑ ${label}`;
    dom.updStatusPill.className = 'upd-pill upd-pill-new';
    dom.btnSwApply.classList.remove('hidden');
  } else if (hasRemoteUpdate) {
    dom.btnBrandUpdate.title = `Sporos Viewport v${availableRemoteRelease.version} available — click to update`;
    dom.updStatusPill.textContent = `↑ v${availableRemoteRelease.version} available`;
    dom.updStatusPill.className = 'upd-pill upd-pill-new';
    dom.btnSwApply.classList.add('hidden');
    if (availableRemoteRelease.url) dom.linkLatestRelease.href = availableRemoteRelease.url;
  } else {
    dom.btnBrandUpdate.title = `Sporos Viewport v${APP_VERSION} — click for updates, PWA install, or desktop one-liners`;
    dom.updStatusPill.textContent = navigator.onLine ? 'Up to date' : 'Offline ready';
    dom.updStatusPill.className = 'upd-pill upd-pill-ok';
    dom.btnSwApply.classList.add('hidden');
  }

  if (isStandalonePwa()) {
    dom.btnPwaInstall.textContent = '✓ Installed as Offline App';
    dom.btnPwaInstall.disabled = true;
    dom.updPwaHint.textContent = 'Running in standalone zero-app-store PWA mode. Cached locally for instant offline use.';
  } else if (deferredInstallPrompt) {
    dom.btnPwaInstall.textContent = 'Install Sporos App (PWA)';
    dom.btnPwaInstall.disabled = false;
    dom.updPwaHint.textContent = 'One-click browser install available — installs directly to your desktop/dock with no app store.';
  } else {
    dom.btnPwaInstall.textContent = 'Install App (Browser Menu)';
    dom.btnPwaInstall.disabled = false;
  }
}

async function checkForViewportUpdate({ silent = false } = {}) {
  if (!silent && dom.updStatusPill) {
    dom.updStatusPill.textContent = 'Checking…';
    dom.updStatusPill.className = 'upd-pill';
  }

  // 1. Trigger Service Worker update check if registered
  try {
    const reg = window.__sporosSwReg || (navigator.serviceWorker && await navigator.serviceWorker.getRegistration());
    if (reg) {
      await reg.update();
      if (reg.waiting) waitingSwReg = reg;
    }
  } catch { /* offline or local dev host */ }

  // 2. Check local/deployed version.json (no-store)
  try {
    const vRes = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (vRes.ok) {
      const vj = await vRes.json();
      if (vj.version && compareSemver(vj.version, APP_VERSION) > 0) {
        availableRemoteRelease = {
          version: String(vj.version).replace(/^v/i, ''),
          url: vj.releaseUrl || 'https://github.com/yargnad/Sporos/releases/latest',
        };
      }
    }
  } catch { /* offline */ }

  // 3. Check latest GitHub Release when online (non-blocking, works offline gracefully)
  if (navigator.onLine) {
    try {
      const gRes = await fetch('https://api.github.com/repos/yargnad/Sporos/releases/latest', {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (gRes.ok) {
        const rel = await gRes.json();
        const tag = String(rel.tag_name || '').replace(/^v/i, '');
        if (tag && compareSemver(tag, APP_VERSION) > 0) {
          availableRemoteRelease = {
            version: tag,
            url: rel.html_url || 'https://github.com/yargnad/Sporos/releases/latest',
          };
        }
      }
    } catch { /* offline or rate-limited */ }
  }

  syncUpdateUi();
  if (!silent) {
    const hasUpd = dom.btnBrandUpdate.classList.contains('has-update');
    showToast(hasUpd
      ? `Update available for Sporos Viewport!`
      : `Sporos Viewport v${APP_VERSION} is up to date.`);
  }
}

function openUpdateModal() {
  stopAttractMode();
  syncUpdateUi();
  dom.updateModal.classList.remove('hidden');
}

function closeUpdateModal() {
  dom.updateModal.classList.add('hidden');
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  syncUpdateUi();
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  syncUpdateUi();
  showToast('Sporos Viewport installed as an offline app!');
});

window.addEventListener('sporos-sw-update', (e) => {
  waitingSwReg = e.detail?.reg || window.__sporosSwReg || null;
  syncUpdateUi();
  showToast('New Sporos Viewport update ready — click the Sporos logo to apply!');
});

if ('serviceWorker' in navigator) {
  let swReloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (swReloading) return;
    swReloading = true;
    window.location.reload();
  });
}

dom.btnBrandUpdate?.addEventListener('click', openUpdateModal);
dom.btnCloseUpdate?.addEventListener('click', closeUpdateModal);
dom.updateModal?.addEventListener('click', (e) => {
  if (e.target === dom.updateModal) closeUpdateModal();
});
dom.btnCheckUpdate?.addEventListener('click', () => checkForViewportUpdate({ silent: false }));
dom.btnSwApply?.addEventListener('click', () => {
  if (waitingSwReg?.waiting) {
    waitingSwReg.waiting.postMessage({ type: 'SKIP_WAITING' });
  } else {
    window.location.reload();
  }
});
dom.btnPwaInstall?.addEventListener('click', async () => {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    syncUpdateUi();
    if (choice.outcome === 'accepted') showToast('Installing Sporos Viewport…');
  } else {
    showToast('Use your browser address-bar Install icon or Share → Add to Home Screen / Dock.');
  }
});

document.querySelectorAll('.upd-copy-btn').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const targetId = btn.dataset.copyTarget;
    const codeEl = targetId ? document.getElementById(targetId) : null;
    if (!codeEl) return;
    try {
      await navigator.clipboard.writeText(codeEl.textContent.trim());
      showToast('Copied one-liner installer command to clipboard!');
    } catch {
      showToast('Select and copy the installer command manually.');
    }
  });
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !dom.updateModal.classList.contains('hidden')) {
    closeUpdateModal();
  }
});

// PWA OS File Handler (.sporos double-click when installed as PWA)
function initPwaLaunchQueue() {
  if (!('launchQueue' in window) || typeof window.launchQueue.setConsumer !== 'function') return;
  window.launchQueue.setConsumer(async (launchParams) => {
    const files = launchParams?.files || [];
    if (files.length === 0) return;
    stopAttractMode();
    dismissTitleScreen();
    for (const handle of files) {
      const file = await handle.getFile();
      const buf = await file.arrayBuffer();
      await addSporosBuffer(buf, file.name, { replace: false });
    }
    showToast(`Opened ${files.length} .sporos file(s) via OS launcher`);
  });
}

// ============================================================================
// v0.6 Ableton-Style Look & Feel Theme Picker + Skinnable JSON Import/Export
// ============================================================================
function renderSwatchDots(container, swatches = []) {
  container.innerHTML = '';
  for (const hex of swatches.slice(0, 3)) {
    const dot = document.createElement('span');
    dot.className = 'theme-swatch-dot';
    dot.style.background = hex;
    container.appendChild(dot);
  }
}

function renderThemePicker() {
  if (!dom.btnThemePicker || !dom.themeList) return;
  const active = getActiveTheme();
  dom.themePillName.textContent = active.name;
  renderSwatchDots(dom.themePillSwatches, active.swatches);

  dom.themeList.innerHTML = '';
  const items = active.isCustom ? [active, ...SPOROS_THEMES] : SPOROS_THEMES;
  for (const t of items) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `theme-option ${t.id === active.id ? 'active' : ''}`.trim();
    btn.dataset.themeId = t.id;

    const sw = document.createElement('div');
    sw.className = 'theme-option-swatches';
    renderSwatchDots(sw, t.swatches);

    const body = document.createElement('div');
    body.className = 'theme-option-body';
    const top = document.createElement('div');
    top.className = 'theme-option-top';
    const nameEl = document.createElement('span');
    nameEl.className = 'theme-option-name';
    nameEl.textContent = t.name;
    const badgeEl = document.createElement('span');
    badgeEl.className = 'theme-option-badge';
    badgeEl.textContent = t.badge || t.mode;
    top.appendChild(nameEl);
    top.appendChild(badgeEl);

    const descEl = document.createElement('div');
    descEl.className = 'theme-option-desc';
    descEl.textContent = t.tagline;

    body.appendChild(top);
    body.appendChild(descEl);
    btn.appendChild(sw);
    btn.appendChild(body);

    btn.addEventListener('click', () => {
      stopAttractMode();
      applyTheme(t);
      renderThemePicker();
      dom.themePopover.classList.add('hidden');
      dom.btnThemePicker.setAttribute('aria-expanded', 'false');
      showToast(`Theme switched to ${t.name}`);
    });
    dom.themeList.appendChild(btn);
  }
}

function toggleThemePopover(forceOpen = null) {
  if (!dom.themePopover || !dom.btnThemePicker) return;
  const willOpen = forceOpen !== null ? forceOpen : dom.themePopover.classList.contains('hidden');
  dom.themePopover.classList.toggle('hidden', !willOpen);
  dom.btnThemePicker.setAttribute('aria-expanded', String(willOpen));
  if (willOpen) renderThemePicker();
}

dom.btnThemePicker?.addEventListener('click', (e) => {
  e.stopPropagation();
  toggleThemePopover();
});

document.addEventListener('click', (e) => {
  if (!e.target.closest('.theme-picker-wrap') && dom.themePopover && !dom.themePopover.classList.contains('hidden')) {
    toggleThemePopover(false);
  }
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && dom.themePopover && !dom.themePopover.classList.contains('hidden')) {
    toggleThemePopover(false);
  }
});

dom.btnExportSkin?.addEventListener('click', () => {
  const active = getActiveTheme();
  const blob = new Blob([exportActiveThemeJson()], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${active.id}.sporos-theme.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast(`Exported ${active.name} skin (.sporos-theme.json) — edit any colors & re-import!`);
});

dom.skinFileInput?.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const raw = JSON.parse(await file.text());
    const skin = validateCustomSkin(raw);
    applyTheme(skin);
    renderThemePicker();
    toggleThemePopover(false);
    showToast(`Applied custom skin "${skin.name}"!`);
  } catch (err) {
    showToast(`Could not load skin: ${err.message}`);
  } finally {
    dom.skinFileInput.value = '';
  }
});

// Boot: initialize saved theme skin, load pinned school/district trusted PQC keys, populate profiles, and preload genesis.sporos
initSavedTheme();
renderThemePicker();
renderProfileSelect();
syncUpdateUi();
initPwaLaunchQueue();

async function bootViewport() {
  try {
    const res = await fetch('trusted-keys.json');
    if (res.ok) {
      const reg = await res.json();
      state.trustedKeys = Array.isArray(reg.keys) ? reg.keys : [];
      state.trustedInstitution = reg.institution || 'Pinned Institution Registry';
    }
  } catch { /* optional offline registry */ }

  // 1-Click Live Handoff from Sporos Germinator Studio
  const fromGerminator = new URLSearchParams(window.location.search).get('from') === 'germinator';
  if (fromGerminator) {
    try {
      const handoff = await loadHandoffBundleForViewport();
      if (handoff?.bytes) {
        if (handoff.publicKeyRecord && !state.trustedKeys.some((k) => k.keyId === handoff.publicKeyRecord.keyId)) {
          state.trustedKeys.push(handoff.publicKeyRecord);
        }
        dismissTitleScreen();
        const bytes = handoff.bytes instanceof Uint8Array ? handoff.bytes : new Uint8Array(handoff.bytes);
        const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        await addSporosBuffer(ab, handoff.filename || 'germinator-unit.sporos', { replace: true, switchView: 'cards' });
        showToast(`Opened "${handoff.filename}" directly from Sporos Germinator — switch to Cosmos to see your comets!`);
        setTimeout(() => checkForViewportUpdate({ silent: true }), 1800);
        return;
      }
    } catch (err) {
      console.warn('Could not load Germinator handoff bundle:', err);
    }
  }

  try {
    await fetchAndAddBundled('genesis.sporos', { replace: true, switchView: 'spill' });
    state.titleVisible = true;
    state.titleIdleStart = performance.now();
    dom.titleOverlay.classList.remove('hidden');
  } catch (err) {
    console.warn('Could not auto-fetch genesis.sporos:', err);
    dom.countdownLabel.textContent = 'Drop any .sporos file(s) to begin';
  }

  // Quiet background update check (SW + version.json + GitHub releases)
  setTimeout(() => checkForViewportUpdate({ silent: true }), 1800);
}

bootViewport();
