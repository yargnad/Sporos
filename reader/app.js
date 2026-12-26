/**
 * Sporos Reader MVP (v0.1) — Main Interactive Controller
 * Features:
 *   - 100% client-side zero-dependency .sporos ZIP loading & SHA-256 verification
 *   - Spore Spill 2D force-directed physics + 16-Bit Overworld Wang auto-tiler
 *   - Live-engine Arcade Attract Mode (attract.json) with instant Grab-the-Wheel takeover
 *   - Glass-Box X-Ray Mode ("View Source"): JSON-LD, physics vectors, container stats, AI provenance, LAN packet log
 *   - Pre-baked offline search (search.json), Copy PRIME.md, and Whiteboard SVG sidecar (.sporos.notes)
 * License: AGPL-3.0
 */

import { loadSporosBuffer, querySearchIndex } from './zip-reader.js';
import { renderMarkdown } from './markdown.js';
import { SporePhysics } from './physics.js';
import { OverworldRenderer } from './overworld.js';

const canvas = document.getElementById('tabletop-canvas');
const ctx = canvas.getContext('2d');

const dom = {
  titleOverlay: document.getElementById('title-overlay'),
  countdownLabel: document.getElementById('countdown-label'),
  countdownFill: document.getElementById('countdown-fill'),
  btnOpenGenesis: document.getElementById('btn-open-genesis'),
  btnRunAttract: document.getElementById('btn-run-attract'),
  fileInput: document.getElementById('file-input'),
  bundleTitle: document.getElementById('bundle-title'),
  verifyBadge: document.getElementById('verify-badge'),
  btnViewSpill: document.getElementById('btn-view-spill'),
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
  readerDrawer: document.getElementById('reader-drawer'),
  drawerMeta: document.getElementById('drawer-meta'),
  drawerTitle: document.getElementById('drawer-title'),
  drawerBody: document.getElementById('drawer-body'),
  drawerLinks: document.getElementById('drawer-links'),
  btnCloseDrawer: document.getElementById('btn-close-drawer'),
  xrayPanel: document.getElementById('xray-panel'),
  xrayContent: document.getElementById('xray-content'),
  xrayTabs: [...document.querySelectorAll('.xray-tab')],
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

const state = {
  bundle: null,
  view: 'spill', // 'spill' | 'overworld'
  xray: false,
  xrayTab: 'node',
  selectedId: null,
  hoveredId: null,
  highlightTether: null, // { from, to }
  trailNodes: [],
  trailIndex: -1,
  draftSpores: [],
  lanLog: [],
  lanSeq: 1,
  // Camera
  camera: { x: 0, y: 0, zoom: 1, targetX: 0, targetY: 0, targetZoom: 1 },
  // Attract Mode
  titleVisible: true,
  titleIdleStart: performance.now(),
  attractActive: false,
  attractStart: 0,
  attractFiredSteps: new Set(),
  // Pointer interaction
  draggingNode: null,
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
  toastTimer = setTimeout(() => dom.toast.classList.add('hidden'), 2600);
}

function logLanPacket(type, payload) {
  state.lanLog.unshift({
    type,
    seq: state.lanSeq++,
    sentAtMs: Date.now(),
    payload,
  });
  if (state.lanLog.length > 14) state.lanLog.pop();
  if (state.xray && state.xrayTab === 'lan') updateXrayPanel();
}

// ============================================================================
// Bundle Loading & Setup
// ============================================================================
async function openSporosArrayBuffer(buf, filename, { startAttract = false } = {}) {
  try {
    const bundle = await loadSporosBuffer(buf, filename);
    state.bundle = bundle;
    state.selectedId = null;
    state.hoveredId = null;
    state.highlightTether = null;
    state.draftSpores = loadLocalSidecar(bundle.rootHash);
    dom.notesCount.textContent = String(state.draftSpores.length);

    physics.load(bundle);
    overworld.build(bundle);

    // Prepare Guided Trail
    state.trailNodes = bundle.spores
      .filter((s) => Number.isInteger(s['sporos:trailOrder']))
      .sort((a, b) => a['sporos:trailOrder'] - b['sporos:trailOrder']);
    state.trailIndex = -1;
    updateTrailLabel();

    // Update top bar
    dom.bundleTitle.textContent = bundle.rootEntity.name || filename;
    dom.verifyBadge.className = 'verify-badge';
    if (bundle.integrityStatus === 'verified-sealed') {
      dom.verifyBadge.textContent = 'Verified & Sealed';
      dom.verifyBadge.classList.add('ok');
    } else if (bundle.integrityStatus === 'verified') {
      dom.verifyBadge.textContent = 'SHA-256 Verified';
      dom.verifyBadge.classList.add('ok');
    } else if (bundle.integrityStatus === 'tampered') {
      dom.verifyBadge.textContent = 'Tampered!';
      dom.verifyBadge.classList.add('bad');
    } else {
      dom.verifyBadge.textContent = 'Unverified';
    }

    const defaultView = bundle.manifest['sporos:defaultView'] || 'spill';
    setView(defaultView, { silent: true });
    closeDrawer();

    // Reset camera smoothly
    state.camera.targetX = 0;
    state.camera.targetY = 0;
    state.camera.targetZoom = 1;

    logLanPacket('client.hello', {
      rootHash: bundle.rootHash?.slice(0, 22) + '…',
      view: state.view,
      mode: 'solo-local',
    });

    if (startAttract && bundle.attract) {
      beginAttractMode();
    } else {
      dismissTitleScreen();
    }
    updateXrayPanel();
  } catch (err) {
    console.error(err);
    showToast(`Failed to open .sporos: ${err.message}`);
  }
}

async function loadBundledGenesis({ startAttract = false, keepTitle = false } = {}) {
  const res = await fetch('./genesis.sporos');
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching genesis.sporos`);
  const buf = await res.arrayBuffer();
  await openSporosArrayBuffer(buf, 'genesis.sporos', { startAttract });
  if (keepTitle) {
    state.titleVisible = true;
    state.titleIdleStart = performance.now();
    dom.titleOverlay.classList.remove('hidden');
  }
}

function dismissTitleScreen() {
  state.titleVisible = false;
  dom.titleOverlay.classList.add('hidden');
}

// ============================================================================
// View Mode, Trail, Focus & Drawer
// ============================================================================
function setView(mode, { silent = false } = {}) {
  if (mode === 'overworld' && !state.bundle?.theme) {
    showToast('This .sporos bundle has no baked /theme/ Overworld pack.');
    return;
  }
  state.view = mode;
  dom.btnViewSpill.classList.toggle('active', mode === 'spill');
  dom.btnViewOverworld.classList.toggle('active', mode === 'overworld');
  if (mode === 'overworld' && !state.selectedId) {
    state.camera.targetX = 0;
    state.camera.targetY = 6;
    state.camera.targetZoom = 0.88;
  }
  if (!silent) {
    logLanPacket('sync.camera', {
      x: Math.round(state.camera.targetX),
      y: Math.round(state.camera.targetY),
      zoom: Number(state.camera.targetZoom.toFixed(2)),
      view: mode,
    });
  }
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

function focusSpore(id, { zoom = 1.12, openCard = true } = {}) {
  if (!state.bundle) return;
  const entity = state.bundle.spores.find((s) => s['@id'] === id);
  if (!entity) return;

  state.selectedId = id;
  const idx = state.trailNodes.findIndex((s) => s['@id'] === id);
  if (idx >= 0) {
    state.trailIndex = idx;
    updateTrailLabel();
  }

  const pos = getSporePosition(id);
  if (pos) {
    // Offset slightly left when drawer is open so the focused spore stays nicely framed
    const effectiveZoom = state.view === 'overworld' ? Math.min(zoom, 0.96) : zoom;
    const drawerShift = openCard ? -Math.min(180, width * 0.14) : 0;
    state.camera.targetZoom = effectiveZoom;
    state.camera.targetX = -pos.x * effectiveZoom + drawerShift;
    state.camera.targetY = -pos.y * effectiveZoom;
  }

  if (openCard) openDrawerForSpore(entity);
  logLanPacket('sync.focus', { sporeId: id, trailStep: entity['sporos:trailOrder'] ?? null });
  updateXrayPanel();
}

function getSporePosition(id) {
  if (state.view === 'overworld') {
    return overworld.landmarkById.get(id) || null;
  }
  return physics.nodeById.get(id) || null;
}

function openDrawerForSpore(entity) {
  const id = entity['@id'];
  const rawMd = (state.bundle.getText(id) || '').replace(/^#\s+[^\n]+\n+/, '');
  const entry = state.bundle.entries.get(id);
  const layer = entity['sporos:layer'] || 'deterministic';

  dom.drawerMeta.innerHTML = '';
  const tags = [
    { text: entity['sporos:role'] || 'spore', cls: '' },
    { text: entity['sporos:cluster'] || 'general', cls: '' },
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

  // Render clickable outgoing & incoming semantic relation chips
  dom.drawerLinks.innerHTML = '';
  const related = [];
  for (const rel of entity['sporos:relations'] || []) {
    related.push({ targetId: rel.target, label: `${rel.type} → ${shortTitle(rel.target)}` });
  }
  for (const other of state.bundle.spores) {
    for (const rel of other['sporos:relations'] || []) {
      if (rel.target === id) {
        related.push({ targetId: other['@id'], label: `← ${rel.type}: ${shortTitle(other['@id'])}` });
      }
    }
  }

  if (related.length === 0) {
    dom.drawerLinks.style.display = 'none';
  } else {
    dom.drawerLinks.style.display = 'flex';
    for (const r of related) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'link-chip';
      btn.textContent = r.label;
      btn.addEventListener('click', () => {
        stopAttractMode();
        focusSpore(r.targetId);
      });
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
    showToast('Simulated note.submit sent to Teacher Review Tray (see X-Ray → LAN Sync)');
  });
  dom.drawerLinks.appendChild(simBtn);

  dom.readerDrawer.classList.remove('hidden');
}

function shortTitle(id) {
  const s = state.bundle?.spores.find((n) => n['@id'] === id);
  return s?.name || id;
}

function closeDrawer() {
  state.selectedId = null;
  dom.readerDrawer.classList.add('hidden');
  updateXrayPanel();
}

// ============================================================================
// Arcade Attract Mode (attract.json live engine choreography)
// ============================================================================
function beginAttractMode() {
  if (!state.bundle?.attract) return;
  dismissTitleScreen();
  state.attractActive = true;
  state.attractStart = performance.now();
  state.attractFiredSteps.clear();
  state.highlightTether = null;
  dom.attractBanner.classList.remove('hidden');
  dom.attractCaption.textContent = 'ATTRACT MODE — Live engine choreography from attract.json';
  logLanPacket('sync.attract', { loopOffsetMs: 0, running: true });
}

function stopAttractMode() {
  if (!state.attractActive) return;
  state.attractActive = false;
  state.highlightTether = null;
  dom.attractBanner.classList.add('hidden');
  // Yield control IN PLACE — never reset the camera!
  if (physics.gathered) physics.ejectFromSeed();
}

function tickAttractMode(now) {
  if (state.titleVisible && state.bundle?.attract) {
    const timeout = state.bundle.attract.idleTimeoutMs || 12000;
    const elapsed = now - state.titleIdleStart;
    const pct = Math.min(100, (elapsed / timeout) * 100);
    const secs = Math.max(0, Math.ceil((timeout - elapsed) / 1000));
    dom.countdownFill.style.width = `${pct}%`;
    dom.countdownLabel.textContent = `Attract Mode crossfade in ${secs}s…`;
    if (elapsed >= timeout) {
      beginAttractMode();
    }
    return;
  }

  if (!state.attractActive || !state.bundle?.attract) return;
  const script = state.bundle.attract;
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
        focusSpore(step.target, { zoom: step.zoom || 1.12, openCard: true });
      } else if (step.action === 'clearFocus') {
        closeDrawer();
        state.highlightTether = null;
        state.camera.targetX = 0;
        state.camera.targetY = 0;
        state.camera.targetZoom = 1;
      } else if (step.action === 'highlightTether') {
        state.highlightTether = { from: step.from, to: step.to };
      } else if (step.action === 'setView' && step.mode) {
        setView(step.mode);
      } else if (step.action === 'toggleXRay') {
        setXray(Boolean(step.enabled));
        if (step.enabled && step.durationMs) {
          setTimeout(() => {
            if (state.attractActive) setXray(false);
          }, step.durationMs);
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
  if (!state.xray || !state.bundle) return;
  const b = state.bundle;

  if (state.xrayTab === 'node') {
    const activeId = state.hoveredId || state.selectedId || './';
    const entity = (b.manifest['@graph'] || []).find((n) => n['@id'] === activeId) || b.rootEntity;
    const node = physics.nodeById.get(activeId);
    const vecLine = node
      ? `// Live Physics Forces (Deterministic 2D Engine)\n// pos=(${node.x.toFixed(1)}, ${node.y.toFixed(1)}) vel=(${node.vx.toFixed(2)}, ${node.vy.toFixed(2)})\n// gravity=(${node.forces.gx.toFixed(2)}, ${node.forces.gy.toFixed(2)}) spring=(${node.forces.sx.toFixed(2)}, ${node.forces.sy.toFixed(2)})\n\n`
      : '';
    dom.xrayContent.textContent = vecLine + JSON.stringify(entity, null, 2);
  } else if (state.xrayTab === 'container') {
    dom.xrayContent.textContent = JSON.stringify({
      filename: b.filename,
      sizeBytes: b.totalBytes,
      rootHash: b.rootHash,
      integrityStatus: b.integrityStatus,
      integrityErrors: b.integrityErrors,
      specVersion: b.manifest['sporos:specVersion'],
      state: b.manifest['sporos:state'],
      immutable: b.manifest['sporos:immutable'],
      zipEntries: b.stats,
      deterministicSubsystems: [
        'zip-reader.js (STORE + native DecompressionStream)',
        'WebCrypto SHA-256 checksums.sha256 verifier',
        'search.json offline inverted index',
        'overworld.js 4-bit Wang bitmask auto-tiler',
      ],
    }, null, 2);
  } else if (state.xrayTab === 'provenance') {
    dom.xrayContent.textContent = JSON.stringify(b.provenance, null, 2);
  } else if (state.xrayTab === 'lan') {
    dom.xrayContent.textContent = JSON.stringify({
      protocol: '_sporos._tcp.local (v0.1 hash-matched mDNS)',
      matchKey: b.rootHash,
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
  } catch {
    return [];
  }
}

function saveLocalSidecar() {
  if (!state.bundle) return;
  try {
    localStorage.setItem(sidecarKey(state.bundle.rootHash), JSON.stringify(state.draftSpores));
  } catch { /* ignore storage quota */ }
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

function closeWhiteboard() {
  dom.wbModal.classList.add('hidden');
}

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
  if (state.wbCurrentD) {
    state.wbPaths.push({ d: state.wbCurrentD, stroke: '#e5a246', strokeWidth: 2.5 });
  }
});

dom.wbClearSketch.addEventListener('click', () => {
  state.wbPaths = [];
  dom.wbSketch.innerHTML = '';
});
dom.wbCancel.addEventListener('click', closeWhiteboard);
dom.wbSave.addEventListener('click', () => {
  const title = dom.wbTitle.value.trim() || `Note #${state.draftSpores.length + 1}`;
  const body = dom.wbBody.value.trim();
  const draft = {
    id: `draft-${Date.now()}`,
    title,
    body,
    x: state.pendingWbWorld.x,
    y: state.pendingWbWorld.y,
    svgPaths: [...state.wbPaths],
    createdAt: new Date().toISOString(),
  };
  state.draftSpores.push(draft);
  saveLocalSidecar();
  closeWhiteboard();
  showToast(`Crystallized "${title}" into local .sporos.notes sidecar`);
});

dom.btnExportNotes.addEventListener('click', () => {
  if (!state.bundle) return;
  const payload = {
    schemaVersion: '0.1',
    targetRootHash: state.bundle.rootHash,
    updatedAt: new Date().toISOString(),
    draftSpores: state.draftSpores,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${state.bundle.filename}.notes`;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast(`Exported ${state.draftSpores.length} Draft Spore(s) to ${state.bundle.filename}.notes`);
});

// ============================================================================
// Canvas Rendering (Spore Spill Mode + Overworld Dispatch)
// ============================================================================
function drawSporeSpill(timeMs) {
  ctx.save();
  // Warm obsidian tabletop with soft radial illumination
  const grad = ctx.createRadialGradient(width / 2, height * 0.45, 40, width / 2, height * 0.45, Math.max(width, height) * 0.72);
  grad.addColorStop(0, '#211c17');
  grad.addColorStop(0.55, '#151210');
  grad.addColorStop(1, '#0d0b0a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  ctx.translate(width / 2 + state.camera.x, height / 2 + state.camera.y);
  ctx.scale(state.camera.zoom, state.camera.zoom);

  // Subtle concentric gravity rings (more pronounced in X-Ray mode)
  ctx.save();
  ctx.strokeStyle = state.xray ? 'rgba(93, 168, 140, 0.22)' : 'rgba(236, 224, 206, 0.045)';
  ctx.lineWidth = 1;
  ctx.setLineDash(state.xray ? [5, 5] : []);
  for (const r of [120, 230, 350]) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  // Semantic relation tethers
  for (const edge of physics.edges) {
    const a = edge.source;
    const b = edge.target;
    const isHighlighted =
      (state.highlightTether &&
        ((state.highlightTether.from === a.id && state.highlightTether.to === b.id) ||
         (state.highlightTether.to === a.id && state.highlightTether.from === b.id))) ||
      state.selectedId === a.id ||
      state.selectedId === b.id ||
      state.hoveredId === a.id ||
      state.hoveredId === b.id;

    const mx = (a.x + b.x) / 2 - (b.y - a.y) * 0.08;
    const my = (a.y + b.y) / 2 + (b.x - a.x) * 0.08;

    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(mx, my, b.x, b.y);
    ctx.strokeStyle = isHighlighted ? 'rgba(229, 162, 70, 0.78)' : 'rgba(236, 224, 206, 0.14)';
    ctx.lineWidth = isHighlighted ? 2.2 : 1.15;
    ctx.stroke();

    if (isHighlighted) {
      ctx.font = '10px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f3c97d';
      ctx.fillText(edge.label, mx, my - 4);
    }
  }

  // Spore medallions
  const pulse = 0.5 + 0.5 * Math.sin(timeMs * 0.003);
  for (const node of physics.nodes) {
    const isSelected = state.selectedId === node.id;
    const isHovered = state.hoveredId === node.id;

    ctx.save();
    ctx.translate(node.x, node.y);

    // X-Ray physics force vectors (drawn before node body)
    if (state.xray && !node.isSeed) {
      drawVector(ctx, 0, 0, node.forces.gx * 34, node.forces.gy * 34, '#e5a246'); // gravity
      drawVector(ctx, 0, 0, node.forces.sx * 48, node.forces.sy * 48, '#5da88c'); // spring
      drawVector(ctx, 0, 0, node.forces.rx * 28, node.forces.ry * 28, '#d9774a'); // repulsion
    }

    // Soft tactile drop shadow
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = isSelected ? 22 : 12;
    ctx.shadowOffsetY = 6;

    // Outer subtle selection ring
    if (isSelected || node.isSeed) {
      ctx.beginPath();
      ctx.arc(0, 0, node.radius + (isSelected ? 7 : 5 + pulse * 3), 0, Math.PI * 2);
      ctx.strokeStyle = isSelected ? 'rgba(229, 162, 70, 0.75)' : 'rgba(229, 162, 70, 0.28)';
      ctx.lineWidth = isSelected ? 2 : 1.2;
      ctx.stroke();
    }

    // Node body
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

    // Inner cluster indicator dot & trail badge
    if (!node.isSeed) {
      ctx.beginPath();
      ctx.arc(0, -4, 5, 0, Math.PI * 2);
      ctx.fillStyle = node.color;
      ctx.fill();
    }

    ctx.font = node.isSeed ? '700 11px ui-monospace, SFMono-Regular, monospace' : '600 10px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = node.isSeed ? '#17120c' : '#d8cfc2';
    ctx.fillText(node.isSeed ? 'SEED' : (node.role || '').toUpperCase(), 0, node.isSeed ? 4 : 12);

    // Trail number pill
    if (node.trailOrder !== null) {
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

    // Crisp label beneath medallion
    const label = node.name.length > 28 ? node.name.slice(0, 26) + '…' : node.name;
    ctx.font = isSelected ? '600 12px ui-sans-serif, system-ui, sans-serif' : '500 11px ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = isSelected ? '#f6d48a' : '#e6ddd0';
    ctx.fillText(label, 0, node.radius + 17);

    // X-Ray metadata annotation
    if (state.xray) {
      ctx.font = '9.5px ui-monospace, SFMono-Regular, monospace';
      ctx.fillStyle = node.layer === 'deterministic' ? '#8ee0be' : (node.layer === 'probabilistic' ? '#f4c474' : '#9dd0e8');
      ctx.fillText(`${node.layer.toUpperCase()} · w=${node.weight}`, 0, -node.radius - 9);
    }

    ctx.restore();
  }

  // Student Whiteboard Draft Spores (sidecar .sporos.notes)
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
  const maxLen = 70;
  const scale = len > maxLen ? maxLen / len : 1;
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

  // Smooth camera glide
  state.camera.x += (state.camera.targetX - state.camera.x) * 0.12;
  state.camera.y += (state.camera.targetY - state.camera.y) * 0.12;
  state.camera.zoom += (state.camera.targetZoom - state.camera.zoom) * 0.12;

  if (state.bundle) {
    physics.step(dt);
  }

  ctx.save();
  ctx.scale(dpr, dpr);
  if (state.bundle && state.view === 'overworld') {
    overworld.render(ctx, width, height, state.camera, state.bundle, state, now);
  } else {
    drawSporeSpill(now);
  }
  ctx.restore();

  if (state.xray && state.xrayTab === 'node' && state.hoveredId) {
    updateXrayPanel();
  }

  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// ============================================================================
// Pointer, Keyboard, Search & Drag-and-Drop Interactions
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

  if (state.view === 'spill') {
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

  const moveDist = Math.hypot(sx - state.pointerDownPos.x, sy - state.pointerDownPos.y);
  if (moveDist > 4) state.pointerMoved = true;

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

  // Hover detection
  const hit = state.view === 'overworld' ? overworld.hitTest(w.x, w.y) : physics.hitTest(w.x, w.y);
  const draftHit = !hit ? hitTestDraft(w.x, w.y) : null;
  const nextHover = hit ? hit.id : null;
  if (nextHover !== state.hoveredId) {
    state.hoveredId = nextHover;
    if (state.xray) updateXrayPanel();
  }
  canvas.style.cursor = (hit || draftHit) ? 'pointer' : 'grab';
});

canvas.addEventListener('pointerup', (e) => {
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const w = screenToWorld(sx, sy);

  if (state.draggingNode) {
    const node = state.draggingNode;
    node.dragging = false;
    state.draggingNode = null;
    if (!state.pointerMoved) {
      focusSpore(node.id);
    }
    return;
  }

  if (state.panning) {
    state.panning = false;
    if (!state.pointerMoved) {
      const hit = state.view === 'overworld' ? overworld.hitTest(w.x, w.y) : physics.hitTest(w.x, w.y);
      if (hit) {
        focusSpore(hit.id);
      } else {
        const draftHit = hitTestDraft(w.x, w.y);
        if (draftHit) {
          openDrawerForDraft(draftHit);
        }
      }
    }
  }
});

canvas.addEventListener('dblclick', (e) => {
  if (!state.bundle) return;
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
  state.camera.targetZoom = Math.max(0.45, Math.min(2.6, state.camera.targetZoom * factor));
}, { passive: false });

// Toolbar & keyboard bindings
dom.btnOpenGenesis.addEventListener('click', () => {
  dismissTitleScreen();
  physics.ejectFromSeed();
});
dom.btnRunAttract.addEventListener('click', () => beginAttractMode());
dom.btnViewSpill.addEventListener('click', () => { stopAttractMode(); setView('spill'); });
dom.btnViewOverworld.addEventListener('click', () => { stopAttractMode(); setView('overworld'); });
dom.btnRespill.addEventListener('click', () => {
  stopAttractMode();
  setView('spill');
  state.camera.targetX = 0;
  state.camera.targetY = 0;
  state.camera.targetZoom = 1;
  physics.ejectFromSeed();
});
dom.btnXray.addEventListener('click', () => { stopAttractMode(); setXray(!state.xray); });
dom.btnCloseDrawer.addEventListener('click', () => { stopAttractMode(); closeDrawer(); });

dom.btnTrailNext.addEventListener('click', () => {
  stopAttractMode();
  if (state.trailNodes.length === 0) return;
  state.trailIndex = (state.trailIndex + 1) % state.trailNodes.length;
  focusSpore(state.trailNodes[state.trailIndex]['@id']);
});

dom.btnTrailPrev.addEventListener('click', () => {
  stopAttractMode();
  if (state.trailNodes.length === 0) return;
  state.trailIndex = (state.trailIndex - 1 + state.trailNodes.length) % state.trailNodes.length;
  focusSpore(state.trailNodes[state.trailIndex]['@id']);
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
  if (!state.bundle?.primeText) return;
  try {
    await navigator.clipboard.writeText(state.bundle.primeText);
    showToast('Copied PRIME.md to clipboard — ready to paste into any AI!');
  } catch {
    showToast('Clipboard unavailable — open PRIME.md via X-Ray or fallback.');
  }
});

// Offline search via pre-baked search.json
dom.searchInput.addEventListener('input', () => {
  const q = dom.searchInput.value.trim();
  if (!q || !state.bundle?.searchIndex) {
    dom.searchResults.classList.add('hidden');
    return;
  }
  const hits = querySearchIndex(state.bundle.searchIndex, q);
  dom.searchResults.innerHTML = '';
  if (hits.length === 0) {
    dom.searchResults.innerHTML = '<div class="search-item"><div class="search-item-snippet">No matching spores found offline.</div></div>';
  } else {
    for (const hit of hits) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'search-item';
      btn.innerHTML = `<div class="search-item-title">${hit.title}</div><div class="search-item-snippet">${hit.snippet}</div>`;
      btn.addEventListener('click', () => {
        stopAttractMode();
        dom.searchResults.classList.add('hidden');
        dom.searchInput.value = '';
        if (hit.id === 'PRIME.md') {
          openDrawerForSpore({
            '@id': 'PRIME.md',
            name: 'PRIME.md — Agent Priming Brief',
            'sporos:role': 'prime',
            'sporos:cluster': 'root',
            'sporos:weight': 1.0,
            'sporos:layer': 'probabilistic',
          });
        } else {
          focusSpore(hit.id);
        }
      });
      dom.searchResults.appendChild(btn);
    }
  }
  dom.searchResults.classList.remove('hidden');
});

document.addEventListener('click', (e) => {
  if (!e.target.closest('.search-wrap')) {
    dom.searchResults.classList.add('hidden');
  }
});

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  if (state.attractActive) {
    stopAttractMode();
    return;
  }
  if (e.key === 'x' || e.key === 'X') {
    setXray(!state.xray);
  } else if (e.key === 'Escape') {
    closeDrawer();
    closeWhiteboard();
  } else if (e.key === 'ArrowRight') {
    dom.btnTrailNext.click();
  } else if (e.key === 'ArrowLeft') {
    dom.btnTrailPrev.click();
  }
});

// File picker & drag-and-drop .sporos loading
dom.fileInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  stopAttractMode();
  const buf = await file.arrayBuffer();
  await openSporosArrayBuffer(buf, file.name);
  dom.fileInput.value = '';
});

window.addEventListener('dragover', (e) => {
  e.preventDefault();
  dom.dropVeil.classList.remove('hidden');
});
window.addEventListener('dragleave', (e) => {
  if (e.relatedTarget === null) dom.dropVeil.classList.add('hidden');
});
window.addEventListener('drop', async (e) => {
  e.preventDefault();
  dom.dropVeil.classList.add('hidden');
  const file = e.dataTransfer?.files?.[0];
  if (!file) return;
  stopAttractMode();
  const buf = await file.arrayBuffer();
  await openSporosArrayBuffer(buf, file.name);
});

// Boot: preload bundled genesis.sporos while displaying Title Screen countdown
loadBundledGenesis({ startAttract: false, keepTitle: true }).catch((err) => {
  console.warn('Could not auto-fetch genesis.sporos (open a local .sporos file instead):', err);
  dom.countdownLabel.textContent = 'Drop any .sporos file to begin';
});
