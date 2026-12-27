/**
 * Sporos Browser Packager, 5-Pillar Pedagogical Auditor & Handoff Store (v0.7.0)
 *
 * Zero-dependency browser counterpart to cli/sporos.mjs:
 *   - Deterministic 5-Pillar Syllabus Completeness Grader (exact parity with CLI)
 *   - Pure-JS ZIP writer (STORE + IEEE 802.3 CRC-32) producing spec-compliant .sporos files
 *   - Real WebCrypto SHA-256 checksums.sha256 + canonical rootHash
 *   - Real NIST FIPS 205 SLH-DSA-SHA2-128f Post-Quantum sealing (shared viewport/pqc-slh-dsa.js)
 *   - IndexedDB handoff so teachers can jump 1-click from Germinator -> live Sporos Viewport
 * License: AGPL-3.0
 */

import {
  slhDsaKeygen,
  slhDsaSign,
  slhDsaVerify,
  keyFingerprint,
  bytesToBase64,
  base64ToBytes,
} from './pqc-slh-dsa.js';

const enc = new TextEncoder();

// ============================================================================
// Pure-JS CRC-32 + Spec-Compliant ZIP Archive Writer (Zero Dependencies)
// ============================================================================
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[i] = c >>> 0;
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function concatUint8Arrays(chunks) {
  const total = chunks.reduce((s, a) => s + a.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

/**
 * Builds a clean, spec-compliant ZIP archive (UTF-8 filenames, deterministic order).
 * Uses STORE (method 0) for instant zero-dependency browser packaging and 100% OS/CLI compatibility.
 */
export function buildZipBytes(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = enc.encode(file.name);
    const data = file.data instanceof Uint8Array ? file.data : enc.encode(String(file.data));
    const crc = crc32(data);
    const size = data.length;

    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);      // version needed
    lv.setUint16(6, 0x0800, true);  // UTF-8 flag
    lv.setUint16(8, 0, true);       // STORE
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5421, true); // fixed deterministic DOS date
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);

    localParts.push(local, data);
    centralParts.push(central);
    offset += local.length + data.length;
  }

  const centralDir = concatUint8Arrays(centralParts);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralDir.length, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return concatUint8Arrays([...localParts, centralDir, eocd]);
}

// ============================================================================
// WebCrypto SHA-256 + Base64 Helpers
// ============================================================================
export async function sha256Hex(input) {
  const bytes = input instanceof Uint8Array ? input : enc.encode(String(input));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function slugify(text) {
  return String(text || 'untitled')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'unit';
}

// ============================================================================
// Offline Full-Text Search Index Builder (Matches cli/sporos.mjs search.json)
// ============================================================================
const STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'are', 'was', 'were',
  'will', 'have', 'has', 'had', 'not', 'but', 'you', 'your', 'our', 'can',
  'into', 'about', 'how', 'why', 'what', 'when', 'where', 'which', 'their',
]);

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

function buildSearchIndex(docs) {
  const postings = {};
  const indexedDocs = docs.map((d) => {
    const clean = d.text.replace(/[#*_`>[\]()]/g, ' ').replace(/\s+/g, ' ').trim();
    const tokens = tokenize(`${d.title} ${clean}`);
    const freq = new Map();
    for (const tok of tokens) freq.set(tok, (freq.get(tok) || 0) + 1);
    for (const [tok, count] of freq.entries()) {
      if (!postings[tok]) postings[tok] = [];
      postings[tok].push([d.id, count]);
    }
    return {
      id: d.id,
      title: d.title,
      role: d.role || 'source',
      snippet: clean.slice(0, 180) + (clean.length > 180 ? '…' : ''),
    };
  });
  return {
    schemaVersion: '0.1',
    generatedAt: new Date().toISOString(),
    docCount: indexedDocs.length,
    docs: indexedDocs,
    postings,
  };
}

// ============================================================================
// Live Deterministic 5-Pillar Syllabus Completeness Auditor
// ============================================================================
export function auditGerminatorDraft(draft) {
  const spores = Array.isArray(draft.spores) ? draft.spores : [];
  const factoids = Array.isArray(draft.factoids) ? draft.factoids : [];
  const gaps = Array.isArray(draft.gaps) ? draft.gaps : [];
  const objectives = (draft.learningObjectives || []).filter((o) => String(o).trim().length > 0);
  const enforceClassroom = (draft.audience || 'classroom') === 'classroom';

  const gateErrors = [];
  const warnings = [];
  const autoGaps = [];

  // Pillar 1: Human Stewardship (30 pts)
  let attestedCount = 0;
  let passedChecks = 0;
  let requiredChecks = 0;
  const sporeStatuses = spores.map((sp) => {
    const rationale = String(sp.rationale || '').trim();
    const hasRationale = rationale.length >= 20 && !/^todo[:\s]/i.test(rationale);
    const isProb = sp.layer === 'probabilistic';
    const check = sp.comprehensionCheck || null;
    const checkPassed = !isProb || (check && check.status === 'passed' && String(check.humanResponse || '').trim().length >= 20);
    if (isProb) {
      requiredChecks++;
      if (checkPassed) passedChecks++;
    }
    const verified = hasRationale && checkPassed;
    if (verified) attestedCount++;

    if (enforceClassroom && !hasRationale) {
      gateErrors.push(`"${sp.title}" needs a teacher rationale (≥ 20 characters explaining why students need it).`);
    }
    if (enforceClassroom && isProb && !checkPassed) {
      gateErrors.push(`AI-assisted spore "${sp.title}" requires a passed Teacher Comprehension Check.`);
    }

    return {
      id: sp.id,
      title: sp.title,
      layer: sp.layer,
      hasRationale,
      checkPassed,
      verified,
    };
  });

  const stewardshipScore = spores.length > 0
    ? Math.round((attestedCount / spores.length) * 30)
    : 0;

  // Pillar 2: Relational Density (20 pts)
  const degree = new Map(spores.map((s) => [s.id, 0]));
  for (const sp of spores) {
    for (const rel of sp.relations || []) {
      if (degree.has(rel.target)) {
        degree.set(sp.id, (degree.get(sp.id) || 0) + 1);
        degree.set(rel.target, (degree.get(rel.target) || 0) + 1);
      }
    }
  }
  const connectedCount = spores.filter((s) => (degree.get(s.id) || 0) > 0).length;
  const orphanSpores = spores.filter((s) => (degree.get(s.id) || 0) === 0);
  if (orphanSpores.length > 0 && spores.length > 1) {
    autoGaps.push({
      id: 'auto-orphan-spores',
      category: 'relational-density',
      severity: 'recommended',
      description: `${orphanSpores.length} spore(s) have no concept links yet (${orphanSpores.map((s) => s.title).join(', ')}). Connect them so students see how ideas fit together.`,
      status: 'open',
      isAuto: true,
    });
  }
  const relationalScore = spores.length <= 1
    ? (spores.length === 1 ? 10 : 0)
    : Math.round((connectedCount / spores.length) * 20);

  // Pillar 3: Real-World Grounding (20 pts)
  const realWorldSpores = spores.filter(
    (s) => Boolean(String(s.realWorldHook || '').trim()) || (s.relations || []).some((r) => r.type === 'appliesInRealWorld' || r.type === 'transmutes')
  ).length;
  const hookPts = spores.length > 0 ? Math.min(12, Math.round((realWorldSpores / Math.max(1, Math.min(spores.length, 3))) * 12)) : 0;
  const factoidPts = Math.min(8, factoids.length * 4);
  const groundingScore = Math.min(20, hookPts + factoidPts);
  if (factoids.length === 0) {
    autoGaps.push({
      id: 'auto-no-factoids',
      category: 'real-world',
      severity: 'recommended',
      description: 'Add at least 1–2 Outer-Orbit Factoids from neighboring subjects so curious students see surprising cross-disciplinary connections in 3D Cosmos.',
      status: 'open',
      isAuto: true,
    });
  }

  // Pillar 4: Pedagogical Progression (15 pts)
  const hasSeed = spores.some((s) => s.role === 'seed');
  const hasObjectives = objectives.length >= 2;
  const hasRichThesis = String(draft.thesis || '').trim().length >= 30;
  const trailCount = spores.filter((s) => Number.isInteger(s.trailOrder)).length;
  let progressionScore = 0;
  if (hasSeed) progressionScore += 4;
  if (hasObjectives) progressionScore += 4;
  if (hasRichThesis) progressionScore += 3;
  if (spores.length > 0) progressionScore += Math.round((trailCount / spores.length) * 4);
  progressionScore = Math.min(15, progressionScore);

  // Pillar 5: Gap Resolution & Offline Hygiene (15 pts)
  const openCritical = gaps.filter((g) => g.severity === 'critical' && g.status === 'open');
  const deferredNoNote = gaps.filter((g) => g.status === 'intentionally-deferred' && String(g.resolutionNote || '').trim().length < 10);
  if (enforceClassroom && openCritical.length > 0) {
    gateErrors.push(`${openCritical.length} unresolved critical syllabus gap(s) must be addressed or intentionally deferred with a teacher note.`);
  }
  if (enforceClassroom && deferredNoNote.length > 0) {
    gateErrors.push(`Deferred syllabus gap(s) require a brief resolutionNote explaining how you handle it in class.`);
  }
  const externalUrls = spores.some((s) => /!\[[^\]]*\]\(https?:\/\//i.test(s.body || '') || /<(script|iframe)\b[^>]+https?:\/\//i.test(s.body || ''));
  if (externalUrls) {
    warnings.push('External http(s) image/script URL detected — archive assets locally for strict offline classroom readiness.');
  }
  let hygieneScore = 15;
  hygieneScore -= Math.min(9, openCritical.length * 5);
  hygieneScore -= Math.min(4, deferredNoNote.length * 2);
  if (externalUrls) hygieneScore -= 4;
  hygieneScore = Math.max(0, hygieneScore);

  const score = Math.min(100, stewardshipScore + relationalScore + groundingScore + progressionScore + hygieneScore);
  const grade = score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 70 ? 'C' : score >= 60 ? 'D' : 'F';
  const classroomGatePassed = !enforceClassroom || gateErrors.length === 0;
  const stewardStatus = attestedCount === spores.length && spores.length > 0 && classroomGatePassed
    ? 'steward-verified'
    : 'incomplete';

  return {
    score,
    grade,
    stewardStatus,
    enforceClassroom,
    classroomGatePassed,
    attestedCount,
    totalSpores: spores.length,
    passedChecks,
    requiredChecks,
    pillars: {
      humanStewardship: { score: stewardshipScore, max: 30 },
      relationalDensity: { score: relationalScore, max: 20 },
      realWorldGrounding: { score: groundingScore, max: 20 },
      pedagogicalProgression: { score: progressionScore, max: 15 },
      gapResolutionHygiene: { score: hygieneScore, max: 15 },
    },
    sporeStatuses,
    gateErrors,
    warnings,
    autoGaps,
  };
}

// ============================================================================
// Steward Local PQC Keypair Storage (Browser-Generated NIST FIPS 205 Key)
// ============================================================================
const PQC_KEY_STORAGE = 'sporos.germinator.pqcKey.v1';

export function loadSavedStewardPqcKey() {
  try {
    const raw = localStorage.getItem(PQC_KEY_STORAGE);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.publicKeyBase64 && parsed?.secretKeyBase64) {
      // Ensure canonical NIST FIPS 205 key fingerprint matches CLI & zip-reader.js
      parsed.keyId = keyFingerprint(base64ToBytes(parsed.publicKeyBase64));
      return parsed;
    }
  } catch { /* ignore */ }
  return null;
}

export async function generateStewardPqcKey(label = 'Teacher Steward Key') {
  const { publicKey, secretKey } = slhDsaKeygen();
  const pubB64 = bytesToBase64(publicKey);
  const secB64 = bytesToBase64(secretKey);
  const keyId = keyFingerprint(publicKey);
  const keyObj = {
    schemaVersion: '0.4',
    algorithm: 'slh-dsa-sha2-128f',
    standard: 'NIST FIPS 205',
    quantumSafe: true,
    keyId,
    label,
    role: 'steward',
    createdAt: new Date().toISOString(),
    publicKeyBase64: pubB64,
    secretKeyBase64: secB64,
  };
  try {
    localStorage.setItem(PQC_KEY_STORAGE, JSON.stringify(keyObj));
  } catch { /* ignore */ }
  return keyObj;
}

export function extractPublicKeyRecord(keyObj) {
  return {
    keyId: keyObj.keyId,
    label: keyObj.label,
    role: keyObj.role || 'steward',
    algorithm: keyObj.algorithm,
    standard: keyObj.standard || 'NIST FIPS 205',
    quantumSafe: true,
    publicKeyBase64: keyObj.publicKeyBase64,
    createdAt: keyObj.createdAt,
  };
}

// ============================================================================
// Build & Post-Quantum Seal a Spec-Compliant .sporos Bundle in the Browser!
// ============================================================================
export async function buildAndSealSporosBundle(draft, { pqcKey = null, passkeyRecord = null, passkeySigner = null } = {}) {
  const audit = auditGerminatorDraft(draft);
  if (audit.enforceClassroom && !audit.classroomGatePassed) {
    throw new Error(`Classroom Stewardship Gate blocked sealing:\n- ${audit.gateErrors.join('\n- ')}`);
  }

  const slug = slugify(draft.title);
  const bundleId = `sporos:${slug}`;
  const nowIso = new Date().toISOString();
  const stewardName = String(draft.stewardName || 'Classroom Teacher').trim();
  const stewardId = `steward:${slugify(stewardName)}`;

  // Assign canonical internal archive paths (seed/ for seed spore, corpus/ for rest)
  const idToPath = new Map();
  const usedPaths = new Set();
  for (const sp of draft.spores) {
    const folder = sp.role === 'seed' ? 'seed' : 'corpus';
    let base = slugify(sp.title).replace(/-/g, '_');
    let candidate = `${folder}/${base}.md`;
    let n = 2;
    while (usedPaths.has(candidate)) candidate = `${folder}/${base}_${n++}.md`;
    usedPaths.add(candidate);
    idToPath.set(sp.id, candidate);
  }

  // Cluster color palette
  const clusterPalette = {
    seed: { label: 'Core Thesis', color: '#e5a246' },
    concepts: { label: 'Core Concepts', color: '#5da88c' },
    applied: { label: 'Real-World Lab', color: '#d9774a' },
    inquiry: { label: 'Inquiry & Proofs', color: '#6ba3be' },
  };

  // Build Markdown payloads + compute exact contentSha256 per spore
  const payloadFiles = []; // { name, data: Uint8Array }
  const searchDocs = [];
  const attestations = [];
  const hasPart = [];
  const graphEntities = [];
  const createActions = [];

  for (const sp of draft.spores) {
    const filePath = idToPath.get(sp.id);
    const mdLines = [`# ${sp.title}`, '', (sp.body || '').trim()];
    if (String(sp.realWorldHook || '').trim()) {
      mdLines.push('', '## Real-World Connection', '', sp.realWorldHook.trim());
    }
    const mdText = mdLines.join('\n').trim() + '\n';
    const mdBytes = enc.encode(mdText);
    const contentHash = await sha256Hex(mdBytes);

    payloadFiles.push({ name: filePath, data: mdBytes });
    searchDocs.push({ id: filePath, title: sp.title, role: sp.role, text: mdText });
    hasPart.push({ '@id': filePath });

    const mappedRelations = (sp.relations || [])
      .filter((r) => idToPath.has(r.target))
      .map((r) => ({
        target: idToPath.get(r.target),
        type: r.type || 'buildsOn',
        ...(r.transmutation ? { transmutation: r.transmutation } : {}),
      }));

    graphEntities.push({
      '@id': filePath,
      '@type': 'File',
      name: sp.title,
      encodingFormat: 'text/markdown',
      'sporos:role': sp.role || 'source',
      'sporos:cluster': sp.cluster || (sp.role === 'seed' ? 'seed' : 'concepts'),
      'sporos:weight': typeof sp.weight === 'number' ? sp.weight : (sp.role === 'seed' ? 1.0 : 0.82),
      'sporos:trailOrder': sp.trailOrder ?? 1,
      'sporos:layer': sp.layer || 'human',
      'sporos:summary': sp.summary || (sp.body || '').slice(0, 140),
      ...(mappedRelations.length > 0 ? { 'sporos:relations': mappedRelations } : {}),
    });

    if (sp.layer === 'probabilistic') {
      createActions.push({
        '@id': `#action-${slugify(sp.title)}`,
        '@type': 'CreateAction',
        name: `AI-assisted drafting of ${sp.title}`,
        instrument: draft.aiModelLabel || 'sporos-germinator:guided-coach',
        result: { '@id': filePath },
        'sporos:promptTemplate': 'germinator_syllabus_v1',
        'sporos:humanApprovedBy': stewardName,
        'sporos:layer': 'probabilistic',
      });
    }

    attestations.push({
      sporeId: filePath,
      status: 'human-verified',
      contentSha256: contentHash,
      stewardId,
      verifiedAt: nowIso,
      rationale: String(sp.rationale || '').trim(),
      ...(sp.layer === 'probabilistic' && sp.comprehensionCheck
        ? {
            comprehensionCheck: {
              prompt: sp.comprehensionCheck.prompt,
              humanResponse: sp.comprehensionCheck.humanResponse,
              status: sp.comprehensionCheck.status || 'passed',
              answeredAt: nowIso,
            },
          }
        : {}),
    });
  }

  // Build PRIME.md (Agent & Teacher Briefing Contract)
  const objList = (draft.learningObjectives || []).filter((o) => String(o).trim()).map((o) => `- ${o.trim()}`).join('\n');
  const invList = draft.spores.map((s) => `- \`${idToPath.get(s.id)}\` — **${s.title}** (${s.role}, ${s.layer})`).join('\n');
  const primeText = [
    `# ${draft.title} — PRIME.md`,
    '',
    '## 1. Core Seed & Intent',
    `${draft.thesis || 'A teacher-curated, steward-verified offline syllabus bundle.'}`,
    '',
    `- **Grade / Level:** ${draft.gradeLevel || 'General'}`,
    `- **Subject:** ${draft.subject || 'Interdisciplinary'}`,
    `- **Steward:** ${stewardName}`,
    '',
    '### Learning Objectives',
    objList || '- Understand and apply core concepts to everyday life.',
    '',
    '## 2. The Unsolved Seam',
    `Bridges classroom theory directly to real-world situations so learners see *why* ${draft.subject || 'these ideas'} matter outside the textbook.`,
    '',
    '## 3. Donor Parts & Corpus Inventory',
    invList,
    '',
    '## 4. Graph, Tensions & Provenance Notes',
    `Built with **Sporos Germinator v0.7.0** (Completeness Grade **${audit.grade} · ${audit.score}/100**). Every spore was reviewed and attested by ${stewardName}.`,
    '',
  ].join('\n');
  payloadFiles.push({ name: 'PRIME.md', data: enc.encode(primeText) });
  searchDocs.push({ id: 'PRIME.md', title: 'PRIME.md — Unit Brief', role: 'prime', text: primeText });

  // Build manifest.json (RO-Crate JSON-LD + sporos:factoids[])
  const mappedFactoids = (draft.factoids || [])
    .filter((f) => f.title && f.fact)
    .map((f, idx) => ({
      id: f.id || `factoid-${idx + 1}`,
      title: f.title,
      domain: f.domain || 'Neighboring Discipline',
      fact: f.fact,
      bridgeNote: f.bridgeNote || '',
      targetSpore: idToPath.get(f.targetSpore) || idToPath.get(draft.spores[0]?.id) || 'seed/seed.md',
      eccentricity: typeof f.eccentricity === 'number' ? f.eccentricity : 0.62,
    }));

  const manifestObj = {
    '@context': [
      'https://w3id.org/ro/crate/1.1/context',
      {
        sporos: 'https://sporos.org/ns/v0.1#',
      },
    ],
    'sporos:specVersion': '0.5',
    'sporos:bundleId': bundleId,
    'sporos:audience': draft.audience || 'classroom',
    'sporos:gradeLevel': draft.gradeLevel || 'Grade 9',
    'sporos:state': 'hydrated',
    'sporos:immutable': true,
    'sporos:defaultView': 'cards',
    'sporos:clusters': clusterPalette,
    'sporos:factoids': mappedFactoids,
    '@graph': [
      {
        '@id': './',
        '@type': 'Dataset',
        name: draft.title,
        description: draft.thesis || `${draft.title} classroom syllabus bundle.`,
        datePublished: nowIso.slice(0, 10),
        license: 'https://creativecommons.org/licenses/by-sa/4.0/',
        hasPart,
      },
      ...graphEntities,
      ...createActions,
    ],
  };
  payloadFiles.push({ name: 'manifest.json', data: enc.encode(JSON.stringify(manifestObj, null, 2) + '\n') });

  // Build stewardship.json
  const stewardshipObj = {
    schemaVersion: '0.3',
    bundleId,
    audience: draft.audience || 'classroom',
    gradeLevel: draft.gradeLevel || 'Grade 9',
    steward: {
      id: stewardId,
      name: stewardName,
      role: 'educator',
    },
    learningObjectives: (draft.learningObjectives || []).filter((o) => String(o).trim()),
    attestations,
    gaps: (draft.gaps || []).map((g) => ({
      id: g.id,
      category: g.category || 'pedagogy',
      severity: g.severity || 'recommended',
      description: g.description,
      status: g.status || 'addressed',
      ...(g.resolutionNote ? { resolutionNote: g.resolutionNote } : {}),
    })),
    auditSnapshot: {
      score: audit.score,
      grade: audit.grade,
      auditedAt: nowIso,
      auditor: 'sporos-germinator-v0.7.0',
    },
  };
  payloadFiles.push({ name: 'stewardship.json', data: enc.encode(JSON.stringify(stewardshipObj, null, 2) + '\n') });

  // Build search.json
  const searchObj = buildSearchIndex(searchDocs);
  payloadFiles.push({ name: 'search.json', data: enc.encode(JSON.stringify(searchObj, null, 2) + '\n') });

  // Sort payload files canonically & compute checksums.sha256 + canonical rootHash!
  payloadFiles.sort((a, b) => a.name.localeCompare(b.name));
  const checksumLines = [];
  for (const pf of payloadFiles) {
    const h = await sha256Hex(pf.data);
    checksumLines.push(`${h}  ${pf.name}`);
  }
  const checksumsText = checksumLines.join('\n') + '\n';
  const checksumsBytes = enc.encode(checksumsText);
  const rootHash = `sha256:${await sha256Hex(checksumsBytes)}`;

  const archiveFiles = [
    ...payloadFiles,
    { name: 'checksums.sha256', data: checksumsBytes },
  ];

  // Optional Post-Quantum (NIST FIPS 205 SLH-DSA-SHA2-128f) + Passkey seal.json
  const signatures = [];
  let signMs = 0;
  if (pqcKey && pqcKey.secretKeyBase64 && pqcKey.publicKeyBase64) {
    const t0 = performance.now();
    const pkBytes = base64ToBytes(pqcKey.publicKeyBase64);
    const skBytes = base64ToBytes(pqcKey.secretKeyBase64);
    const derivedKeyId = keyFingerprint(pkBytes);
    const sigBytes = slhDsaSign(checksumsBytes, skBytes);
    signMs = Math.round(performance.now() - t0);
    // Self-verify right after signing so we guarantee zero corrupt seals!
    const ok = slhDsaVerify(checksumsBytes, sigBytes, pkBytes);
    if (!ok) throw new Error('Post-Quantum SLH-DSA self-verification failed.');

    signatures.push({
      algorithm: 'slh-dsa-sha2-128f',
      standard: 'NIST FIPS 205',
      quantumSafe: true,
      keyId: derivedKeyId,
      signer: pqcKey.label || stewardName,
      role: 'steward',
      signedAt: nowIso,
      publicKeyBase64: pqcKey.publicKeyBase64,
      signatureBase64: bytesToBase64(sigBytes),
    });
  }
  const resolvedPasskey = passkeyRecord || (typeof passkeySigner === 'function' ? await passkeySigner(rootHash) : null);
  if (resolvedPasskey) {
    signatures.push(resolvedPasskey);
  }

  if (signatures.length > 0) {
    const sealObj = {
      schemaVersion: '0.4',
      bundleId,
      rootHash,
      sealedAt: nowIso,
      signatures,
    };
    archiveFiles.push({ name: 'seal.json', data: enc.encode(JSON.stringify(sealObj, null, 2) + '\n') });
  }

  const zipBytes = buildZipBytes(archiveFiles);
  const filename = `${slug}.sporos`;

  return {
    filename,
    bundleId,
    rootHash,
    zipBytes,
    sizeBytes: zipBytes.length,
    fileCount: archiveFiles.length,
    signMs,
    pqcSealed: signatures.some((s) => s.quantumSafe),
    passkeySealed: signatures.some((s) => s.algorithm === 'webauthn-es256'),
    publicKeyRecord: pqcKey ? extractPublicKeyRecord(pqcKey) : null,
    audit,
  };
}

// ============================================================================
// IndexedDB Live Handoff: Germinator Studio -> Sporos Viewport (1-Click Open!)
// ============================================================================
const HANDOFF_DB = 'sporos-germinator-handoff';
const HANDOFF_STORE = 'bundles';

function openHandoffDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(HANDOFF_DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(HANDOFF_STORE)) {
        req.result.createObjectStore(HANDOFF_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveBundleForViewportHandoff(result) {
  const db = await openHandoffDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(HANDOFF_STORE, 'readwrite');
    tx.objectStore(HANDOFF_STORE).put(
      {
        filename: result.filename,
        bundleId: result.bundleId,
        rootHash: result.rootHash,
        bytes: result.zipBytes,
        publicKeyRecord: result.publicKeyRecord || null,
        savedAt: Date.now(),
      },
      'latest'
    );
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export async function loadHandoffBundleForViewport() {
  const db = await openHandoffDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(HANDOFF_STORE, 'readonly');
    const req = tx.objectStore(HANDOFF_STORE).get('latest');
    req.onsuccess = () => { db.close(); resolve(req.result || null); };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}
