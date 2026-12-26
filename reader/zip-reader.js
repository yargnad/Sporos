/**
 * Zero-dependency browser ZIP parser & SHA-256 verifier for .sporos containers.
 * Supports STORE (0) and DEFLATE (8) via native DecompressionStream('deflate-raw').
 * License: AGPL-3.0
 */

const textDecoder = new TextDecoder('utf-8');

async function inflateRaw(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(bytes);
  writer.close();
  const out = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(out);
}

export async function sha256Hex(bytes) {
  const hashBuf = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hashBuf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Parses a .sporos ZIP ArrayBuffer into a Map of entries and verifies checksums.sha256.
 */
export async function loadSporosBuffer(arrayBuffer, filename = 'bundle.sporos') {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);

  if (bytes.length < 22) {
    throw new Error('File is too small to be a valid .sporos ZIP container.');
  }

  // Find End of Central Directory signature (0x06054b50)
  const minPos = Math.max(0, bytes.length - 65557);
  let eocdPos = -1;
  for (let i = bytes.length - 22; i >= minPos; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos === -1) {
    throw new Error('Invalid .sporos file: ZIP End of Central Directory not found.');
  }

  const totalEntries = view.getUint16(eocdPos + 10, true);
  let pos = view.getUint32(eocdPos + 16, true);
  const entries = new Map();

  for (let i = 0; i < totalEntries; i++) {
    if (view.getUint32(pos, true) !== 0x02014b50) {
      throw new Error(`Corrupt ZIP Central Directory at byte ${pos}.`);
    }
    const method = view.getUint16(pos + 10, true);
    const compressedSize = view.getUint32(pos + 20, true);
    const uncompressedSize = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);
    const name = textDecoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/')) continue;
    if (name.startsWith('/') || name.includes('..') || name.includes('\\')) {
      throw new Error(`Rejected unsafe archive path: ${name}`);
    }

    if (view.getUint32(localOffset, true) !== 0x04034b50) {
      throw new Error(`Invalid ZIP Local Header for ${name}.`);
    }
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const dataOffset = localOffset + 30 + localNameLen + localExtraLen;
    const slice = bytes.subarray(dataOffset, dataOffset + compressedSize);

    let data;
    if (method === 0) {
      data = slice;
    } else if (method === 8) {
      data = await inflateRaw(slice);
    } else {
      throw new Error(`Unsupported compression method ${method} for ${name}.`);
    }

    entries.set(name, {
      name,
      method,
      compressedSize,
      uncompressedSize,
      data,
    });
  }

  if (!entries.has('manifest.json') || !entries.has('PRIME.md')) {
    throw new Error('Archive is missing required manifest.json or PRIME.md.');
  }

  const getText = (p) => {
    const e = entries.get(p);
    return e ? textDecoder.decode(e.data) : null;
  };
  const getJson = (p) => {
    const t = getText(p);
    return t ? JSON.parse(t) : null;
  };

  const manifest = getJson('manifest.json');
  const primeText = getText('PRIME.md') || '';
  const attract = getJson('attract.json');
  const leads = getJson('leads.json');
  const searchIndex = getJson('search.json');
  const signature = getJson('signature.ed25519');
  const stewardship = getJson('stewardship.json');

  // Verify SHA-256 integrity manifest & compute canonical rootHash
  let rootHash = null;
  let integrityStatus = 'unverified';
  const integrityErrors = [];

  const checksumEntry = entries.get('checksums.sha256');
  if (checksumEntry) {
    rootHash = `sha256:${await sha256Hex(checksumEntry.data)}`;
    const lines = textDecoder.decode(checksumEntry.data).split('\n').filter(Boolean);
    const listed = new Set();
    let ok = true;

    for (const line of lines) {
      const m = line.match(/^([a-f0-9]{64})  (.+)$/);
      if (!m) {
        integrityErrors.push(`Malformed checksum line: ${line}`);
        ok = false;
        continue;
      }
      const [, expected, relPath] = m;
      listed.add(relPath);
      const entry = entries.get(relPath);
      if (!entry) {
        integrityErrors.push(`Missing file: ${relPath}`);
        ok = false;
        continue;
      }
      const actual = await sha256Hex(entry.data);
      if (actual !== expected) {
        integrityErrors.push(`Digest mismatch on ${relPath}`);
        ok = false;
      }
    }

    for (const name of entries.keys()) {
      if (name === 'checksums.sha256' || name === 'signature.ed25519') continue;
      if (!listed.has(name)) {
        integrityErrors.push(`Unlisted file: ${name}`);
        ok = false;
      }
    }

    integrityStatus = ok ? (signature ? 'verified-sealed' : 'verified') : 'tampered';
  }

  // Load baked 16-bit /theme/ assets if present
  let theme = null;
  if (entries.has('theme/palette.json') && entries.has('theme/sprites.json')) {
    const loadImg = async (p) => {
      const e = entries.get(p);
      if (!e) return null;
      const blob = new Blob([e.data], { type: 'image/png' });
      return createImageBitmap(blob);
    };
    theme = {
      palette: getJson('theme/palette.json'),
      spritesMeta: getJson('theme/sprites.json'),
      parallaxBg: await loadImg('theme/parallax_bg.png'),
      tileset: await loadImg('theme/tileset.png'),
      sprites: await loadImg('theme/sprites.png'),
    };
  }

  // Extract graph entities
  const graph = manifest['@graph'] || [];
  const rootEntity = graph.find((n) => n['@id'] === './') || { name: filename };
  const spores = graph.filter((n) => {
    const id = n['@id'];
    return id && id !== './' && !id.startsWith('#') && entries.has(id);
  });
  const provenance = graph.filter((n) => {
    const t = Array.isArray(n['@type']) ? n['@type'] : [n['@type']];
    return t.includes('CreateAction');
  });

  const storeCount = [...entries.values()].filter((e) => e.method === 0).length;
  const deflateCount = [...entries.values()].filter((e) => e.method === 8).length;
  const bundleId = manifest['sporos:bundleId'] || filename.replace(/\.sporos$/i, '');
  const linkedBundles = Array.isArray(manifest['sporos:linkedBundles']) ? manifest['sporos:linkedBundles'] : [];

  // Client-side pedagogical stewardship verification & 5-pillar completeness audit
  const audit = await evaluateStewardshipClient(manifest, entries, spores, stewardship);

  return {
    filename,
    bundleId,
    linkedBundles,
    totalBytes: bytes.length,
    entries,
    getText,
    getJson,
    manifest,
    rootEntity,
    primeText,
    attract,
    leads,
    searchIndex,
    signature,
    stewardship,
    audit,
    theme,
    spores,
    provenance,
    rootHash,
    integrityStatus,
    integrityErrors,
    stats: {
      fileCount: entries.size,
      storeCount,
      deflateCount,
    },
  };
}

/**
 * Verifies stewardship.json contentSha256 digests and computes the 5-pillar
 * bidirectional syllabus completeness rubric offline in the browser.
 */
async function evaluateStewardshipClient(manifest, entries, spores, stewardship) {
  const audience = manifest['sporos:audience'] || stewardship?.audience || 'personal';
  const enforceClassroom = audience === 'classroom';
  const attMap = new Map();
  if (stewardship && Array.isArray(stewardship.attestations)) {
    for (const a of stewardship.attestations) {
      if (a && typeof a.sporeId === 'string') attMap.set(a.sporeId, a);
    }
  }

  const gateErrors = [];
  if (enforceClassroom && !stewardship) {
    gateErrors.push('Classroom bundle is missing stewardship.json.');
  }

  let verifiedCount = 0;
  let staleCount = 0;
  let aiSporeCount = 0;
  let aiComprehensionPassed = 0;
  const sporeStatuses = [];
  const attestationBySporeId = new Map();

  for (const s of spores) {
    const id = s['@id'];
    const layer = s['sporos:layer'] || 'deterministic';
    const isAi = layer === 'probabilistic';
    if (isAi) aiSporeCount++;

    const entry = entries.get(id);
    const actualSha = entry ? await sha256Hex(entry.data) : null;
    const att = attMap.get(id) || null;

    let status = 'unattested';
    let fresh = false;
    let rationaleOk = false;
    let compPassed = false;

    if (att) {
      fresh = Boolean(actualSha && att.contentSha256 === actualSha);
      rationaleOk = typeof att.rationale === 'string' && att.rationale.trim().length >= 20 && !att.rationale.trim().startsWith('TODO:');
      compPassed = att.comprehensionCheck?.status === 'passed' &&
        typeof att.comprehensionCheck?.humanResponse === 'string' &&
        att.comprehensionCheck.humanResponse.trim().length >= 20 &&
        !att.comprehensionCheck.humanResponse.trim().startsWith('TODO:');

      if (!fresh) {
        status = 'stale';
        staleCount++;
        if (enforceClassroom) gateErrors.push(`Spore "${id}" changed after verification (stale contentSha256).`);
      } else if (att.status === 'human-verified' && rationaleOk && (!isAi || compPassed)) {
        status = 'human-verified';
        verifiedCount++;
        if (isAi) aiComprehensionPassed++;
      } else {
        status = att.status || 'needs-review';
        if (enforceClassroom) gateErrors.push(`Spore "${id}" failed classroom attestation requirements.`);
      }
    } else if (enforceClassroom) {
      gateErrors.push(`Spore "${id}" has no attestation in stewardship.json.`);
    }

    const record = {
      sporeId: id,
      name: s.name || id,
      layer,
      status,
      fresh,
      rationale: att?.rationale || null,
      comprehensionCheck: att?.comprehensionCheck || null,
      verifiedAt: att?.verifiedAt || null,
      stewardId: att?.stewardId || null,
    };
    sporeStatuses.push(record);
    attestationBySporeId.set(id, record);
  }

  const gaps = Array.isArray(stewardship?.gaps) ? stewardship.gaps : [];
  let openCriticalGaps = 0;
  for (const g of gaps) {
    if (g.severity === 'critical' && g.status === 'open') {
      openCriticalGaps++;
      if (enforceClassroom) gateErrors.push(`Open critical gap "${g.id}": ${g.description}`);
    }
    if (g.status === 'intentionally-deferred' && (!g.resolutionNote || g.resolutionNote.trim().length < 10)) {
      if (enforceClassroom) gateErrors.push(`Deferred gap "${g.id}" lacks a human resolutionNote.`);
    }
  }

  // 5-pillar completeness score (mirrors cli/sporos.mjs)
  const totalSpores = spores.length;
  const p1 = totalSpores > 0 ? Math.round((verifiedCount / totalSpores) * 30) : 0;

  const inbound = new Map(spores.map((s) => [s['@id'], 0]));
  const outbound = new Map(spores.map((s) => [s['@id'], 0]));
  let transmutationCount = 0;
  for (const s of spores) {
    for (const r of s['sporos:relations'] || []) {
      outbound.set(s['@id'], (outbound.get(s['@id']) || 0) + 1);
      if (!r.targetBundle && inbound.has(r.target)) {
        inbound.set(r.target, (inbound.get(r.target) || 0) + 1);
      }
      if (r.targetBundle && (r.transmutation || r.type === 'appliesInRealWorld' || r.type === 'transmutes')) {
        transmutationCount++;
      }
    }
  }
  const orphans = spores.filter((s) => (inbound.get(s['@id']) || 0) === 0 && (outbound.get(s['@id']) || 0) === 0).length;
  const p2 = totalSpores > 0 ? Math.round(((totalSpores - orphans) / totalSpores) * 20) : 0;

  const hasLinkedBundles = Array.isArray(manifest['sporos:linkedBundles']) && manifest['sporos:linkedBundles'].length > 0;
  let p3 = 5;
  if (hasLinkedBundles && transmutationCount >= 2) p3 = 20;
  else if (hasLinkedBundles && transmutationCount >= 1) p3 = 16;
  else if (hasLinkedBundles || transmutationCount >= 1) p3 = 12;

  const trailCount = spores.filter((s) => Number.isInteger(s['sporos:trailOrder'])).length;
  const objectivesCount = Array.isArray(stewardship?.learningObjectives)
    ? stewardship.learningObjectives.filter((o) => typeof o === 'string' && !o.startsWith('TODO:')).length
    : 0;
  const p4 = Math.min(15, Math.round((trailCount / Math.max(1, totalSpores)) * 12) + (objectivesCount > 0 ? 3 : 0));
  const p5 = Math.max(0, 15 - openCriticalGaps * 5 - (gaps.length === 0 ? 3 : 0));

  const score = p1 + p2 + p3 + p4 + p5;
  const grade = score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 70 ? 'C' : score >= 60 ? 'D' : 'F';

  let stewardStatus = 'unattested';
  if (staleCount > 0) stewardStatus = 'stale';
  else if (totalSpores > 0 && verifiedCount === totalSpores && openCriticalGaps === 0 && gateErrors.length === 0) {
    stewardStatus = 'steward-verified';
  } else if (verifiedCount > 0) {
    stewardStatus = 'partial';
  }

  return {
    audience,
    enforceClassroom,
    gradeLevel: stewardship?.gradeLevel || null,
    steward: stewardship?.steward || null,
    learningObjectives: stewardship?.learningObjectives || [],
    stewardStatus,
    classroomGatePassed: !enforceClassroom || gateErrors.length === 0,
    gateErrors,
    score,
    grade,
    pillars: {
      humanStewardship: { score: p1, max: 30, verified: verifiedCount, total: totalSpores, stale: staleCount, aiSpores: aiSporeCount, aiComprehensionPassed },
      relationalDensity: { score: p2, max: 20, orphans },
      realWorldGrounding: { score: p3, max: 20, transmutations: transmutationCount },
      pedagogicalProgression: { score: p4, max: 15, trailStops: trailCount, learningObjectives: objectivesCount },
      gapAndOfflineHygiene: { score: p5, max: 15, gapsLogged: gaps.length, openCriticalGaps },
    },
    gaps,
    sporeStatuses,
    attestationBySporeId,
  };
}

/**
 * Queries the pre-baked search.json inverted index offline with zero latency.
 */
export function querySearchIndex(searchIndex, rawQuery) {
  if (!searchIndex || !rawQuery) return [];
  const terms = rawQuery
    .toLowerCase()
    .replace(/[^a-z0-9\-]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  if (terms.length === 0) return [];

  const scores = new Map();
  const postings = searchIndex.postings || {};
  const keys = Object.keys(postings);

  for (const term of terms) {
    for (const key of keys) {
      if (key === term || key.startsWith(term)) {
        const boost = key === term ? 2.0 : 1.0;
        for (const [docIdx, count] of postings[key]) {
          scores.set(docIdx, (scores.get(docIdx) || 0) + count * boost);
        }
      }
    }
  }

  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([docIdx, score]) => ({
      ...searchIndex.docs[docIdx],
      score,
    }));
}
