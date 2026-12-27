/**
 * Sporos Germinator v0.7.0 — Guided AI Teacher's Assistant & Syllabus Studio Controller
 *
 * 6-Milestone anti-slop authoring workflow:
 *   1. Plant the Seed (Starter blueprints or custom topic -> AI blueprint)
 *   2. Shape Your Spores (Edit markdown, reorder Guided Trail, wire relations)
 *   3. Real-World Hooks & Outer-Orbit Comets (sporos:factoids[])
 *   4. Active Stewardship Check (Teacher rationales & 1-min comprehension checks)
 *   5. Bidirectional Syllabus Critic (Live 5-pillar completeness score + gap resolution)
 *   6. Post-Quantum Seal & Launch (NIST FIPS 205 SLH-DSA + optional Passkey -> 1-click Open in Viewport!)
 * License: AGPL-3.0
 */

import {
  SPOROS_THEMES,
  getActiveTheme,
  applyTheme,
  initSavedTheme,
} from './themes.js';
import {
  auditGerminatorDraft,
  loadSavedStewardPqcKey,
  generateStewardPqcKey,
  extractPublicKeyRecord,
  buildAndSealSporosBundle,
  saveBundleForViewportHandoff,
} from './packager.js';
import {
  loadAiConfig,
  saveAiConfig,
  getAiModelLabel,
  testAiConnection,
  STARTER_BLUEPRINTS,
  generateUnitBlueprint,
  suggestOuterFactoid,
  runSyllabusCritic,
} from './ai-engine.js';
import { sealRootHashWithPasskey, isWebAuthnSupported } from './passkey.js';

const DRAFT_STORAGE_KEY = 'sporos.germinator.draft.v1';

// ============================================================================
// State & Persistence
// ============================================================================
function createDefaultDraft() {
  const starter = structuredClone(STARTER_BLUEPRINTS[0]);
  return {
    title: starter.label,
    subject: starter.subject,
    gradeLevel: starter.gradeLevel,
    stewardName: 'Ms. Rivera',
    audience: 'classroom',
    thesis: starter.thesis,
    learningObjectives: starter.learningObjectives,
    spores: starter.spores,
    factoids: starter.factoids,
    gaps: starter.gaps,
    aiModelLabel: 'sporos-germinator:offline-coach',
  };
}

function loadDraft() {
  try {
    const raw = JSON.parse(localStorage.getItem(DRAFT_STORAGE_KEY) || 'null');
    if (raw && Array.isArray(raw.spores) && raw.spores.length > 0) return raw;
  } catch { /* ignore */ }
  return createDefaultDraft();
}

const state = {
  step: 1,
  draft: loadDraft(),
  aiConfig: loadAiConfig(),
  pqcKey: loadSavedStewardPqcKey(),
  lastBuilt: null,
};

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('germ-toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
}

function persistDraft() {
  try {
    localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(state.draft));
    const el = document.getElementById('live-save-status');
    if (el) el.textContent = `Saved ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  } catch { /* ignore */ }
  updateCompletenessRail();
}

// ============================================================================
// Shared Theme Picker (Same Skinnable Engine as Sporos Viewport!)
// ============================================================================
function renderThemePill() {
  const active = getActiveTheme();
  const sw = document.getElementById('germ-theme-swatches');
  const nm = document.getElementById('germ-theme-name');
  const pop = document.getElementById('germ-theme-popover');
  nm.textContent = active.name;
  sw.innerHTML = active.swatches
    .map((c) => `<span class="theme-swatch-dot" style="background:${c}"></span>`)
    .join('');

  pop.innerHTML = '';
  for (const t of SPOROS_THEMES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `germ-theme-opt ${t.id === active.id ? 'active' : ''}`.trim();
    btn.innerHTML = `<span class="theme-swatches">${t.swatches.map((c) => `<span class="theme-swatch-dot" style="background:${c}"></span>`).join('')}</span><span>${t.name}</span>`;
    btn.addEventListener('click', () => {
      applyTheme(t);
      renderThemePill();
      pop.classList.add('hidden');
      showToast(`Theme switched to ${t.name} (synced with Viewport)`);
    });
    pop.appendChild(btn);
  }
}

document.getElementById('btn-germ-theme').addEventListener('click', (e) => {
  e.stopPropagation();
  document.getElementById('germ-theme-popover').classList.toggle('hidden');
});

document.addEventListener('click', (e) => {
  if (!e.target.closest('.germ-theme-wrap')) {
    document.getElementById('germ-theme-popover').classList.add('hidden');
  }
});

// ============================================================================
// AI Backend Settings Modal
// ============================================================================
function syncAiPill() {
  const lbl = document.getElementById('ai-pill-label');
  const dot = document.getElementById('ai-status-dot');
  if (state.aiConfig.mode === 'local-hub') {
    lbl.textContent = `AI: Local Hub (${state.aiConfig.model || 'LLM'})`;
    dot.className = 'status-dot ok';
  } else if (state.aiConfig.mode === 'byok') {
    lbl.textContent = `AI: BYOK (${state.aiConfig.model || 'API'})`;
    dot.className = 'status-dot ok';
  } else {
    lbl.textContent = 'AI: Offline Guided Coach';
    dot.className = 'status-dot ok';
  }
}

function openAiModal() {
  const modal = document.getElementById('ai-modal');
  document.querySelectorAll('input[name="ai-mode"]').forEach((r) => {
    r.checked = r.value === state.aiConfig.mode;
  });
  document.getElementById('inp-ai-url').value = state.aiConfig.baseUrl || '';
  document.getElementById('inp-ai-model').value = state.aiConfig.model || '';
  document.getElementById('inp-ai-key').value = state.aiConfig.apiKey || '';
  syncAiModalFields();
  document.getElementById('ai-test-output').classList.add('hidden');
  modal.classList.remove('hidden');
}

function syncAiModalFields() {
  const mode = document.querySelector('input[name="ai-mode"]:checked')?.value || 'offline-coach';
  const showEndpoint = mode !== 'offline-coach';
  document.getElementById('ai-endpoint-fields').classList.toggle('hidden', !showEndpoint);
  const urlInp = document.getElementById('inp-ai-url');
  if (mode === 'local-hub' && !urlInp.value) urlInp.value = 'http://localhost:11434/v1';
}

document.querySelectorAll('input[name="ai-mode"]').forEach((r) => {
  r.addEventListener('change', syncAiModalFields);
});

document.getElementById('btn-ai-settings').addEventListener('click', openAiModal);
document.getElementById('btn-close-ai-modal').addEventListener('click', () => {
  document.getElementById('ai-modal').classList.add('hidden');
});
document.getElementById('ai-modal').addEventListener('click', (e) => {
  if (e.target.id === 'ai-modal') e.target.classList.add('hidden');
});

function readAiModalConfig() {
  return {
    mode: document.querySelector('input[name="ai-mode"]:checked')?.value || 'offline-coach',
    baseUrl: document.getElementById('inp-ai-url').value.trim(),
    model: document.getElementById('inp-ai-model').value.trim() || 'qwen2.5:14b',
    apiKey: document.getElementById('inp-ai-key').value.trim(),
  };
}

document.getElementById('btn-test-ai').addEventListener('click', async () => {
  const cfg = readAiModalConfig();
  const out = document.getElementById('ai-test-output');
  out.textContent = 'Testing connection…';
  out.className = 'ai-test-output';
  out.classList.remove('hidden');
  const res = await testAiConnection(cfg);
  out.textContent = res.message;
  out.className = `ai-test-output ${res.ok ? 'ok' : 'err'}`;
});

document.getElementById('btn-save-ai').addEventListener('click', () => {
  state.aiConfig = readAiModalConfig();
  state.draft.aiModelLabel = getAiModelLabel(state.aiConfig);
  saveAiConfig(state.aiConfig);
  syncAiPill();
  document.getElementById('ai-modal').classList.add('hidden');
  showToast(`Saved AI backend: ${document.getElementById('ai-pill-label').textContent}`);
});

// ============================================================================
// Live 5-Pillar Completeness Meter & Milestone Checkmarks
// ============================================================================
function updateCompletenessRail() {
  const audit = auditGerminatorDraft(state.draft);
  const ring = document.getElementById('score-ring-fill');
  const circ = 226.2;
  ring.style.strokeDashoffset = String(circ - (circ * audit.score) / 100);
  ring.style.stroke = audit.score >= 85 ? 'var(--accent-sage)' : (audit.score >= 65 ? 'var(--accent-amber)' : 'var(--accent-terracotta)');

  document.getElementById('live-grade').textContent = audit.grade;
  document.getElementById('live-score').textContent = `${audit.score}/100`;

  const gatePill = document.getElementById('live-gate-pill');
  if (audit.classroomGatePassed && audit.stewardStatus === 'steward-verified') {
    gatePill.textContent = '✓ Ready to Seal';
    gatePill.className = 'gate-pill ok';
  } else if (!audit.enforceClassroom) {
    gatePill.textContent = 'Personal / Open Draft';
    gatePill.className = 'gate-pill ok';
  } else {
    gatePill.textContent = `${audit.gateErrors.length} Gate Item${audit.gateErrors.length === 1 ? '' : 's'} Left`;
    gatePill.className = 'gate-pill warn';
  }

  const pillarMeta = [
    ['Human Stewardship', audit.pillars.humanStewardship],
    ['Relational Density', audit.pillars.relationalDensity],
    ['Real-World Grounding', audit.pillars.realWorldGrounding],
    ['Progression & Trail', audit.pillars.pedagogicalProgression],
    ['Gaps & Hygiene', audit.pillars.gapResolutionHygiene],
  ];
  const bars = document.getElementById('pillar-bars');
  bars.innerHTML = pillarMeta
    .map(([name, p]) => {
      const pct = Math.round((p.score / p.max) * 100);
      return `<div class="pillar-row">
        <div class="pillar-row-top"><span>${name}</span><span>${p.score}/${p.max}</span></div>
        <div class="pillar-track"><div class="pillar-fill" style="width:${pct}%"></div></div>
      </div>`;
    })
    .join('');

  // Milestone completion indicators
  const d = state.draft;
  const doneFlags = {
    1: Boolean(d.title?.trim() && d.thesis?.trim() && (d.learningObjectives || []).filter((x) => x.trim()).length >= 2),
    2: d.spores.length >= 2 && audit.pillars.relationalDensity.score >= 12,
    3: (d.factoids || []).length >= 1,
    4: audit.attestedCount === audit.totalSpores && audit.totalSpores > 0,
    5: d.gaps.every((g) => g.severity !== 'critical' || g.status !== 'open'),
    6: Boolean(state.lastBuilt),
  };

  for (let i = 1; i <= 6; i++) {
    const btn = document.querySelector(`.milestone-btn[data-step="${i}"]`);
    const chk = document.getElementById(`ms-check-${i}`);
    if (!btn || !chk) continue;
    btn.classList.toggle('done', doneFlags[i]);
    chk.textContent = doneFlags[i] ? '✓' : String(i);
  }
}

function goToStep(stepNum) {
  state.step = Math.max(1, Math.min(6, Number(stepNum) || 1));
  document.querySelectorAll('.stage-panel').forEach((p) => {
    p.classList.toggle('hidden', Number(p.dataset.panel) !== state.step);
  });
  document.querySelectorAll('.milestone-btn').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.step) === state.step);
  });
  if (state.step === 1) renderStep1();
  else if (state.step === 2) renderStep2();
  else if (state.step === 3) renderStep3();
  else if (state.step === 4) renderStep4();
  else if (state.step === 5) renderStep5();
  else if (state.step === 6) renderStep6();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

document.querySelectorAll('.milestone-btn').forEach((btn) => {
  btn.addEventListener('click', () => goToStep(Number(btn.dataset.step)));
});
document.querySelectorAll('[data-goto-step]').forEach((btn) => {
  btn.addEventListener('click', () => goToStep(Number(btn.dataset.gotoStep)));
});

// ============================================================================
// STEP 1: Plant the Seed & Starter Blueprints
// ============================================================================
function renderStarterBlueprints() {
  const grid = document.getElementById('starter-grid');
  grid.innerHTML = '';
  for (const bp of STARTER_BLUEPRINTS) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'starter-card';
    card.dataset.starterId = bp.id;
    card.innerHTML = `
      <span class="starter-tag">${bp.subject} · ${bp.gradeLevel}</span>
      <strong>${bp.label}</strong>
      <small>${bp.thesis}</small>
    `;
    card.addEventListener('click', () => {
      const clone = structuredClone(bp);
      state.draft = {
        ...state.draft,
        title: clone.label,
        subject: clone.subject,
        gradeLevel: clone.gradeLevel,
        thesis: clone.thesis,
        learningObjectives: clone.learningObjectives,
        spores: clone.spores,
        factoids: clone.factoids,
        gaps: clone.gaps,
      };
      state.lastBuilt = null;
      persistDraft();
      renderStep1();
      showToast(`Loaded "${clone.label}" blueprint — ready to customize & verify!`);
    });
    grid.appendChild(card);
  }
}

function renderStep1() {
  document.getElementById('inp-title').value = state.draft.title || '';
  document.getElementById('inp-subject').value = state.draft.subject || '';
  document.getElementById('inp-grade').value = state.draft.gradeLevel || '';
  document.getElementById('inp-steward').value = state.draft.stewardName || '';
  document.getElementById('inp-audience').value = state.draft.audience || 'classroom';
  document.getElementById('inp-thesis').value = state.draft.thesis || '';
  document.getElementById('inp-objectives').value = (state.draft.learningObjectives || []).join('\n');
}

['inp-title', 'inp-subject', 'inp-grade', 'inp-steward', 'inp-audience', 'inp-thesis', 'inp-objectives'].forEach((id) => {
  document.getElementById(id).addEventListener('input', () => {
    state.draft.title = document.getElementById('inp-title').value;
    state.draft.subject = document.getElementById('inp-subject').value;
    state.draft.gradeLevel = document.getElementById('inp-grade').value;
    state.draft.stewardName = document.getElementById('inp-steward').value;
    state.draft.audience = document.getElementById('inp-audience').value;
    state.draft.thesis = document.getElementById('inp-thesis').value;
    state.draft.learningObjectives = document.getElementById('inp-objectives').value
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    persistDraft();
  });
});

document.getElementById('btn-ai-draft-unit').addEventListener('click', async () => {
  const btn = document.getElementById('btn-ai-draft-unit');
  const title = state.draft.title?.trim();
  if (!title) {
    showToast('Enter a Unit Title first (or pick a Starter Blueprint above).');
    return;
  }
  btn.disabled = true;
  btn.textContent = '🌱 Drafting unit blueprint…';
  try {
    const res = await generateUnitBlueprint(state.aiConfig, {
      title,
      subject: state.draft.subject,
      gradeLevel: state.draft.gradeLevel,
      thesis: state.draft.thesis,
      objectives: state.draft.learningObjectives,
    });
    state.draft.thesis = res.data.thesis || state.draft.thesis;
    state.draft.learningObjectives = res.data.learningObjectives || state.draft.learningObjectives;
    state.draft.spores = res.data.spores || state.draft.spores;
    state.draft.factoids = res.data.factoids || state.draft.factoids;
    state.draft.gaps = res.data.gaps || state.draft.gaps;
    state.draft.aiModelLabel = res.source;
    state.lastBuilt = null;
    persistDraft();
    renderStep1();
    showToast(res.warning || `Drafted ${state.draft.spores.length} spores & ${state.draft.factoids.length} outer-orbit comets!`);
    goToStep(2);
  } finally {
    btn.disabled = false;
    btn.textContent = '🌱 Draft Unit Blueprint with AI';
  }
});

// ============================================================================
// STEP 2: Shape Your Spores (Curate, Edit, Order Trail & Wire Links)
// ============================================================================
function renderStep2() {
  const list = document.getElementById('spore-editor-list');
  list.innerHTML = '';

  state.draft.spores.forEach((sp, idx) => {
    const card = document.createElement('div');
    card.className = 'spore-card';
    const otherSpores = state.draft.spores.filter((o) => o.id !== sp.id);

    card.innerHTML = `
      <div class="spore-card-header">
        <div class="spore-badge-row">
          <span class="mini-pill ${sp.role === 'seed' ? 'seed' : ''}">TRAIL #${sp.trailOrder || idx + 1} · ${sp.role}</span>
          <span class="mini-pill ${sp.layer === 'human' ? 'human' : 'prob'}">${sp.layer === 'human' ? 'Human-Authored' : 'AI-Assisted Draft'}</span>
        </div>
        <div class="hero-btn-group">
          <button class="btn btn-ghost btn-sm" data-act="up" type="button" ${idx === 0 ? 'disabled' : ''}>▲</button>
          <button class="btn btn-ghost btn-sm" data-act="down" type="button" ${idx === state.draft.spores.length - 1 ? 'disabled' : ''}>▼</button>
          <button class="btn btn-danger-ghost btn-sm" data-act="del" type="button" ${state.draft.spores.length <= 1 ? 'disabled' : ''}>Remove</button>
        </div>
      </div>

      <div class="form-grid-2">
        <label class="field">
          <span>Spore Title</span>
          <input data-field="title" type="text" value="${escapeAttr(sp.title)}">
        </label>
        <div class="form-grid-2" style="gap:0.5rem;">
          <label class="field">
            <span>Role</span>
            <select data-field="role">
              <option value="seed" ${sp.role === 'seed' ? 'selected' : ''}>Central Seed (Star)</option>
              <option value="source" ${sp.role === 'source' ? 'selected' : ''}>Core Concept (Planet)</option>
              <option value="brief" ${sp.role === 'brief' ? 'selected' : ''}>Applied Lab / Brief (Ringed)</option>
            </select>
          </label>
          <label class="field">
            <span>Authorship Layer</span>
            <select data-field="layer">
              <option value="human" ${sp.layer === 'human' ? 'selected' : ''}>Human-Authored</option>
              <option value="probabilistic" ${sp.layer === 'probabilistic' ? 'selected' : ''}>AI-Assisted</option>
            </select>
          </label>
        </div>
      </div>

      <label class="field">
        <span>1-Sentence Hover Card Summary</span>
        <input data-field="summary" type="text" value="${escapeAttr(sp.summary || '')}">
      </label>

      <label class="field">
        <span>Knowledge Content (Markdown)</span>
        <textarea data-field="body" rows="4">${escapeHtml(sp.body || '')}</textarea>
      </label>

      <label class="field">
        <span>Real-World Connection ("When will I ever use this?")</span>
        <input data-field="realWorldHook" type="text" value="${escapeAttr(sp.realWorldHook || '')}" placeholder="e.g., Used daily by electricians to keep house wiring safe">
      </label>

      <div class="field">
        <span>Concept Links (Light up as constellation arcs in 3D Cosmos &amp; Overworld)</span>
        <div class="rel-chips-row" data-rel-chips></div>
        <div class="rel-chips-row" style="margin-top:0.5rem;">
          <select data-rel-type style="width:auto;">
            <option value="buildsOn">buildsOn →</option>
            <option value="appliesInRealWorld">appliesInRealWorld →</option>
            <option value="transmutes">transmutes →</option>
            <option value="synthesizes">synthesizes →</option>
          </select>
          <select data-rel-target style="width:auto;max-width:280px;">
            ${otherSpores.map((o) => `<option value="${escapeAttr(o.id)}">${escapeHtml(o.title)}</option>`).join('')}
          </select>
          <button class="btn btn-sm" data-act="add-rel" type="button">+ Link Concept</button>
        </div>
      </div>
    `;

    // Render existing relation chips
    const relWrap = card.querySelector('[data-rel-chips]');
    for (const [rIdx, rel] of (sp.relations || []).entries()) {
      const targetSpore = state.draft.spores.find((s) => s.id === rel.target);
      const chip = document.createElement('span');
      chip.className = 'rel-chip';
      chip.innerHTML = `${escapeHtml(rel.type)} → ${escapeHtml(targetSpore?.title || rel.target)} <button type="button" aria-label="Remove link">×</button>`;
      chip.querySelector('button').addEventListener('click', () => {
        sp.relations.splice(rIdx, 1);
        persistDraft();
        renderStep2();
      });
      relWrap.appendChild(chip);
    }

    card.querySelectorAll('[data-field]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const f = inp.dataset.field;
        sp[f] = inp.value;
        if (f === 'role') {
          sp.cluster = sp.role === 'seed' ? 'seed' : (sp.role === 'brief' ? 'applied' : 'concepts');
          sp.weight = sp.role === 'seed' ? 1.0 : (sp.role === 'brief' ? 0.9 : 0.85);
        }
        if (f === 'layer' && sp.layer === 'probabilistic' && !sp.comprehensionCheck) {
          sp.comprehensionCheck = {
            prompt: `How would you explain "${sp.title}" in your own words if a student asks why it matters?`,
            humanResponse: '',
            status: 'pending',
          };
        }
        persistDraft();
      });
    });

    card.querySelector('[data-act="up"]').addEventListener('click', () => {
      if (idx === 0) return;
      [state.draft.spores[idx - 1], state.draft.spores[idx]] = [state.draft.spores[idx], state.draft.spores[idx - 1]];
      renumberTrail();
      persistDraft();
      renderStep2();
    });
    card.querySelector('[data-act="down"]').addEventListener('click', () => {
      if (idx >= state.draft.spores.length - 1) return;
      [state.draft.spores[idx + 1], state.draft.spores[idx]] = [state.draft.spores[idx], state.draft.spores[idx + 1]];
      renumberTrail();
      persistDraft();
      renderStep2();
    });
    card.querySelector('[data-act="del"]').addEventListener('click', () => {
      const removedId = sp.id;
      state.draft.spores.splice(idx, 1);
      for (const other of state.draft.spores) {
        other.relations = (other.relations || []).filter((r) => r.target !== removedId);
      }
      renumberTrail();
      persistDraft();
      renderStep2();
    });
    card.querySelector('[data-act="add-rel"]').addEventListener('click', () => {
      const type = card.querySelector('[data-rel-type]').value;
      const target = card.querySelector('[data-rel-target]').value;
      if (!target) return;
      sp.relations = sp.relations || [];
      if (!sp.relations.some((r) => r.target === target && r.type === type)) {
        sp.relations.push({ target, type });
        persistDraft();
        renderStep2();
      }
    });

    list.appendChild(card);
  });
}

function renumberTrail() {
  state.draft.spores.forEach((s, i) => { s.trailOrder = i + 1; });
}

document.getElementById('btn-add-spore').addEventListener('click', () => {
  const nextNum = state.draft.spores.length + 1;
  state.draft.spores.push({
    id: `sp-${Date.now()}`,
    title: `Concept #${nextNum}`,
    role: 'source',
    cluster: 'concepts',
    weight: 0.82,
    trailOrder: nextNum,
    layer: 'human',
    summary: 'Concise 1-sentence summary shown on hover.',
    body: 'Explain the concept simply with a concrete example your students can visualize.',
    realWorldHook: '',
    rationale: '',
    relations: state.draft.spores[0] ? [{ target: state.draft.spores[0].id, type: 'buildsOn' }] : [],
  });
  persistDraft();
  renderStep2();
});

// ============================================================================
// STEP 3: Real-World Bridges & Outer-Orbit Grazing Factoid Comets
// ============================================================================
function renderStep3() {
  const list = document.getElementById('factoid-list');
  list.innerHTML = '';

  if ((state.draft.factoids || []).length === 0) {
    list.innerHTML = `<div class="form-card"><p class="muted-sub">No Outer-Orbit Factoids yet! Click <strong>✦ Suggest Comet Factoid</strong> above to add a surprising fact from a neighboring discipline that swoops into your 3D Cosmos solar system.</p></div>`;
    return;
  }

  state.draft.factoids.forEach((f, idx) => {
    const card = document.createElement('div');
    card.className = 'factoid-card';
    card.innerHTML = `
      <div class="spore-card-header">
        <span class="mini-pill human">✦ OUTER-ORBIT COMET #${idx + 1}</span>
        <button class="btn btn-danger-ghost btn-sm" data-act="del-fac" type="button">Remove</button>
      </div>
      <div class="form-grid-2">
        <label class="field">
          <span>Factoid Title</span>
          <input data-ff="title" type="text" value="${escapeAttr(f.title || '')}">
        </label>
        <label class="field">
          <span>Neighboring Discipline / Domain</span>
          <input data-ff="domain" type="text" value="${escapeAttr(f.domain || '')}" placeholder="e.g., Marine Biology, Ancient History, Music">
        </label>
      </div>
      <label class="field">
        <span>The Impactful Factoid (2–3 sentences)</span>
        <textarea data-ff="fact" rows="2">${escapeHtml(f.fact || '')}</textarea>
      </label>
      <div class="form-grid-2">
        <label class="field">
          <span>Why It Connects (Bridge Note)</span>
          <input data-ff="bridgeNote" type="text" value="${escapeAttr(f.bridgeNote || '')}">
        </label>
        <label class="field">
          <span>Grazes Which Spore at Perihelion?</span>
          <select data-ff="targetSpore">
            ${state.draft.spores.map((s) => `<option value="${escapeAttr(s.id)}" ${f.targetSpore === s.id ? 'selected' : ''}>${escapeHtml(s.title)}</option>`).join('')}
          </select>
        </label>
      </div>
    `;

    card.querySelectorAll('[data-ff]').forEach((inp) => {
      inp.addEventListener('input', () => {
        f[inp.dataset.ff] = inp.value;
        persistDraft();
      });
    });
    card.querySelector('[data-act="del-fac"]').addEventListener('click', () => {
      state.draft.factoids.splice(idx, 1);
      persistDraft();
      renderStep3();
    });
    list.appendChild(card);
  });
}

document.getElementById('btn-ai-suggest-factoid').addEventListener('click', async () => {
  const btn = document.getElementById('btn-ai-suggest-factoid');
  btn.disabled = true;
  try {
    const f = await suggestOuterFactoid(state.aiConfig, state.draft);
    state.draft.factoids = state.draft.factoids || [];
    state.draft.factoids.push(f);
    persistDraft();
    renderStep3();
    showToast(`Added outer-orbit comet "${f.title}"!`);
  } finally {
    btn.disabled = false;
  }
});

document.getElementById('btn-add-factoid').addEventListener('click', () => {
  state.draft.factoids = state.draft.factoids || [];
  state.draft.factoids.push({
    id: `fac-${Date.now()}`,
    title: 'New Neighboring Factoid',
    domain: 'History & Craft',
    fact: '',
    bridgeNote: '',
    targetSpore: state.draft.spores[0]?.id || '',
    eccentricity: 0.62,
  });
  persistDraft();
  renderStep3();
});

// ============================================================================
// STEP 4: Active Stewardship Check (Human Rationale + 1-Min Comprehension Q&A)
// ============================================================================
function renderStep4() {
  const list = document.getElementById('steward-checklist');
  list.innerHTML = '';

  const audit = auditGerminatorDraft(state.draft);
  const statusById = new Map(audit.sporeStatuses.map((s) => [s.id, s]));

  state.draft.spores.forEach((sp) => {
    const st = statusById.get(sp.id) || { hasRationale: false, checkPassed: false, verified: false };
    const card = document.createElement('div');
    card.className = `steward-card ${st.verified ? 'verified' : ''}`.trim();

    const rLen = String(sp.rationale || '').trim().length;
    const isProb = sp.layer === 'probabilistic';
    const check = sp.comprehensionCheck || {
      prompt: `In your own words, why is "${sp.title}" accurate and valuable for your ${state.draft.gradeLevel || 'class'}?`,
      humanResponse: '',
      status: 'pending',
    };
    if (isProb && !sp.comprehensionCheck) sp.comprehensionCheck = check;

    card.innerHTML = `
      <div class="steward-card-header">
        <div>
          <strong>${escapeHtml(sp.title)}</strong>
          <div class="spore-badge-row" style="margin-top:0.25rem;">
            <span class="mini-pill ${isProb ? 'prob' : 'human'}">${isProb ? 'AI-Assisted · Needs Rationale + Check' : 'Human-Authored · Needs Rationale'}</span>
            <span class="mini-pill ${st.verified ? 'ok' : ''}" data-ver-badge>${st.verified ? '✓ Steward Verified' : 'Needs Review'}</span>
          </div>
        </div>
      </div>

      <label class="field">
        <span style="display:flex;justify-content:space-between;">
          <span>Why I'm Including This Spore (Teacher Rationale — shown in "Steward's Note")</span>
          <span class="char-meter ${rLen >= 20 ? 'ok' : ''}" data-rat-meter>${rLen}/20+ chars</span>
        </span>
        <textarea data-rat rows="2" placeholder="e.g., Connects abstract formulas to a real kitchen/shop scenario students immediately recognize.">${escapeHtml(sp.rationale || '')}</textarea>
      </label>

      ${isProb ? `
        <div class="comp-check-box">
          <div class="stage-eyebrow" style="margin-bottom:0.25rem;">1-MINUTE TEACHER COMPREHENSION CHECK (ANTI-SLOP)</div>
          <div class="comp-prompt">${escapeHtml(check.prompt)}</div>
          <label class="field" style="margin-bottom:0.5rem;">
            <span>Your Own Teaching Explanation (≥ 15 chars)</span>
            <textarea data-comp-ans rows="2" placeholder="Write how you'd answer or explain this live in class…">${escapeHtml(check.humanResponse || '')}</textarea>
          </label>
          <button class="btn btn-sm ${check.status === 'passed' ? '' : 'btn-primary'}" data-act="verify-check" type="button">
            ${check.status === 'passed' ? '✓ Comprehension Verified' : '✓ Confirm & Attest Understanding'}
          </button>
        </div>
      ` : ''}
    `;

    const ratInput = card.querySelector('[data-rat]');
    const ratMeter = card.querySelector('[data-rat-meter]');
    const verBadge = card.querySelector('[data-ver-badge]');

    const refreshCardBadge = () => {
      const len = String(sp.rationale || '').trim().length;
      ratMeter.textContent = `${len}/20+ chars`;
      ratMeter.className = `char-meter ${len >= 20 ? 'ok' : ''}`;
      const ok = len >= 20 && (!isProb || (sp.comprehensionCheck?.status === 'passed' && String(sp.comprehensionCheck.humanResponse || '').trim().length >= 15));
      card.classList.toggle('verified', ok);
      verBadge.textContent = ok ? '✓ Steward Verified' : 'Needs Review';
      verBadge.className = `mini-pill ${ok ? 'ok' : ''}`;
    };

    ratInput.addEventListener('input', () => {
      sp.rationale = ratInput.value;
      persistDraft();
      refreshCardBadge();
    });

    if (isProb) {
      const ansEl = card.querySelector('[data-comp-ans]');
      const verifyBtn = card.querySelector('[data-act="verify-check"]');
      ansEl.addEventListener('input', () => {
        sp.comprehensionCheck.humanResponse = ansEl.value;
        if (ansEl.value.trim().length < 15) {
          sp.comprehensionCheck.status = 'pending';
          verifyBtn.textContent = '✓ Confirm & Attest Understanding';
          verifyBtn.classList.add('btn-primary');
        }
        persistDraft();
        refreshCardBadge();
      });
      verifyBtn.addEventListener('click', () => {
        const txt = ansEl.value.trim();
        if (txt.length < 15) {
          showToast('Write at least a brief 15-character explanation in your own words first.');
          ansEl.focus();
          return;
        }
        sp.comprehensionCheck.humanResponse = txt;
        sp.comprehensionCheck.status = 'passed';
        verifyBtn.textContent = '✓ Comprehension Verified';
        verifyBtn.classList.remove('btn-primary');
        persistDraft();
        refreshCardBadge();
        showToast(`Verified comprehension for "${sp.title}"!`);
      });
    }

    list.appendChild(card);
  });
}

// ============================================================================
// STEP 5: Bidirectional Syllabus Critic & Gap Resolution
// ============================================================================
function renderStep5() {
  const audit = auditGerminatorDraft(state.draft);
  const summary = document.getElementById('critic-summary-card');
  summary.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:1rem;flex-wrap:wrap;">
      <div>
        <strong>Current Completeness Grade: ${audit.grade} (${audit.score}/100)</strong>
        <div class="muted-sub">
          ${audit.attestedCount}/${audit.totalSpores} spores verified · ${state.draft.gaps.filter((g) => g.status === 'open').length} open gap(s) · ${(state.draft.factoids || []).length} outer-orbit comet(s)
        </div>
      </div>
      <span class="mini-pill ${audit.classroomGatePassed ? 'ok' : 'danger'}">${audit.classroomGatePassed ? 'Classroom Gate Passed ✓' : 'Action Needed Before Sealing'}</span>
    </div>
  `;

  const list = document.getElementById('gap-list');
  list.innerHTML = '';

  if (state.draft.gaps.length === 0) {
    list.innerHTML = `<div class="form-card"><p class="muted-sub">No open gaps recorded! Click <strong>🔍 Run Syllabus Critic</strong> to check for blind spots, or move on to Seal &amp; Launch.</p></div>`;
    return;
  }

  state.draft.gaps.forEach((gap, idx) => {
    const resolved = gap.status !== 'open';
    const card = document.createElement('div');
    card.className = `gap-card ${gap.severity === 'critical' ? 'critical' : ''} ${resolved ? 'resolved' : ''}`.trim();
    card.innerHTML = `
      <div class="spore-badge-row">
        <span class="mini-pill ${gap.severity === 'critical' ? 'danger' : ''}">${gap.severity}</span>
        <span class="mini-pill">${escapeHtml(gap.category || 'pedagogy')}</span>
        <span class="mini-pill ${resolved ? 'ok' : ''}">${escapeHtml(gap.status)}</span>
      </div>
      <p class="gap-desc">${escapeHtml(gap.description)}</p>
      <label class="field">
        <span>Teacher Resolution Note (How you addressed or intentionally deferred this in class)</span>
        <input data-gap-note type="text" value="${escapeAttr(gap.resolutionNote || '')}" placeholder="e.g., Added a 5-minute shop safety briefing before students touch batteries.">
      </label>
      <div class="gap-actions">
        <button class="btn btn-sm ${gap.status === 'addressed' ? 'btn-primary' : ''}" data-act="addressed" type="button">✓ Mark Addressed</button>
        <button class="btn btn-sm ${gap.status === 'intentionally-deferred' ? 'btn-primary' : ''}" data-act="defer" type="button">Defer With Note</button>
        <button class="btn btn-ghost btn-sm" data-act="reopen" type="button">Reopen</button>
      </div>
    `;

    const noteInp = card.querySelector('[data-gap-note]');
    noteInp.addEventListener('input', () => {
      gap.resolutionNote = noteInp.value;
      persistDraft();
    });
    card.querySelector('[data-act="addressed"]').addEventListener('click', () => {
      gap.status = 'addressed';
      if (!gap.resolutionNote?.trim()) gap.resolutionNote = 'Addressed directly in unit spores and classroom discussion.';
      persistDraft();
      renderStep5();
      showToast('Gap marked addressed — Completeness Score updated!');
    });
    card.querySelector('[data-act="defer"]').addEventListener('click', () => {
      if (String(noteInp.value || '').trim().length < 10) {
        showToast('Add a brief 10+ character note explaining why this is deferred.');
        noteInp.focus();
        return;
      }
      gap.status = 'intentionally-deferred';
      gap.resolutionNote = noteInp.value.trim();
      persistDraft();
      renderStep5();
    });
    card.querySelector('[data-act="reopen"]').addEventListener('click', () => {
      gap.status = 'open';
      persistDraft();
      renderStep5();
    });
    list.appendChild(card);
  });
}

document.getElementById('btn-run-critic').addEventListener('click', async () => {
  const btn = document.getElementById('btn-run-critic');
  btn.disabled = true;
  btn.textContent = '🔍 Auditing syllabus…';
  try {
    const det = auditGerminatorDraft(state.draft);
    const res = await runSyllabusCritic(state.aiConfig, state.draft, det);
    if (res.newGaps.length > 0) {
      state.draft.gaps.push(...res.newGaps);
      persistDraft();
      showToast(`Critic surfaced ${res.newGaps.length} new actionable pointer(s).`);
    } else {
      showToast(`Syllabus Critic found zero new blind spots — Grade ${det.grade} (${det.score}/100)!`);
    }
    renderStep5();
  } finally {
    btn.disabled = false;
    btn.textContent = '🔍 Run Syllabus Critic';
  }
});

// ============================================================================
// STEP 6: Post-Quantum Sealing, Download & 1-Click Live Launch in Viewport!
// ============================================================================
function renderStep6() {
  const audit = auditGerminatorDraft(state.draft);
  const gateBox = document.getElementById('seal-gate-box');

  if (audit.classroomGatePassed) {
    gateBox.className = 'seal-gate-box pass';
    gateBox.innerHTML = `
      <strong>✓ Classroom Stewardship Gate Passed — Grade ${audit.grade} (${audit.score}/100)</strong>
      <div class="muted-sub" style="margin-top:0.25rem;">
        All ${audit.totalSpores} spore(s) are attested by ${escapeHtml(state.draft.stewardName || 'Steward')} with zero open critical syllabus gaps. Ready to seal!
      </div>
    `;
  } else {
    gateBox.className = 'seal-gate-box fail';
    gateBox.innerHTML = `
      <strong>⚠ Classroom Stewardship Gate Needs ${audit.gateErrors.length} Quick Item(s) Before Sealing</strong>
      <ul style="margin:0.45rem 0 0.6rem;padding-left:1.25rem;font-size:0.82rem;line-height:1.5;">
        ${audit.gateErrors.map((e) => `<li>${escapeHtml(e)}</li>`).join('')}
      </ul>
      <div class="hero-btn-group">
        <button class="btn btn-sm btn-primary" type="button" id="btn-jump-step4">Go to Milestone 4 (Steward Check)</button>
        <button class="btn btn-sm" type="button" id="btn-jump-step5">Go to Milestone 5 (Gaps)</button>
      </div>
    `;
    gateBox.querySelector('#btn-jump-step4')?.addEventListener('click', () => goToStep(4));
    gateBox.querySelector('#btn-jump-step5')?.addEventListener('click', () => goToStep(5));
  }

  const keyStatus = document.getElementById('pqc-key-status');
  const expPubBtn = document.getElementById('btn-export-pub-key');
  if (state.pqcKey) {
    keyStatus.textContent = `Active Key: ${state.pqcKey.keyId} (${state.pqcKey.label}) · Stored locally in this browser`;
    expPubBtn.classList.remove('hidden');
  } else {
    keyStatus.textContent = 'No Steward PQC key yet — one will be generated automatically when you click Seal (or click Generate New PQC Key).';
    expPubBtn.classList.add('hidden');
  }

  const buildBtn = document.getElementById('btn-build-seal');
  buildBtn.disabled = !audit.classroomGatePassed;

  const resCard = document.getElementById('seal-result-card');
  if (state.lastBuilt) {
    resCard.classList.remove('hidden');
    document.getElementById('seal-result-title').textContent = `${state.lastBuilt.filename} (${(state.lastBuilt.sizeBytes / 1024).toFixed(1)} KB)`;
    document.getElementById('seal-result-meta').innerHTML = [
      `Bundle ID : ${escapeHtml(state.lastBuilt.bundleId)}`,
      `Root Hash : ${escapeHtml(state.lastBuilt.rootHash)}`,
      `Archive   : ${state.lastBuilt.fileCount} files (manifest.json, PRIME.md, stewardship.json, search.json, checksums.sha256${state.lastBuilt.pqcSealed ? ', seal.json' : ''})`,
      `Seal      : ${state.lastBuilt.pqcSealed ? `NIST FIPS 205 SLH-DSA-SHA2-128f (${state.lastBuilt.signMs}ms)` : 'SHA-256 Integrity Only'}${state.lastBuilt.passkeySealed ? ' + WebAuthn Hardware Passkey' : ''}`,
      `Audit     : Grade ${state.lastBuilt.audit.grade} (${state.lastBuilt.audit.score}/100) · Steward Verified ✓`,
    ].join('<br>');
  } else {
    resCard.classList.add('hidden');
  }
}

document.getElementById('btn-gen-pqc-key').addEventListener('click', async () => {
  const btn = document.getElementById('btn-gen-pqc-key');
  btn.disabled = true;
  btn.textContent = '🔑 Generating FIPS 205 key…';
  try {
    state.pqcKey = await generateStewardPqcKey(`${state.draft.stewardName || 'Teacher'} (Browser Steward Key)`);
    renderStep6();
    showToast(`Generated Post-Quantum key ${state.pqcKey.keyId}!`);
  } finally {
    btn.disabled = false;
    btn.textContent = '🔑 Generate New PQC Key';
  }
});

document.getElementById('btn-export-pub-key').addEventListener('click', () => {
  if (!state.pqcKey) return;
  const pub = {
    schemaVersion: '0.4',
    institution: `${state.draft.stewardName || 'Teacher'} Trusted Key`,
    keys: [extractPublicKeyRecord(state.pqcKey)],
  };
  const blob = new Blob([JSON.stringify(pub, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${state.pqcKey.keyId}.trusted-keys.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast('Exported public-only trusted-keys.json (private key stays safely on your device).');
});

document.getElementById('btn-build-seal').addEventListener('click', async () => {
  const btn = document.getElementById('btn-build-seal');
  const wantPqc = document.getElementById('chk-pqc-seal').checked;
  const wantPasskey = document.getElementById('chk-passkey-seal').checked;

  btn.disabled = true;
  btn.textContent = '🔒 Computing SHA-256 & Post-Quantum Seal…';
  try {
    if (wantPqc && !state.pqcKey) {
      state.pqcKey = await generateStewardPqcKey(`${state.draft.stewardName || 'Teacher'} (Browser Steward Key)`);
    }

    let passkeySigner = null;
    if (wantPasskey) {
      if (!isWebAuthnSupported()) {
        showToast('WebAuthn Passkeys require HTTPS/localhost with Touch ID / Windows Hello — sealing with Post-Quantum key.');
      } else {
        passkeySigner = (rootHash) => sealRootHashWithPasskey(rootHash, { signerName: state.draft.stewardName || 'Steward' });
      }
    }

    const built = await buildAndSealSporosBundle(state.draft, {
      pqcKey: wantPqc ? state.pqcKey : null,
      passkeySigner,
    });
    state.lastBuilt = built;
    await saveBundleForViewportHandoff(built);
    updateCompletenessRail();
    renderStep6();
    showToast(`Sealed ${built.filename} (${built.pqcSealed ? 'NIST FIPS 205 PQC' : 'SHA-256'}) — ready to launch in Viewport!`);
  } catch (err) {
    console.error(err);
    showToast(`Sealing failed: ${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = '🔒 Build & Seal .sporos Bundle';
  }
});

document.getElementById('btn-download-sporos').addEventListener('click', () => {
  if (!state.lastBuilt) return;
  const blob = new Blob([state.lastBuilt.zipBytes], { type: 'application/zip' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = state.lastBuilt.filename;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast(`Downloaded ${state.lastBuilt.filename} — 100% offline-ready!`);
});

document.getElementById('btn-launch-viewport').addEventListener('click', async () => {
  if (!state.lastBuilt) return;
  await saveBundleForViewportHandoff(state.lastBuilt);
  window.location.href = './index.html?from=germinator';
});

document.getElementById('btn-reset-draft').addEventListener('click', () => {
  state.draft = createDefaultDraft();
  state.lastBuilt = null;
  persistDraft();
  goToStep(1);
  showToast('Started a fresh syllabus draft.');
});

// ============================================================================
// Escaping Helpers & Boot
// ============================================================================
function escapeHtml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttr(s) {
  return escapeHtml(s).replace(/"/g, '&quot;');
}

initSavedTheme();
renderThemePill();
syncAiPill();
renderStarterBlueprints();
updateCompletenessRail();
goToStep(1);
