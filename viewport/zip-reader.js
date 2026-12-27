/**
 * Zero-dependency browser ZIP parser, SHA-256 verifier, and Post-Quantum
 * (NIST FIPS 205 SLH-DSA) + WebAuthn Passkey seal verifier for .sporos containers.
 * Supports STORE (0) and DEFLATE (8) via native DecompressionStream('deflate-raw').
 * License: AGPL-3.0
 */

import {
  SLH_DSA_ALG,
  slhDsaVerify,
  base64ToBytes,
  keyFingerprint,
} from './pqc-slh-dsa.js';
import { verifyWebAuthnSignature } from './passkey.js';

const textDecoder = new TextDecoder('utf-8');
const textEncoder = new TextEncoder();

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
 * Parses a .sporos ZIP ArrayBuffer into a Map of entries, verifies checksums.sha256,
 * verifies v0.4 Post-Quantum / Passkey seal.json against pinned trustedKeys, and
 * computes pedagogical stewardship freshness.
 */
export async function loadSporosBuffer(arrayBuffer, filename = 'bundle.sporos', { trustedKeys = [] } = {}) {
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
  const seal = getJson('seal.json');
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
        integrityErrors.push(`Missing file listed in checksums.sha256: "${relPath}"`);
        ok = false;
        continue;
      }
      const actual = await sha256Hex(entry.data);
      if (actual !== expected) {
        integrityErrors.push(`SHA-256 digest mismatch on "${relPath}" (expected ${expected.slice(0, 12)}…, got ${actual.slice(0, 12)}…)`);
        ok = false;
      }
    }

    for (const name of entries.keys()) {
      if (name === 'checksums.sha256' || name === 'signature.ed25519' || name === 'seal.json') continue;
      if (!listed.has(name)) {
        integrityErrors.push(`Unlisted injected file found inside archive: "${name}"`);
        ok = false;
      }
    }

    integrityStatus = ok ? ((seal || signature) ? 'verified-sealed' : 'verified') : 'tampered';
  }

  // Verify v0.4 Hybrid Post-Quantum / Passkey Seal (seal.json)
  const sealReport = await verifySealClient(seal, checksumEntry?.data || null, rootHash, trustedKeys);
  if (sealReport.status === 'broken-seal') {
    integrityStatus = 'tampered';
    integrityErrors.push(...sealReport.errors);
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

  const sealBroken =
    integrityStatus === 'tampered' ||
    sealReport.status === 'broken-seal' ||
    sealReport.status === 'untrusted-key';

  const sealFailureReasons = [
    ...integrityErrors,
    ...(sealReport.status === 'untrusted-key' ? sealReport.errors : []),
  ];

  return {
    filename,
    bundleId,
    linkedBundles,
    rawBytes: bytes,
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
    seal,
    sealReport,
    sealBroken,
    sealFailureReasons,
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

async function verifySealClient(sealDoc, checksumsBytes, rootHash, trustedKeys = []) {
  if (!sealDoc) {
    return { status: 'unsigned', quantumSafe: false, pinned: false, signatures: [], errors: [], verifyMs: 0 };
  }
  const t0 = performance.now();
  const errors = [];
  const trustedMap = new Map();
  for (const k of trustedKeys || []) {
    if (k && k.keyId) trustedMap.set(k.keyId, k);
  }

  if (!checksumsBytes) {
    errors.push('SEAL BROKEN: seal.json present but checksums.sha256 is missing.');
    return { status: 'broken-seal', quantumSafe: false, pinned: false, signatures: [], errors, verifyMs: 0 };
  }
  if (sealDoc.rootHash !== rootHash) {
    errors.push(`SEAL BROKEN: seal.json rootHash (${sealDoc.rootHash?.slice(0, 19)}…) does not match checksums.sha256 (${rootHash?.slice(0, 19)}…).`);
    return { status: 'broken-seal', quantumSafe: false, pinned: false, signatures: [], errors, verifyMs: 0 };
  }
  if (!Array.isArray(sealDoc.signatures) || sealDoc.signatures.length === 0) {
    errors.push('SEAL BROKEN: seal.json contains no signatures.');
    return { status: 'broken-seal', quantumSafe: false, pinned: false, signatures: [], errors, verifyMs: 0 };
  }

  let allValid = true;
  let hasValidPqc = false;
  let hasTrustedPqc = false;
  let hasTrustedAny = false;
  const signatures = [];

  for (const sig of sealDoc.signatures) {
    let verified = false;
    let pinned = false;
    let reason = null;

    try {
      if (sig.algorithm === SLH_DSA_ALG) {
        const pk = base64ToBytes(sig.publicKeyBase64 || '');
        const derivedId = keyFingerprint(pk);
        if (sig.keyId && sig.keyId !== derivedId) {
          reason = 'SLH-DSA keyId does not match public key fingerprint.';
        } else {
          const sigBytes = base64ToBytes(sig.signatureBase64 || '');
          verified = slhDsaVerify(checksumsBytes, sigBytes, pk);
          if (!verified) {
            reason = 'NIST FIPS 205 SLH-DSA-SHA2-128f Post-Quantum signature verification FAILED.';
          } else {
            hasValidPqc = true;
            const tKey = trustedMap.get(derivedId);
            if (tKey && tKey.publicKeyBase64 === sig.publicKeyBase64) {
              pinned = true;
              hasTrustedPqc = true;
              hasTrustedAny = true;
            }
          }
        }
      } else if (sig.algorithm === 'webauthn-es256') {
        const res = await verifyWebAuthnSignature(sig, rootHash);
        verified = res.verified;
        reason = res.reason;
        if (verified && trustedMap.has(sig.keyId)) {
          pinned = true;
          hasTrustedAny = true;
        }
      } else {
        reason = `Unsupported client seal algorithm: ${sig.algorithm}`;
      }
    } catch (err) {
      verified = false;
      reason = `${sig.algorithm} verify error: ${err.message}`;
    }

    if (!verified) {
      allValid = false;
      errors.push(`SEAL BROKEN (${sig.algorithm}): ${reason || 'verification failed'}`);
    }

    signatures.push({
      algorithm: sig.algorithm,
      quantumSafe: Boolean(sig.quantumSafe || sig.algorithm === SLH_DSA_ALG),
      keyId: sig.keyId,
      signer: sig.signer,
      role: sig.role || 'steward',
      verified,
      pinned,
      reason,
      signedAt: sig.signedAt || null,
    });
  }

  const verifyMs = Number((performance.now() - t0).toFixed(1));
  if (!allValid) {
    return { status: 'broken-seal', quantumSafe: false, pinned: false, signatures, errors, verifyMs };
  }
  if (trustedMap.size > 0 && sealDoc.policy?.requirePinnedKey && !hasTrustedAny) {
    errors.push('UNTRUSTED SEAL: Bundle was re-signed with an unknown key NOT pinned in this school\'s trusted-keys.json.');
    return { status: 'untrusted-key', quantumSafe: hasValidPqc, pinned: false, signatures, errors, verifyMs };
  }
  if (hasTrustedPqc) {
    return { status: 'verified-pqc-trusted', quantumSafe: true, pinned: true, signatures, errors, verifyMs };
  }
  if (hasValidPqc) {
    return { status: 'verified-pqc-self-contained', quantumSafe: true, pinned: false, signatures, errors, verifyMs };
  }
  return {
    status: hasTrustedAny ? 'verified-classical-trusted' : 'verified-classical-self-contained',
    quantumSafe: false,
    pinned: hasTrustedAny,
    signatures,
    errors,
    verifyMs,
  };
}

// Minimal CRC-32 & STORE ZIP writer strictly for the live "Test Broken Seal" IT Director pitch demo
const DEMO_CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  DEMO_CRC_TABLE[i] = c >>> 0;
}
function demoCrc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = DEMO_CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Builds a realistic tampered copy of an open bundle in memory (simulating an
 * unauthorized edit to a spore + forged checksums while the original Post-Quantum
 * seal.json catches the forgery!) for live demos to school IT directors.
 */
export async function buildTamperedDemoBuffer(bundle) {
  const targetSpore = bundle.spores.find((s) => s['@id'].startsWith('corpus/')) || bundle.spores[0];
  const targetId = targetSpore ? targetSpore['@id'] : 'PRIME.md';
  const origText = bundle.getText(targetId) || '';
  const alteredData = textEncoder.encode(
    origText + '\n\n<!-- UNAUTHORIZED EDIT: Grade/Answer altered by WarGames dial-in! -->\n'
  );

  // Clone entries, alter target spore, and also simulate attacker trying to recompute checksums.sha256
  // without possessing the School Hub's Post-Quantum SLH-DSA private key!
  const entryList = [];
  const hashLines = [];
  const names = [...bundle.entries.keys()].sort();
  for (const name of names) {
    if (name === 'checksums.sha256' || name === 'seal.json' || name === 'signature.ed25519') continue;
    const data = name === targetId ? alteredData : bundle.entries.get(name).data;
    entryList.push({ name, data });
    hashLines.push(`${await sha256Hex(data)}  ${name}`);
  }

  // If bundle has a PQC seal, let the attacker even try forging checksums.sha256 so the PQC seal catches them!
  // If unsigned, leave original checksums.sha256 so the SHA-256 integrity manifest catches them!
  if (bundle.seal) {
    entryList.push({ name: 'checksums.sha256', data: textEncoder.encode(hashLines.join('\n') + '\n') });
    entryList.push({ name: 'seal.json', data: bundle.entries.get('seal.json').data });
  } else {
    entryList.push({ name: 'checksums.sha256', data: bundle.entries.get('checksums.sha256').data });
  }

  // Assemble valid STORE ZIP in memory
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const item of entryList) {
    const nameBytes = textEncoder.encode(item.name);
    const crc = demoCrc32(item.data);
    const len = item.data.length;

    const lh = new Uint8Array(30 + nameBytes.length);
    const ldv = new DataView(lh.buffer);
    ldv.setUint32(0, 0x04034b50, true);
    ldv.setUint16(4, 20, true);
    ldv.setUint16(8, 0, true); // STORE
    ldv.setUint32(14, crc, true);
    ldv.setUint32(18, len, true);
    ldv.setUint32(22, len, true);
    ldv.setUint16(26, nameBytes.length, true);
    lh.set(nameBytes, 30);

    const ch = new Uint8Array(46 + nameBytes.length);
    const cdv = new DataView(ch.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint16(10, 0, true); // STORE
    cdv.setUint32(16, crc, true);
    cdv.setUint32(20, len, true);
    cdv.setUint32(24, len, true);
    cdv.setUint16(28, nameBytes.length, true);
    cdv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);

    localParts.push(lh, item.data);
    centralParts.push(ch);
    offset += lh.length + len;
  }

  let cdSize = 0;
  for (const c of centralParts) cdSize += c.length;
  const eocd = new Uint8Array(22);
  const edv = new DataView(eocd.buffer);
  edv.setUint32(0, 0x06054b50, true);
  edv.setUint16(8, entryList.length, true);
  edv.setUint16(10, entryList.length, true);
  edv.setUint32(12, cdSize, true);
  edv.setUint32(16, offset, true);

  const totalSize = offset + cdSize + 22;
  const out = new Uint8Array(totalSize);
  let p = 0;
  for (const part of localParts) { out.set(part, p); p += part.length; }
  for (const part of centralParts) { out.set(part, p); p += part.length; }
  out.set(eocd, p);
  return { buffer: out.buffer, alteredSpore: targetId };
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
      } else if ((att.status === 'human-verified' || att.status === 'human-authored') && rationaleOk && (!isAi || compPassed)) {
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

  // 5-pillar completeness score (mirrors cli/sporos.mjs + Germinator packager.js)
  const totalSpores = spores.length;
  const p1 = totalSpores > 0 ? Math.round((verifiedCount / totalSpores) * 30) : 0;

  const inbound = new Map(spores.map((s) => [s['@id'], 0]));
  const outbound = new Map(spores.map((s) => [s['@id'], 0]));
  let transmutationCount = 0;
  let localRealWorldLinks = 0;
  for (const s of spores) {
    for (const r of s['sporos:relations'] || []) {
      outbound.set(s['@id'], (outbound.get(s['@id']) || 0) + 1);
      if (!r.targetBundle && inbound.has(r.target)) {
        inbound.set(r.target, (inbound.get(r.target) || 0) + 1);
      }
      if (r.targetBundle && (r.transmutation || r.type === 'appliesInRealWorld' || r.type === 'transmutes')) {
        transmutationCount++;
      } else if (r.transmutation || r.type === 'appliesInRealWorld' || r.type === 'transmutes') {
        localRealWorldLinks++;
      }
    }
  }
  const orphans = spores.filter((s) => (inbound.get(s['@id']) || 0) === 0 && (outbound.get(s['@id']) || 0) === 0).length;
  const p2 = totalSpores > 0 ? Math.round(((totalSpores - orphans) / totalSpores) * 20) : 0;

  const hasLinkedBundles = Array.isArray(manifest['sporos:linkedBundles']) && manifest['sporos:linkedBundles'].length > 0;
  const factoidCount = Array.isArray(manifest['sporos:factoids']) ? manifest['sporos:factoids'].length : 0;
  let p3 = 5;
  if (hasLinkedBundles && transmutationCount >= 2) p3 = 20;
  else if (hasLinkedBundles && transmutationCount >= 1) p3 = 16;
  else if (hasLinkedBundles || transmutationCount >= 1) p3 = 12;
  // Credit single-bundle real-world applications & outer-orbit cross-disciplinary factoids
  const singleBundleGrounding = Math.min(20, Math.min(12, localRealWorldLinks * 6) + Math.min(8, factoidCount * 4));
  p3 = Math.max(p3, singleBundleGrounding);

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
