/**
 * Sporos Reader MVP (v0.2) — Multi-Bundle Relational Controller
 * Features:
 *   - Additive multi-bundle workspace (open 2+ .sporos files simultaneously + embedded links/*.sporos)
 *   - Spore Spill multi-constellation 2D physics with live mycelial cross-bundle bridges
 *   - SSMS-style Relations (Data Dictionary & Relationship Map) with PK/FK rows & Transmutation callouts
 *   - 16-Bit Overworld Wang auto-tiler, Arcade Attract Mode, Glass-Box X-Ray, Offline Search, Copy PRIME, Whiteboard Sidecars
 * License: AGPL-3.0
 */

import { loadSporosBuffer, querySearchIndex } from './zip-reader.js';
import { renderMarkdown } from './markdown.js';
import { SporePhysics } from './physics.js';
import { OverworldRenderer } from './overworld.js';
import { RelationsDiagram, sporeKey } from './relations.js';

const canvas = document.getElementById('tabletop-canvas');
const ctx = canvas.getContext('2d');

const dom = {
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
  btnViewRelations: document.getElementById('btn-view-relations'),
  btnViewOverworld: document.getElementById('btn-view-overworld'),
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
  btnLoadGeoPair: document.getElementById('btn-load-geo-pair'),
  readerDrawer: document.getElementById('reader-drawer'),
  drawerMeta: document.getElementById('drawer-meta'),
  drawerTitle: document.getElementById('drawer-title'),
  drawerBody: document.getElementById('drawer-body'),
  drawerLinks: document.getElementById('drawer-links'),
  btnCloseDrawer: document.getElementById('btn-close-drawer'),
  xrayPanel: document.getElementById('xray-panel'),
  xrayContent: document.getElementById('xray-content'),
  xrayTabs: [...document.querySelectorAll('.xray-tab')],
  transmutationBar: document.getElementById('transmutation-bar'),
  transmutationRoute: document.getElementById('transmutation-route'),
  transmutationText: document.getElementById('transmutation-text'),
  attractBanner: document.getElementById('attract-banner'),
  attractCaption: document.getElementById('attract-caption'),
  tabletopHint: document.getElementById('tabletop-hint'),
  wbModal: document.getElementById('whiteboard-modal'),
  wbTitle: document.getElementById('wb-title'),
  wbBody: document.getElementById('wb-body'),
  wbSketch: document.getElementById('wb-sketch'),
  wbClearSketch: document.getElementById('wb-clear-sketch'),
  wbCancel: document.getElementById('wb-cancel'),
  wbSave: document.getElementById('wb-save'),
  toast: document.getElementById('toast'),
  dropVeil: document.getElementById('drop-veil'),
};

const physics = new SporePhysics();
const overworld = new OverworldRenderer();
const relations = new RelationsDiagram();

const BUNDLE_COLORS = ['#e5a246', '#5da88c', '#d9774a', '#6ba3be', '#c78d6b'];

const state = {
  bundles: [],          // All open .sporos bundles in workspace
  activeBundleId: null, // Primary bundle for Overworld, Trail, Copy PRIME
  view: 'spill',        // 'spill' | 'relations' | 'overworld'
  xray: false,
  xrayTab: 'node',
  selectedKey: null,    // "bundleId::sporeId"
  hoveredKey: null,
  selectedBridgeId: null,
  hoveredBridgeId: null,
  highlightTether: null, // { from, to } (Attract Mode)
  trailNodes: [],        // [{ bundleId, entity }]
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
  // Interaction
  draggingNode: null,
  draggingCard: null,
  cardDragOffset: { x: 0, y: 0 },
  panning: false,
  pointerMoved: false,
  pointerDownPos: { x: 0, y: 0 },
  lastPointerPos: { x: 0, y: 0 },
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

let toastTimer = null;
function showToast(msg) {
  dom.toast.textContent = msg;
  dom.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => dom.toast.classList.add('hidden'), 3000);
}

function logLanPacket(type, payload) {
  state.lanLog.unshift({ type, seq: state.lanSeq++, sentAtMs: Date.now(), payload });
  if (state.lanLog.length > 14) state.lanLog.pop();
  if (state.xray && state.xrayTab === 'lan') updateXrayPanel();
}

// ============================================================================
// Multi-Bundle Workspace Management
// ============================================================================
async function addSporosBuffer(buf, filename, { replace = false, switchView = null, startAttract = false } = {}) {
  try {
    const bundle = await loadSporosBuffer(buf, filename);
    if (replace) {
      state.bundles = [bundle];
    } else {
      const idx = state.bundles.findIndex((b) => b.bundleId === bundle.bundleId);
      if (idx >= 0) {
        state.bundles[idx] = bundle;
      } else {
        state.bundles.push(bundle);
      }
    }
    state.activeBundleId = bundle.bundleId;
    rebuildWorkspace({ switchView, startAttract });
    return bundle;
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
  if (state.activeBundleId === bundleId) {
    state.activeBundleId = state.bundles[0].bundleId;
  }
  if (state.selectedKey?.startsWith(`${bundleId}::`)) {
    closeDrawer();
  }
  rebuildWorkspace();
}

function rebuildWorkspace({ switchView = null, startAttract = false } = {}) {
  const active = getActiveBundle();
  if (!active) return;

  physics.loadWorkspace(state.bundles);
  relations.build(state.bundles);
  if (active.theme) {
    overworld.build(active);
  } else {
    const themed = state.bundles.find((b) => b.theme);
    if (themed) overworld.build(themed);
  }

  state.draftSpores = loadLocalSidecar(active.rootHash);
  dom.notesCount.textContent = String(state.draftSpores.length);

  // Build Guided Trail for active bundle
  state.trailNodes = active.spores
    .filter((s) => Number.isInteger(s['sporos:trailOrder']))
    .sort((a, b) => a['sporos:trailOrder'] - b['sporos:trailOrder'])
    .map((entity) => ({ bundleId: active.bundleId, entity }));
  state.trailIndex = -1;
  updateTrailLabel();

  // Topbar title & verification summary
  const allVerified = state.bundles.every((b) => b.integrityStatus === 'verified' || b.integrityStatus === 'verified-sealed');
  const anyTampered = state.bundles.some((b) => b.integrityStatus === 'tampered');
  dom.bundleTitle.textContent = state.bundles.length > 1
    ? `${state.bundles.length} Linked Bundles`
    : (active.rootEntity.name || active.filename);

  dom.verifyBadge.className = 'verify-badge';
  if (anyTampered) {
    dom.verifyBadge.textContent = 'Tampered!';
    dom.verifyBadge.classList.add('bad');
  } else if (allVerified) {
    dom.verifyBadge.textContent = state.bundles.length > 1 ? `All ${state.bundles.length} Verified` : 'SHA-256 Verified';
    dom.verifyBadge.classList.add('ok');
  } else {
    dom.verifyBadge.textContent = 'Unverified';
  }

  renderWorkspaceDock();

  const desiredView = switchView || (state.bundles.length > 1 && state.view === 'overworld' ? 'relations' : state.view);
  setView(desiredView, { silent: true });

  logLanPacket('client.hello', {
    bundles: state.bundles.map((b) => b.bundleId),
    bridges: relations.bridges.length,
    view: state.view,
  });

  if (startAttract && active.attract) {
    beginAttractMode();
  }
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
      if (b.theme) overworld.build(b);
      state.trailNodes = b.spores
        .filter((s) => Number.isInteger(s['sporos:trailOrder']))
        .sort((a, c) => a['sporos:trailOrder'] - c['sporos:trailOrder'])
        .map((entity) => ({ bundleId: b.bundleId, entity }));
      state.trailIndex = -1;
      updateTrailLabel();
      renderWorkspaceDock();
      updateXrayPanel();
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

  const hasGeo = Boolean(getBundleById('sporos:geometry-foundations'));
  const hasEveryday = Boolean(getBundleById('sporos:everyday-geometry'));
  dom.btnLoadGeoPair.style.display = (hasGeo && hasEveryday) ? 'none' : '';
}

async function fetchAndAddBundled(filename, opts = {}) {
  const res = await fetch(`./${filename}`);
  if (!res.ok) throw new Error(`Could not fetch ./${filename} (HTTP ${res.status})`);
  const buf = await res.arrayBuffer();
  return addSporosBuffer(buf, filename, opts);
}

async function loadGeometryEverydayDemo({ replace = true } = {}) {
  stopAttractMode();
  dismissTitleScreen();
  await fetchAndAddBundled('everyday-geometry.sporos', { replace, switchView: 'relations' });
  await fetchAndAddBundled('geometry-foundations.sporos', { replace: false, switchView: 'relations' });
  state.camera.targetX = 0;
  state.camera.targetY = 16;
  state.camera.targetZoom = 1;
  showToast('Opened Everyday Geometry ↔ Geometry Foundations (6 live foreign-key bridges)');
}

async function loadCompanionPortal(portal) {
  // 1. Check embedded child .sporos inside any currently loaded bundle
  const source = getBundleById(portal.sourceBundleId);
  if (portal.embeddedPath && source?.entries.has(portal.embeddedPath)) {
    const childBytes = source.entries.get(portal.embeddedPath).data;
    const ab = childBytes.buffer.slice(childBytes.byteOffset, childBytes.byteOffset + childBytes.byteLength);
    await addSporosBuffer(ab, portal.embeddedPath.split('/').pop(), { replace: false });
    showToast(`Mounted embedded child bundle: ${portal.name}`);
    return;
  }
  // 2. Try fetching suggestedFile beside the Reader (bundled demos)
  if (portal.suggestedFile) {
    try {
      await fetchAndAddBundled(portal.suggestedFile, { replace: false });
      showToast(`Linked live companion bundle: ${portal.name}`);
      return;
    } catch { /* fall through to file picker */ }
  }
  // 3. Prompt user to pick the companion .sporos file locally
  showToast(`Select "${portal.suggestedFile || portal.bundleId + '.sporos'}" to link live`);
  dom.fileInput.click();
}

function dismissTitleScreen() {
  state.titleVisible = false;
  dom.titleOverlay.classList.add('hidden');
}

// ============================================================================
// View Mode, Trail, Focus & Drawer
// ============================================================================
function setView(mode, { silent = false } = {}) {
  const active = getActiveBundle();
  if (mode === 'overworld') {
    const themed = active?.theme ? active : state.bundles.find((b) => b.theme);
    if (!themed) {
      showToast('No loaded .sporos bundle includes a baked 16-bit /theme/ pack.');
      return;
    }
    overworld.build(themed);
    if (!state.selectedKey) {
      state.camera.targetX = 0;
      state.camera.targetY = 6;
      state.camera.targetZoom = 0.88;
    }
  } else if (mode === 'relations') {
    relations.build(state.bundles);
    if (!state.selectedKey) {
      state.camera.targetX = 0;
      state.camera.targetY = 16;
      state.camera.targetZoom = state.bundles.length >= 3 ? 0.82 : 0.98;
    }
  } else if (mode === 'spill' && !state.selectedKey) {
    state.camera.targetX = 0;
    state.camera.targetY = 0;
    state.camera.targetZoom = state.bundles.length > 1 ? 0.86 : 1.0;
  }

  state.view = mode;
  dom.btnViewSpill.classList.toggle('active', mode === 'spill');
  dom.btnViewRelations.classList.toggle('active', mode === 'relations');
  dom.btnViewOverworld.classList.toggle('active', mode === 'overworld');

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
}

function updateTrailLabel() {
  const total = state.trailNodes.length;
  const current = state.trailIndex >= 0 ? state.trailIndex + 1 : 0;
  dom.trailLabel.textContent = `Trail ${current}/${total}`;
}

function focusSpore(sporeId, { bundleId = null, zoom = 1.1, openCard = true } = {}) {
  const targetBundle = bundleId ? getBundleById(bundleId) : getActiveBundle();
  if (!targetBundle) return;
  const entity = targetBundle.spores.find((s) => s['@id'] === sporeId);
  if (!entity) return;

  const key = sporeKey(targetBundle.bundleId, sporeId);
  state.selectedKey = key;
  state.selectedBridgeId = null;

  const tIdx = state.trailNodes.findIndex((t) => t.bundleId === targetBundle.bundleId && t.entity['@id'] === sporeId);
  if (tIdx >= 0) {
    state.trailIndex = tIdx;
    updateTrailLabel();
  }

  if (state.view === 'relations') {
    const rr = relations.rowRects.get(key);
    if (rr && openCard) {
      const cx = rr.x + rr.w / 2;
      const cy = rr.y + rr.h / 2;
      const drawerShift = -Math.min(180, width * 0.14);
      state.camera.targetZoom = Math.min(state.camera.targetZoom, 0.96);
      state.camera.targetX = -cx * state.camera.targetZoom + drawerShift;
      state.camera.targetY = -cy * state.camera.targetZoom;
    }
  } else {
    const pos = state.view === 'overworld'
      ? overworld.landmarkById.get(sporeId)
      : physics.nodeByKey.get(key);
    if (pos) {
      const effectiveZoom = state.view === 'overworld' ? Math.min(zoom, 0.96) : zoom;
      const drawerShift = openCard ? -Math.min(180, width * 0.14) : 0;
      state.camera.targetZoom = effectiveZoom;
      state.camera.targetX = -pos.x * effectiveZoom + drawerShift;
      state.camera.targetY = -pos.y * effectiveZoom;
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

  dom.drawerMeta.innerHTML = '';
  const tags = [
    { text: bundle.rootEntity.name || bundle.bundleId, cls: '' },
    { text: entity['sporos:role'] || 'spore', cls: '' },
    { text: `w=${entity['sporos:weight'] ?? 0.5}`, cls: '' },
    { text: layer, cls: layer },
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

  // Collect internal AND cross-bundle relational chips
  dom.drawerLinks.innerHTML = '';
  const chips = [];

  for (const rel of entity['sporos:relations'] || []) {
    if (rel.targetBundle) {
      const peer = getBundleById(rel.targetBundle);
      const targetSpore = peer?.spores.find((s) => s['@id'] === rel.target);
      chips.push({
        crossBundle: true,
        label: `FK ${rel.type} → ${peer ? (targetSpore?.name || rel.target) : rel.targetBundle}`,
        onClick: async () => {
          stopAttractMode();
          if (peer) {
            focusSpore(rel.target, { bundleId: peer.bundleId });
          } else {
            const cat = (bundle.linkedBundles || []).find((lb) => lb.bundleId === rel.targetBundle);
            if (cat) await loadCompanionPortal({ ...cat, sourceBundleId: bundle.bundleId });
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

  // Incoming cross-bundle bridges from other open .sporos files!
  for (const br of relations.bridges) {
    if (br.toKey === key) {
      chips.push({
        crossBundle: true,
        label: `← ${br.fromBundleName}: ${br.fromSporeName}`,
        onClick: () => { stopAttractMode(); focusSpore(br.fromSporeId, { bundleId: br.fromBundleId }); },
      });
    }
  }

  // Incoming internal relations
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

function closeDrawer() {
  state.selectedKey = null;
  state.selectedBridgeId = null;
  dom.readerDrawer.classList.add('hidden');
  updateXrayPanel();
  updateTransmutationBar();
}

// ============================================================================
// Transmutation Callout Bar (Shows Abstract -> Everyday Life Bridges)
// ============================================================================
function updateTransmutationBar() {
  if (state.attractActive) {
    dom.transmutationBar.classList.add('hidden');
    return;
  }
  const activeBridgeId = state.hoveredBridgeId || state.selectedBridgeId;
  const activeKey = state.hoveredKey || state.selectedKey;

  let bridge = null;
  if (activeBridgeId) {
    bridge = relations.bridges.find((b) => b.id === activeBridgeId) || null;
  } else if (activeKey) {
    bridge = relations.bridges.find((b) => b.fromKey === activeKey || b.toKey === activeKey) || null;
  }

  if (!bridge || state.xray) {
    dom.transmutationBar.classList.add('hidden');
    dom.tabletopHint.style.display = state.xray ? 'none' : '';
    return;
  }

  const badge = bridge.status === 'exact-hash' ? 'EXACT HASH BRIDGE' :
                bridge.status === 'version-compatible' ? 'VERSION-COMPATIBLE BRIDGE' :
                'UNLOADED PORTAL';
  dom.transmutationRoute.textContent = `${bridge.fromSporeName}  —[${bridge.relationType}]→  ${bridge.toSporeName}  ·  ${badge}`;
  dom.transmutationText.textContent = bridge.transmutation || bridge.label;
  dom.transmutationBar.classList.remove('hidden');
  dom.tabletopHint.style.display = 'none';
}

// ============================================================================
// Arcade Attract Mode (attract.json live engine choreography)
// ============================================================================
function beginAttractMode() {
  const active = getActiveBundle();
  if (!active?.attract) return;
  dismissTitleScreen();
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

  if (state.xrayTab === 'node') {
    const key = state.hoveredKey || state.selectedKey;
    const node = key ? physics.nodeByKey.get(key) : null;
    const entity = node ? node.entity : active.rootEntity;
    const vecLine = node
      ? `// Live Physics Forces (${node.bundleId})\n// pos=(${node.x.toFixed(1)}, ${node.y.toFixed(1)}) vel=(${node.vx.toFixed(2)}, ${node.vy.toFixed(2)})\n// gravity=(${node.forces.gx.toFixed(2)}, ${node.forces.gy.toFixed(2)}) spring=(${node.forces.sx.toFixed(2)}, ${node.forces.sy.toFixed(2)})\n\n`
      : '';
    dom.xrayContent.textContent = vecLine + JSON.stringify(entity, null, 2);
  } else if (state.xrayTab === 'bridges') {
    dom.xrayContent.textContent = JSON.stringify({
      openBundles: state.bundles.map((b) => ({
        bundleId: b.bundleId,
        name: b.rootEntity.name,
        rootHash: b.rootHash,
      })),
      foreignKeyBridges: relations.bridges.map((br) => ({
        from: `${br.fromBundleId}::${br.fromSporeId}`,
        relation: br.relationType,
        to: `${br.toBundleId}::${br.toSporeId}`,
        resolution: br.status,
        transmutation: br.transmutation,
      })),
    }, null, 2);
  } else if (state.xrayTab === 'container') {
    dom.xrayContent.textContent = JSON.stringify({
      activeBundle: active.filename,
      bundleId: active.bundleId,
      sizeBytes: active.totalBytes,
      rootHash: active.rootHash,
      integrityStatus: active.integrityStatus,
      zipEntries: active.stats,
      loadedWorkspaceCount: state.bundles.length,
    }, null, 2);
  } else if (state.xrayTab === 'provenance') {
    const allProv = state.bundles.flatMap((b) =>
      b.provenance.map((p) => ({ bundle: b.bundleId, ...p }))
    );
    dom.xrayContent.textContent = JSON.stringify(allProv, null, 2);
  } else if (state.xrayTab === 'lan') {
    dom.xrayContent.textContent = JSON.stringify({
      protocol: '_sporos._tcp.local (v0.2 hash-matched mDNS)',
      activeHash: active.rootHash,
      recentFrames: state.lanLog,
    }, null, 2);
  }
}

// ============================================================================
// Sidecar Notes (.sporos.notes) & Tabletop Whiteboard
// ============================================================================
function sidecarKey(rootHash) {
  return `sporos.notes.${rootHash || 'default'}`;
}
function loadLocalSidecar(rootHash) {
  try {
    const raw = localStorage.getItem(sidecarKey(rootHash));
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}
function saveLocalSidecar() {
  const active = getActiveBundle();
  if (!active) return;
  try {
    localStorage.setItem(sidecarKey(active.rootHash), JSON.stringify(state.draftSpores));
  } catch { /* ignore */ }
  dom.notesCount.textContent = String(state.draftSpores.length);
}

function openWhiteboardAt(worldX, worldY) {
  state.pendingWbWorld = { x: worldX, y: worldY };
  state.wbPaths = [];
  dom.wbTitle.value = '';
  dom.wbBody.value = '';
  dom.wbSketch.innerHTML = '';
  dom.wbModal.classList.remove('hidden');
  setTimeout(() => dom.wbTitle.focus(), 30);
}
function closeWhiteboard() { dom.wbModal.classList.add('hidden'); }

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
dom.wbSketch.addEventListener('pointerup', () => {
  if (!state.wbDrawing) return;
  state.wbDrawing = false;
  if (state.wbCurrentD) state.wbPaths.push({ d: state.wbCurrentD, stroke: '#e5a246', strokeWidth: 2.5 });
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
  showToast(`Crystallized "${title}" into local .sporos.notes sidecar`);
});

dom.btnExportNotes.addEventListener('click', () => {
  const active = getActiveBundle();
  if (!active) return;
  const payload = {
    schemaVersion: '0.1',
    targetRootHash: active.rootHash,
    updatedAt: new Date().toISOString(),
    draftSpores: state.draftSpores,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${active.filename}.notes`;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast(`Exported ${state.draftSpores.length} Draft Spore(s) to ${active.filename}.notes`);
});

// ============================================================================
// Canvas Rendering (Spore Spill + Relations + 16-Bit Overworld)
// ============================================================================
function drawSporeSpill(timeMs) {
  ctx.save();
  const grad = ctx.createRadialGradient(width / 2, height * 0.45, 40, width / 2, height * 0.45, Math.max(width, height) * 0.74);
  grad.addColorStop(0, '#211c17');
  grad.addColorStop(0.55, '#151210');
  grad.addColorStop(1, '#0d0b0a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  ctx.translate(width / 2 + state.camera.x, height / 2 + state.camera.y);
  ctx.scale(state.camera.zoom, state.camera.zoom);

  // Constellation halos & labels when 2+ bundles are open
  const multi = physics.constellations.size > 1;
  for (const con of physics.constellations.values()) {
    ctx.save();
    ctx.strokeStyle = state.xray ? 'rgba(93, 168, 140, 0.22)' : 'rgba(236, 224, 206, 0.05)';
    ctx.lineWidth = 1;
    ctx.setLineDash(state.xray ? [5, 5] : []);
    const radii = multi ? [100, 195] : [120, 230, 350];
    for (const r of radii) {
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

  // Semantic edges (internal + glowing cross-bundle mycelial bridges)
  for (const edge of physics.edges) {
    const a = edge.source;
    const b = edge.target;
    const isHighlighted =
      (state.highlightTether &&
        ((state.highlightTether.from === a.key && state.highlightTether.to === b.key) ||
         (state.highlightTether.to === a.key && state.highlightTether.from === b.key))) ||
      state.selectedKey === a.key ||
      state.selectedKey === b.key ||
      state.hoveredKey === a.key ||
      state.hoveredKey === b.key;

    const curveFactor = edge.crossBundle ? 0.16 : 0.08;
    const mx = (a.x + b.x) / 2 - (b.y - a.y) * curveFactor;
    const my = (a.y + b.y) / 2 + (b.x - a.x) * curveFactor;

    ctx.save();
    if (edge.crossBundle) ctx.setLineDash([7, 4]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(mx, my, b.x, b.y);
    ctx.strokeStyle = edge.crossBundle
      ? (isHighlighted ? '#f7d674' : 'rgba(229, 162, 70, 0.56)')
      : (isHighlighted ? 'rgba(229, 162, 70, 0.78)' : 'rgba(236, 224, 206, 0.14)');
    ctx.lineWidth = edge.crossBundle ? (isHighlighted ? 2.8 : 1.9) : (isHighlighted ? 2.1 : 1.15);
    ctx.stroke();
    ctx.restore();

    if (isHighlighted) {
      ctx.font = '10px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = edge.crossBundle ? '#f7d674' : '#f3c97d';
      ctx.fillText(edge.label, mx, my - 5);
    }
  }

  // Spore medallions
  const pulse = 0.5 + 0.5 * Math.sin(timeMs * 0.003);
  for (const node of physics.nodes) {
    const isSelected = state.selectedKey === node.key;
    const isHovered = state.hoveredKey === node.key;
    const hasFK = relations.foreignKeys.has(node.key);
    const hasPK = relations.referencedKeys.has(node.key);

    ctx.save();
    ctx.translate(node.x, node.y);

    if (state.xray && !node.isSeed) {
      drawVector(ctx, 0, 0, node.forces.gx * 34, node.forces.gy * 34, '#e5a246');
      drawVector(ctx, 0, 0, node.forces.sx * 48, node.forces.sy * 48, '#5da88c');
      drawVector(ctx, 0, 0, node.forces.rx * 28, node.forces.ry * 28, '#d9774a');
    }

    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = isSelected ? 22 : 12;
    ctx.shadowOffsetY = 6;

    if (isSelected || node.isSeed) {
      ctx.beginPath();
      ctx.arc(0, 0, node.radius + (isSelected ? 7 : 5 + pulse * 3), 0, Math.PI * 2);
      ctx.strokeStyle = isSelected ? 'rgba(229, 162, 70, 0.75)' : 'rgba(229, 162, 70, 0.28)';
      ctx.lineWidth = isSelected ? 2 : 1.2;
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
      ng.addColorStop(0, isHovered || isSelected ? '#332d26' : '#26211c');
      ng.addColorStop(1, '#171411');
      ctx.fillStyle = ng;
    }
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.lineWidth = isSelected ? 2.2 : 1.5;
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
    ctx.fillStyle = node.isSeed ? '#17120c' : '#d8cfc2';
    ctx.fillText(node.isSeed ? 'SEED' : (hasPK ? 'PK' : hasFK ? 'FK' : (node.role || '').toUpperCase()), 0, node.isSeed ? 4 : 11);

    if (node.trailOrder !== null && !multi) {
      ctx.beginPath();
      ctx.arc(node.radius * 0.72, -node.radius * 0.72, 10, 0, Math.PI * 2);
      ctx.fillStyle = '#151210';
      ctx.fill();
      ctx.strokeStyle = node.color;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#f2ebe0';
      ctx.font = '700 9px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText(String(node.trailOrder), node.radius * 0.72, -node.radius * 0.72 + 3);
    }

    const label = node.name.length > 26 ? node.name.slice(0, 24) + '…' : node.name;
    ctx.font = isSelected ? '600 11.5px ui-sans-serif, system-ui, sans-serif' : '500 10.5px ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = isSelected ? '#f6d48a' : '#e6ddd0';
    ctx.fillText(label, 0, node.radius + 16);

    if (state.xray) {
      ctx.font = '9px ui-monospace, SFMono-Regular, monospace';
      ctx.fillStyle = node.layer === 'deterministic' ? '#8ee0be' : (node.layer === 'probabilistic' ? '#f4c474' : '#9dd0e8');
      ctx.fillText(`${node.layer.toUpperCase()} · w=${node.weight}`, 0, -node.radius - 8);
    }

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
    const dt = draft.title.length > 18 ? draft.title.slice(0, 16) + '…' : draft.title;
    ctx.fillText(dt, 0, 9);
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
  const dt = Math.min(2, (now - lastTime) / 16.67);
  lastTime = now;

  tickAttractMode(now);

  state.camera.x += (state.camera.targetX - state.camera.x) * 0.12;
  state.camera.y += (state.camera.targetY - state.camera.y) * 0.12;
  state.camera.zoom += (state.camera.targetZoom - state.camera.zoom) * 0.12;

  if (state.bundles.length > 0 && state.view === 'spill') {
    physics.step(dt);
  }

  ctx.save();
  ctx.scale(dpr, dpr);
  const active = getActiveBundle();
  if (state.bundles.length > 0 && state.view === 'relations') {
    relations.render(ctx, width, height, state.camera, state);
  } else if (state.bundles.length > 0 && state.view === 'overworld') {
    const themed = active?.theme ? active : state.bundles.find((b) => b.theme);
    const owState = {
      ...state,
      selectedId: state.selectedKey?.split('::')[1] || null,
      hoveredId: state.hoveredKey?.split('::')[1] || null,
      highlightTether: state.highlightTether
        ? { from: state.highlightTether.from.split('::')[1], to: state.highlightTether.to.split('::')[1] }
        : null,
    };
    overworld.render(ctx, width, height, state.camera, themed, owState, now);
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
// Pointer, Keyboard, Search & Drag-and-Drop
// ============================================================================
function hitTestDraft(worldX, worldY) {
  for (let i = state.draftSpores.length - 1; i >= 0; i--) {
    const d = state.draftSpores[i];
    if (Math.abs(worldX - d.x) <= 64 && Math.abs(worldY - d.y) <= 30) return d;
  }
  return null;
}

canvas.addEventListener('pointerdown', (e) => {
  stopAttractMode();
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const w = screenToWorld(sx, sy);

  state.pointerMoved = false;
  state.pointerDownPos = { x: sx, y: sy };
  state.lastPointerPos = { x: sx, y: sy };

  if (state.view === 'relations') {
    const hdr = relations.hitTestHeader(w.x, w.y);
    if (hdr) {
      state.draggingCard = hdr;
      state.cardDragOffset = { x: w.x - hdr.x, y: w.y - hdr.y };
      canvas.setPointerCapture(e.pointerId);
      return;
    }
  } else if (state.view === 'spill') {
    const hit = physics.hitTest(w.x, w.y);
    if (hit) {
      state.draggingNode = hit;
      hit.dragging = true;
      canvas.setPointerCapture(e.pointerId);
      return;
    }
  }

  state.panning = true;
  canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener('pointermove', (e) => {
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const w = screenToWorld(sx, sy);

  if (Math.hypot(sx - state.pointerDownPos.x, sy - state.pointerDownPos.y) > 4) {
    state.pointerMoved = true;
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
    state.camera.x += dx;
    state.camera.y += dy;
    state.camera.targetX = state.camera.x;
    state.camera.targetY = state.camera.y;
    state.lastPointerPos = { x: sx, y: sy };
    return;
  }

  // Hover handling per view
  if (state.view === 'relations') {
    const rowHit = relations.hitTestRow(w.x, w.y);
    const bridgeHit = !rowHit ? relations.hitTestBridge(w.x, w.y) : null;
    const hdrHit = !rowHit && !bridgeHit ? relations.hitTestHeader(w.x, w.y) : null;
    const portalHit = !rowHit && !bridgeHit ? relations.hitTestPortalAction(w.x, w.y) : null;

    const nextKey = rowHit ? rowHit.row.key : null;
    const nextBridge = bridgeHit ? bridgeHit.id : null;
    if (nextKey !== state.hoveredKey || nextBridge !== state.hoveredBridgeId) {
      state.hoveredKey = nextKey;
      state.hoveredBridgeId = nextBridge;
      updateTransmutationBar();
      if (state.xray) updateXrayPanel();
    }
    canvas.style.cursor = (rowHit || bridgeHit || portalHit) ? 'pointer' : (hdrHit ? 'move' : 'grab');
  } else {
    const hit = state.view === 'overworld' ? overworld.hitTest(w.x, w.y) : physics.hitTest(w.x, w.y);
    const draftHit = !hit ? hitTestDraft(w.x, w.y) : null;
    const active = getActiveBundle();
    const nextKey = hit ? (hit.key || (active ? sporeKey(active.bundleId, hit.id) : null)) : null;
    if (nextKey !== state.hoveredKey) {
      state.hoveredKey = nextKey;
      state.hoveredBridgeId = null;
      updateTransmutationBar();
      if (state.xray) updateXrayPanel();
    }
    canvas.style.cursor = (hit || draftHit) ? 'pointer' : 'grab';
  }
});

canvas.addEventListener('pointerup', async (e) => {
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const w = screenToWorld(sx, sy);

  if (state.draggingCard) {
    state.draggingCard = null;
    return;
  }
  if (state.draggingNode) {
    const node = state.draggingNode;
    node.dragging = false;
    state.draggingNode = null;
    if (!state.pointerMoved) {
      focusSpore(node.id, { bundleId: node.bundleId });
    }
    return;
  }

  if (state.panning) {
    state.panning = false;
    if (!state.pointerMoved) {
      if (state.view === 'relations') {
        const rowHit = relations.hitTestRow(w.x, w.y);
        if (rowHit) {
          if (rowHit.card.kind === 'portal') {
            await loadCompanionPortal(rowHit.card.portal);
          } else {
            focusSpore(rowHit.row.sporeId, { bundleId: rowHit.row.bundleId });
          }
          return;
        }
        const bridgeHit = relations.hitTestBridge(w.x, w.y);
        if (bridgeHit) {
          state.selectedBridgeId = bridgeHit.id;
          state.selectedKey = null;
          updateTransmutationBar();
          return;
        }
        const portalHit = relations.hitTestPortalAction(w.x, w.y);
        if (portalHit) {
          await loadCompanionPortal(portalHit);
          return;
        }
        closeDrawer();
      } else {
        const hit = state.view === 'overworld' ? overworld.hitTest(w.x, w.y) : physics.hitTest(w.x, w.y);
        if (hit) {
          const bId = hit.bundleId || getActiveBundle()?.bundleId;
          focusSpore(hit.id, { bundleId: bId });
        } else {
          const draftHit = hitTestDraft(w.x, w.y);
          if (draftHit) openDrawerForDraft(draftHit);
        }
      }
    }
  }
});

canvas.addEventListener('dblclick', (e) => {
  if (state.bundles.length === 0 || state.view === 'relations') return;
  stopAttractMode();
  const rect = canvas.getBoundingClientRect();
  const w = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
  const hit = state.view === 'overworld' ? overworld.hitTest(w.x, w.y) : physics.hitTest(w.x, w.y);
  if (!hit && !hitTestDraft(w.x, w.y)) {
    openWhiteboardAt(w.x, w.y);
  }
});

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  stopAttractMode();
  const factor = e.deltaY < 0 ? 1.12 : 0.89;
  state.camera.targetZoom = Math.max(0.42, Math.min(2.6, state.camera.targetZoom * factor));
}, { passive: false });

// Toolbar bindings
dom.btnOpenGenesis.addEventListener('click', () => {
  dismissTitleScreen();
  physics.ejectFromSeed();
});
dom.btnDemoRelations.addEventListener('click', () => loadGeometryEverydayDemo({ replace: true }));
dom.btnLoadGeoPair.addEventListener('click', () => loadGeometryEverydayDemo({ replace: false }));
dom.btnRunAttract.addEventListener('click', () => beginAttractMode());
dom.btnViewSpill.addEventListener('click', () => { stopAttractMode(); setView('spill'); });
dom.btnViewRelations.addEventListener('click', () => { stopAttractMode(); setView('relations'); });
dom.btnViewOverworld.addEventListener('click', () => { stopAttractMode(); setView('overworld'); });
dom.btnRespill.addEventListener('click', () => {
  stopAttractMode();
  if (state.view === 'relations') {
    relations.savedPositions.clear();
    relations.build(state.bundles);
    state.camera.targetX = 0;
    state.camera.targetY = 16;
    state.camera.targetZoom = state.bundles.length >= 3 ? 0.82 : 0.98;
  } else {
    setView('spill');
    state.camera.targetX = 0;
    state.camera.targetY = 0;
    state.camera.targetZoom = state.bundles.length > 1 ? 0.86 : 1;
    physics.ejectFromSeed();
  }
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

// Multi-bundle offline search across every loaded .sporos search.json
dom.searchInput.addEventListener('input', () => {
  const q = dom.searchInput.value.trim();
  if (!q || state.bundles.length === 0) {
    dom.searchResults.classList.add('hidden');
    return;
  }
  const allHits = [];
  for (const b of state.bundles) {
    if (!b.searchIndex) continue;
    for (const hit of querySearchIndex(b.searchIndex, q)) {
      allHits.push({ ...hit, bundle: b });
    }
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
            '@id': 'PRIME.md',
            name: 'PRIME.md — Agent Priming Brief',
            'sporos:role': 'prime',
            'sporos:cluster': 'root',
            'sporos:weight': 1.0,
            'sporos:layer': 'probabilistic',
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
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  if (state.attractActive) { stopAttractMode(); return; }
  if (e.key === 'x' || e.key === 'X') setXray(!state.xray);
  else if (e.key === 'Escape') { closeDrawer(); closeWhiteboard(); }
  else if (e.key === 'ArrowRight') dom.btnTrailNext.click();
  else if (e.key === 'ArrowLeft') dom.btnTrailPrev.click();
});

// Multi-file additive picker & drag-and-drop
dom.fileInput.addEventListener('change', async (e) => {
  const files = [...(e.target.files || [])];
  if (files.length === 0) return;
  stopAttractMode();
  dismissTitleScreen();
  for (const file of files) {
    const buf = await file.arrayBuffer();
    await addSporosBuffer(buf, file.name, { replace: false });
  }
  if (state.bundles.length > 1) setView('relations');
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
  if (state.bundles.length > 1) setView('relations');
  showToast(`Added ${files.length} .sporos bundle(s) — showing relational bridges`);
});

// Boot: preload bundled genesis.sporos while displaying Title Screen countdown
fetchAndAddBundled('genesis.sporos', { replace: true, switchView: 'spill' })
  .then(() => {
    state.titleVisible = true;
    state.titleIdleStart = performance.now();
    dom.titleOverlay.classList.remove('hidden');
  })
  .catch((err) => {
    console.warn('Could not auto-fetch genesis.sporos:', err);
    dom.countdownLabel.textContent = 'Drop any .sporos file(s) to begin';
  });
