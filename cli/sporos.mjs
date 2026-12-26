#!/usr/bin/env node
/**
 * Sporos CLI (v0.4) — Zero-dependency packager, validator, syllabus auditor,
 * relational graph resolver, and Post-Quantum (NIST FIPS 205 SLH-DSA) + Ed25519 sealer.
 * License: AGPL-3.0 (see LICENSE-AGPL-3.0)
 *
 * Uses only Node.js built-in modules (`fs`, `path`, `zlib`, `crypto`).
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  SLH_DSA_ALG,
  slhDsaKeygen,
  slhDsaSign,
  slhDsaVerify,
  bytesToBase64,
  base64ToBytes,
  keyFingerprint,
} from '../lib/pqc-slh-dsa.mjs';

const STORE_EXTENSIONS = new Set([
  '.wav', '.mp3', '.ogg', '.flac', '.m4a',
  '.png', '.jpg', '.jpeg', '.webp', '.gif',
  '.pdf', '.db', '.sqlite', '.sqlite3',
  '.sporos',
]);

const VALID_STATES = new Set(['captured', 'scouted', 'hydrated', 'dormant']);
const VALID_AUDIENCES = new Set(['personal', 'classroom', 'commons']);
const VALID_VIEWS = new Set(['spill', 'cards', 'overworld', 'cosmos', 'relations']);
const VALID_ROLES = new Set(['seed', 'brief', 'adr', 'source', 'donor', 'note', 'log']);
const VALID_RELATIONS = new Set([
  'donorPartFor', 'inspiredBy', 'clarifies', 'contrastsWith',
  'dependsOn', 'exampleOf', 'buildsOn', 'synthesizes',
  'appliesInRealWorld', 'transmutes',
]);
const VALID_ATTRACT_ACTIONS = new Set([
  'ejectSeed', 'focusSpore', 'clearFocus', 'highlightTether',
  'setView', 'toggleXRay', 'panCamera', 'showCaption', 'gatherToSeed',
]);

// ============================================================================
// CRC-32 (IEEE 802.3)
// ============================================================================
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[i] = c >>> 0;
}

export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function shouldStoreUncompressed(relPath) {
  const ext = path.posix.extname(relPath).toLowerCase();
  return STORE_EXTENSIONS.has(ext);
}

// ============================================================================
// Minimal Standard ZIP Writer & Reader (STORE = 0, DEFLATE = 8)
// ============================================================================
// Fixed deterministic DOS date/time: 2026-12-26 00:00:00
const DEFAULT_DOS_TIME = 0x0000;
const DEFAULT_DOS_DATE = ((2026 - 1980) << 9) | (12 << 5) | 26;

/**
 * Builds a standard ZIP buffer from an array of { name: string, data: Buffer, method?: 0|8 }.
 */
export function buildZip(entries) {
  const sorted = [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of sorted) {
    assertSafeArchivePath(entry.name);
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const raw = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const method = entry.method ?? (shouldStoreUncompressed(entry.name) ? 0 : 8);
    const compressed = method === 0 ? raw : zlib.deflateRawSync(raw, { level: 9 });
    const crc = crc32(raw);

    // Local file header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);   // signature
    localHeader.writeUInt16LE(20, 4);           // version needed (2.0)
    localHeader.writeUInt16LE(0x0800, 6);       // UTF-8 flag
    localHeader.writeUInt16LE(method, 8);       // compression method
    localHeader.writeUInt16LE(DEFAULT_DOS_TIME, 10);
    localHeader.writeUInt16LE(DEFAULT_DOS_DATE, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);           // extra length

    localParts.push(localHeader, nameBuf, compressed);

    // Central directory header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // signature
    centralHeader.writeUInt16LE(20, 4);         // version made by
    centralHeader.writeUInt16LE(20, 6);         // version needed
    centralHeader.writeUInt16LE(0x0800, 8);     // UTF-8 flag
    centralHeader.writeUInt16LE(method, 10);    // compression method
    centralHeader.writeUInt16LE(DEFAULT_DOS_TIME, 12);
    centralHeader.writeUInt16LE(DEFAULT_DOS_DATE, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);         // extra length
    centralHeader.writeUInt16LE(0, 32);         // comment length
    centralHeader.writeUInt16LE(0, 34);         // disk number start
    centralHeader.writeUInt16LE(0, 36);         // internal attrs
    centralHeader.writeUInt32LE(0, 38);         // external attrs
    centralHeader.writeUInt32LE(offset, 42);    // local header offset

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDirSize = centralParts.reduce((sum, b) => sum + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);            // EOCD signature
  eocd.writeUInt16LE(0, 4);                     // disk number
  eocd.writeUInt16LE(0, 6);                     // central dir start disk
  eocd.writeUInt16LE(sorted.length, 8);         // entries on disk
  eocd.writeUInt16LE(sorted.length, 10);        // total entries
  eocd.writeUInt32LE(centralDirSize, 12);       // central dir size
  eocd.writeUInt32LE(offset, 16);               // central dir offset
  eocd.writeUInt16LE(0, 20);                    // comment length

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

/**
 * Parses a ZIP buffer and returns a Map<string, { name, method, crc, compressedSize, uncompressedSize, dataOffset, data }>.
 */
export function parseZip(buf) {
  if (buf.length < 22) {
    throw new Error('Archive is too small to be a valid ZIP container.');
  }

  // Locate End of Central Directory (scan backwards up to 64KB + 22 bytes)
  const minPos = Math.max(0, buf.length - 65557);
  let eocdPos = -1;
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos === -1) {
    throw new Error('Could not find ZIP End of Central Directory signature.');
  }

  const totalEntries = buf.readUInt16LE(eocdPos + 10);
  const centralDirOffset = buf.readUInt32LE(eocdPos + 16);
  const entries = new Map();
  let pos = centralDirOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) {
      throw new Error(`Invalid Central Directory header at offset ${pos}.`);
    }
    const method = buf.readUInt16LE(pos + 10);
    const expectedCrc = buf.readUInt32LE(pos + 16);
    const compressedSize = buf.readUInt32LE(pos + 20);
    const uncompressedSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    pos += 46 + nameLen + extraLen + commentLen;

    // Skip directory placeholder entries
    if (name.endsWith('/')) continue;
    assertSafeArchivePath(name);

    if (buf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`Invalid Local File Header for "${name}" at offset ${localOffset}.`);
    }
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataOffset = localOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = buf.subarray(dataOffset, dataOffset + compressedSize);

    let data;
    if (method === 0) {
      data = Buffer.from(rawSlice);
    } else if (method === 8) {
      data = zlib.inflateRawSync(rawSlice);
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} for "${name}".`);
    }

    const actualCrc = crc32(data);
    if (actualCrc !== expectedCrc) {
      throw new Error(`CRC-32 mismatch for "${name}" (expected ${expectedCrc.toString(16)}, got ${actualCrc.toString(16)}).`);
    }
    if (data.length !== uncompressedSize) {
      throw new Error(`Size mismatch for "${name}" (expected ${uncompressedSize}, got ${data.length}).`);
    }

    entries.set(name, {
      name,
      method,
      crc: actualCrc,
      compressedSize,
      uncompressedSize,
      dataOffset,
      data,
    });
  }

  return entries;
}

export function assertSafeArchivePath(relPath) {
  if (!relPath || relPath.startsWith('/') || relPath.includes('\\')) {
    throw new Error(`Unsafe archive path (must be relative POSIX): "${relPath}"`);
  }
  const segments = relPath.split('/');
  if (segments.some((s) => s === '' || s === '.' || s === '..')) {
    throw new Error(`Unsafe archive path traversal segment in: "${relPath}"`);
  }
}

// ============================================================================
// Offline Full-Text Search Index Builder (search.json)
// ============================================================================
const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'are', 'was', 'were',
  'have', 'has', 'had', 'not', 'but', 'you', 'your', 'can', 'will', 'into',
  'its', 'they', 'their', 'them', 'then', 'than', 'when', 'what', 'which',
  'who', 'how', 'why', 'all', 'any', 'each', 'only', 'also', 'more', 'most',
  'some', 'such', 'over', 'about', 'there', 'here', 'just', 'like', 'one',
]);

function tokenize(text) {
  return text
    .toLowerCase()
    .replace(/[`*_#>\[\](){}|~]/g, ' ')
    .replace(/[^a-z0-9\-]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

export function buildSearchIndex(manifest, fileMap) {
  const graphById = new Map();
  for (const node of manifest['@graph'] || []) {
    if (node['@id']) graphById.set(node['@id'], node);
  }

  const docs = [];
  const postings = Object.create(null);

  for (const [relPath, buf] of fileMap.entries()) {
    if (!relPath.endsWith('.md')) continue;
    const text = buf.toString('utf8');
    const node = graphById.get(relPath);
    const headingMatch = text.match(/^#\s+(.+)$/m);
    const title = node?.name || headingMatch?.[1]?.trim() || relPath;
    const plain = text
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/[#>*`_\[\]]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const docIndex = docs.length;
    docs.push({
      id: relPath,
      title,
      role: node?.['sporos:role'] || (relPath === 'PRIME.md' ? 'prime' : 'source'),
      cluster: node?.['sporos:cluster'] || null,
      snippet: node?.['sporos:summary'] || plain.slice(0, 220),
    });

    const freq = new Map();
    for (const token of tokenize(`${title} ${title} ${plain}`)) {
      freq.set(token, (freq.get(token) || 0) + 1);
    }
    for (const [token, count] of freq.entries()) {
      if (!postings[token]) postings[token] = [];
      postings[token].push([docIndex, count]);
    }
  }

  return Buffer.from(JSON.stringify({
    schemaVersion: '0.1',
    docCount: docs.length,
    docs,
    postings,
  }), 'utf8');
}

// ============================================================================
// Zero-Dependency Fallback HTML Viewer (index.html inside .sporos)
// ============================================================================
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildFallbackHtml(manifest, fileMap) {
  const root = (manifest['@graph'] || []).find((n) => n['@id'] === './') || {};
  const title = root.name || 'Sporos Bundle';
  const desc = root.description || '';
  const primeText = fileMap.get('PRIME.md')?.toString('utf8') || '';

  const sporeNodes = (manifest['@graph'] || []).filter((n) => {
    const id = n['@id'];
    return id && id !== './' && !id.startsWith('#') && fileMap.has(id);
  });

  const sections = sporeNodes.map((n) => {
    const id = n['@id'];
    const raw = fileMap.get(id)?.toString('utf8') || '';
    const meta = [
      n['sporos:role'] ? `role: ${n['sporos:role']}` : null,
      n['sporos:cluster'] ? `cluster: ${n['sporos:cluster']}` : null,
      typeof n['sporos:weight'] === 'number' ? `weight: ${n['sporos:weight']}` : null,
      n['sporos:trailOrder'] ? `trail #${n['sporos:trailOrder']}` : null,
    ].filter(Boolean).join(' · ');
    return `<article id="${escapeHtml(id)}">
  <h2>${escapeHtml(n.name || id)}</h2>
  <p class="meta"><code>${escapeHtml(id)}</code>${meta ? ' — ' + escapeHtml(meta) : ''}</p>
  <pre>${escapeHtml(raw)}</pre>
</article>`;
  }).join('\n');

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)} — Sporos Offline Fallback</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; font-family: ui-sans-serif, system-ui, sans-serif; background: #141210; color: #ece6dc; line-height: 1.6; }
  main { max-width: 860px; margin: 0 auto; padding: 2.5rem 1.5rem 4rem; }
  header { border-bottom: 1px solid #2e2923; padding-bottom: 1.25rem; margin-bottom: 2rem; }
  h1 { margin: 0 0 .5rem; font-size: 1.9rem; color: #f4b860; }
  .note { font-size: .9rem; color: #a79e92; }
  article { background: #1c1916; border: 1px solid #2d2822; border-radius: 10px; padding: 1.25rem 1.4rem; margin-bottom: 1.25rem; }
  h2 { margin: 0 0 .3rem; font-size: 1.2rem; color: #f6efe4; }
  .meta { margin: 0 0 .9rem; font-size: .82rem; color: #a89f93; }
  pre { white-space: pre-wrap; word-wrap: break-word; font-family: ui-monospace, SFMono-Regular, monospace; font-size: .88rem; color: #dfd7cb; margin: 0; }
</style>
</head>
<body>
<main>
  <header>
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(desc)}</p>
    <p class="note">Offline fallback view generated by <code>sporos pack</code> (v0.1). Open this <code>.sporos</code> archive in <strong>Sporos Reader</strong> for interactive Spore Spill physics, 16-Bit Overworld, and X-Ray inspection.</p>
  </header>
  <article id="PRIME.md">
    <h2>PRIME.md (Agent Priming Brief)</h2>
    <pre>${escapeHtml(primeText)}</pre>
  </article>
  ${sections}
</main>
</body>
</html>
`;
  return Buffer.from(html, 'utf8');
}

// ============================================================================
// Validation Logic
// ============================================================================
export function validateManifest(manifest, availablePaths, { strict = false } = {}) {
  const errors = [];
  const warnings = [];

  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return { errors: ['manifest.json must be a JSON object.'], warnings };
  }

  // @context
  if (!Array.isArray(manifest['@context']) || !manifest['@context'].includes('https://w3id.org/ro/crate/1.1/context')) {
    errors.push('manifest.json "@context" must include "https://w3id.org/ro/crate/1.1/context".');
  }
  const hasSporosNs = Array.isArray(manifest['@context']) && manifest['@context'].some(
    (c) => c && typeof c === 'object' && typeof c.sporos === 'string'
  );
  if (!hasSporosNs) {
    errors.push('manifest.json "@context" must declare a "sporos" namespace mapping.');
  }

  // Required top-level sporos fields
  if (typeof manifest['sporos:specVersion'] !== 'string') {
    errors.push('manifest.json missing string "sporos:specVersion".');
  }
  if (!VALID_STATES.has(manifest['sporos:state'])) {
    errors.push(`manifest.json "sporos:state" must be one of: ${[...VALID_STATES].join(', ')}.`);
  }
  if (typeof manifest['sporos:immutable'] !== 'boolean') {
    errors.push('manifest.json "sporos:immutable" must be a boolean.');
  }
  if (manifest['sporos:defaultView'] !== undefined && !VALID_VIEWS.has(manifest['sporos:defaultView'])) {
    errors.push(`manifest.json "sporos:defaultView" must be one of: ${[...VALID_VIEWS].join(', ')}.`);
  }
  if (manifest['sporos:bundleId'] !== undefined) {
    if (typeof manifest['sporos:bundleId'] !== 'string' || !/^[a-z0-9][a-z0-9:._-]{2,80}$/.test(manifest['sporos:bundleId'])) {
      errors.push('manifest.json "sporos:bundleId" must match /^[a-z0-9][a-z0-9:._-]{2,80}$/.');
    }
  }
  if (manifest['sporos:audience'] !== undefined && !VALID_AUDIENCES.has(manifest['sporos:audience'])) {
    errors.push(`manifest.json "sporos:audience" must be one of: ${[...VALID_AUDIENCES].join(', ')}.`);
  }
  if (manifest['sporos:parentHash'] !== undefined && !/^sha256:[a-f0-9]{64}$/.test(manifest['sporos:parentHash'])) {
    errors.push('manifest.json "sporos:parentHash" must match /^sha256:[a-f0-9]{64}$/.');
  }

  // Validate sporos:linkedBundles catalog
  const declaredLinkedBundles = new Set();
  if (manifest['sporos:linkedBundles'] !== undefined) {
    if (!Array.isArray(manifest['sporos:linkedBundles'])) {
      errors.push('manifest.json "sporos:linkedBundles" must be an array.');
    } else {
      for (const lb of manifest['sporos:linkedBundles']) {
        if (!lb || typeof lb !== 'object' || !lb.bundleId || !lb.name) {
          errors.push('Each entry in "sporos:linkedBundles" must include "bundleId" and "name".');
          continue;
        }
        declaredLinkedBundles.add(lb.bundleId);
        if (lb.pinnedRootHash && !/^sha256:[a-f0-9]{64}$/.test(lb.pinnedRootHash)) {
          errors.push(`Linked bundle "${lb.bundleId}" has invalid pinnedRootHash.`);
        }
        if (lb.embeddedPath) {
          if (!/^links\/[a-zA-Z0-9._-]+\.sporos$/.test(lb.embeddedPath)) {
            errors.push(`Linked bundle "${lb.bundleId}" embeddedPath must match links/<name>.sporos.`);
          } else if (availablePaths && !availablePaths.has(lb.embeddedPath)) {
            errors.push(`Linked bundle "${lb.bundleId}" references missing embedded file "${lb.embeddedPath}".`);
          }
        }
      }
    }
  }

  // @graph checks
  const graph = manifest['@graph'];
  if (!Array.isArray(graph) || graph.length === 0) {
    errors.push('manifest.json "@graph" must be a non-empty array.');
    return { errors, warnings };
  }

  const ids = new Set();
  let rootNode = null;
  for (const node of graph) {
    if (!node || typeof node !== 'object') {
      errors.push('Every entry in "@graph" must be an object.');
      continue;
    }
    if (!node['@id'] || typeof node['@id'] !== 'string') {
      errors.push('Graph entity missing string "@id".');
      continue;
    }
    if (ids.has(node['@id'])) {
      errors.push(`Duplicate "@id" in @graph: "${node['@id']}".`);
    }
    ids.add(node['@id']);
    if (!node['@type']) {
      errors.push(`Graph entity "${node['@id']}" missing "@type".`);
    }
    if (node['@id'] === './') {
      rootNode = node;
    }
    if (node['sporos:role'] !== undefined && !VALID_ROLES.has(node['sporos:role'])) {
      errors.push(`Entity "${node['@id']}" has invalid sporos:role "${node['sporos:role']}".`);
    }
    if (node['sporos:weight'] !== undefined) {
      if (typeof node['sporos:weight'] !== 'number' || node['sporos:weight'] < 0 || node['sporos:weight'] > 1) {
        errors.push(`Entity "${node['@id']}" has sporos:weight outside [0, 1].`);
      }
    }
    if (node['sporos:trailOrder'] !== undefined) {
      if (!Number.isInteger(node['sporos:trailOrder']) || node['sporos:trailOrder'] < 1) {
        errors.push(`Entity "${node['@id']}" has invalid sporos:trailOrder (must be integer >= 1).`);
      }
    }
  }

  if (!rootNode) {
    errors.push('manifest.json "@graph" must contain a root Dataset entity with "@id": "./".');
  } else if (!rootNode.name) {
    warnings.push('Root Dataset "./" should define a human-readable "name".');
  }

  // Referential integrity: file paths + internal & cross-bundle relation targets
  for (const node of graph) {
    const id = node['@id'];
    if (!id) continue;

    // Non-root, non-fragment IDs represent internal files
    if (id !== './' && !id.startsWith('#') && !id.startsWith('http://') && !id.startsWith('https://')) {
      if (availablePaths && !availablePaths.has(id)) {
        errors.push(`Graph entity "${id}" references a file missing from the bundle.`);
      }
    }

    if (Array.isArray(node.hasPart)) {
      for (const ref of node.hasPart) {
        if (!ref?.['@id']) {
          errors.push(`Entity "${id}" has malformed hasPart entry.`);
        } else if (!ids.has(ref['@id'])) {
          errors.push(`Entity "${id}" hasPart target "${ref['@id']}" is not declared in @graph.`);
        }
      }
    }

    if (Array.isArray(node['sporos:relations'])) {
      for (const rel of node['sporos:relations']) {
        if (!VALID_RELATIONS.has(rel.type)) {
          errors.push(`Entity "${id}" has invalid relation type "${rel.type}".`);
        }
        if (!rel.target || typeof rel.target !== 'string') {
          errors.push(`Entity "${id}" relation missing string "target".`);
        } else if (rel.targetBundle) {
          if (!declaredLinkedBundles.has(rel.targetBundle)) {
            errors.push(`Entity "${id}" references targetBundle "${rel.targetBundle}" which is not declared in "sporos:linkedBundles".`);
          }
        } else if (!ids.has(rel.target)) {
          errors.push(`Entity "${id}" relation target "${rel.target}" is not declared in @graph.`);
        }
        if (rel.strength !== undefined && (typeof rel.strength !== 'number' || rel.strength < 0 || rel.strength > 1)) {
          errors.push(`Entity "${id}" relation to "${rel.target}" has strength outside [0, 1].`);
        }
      }
    }
  }

  if (strict && warnings.length > 0) {
    errors.push(...warnings.map((w) => `[strict] ${w}`));
  }

  return { errors, warnings };
}

export function validateAttract(attract, graphIds) {
  const errors = [];
  if (!attract || typeof attract !== 'object') {
    return ['attract.json must be a JSON object.'];
  }
  if (!Number.isInteger(attract.idleTimeoutMs) || attract.idleTimeoutMs < 1000) {
    errors.push('attract.json "idleTimeoutMs" must be an integer >= 1000.');
  }
  if (!Number.isInteger(attract.loopDurationMs) || attract.loopDurationMs < 5000) {
    errors.push('attract.json "loopDurationMs" must be an integer >= 5000.');
  }
  if (!Array.isArray(attract.steps) || attract.steps.length === 0) {
    errors.push('attract.json "steps" must be a non-empty array.');
    return errors;
  }
  for (const step of attract.steps) {
    if (!Number.isInteger(step.atMs) || step.atMs < 0) {
      errors.push(`attract.json step has invalid atMs: ${step.atMs}`);
    }
    if (!VALID_ATTRACT_ACTIONS.has(step.action)) {
      errors.push(`attract.json step has unsupported action: "${step.action}"`);
    }
    if (step.target && graphIds && !graphIds.has(step.target)) {
      errors.push(`attract.json step target "${step.target}" not found in manifest @graph.`);
    }
    if (step.from && graphIds && !graphIds.has(step.from)) {
      errors.push(`attract.json step from "${step.from}" not found in manifest @graph.`);
    }
    if (step.to && graphIds && !graphIds.has(step.to)) {
      errors.push(`attract.json step to "${step.to}" not found in manifest @graph.`);
    }
  }
  return errors;
}

export function checkOfflineContainment(fileMap) {
  const warnings = [];
  const externalAssetRegex = /(?:!\[[^\]]*\]\(\s*https?:\/\/)|(?:<(?:img|script|iframe|audio|video)\b[^>]*\bsrc\s*=\s*["']https?:\/\/)|(?:<link\b[^>]*\bhref\s*=\s*["']https?:\/\/)/i;
  for (const [relPath, buf] of fileMap.entries()) {
    if (!relPath.endsWith('.md') && !relPath.endsWith('.html')) continue;
    const content = buf.toString('utf8');
    if (externalAssetRegex.test(content)) {
      warnings.push(`Offline containment warning: "${relPath}" embeds an external http(s) asset/script/stylesheet.`);
    }
  }
  return warnings;
}

// ============================================================================
// Core Operations: pack, validate, inspect, unpack, keygen, verify
// ============================================================================
function walkDir(rootDir, currentDir = rootDir, result = new Map()) {
  const items = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const item of items) {
    if (item.name === '.DS_Store' || item.name === 'Thumbs.db') continue;
    const fullPath = path.join(currentDir, item.name);
    const relPath = path.relative(rootDir, fullPath).split(path.sep).join('/');
    if (item.isDirectory()) {
      walkDir(rootDir, fullPath, result);
    } else if (item.isFile()) {
      result.set(relPath, fs.readFileSync(fullPath));
    }
  }
  return result;
}

// ============================================================================
// Pedagogical Stewardship Verification & 5-Pillar Completeness Grader (v0.3)
// ============================================================================
export function evaluateStewardshipAndCompleteness(manifest, fileMap, { classroom = false } = {}) {
  const audience = manifest?.['sporos:audience'] || 'personal';
  const enforceClassroom = Boolean(classroom || audience === 'classroom');
  const gateErrors = [];
  const pointers = [];

  const spores = (manifest?.['@graph'] || []).filter((n) => {
    const id = n['@id'];
    return id && id !== './' && !id.startsWith('#') && fileMap.has(id);
  });

  // Parse optional stewardship.json
  let stewardship = null;
  if (fileMap.has('stewardship.json')) {
    try {
      stewardship = JSON.parse(fileMap.get('stewardship.json').toString('utf8'));
    } catch (err) {
      gateErrors.push(`stewardship.json parse error: ${err.message}`);
    }
  } else if (enforceClassroom) {
    gateErrors.push('Classroom bundle requires "stewardship.json" proving human review, rationales, and comprehension checks (run `sporos attest-init <dir>` to start).');
  }

  // Evaluate per-spore human attestations & contentSha256 freshness
  const attById = new Map();
  if (stewardship && Array.isArray(stewardship.attestations)) {
    for (const att of stewardship.attestations) {
      if (att?.sporeId) attById.set(att.sporeId, att);
    }
  }

  let verifiedCount = 0;
  let staleCount = 0;
  let unreviewedAiCount = 0;
  const sporeReports = [];

  for (const spore of spores) {
    const id = spore['@id'];
    const layer = spore['sporos:layer'] || 'deterministic';
    const actualSha = sha256Hex(fileMap.get(id));
    const att = attById.get(id) || null;

    let state = 'missing';
    let issue = null;

    if (!att) {
      state = 'missing';
      if (layer === 'probabilistic') unreviewedAiCount++;
      issue = 'Missing human stewardship attestation.';
      if (enforceClassroom) gateErrors.push(`Classroom gate: spore "${id}" has no entry in stewardship.json.`);
    } else if (att.status === 'unreviewed-ai') {
      state = 'unreviewed-ai';
      unreviewedAiCount++;
      issue = 'Marked as unreviewed AI draft.';
      if (enforceClassroom) gateErrors.push(`Classroom gate: AI-drafted spore "${id}" is still "unreviewed-ai".`);
    } else if (att.contentSha256 !== actualSha) {
      state = 'stale';
      staleCount++;
      issue = `Spore changed after verification (expected ${att.contentSha256?.slice(0, 10)}…, actual ${actualSha.slice(0, 10)}…). Re-verify!`;
      if (enforceClassroom) gateErrors.push(`Classroom gate: stale attestation on "${id}" — content changed after human verification.`);
    } else if (!att.rationale || att.rationale.trim().length < 20) {
      state = 'weak-rationale';
      issue = 'Human rationale must be at least 20 characters explaining why this concept belongs.';
      if (enforceClassroom) gateErrors.push(`Classroom gate: "${id}" needs a substantive human rationale (>= 20 chars).`);
    } else if (layer === 'probabilistic') {
      const cc = att.comprehensionCheck;
      if (!cc || cc.status !== 'passed' || !cc.prompt || cc.prompt.trim().length < 15 || !cc.humanResponse || cc.humanResponse.trim().length < 20) {
        state = 'missing-comprehension';
        unreviewedAiCount++;
        issue = 'AI-assisted spore requires a passed comprehensionCheck (prompt + creator verification response >= 20 chars).';
        if (enforceClassroom) gateErrors.push(`Classroom gate: AI-assisted spore "${id}" has not passed its creator comprehensionCheck.`);
      } else {
        state = 'verified';
        verifiedCount++;
      }
    } else {
      state = 'verified';
      verifiedCount++;
    }

    sporeReports.push({
      sporeId: id,
      name: spore.name || id,
      layer,
      status: state,
      rationale: att?.rationale || null,
      comprehensionPassed: att?.comprehensionCheck?.status === 'passed',
      issue,
    });
  }

  // Evaluate syllabus gaps
  const gaps = Array.isArray(stewardship?.gaps) ? stewardship.gaps : [];
  let openCriticalGaps = 0;
  let openAdvisoryGaps = 0;
  for (const g of gaps) {
    if (g.status === 'open') {
      if (g.severity === 'critical') {
        openCriticalGaps++;
        if (enforceClassroom) gateErrors.push(`Classroom gate: unresolved critical syllabus gap "${g.id}": ${g.description}`);
      } else {
        openAdvisoryGaps++;
      }
    } else if ((g.status === 'addressed' || g.status === 'intentionally-deferred') && (!g.resolutionNote || g.resolutionNote.trim().length < 10)) {
      if (enforceClassroom) gateErrors.push(`Classroom gate: resolved gap "${g.id}" must include a human resolutionNote (>= 10 chars).`);
    }
  }

  // --------------------------------------------------------------------------
  // 5-Pillar Completeness Grader (100 points total)
  // --------------------------------------------------------------------------
  const totalSpores = Math.max(1, spores.length);

  // Pillar 1: Human Stewardship (30 pts)
  const stewardshipScore = stewardship
    ? Math.round((verifiedCount / totalSpores) * 30)
    : 0;
  if (verifiedCount < spores.length) {
    pointers.push(`Verify ${spores.length - verifiedCount} unattested/stale spore(s) in stewardship.json so learners and peers can audit human ownership.`);
  }
  if (staleCount > 0) {
    pointers.push(`${staleCount} spore(s) were modified after verification (contentSha256 drift) — review changes and re-attest.`);
  }

  // Pillar 2: Relational Density (20 pts) — flag isolated orphan spores!
  const connected = new Set();
  for (const s of spores) {
    for (const r of s['sporos:relations'] || []) {
      connected.add(s['@id']);
      if (!r.targetBundle) connected.add(r.target);
    }
  }
  const orphans = spores.filter((s) => !connected.has(s['@id']) && s['sporos:role'] !== 'seed');
  const connectedRatio = spores.length <= 1 ? 1 : (spores.length - orphans.length) / spores.length;
  const relationalScore = Math.round(connectedRatio * 20);
  if (orphans.length > 0) {
    pointers.push(`Orphan spore(s) with no relationships: ${orphans.map((o) => o['@id']).join(', ')} — link them to prerequisites or examples.`);
  }

  // Pillar 3: Real-World Grounding (20 pts) — cross-bundle links, transmutations, or applied anchors
  const crossLinks = spores.flatMap((s) => (s['sporos:relations'] || []).filter((r) => Boolean(r.targetBundle)));
  const transmutations = crossLinks.filter((r) => Boolean(r.transmutation));
  const hasLinkedBundles = Array.isArray(manifest?.['sporos:linkedBundles']) && manifest['sporos:linkedBundles'].length > 0;
  let groundingScore = 0;
  if (transmutations.length > 0) groundingScore = 20;
  else if (crossLinks.length > 0 || hasLinkedBundles) groundingScore = 15;
  else {
    // Check if spores contain concrete applied examples or numbers/diagrams in corpus
    const appliedSpores = spores.filter((s) => {
      const txt = fileMap.get(s['@id'])?.toString('utf8') || '';
      return /example|real[- ]world|everyday|application|craft|field trick/i.test(txt);
    });
    groundingScore = Math.min(14, Math.round((appliedSpores.length / totalSpores) * 14));
    pointers.push('Add cross-bundle foreign keys (`sporos:linkedBundles` + `transmutation`) so learners see how these concepts apply in everyday life.');
  }

  // Pillar 4: Pedagogical Progression (15 pts) — seed, 4-section PRIME.md, Guided Trail, objectives
  let progressionScore = 0;
  const hasSeed = spores.some((s) => s['sporos:role'] === 'seed');
  const trailCount = spores.filter((s) => Number.isInteger(s['sporos:trailOrder'])).length;
  const primeText = fileMap.get('PRIME.md')?.toString('utf8') || '';
  const hasFourPrimeSections = (primeText.match(/^##\s+/gm) || []).length >= 4;
  const hasObjectives = Array.isArray(stewardship?.learningObjectives) && stewardship.learningObjectives.length > 0;
  if (hasSeed) progressionScore += 4;
  else pointers.push('Add a central `seed/00_seed.md` spore defining the unit’s core question.');
  if (trailCount >= Math.min(spores.length, 3)) progressionScore += 5;
  else pointers.push('Assign `sporos:trailOrder` numbers to spores so students have a clear Guided Trail.');
  if (hasFourPrimeSections) progressionScore += 3;
  else pointers.push('Structure `PRIME.md` with the 4 standard sections (Seed, Unsolved Seam, Inventory, Provenance).');
  if (hasObjectives) progressionScore += 3;
  else pointers.push('Add explicit `learningObjectives` to `stewardship.json` to clarify what students should walk away knowing.');

  // Pillar 5: Gap Audit & Offline Hygiene (15 pts)
  const offlineWarnings = checkOfflineContainment(fileMap);
  let hygieneScore = offlineWarnings.length === 0 ? 8 : 2;
  if (openCriticalGaps === 0 && gaps.length > 0) hygieneScore += 7;
  else if (openCriticalGaps === 0) {
    hygieneScore += 4;
    pointers.push('Log at least one reviewed curriculum gap or intentionally-deferred topic in `stewardship.json` (`gaps[]`) to show scope boundaries.');
  } else {
    pointers.push(`Resolve ${openCriticalGaps} open critical gap(s) in stewardship.json before sealing for classroom use.`);
  }

  const totalScore = Math.min(100, stewardshipScore + relationalScore + groundingScore + progressionScore + hygieneScore);
  const grade = totalScore >= 90 ? 'A' : totalScore >= 80 ? 'B' : totalScore >= 70 ? 'C' : totalScore >= 60 ? 'D' : 'F';

  const stewardStatus = !stewardship
    ? 'unattested'
    : (gateErrors.length === 0 && verifiedCount === spores.length && staleCount === 0 && openCriticalGaps === 0)
      ? 'steward-verified'
      : (staleCount > 0 ? 'stale' : 'incomplete');

  return {
    audience,
    enforceClassroom,
    classroomGatePassed: gateErrors.length === 0,
    stewardStatus,
    score: totalScore,
    grade,
    pillars: {
      humanStewardship: { score: stewardshipScore, max: 30, verified: verifiedCount, total: spores.length, stale: staleCount },
      relationalDensity: { score: relationalScore, max: 20, orphans: orphans.map((o) => o['@id']) },
      realWorldGrounding: { score: groundingScore, max: 20, crossBundleLinks: crossLinks.length, transmutations: transmutations.length },
      pedagogicalProgression: { score: progressionScore, max: 15, trailCount, hasSeed, hasObjectives },
      gapAndOfflineHygiene: { score: hygieneScore, max: 15, openCriticalGaps, openAdvisoryGaps, offlineWarnings: offlineWarnings.length },
    },
    steward: stewardship?.steward || null,
    gradeLevel: stewardship?.gradeLevel || null,
    learningObjectives: stewardship?.learningObjectives || [],
    spores: sporeReports,
    gaps,
    criticNotes: stewardship?.criticNotes || null,
    gateErrors,
    pointers,
  };
}

export function auditTarget(targetPath, { classroom = false } = {}) {
  const stat = fs.statSync(targetPath);
  let fileMap;
  if (stat.isDirectory()) {
    fileMap = walkDir(targetPath);
  } else {
    const entries = parseZip(fs.readFileSync(targetPath));
    fileMap = new Map([...entries.entries()].map(([k, v]) => [k, v.data]));
  }
  if (!fileMap.has('manifest.json')) {
    throw new Error(`Missing manifest.json in ${targetPath}`);
  }
  const manifest = JSON.parse(fileMap.get('manifest.json').toString('utf8'));
  return evaluateStewardshipAndCompleteness(manifest, fileMap, { classroom });
}

export function initStewardship(sourceDir, { stewardName = 'Teacher / Author', stewardId = '#creator-1', gradeLevel = 'Grades 7-10' } = {}) {
  const fileMap = walkDir(sourceDir);
  if (!fileMap.has('manifest.json')) {
    throw new Error(`Missing manifest.json in ${sourceDir}`);
  }
  const manifest = JSON.parse(fileMap.get('manifest.json').toString('utf8'));
  const spores = (manifest['@graph'] || []).filter((n) => {
    const id = n['@id'];
    return id && id !== './' && !id.startsWith('#') && fileMap.has(id);
  });

  const existingPath = path.join(sourceDir, 'stewardship.json');
  const existing = fs.existsSync(existingPath) ? JSON.parse(fs.readFileSync(existingPath, 'utf8')) : null;
  const existingById = new Map((existing?.attestations || []).map((a) => [a.sporeId, a]));

  const attestations = spores.map((s) => {
    const id = s['@id'];
    const actualSha = sha256Hex(fileMap.get(id));
    const layer = s['sporos:layer'] || 'deterministic';
    const prev = existingById.get(id);
    if (prev && prev.contentSha256 === actualSha) return prev;
    return {
      sporeId: id,
      status: layer === 'probabilistic' ? 'unreviewed-ai' : 'human-verified',
      contentSha256: actualSha,
      rationale: prev?.rationale || `TODO: Explain in your own words why "${s.name || id}" belongs in this unit and what misconception it corrects.`,
      ...(layer === 'probabilistic' ? {
        comprehensionCheck: prev?.comprehensionCheck || {
          prompt: `Verify the core claim(s) in "${s.name || id}" against primary sources and explain how you would field a student follow-up question.`,
          humanResponse: 'TODO: Write your verification response after reviewing the spore text.',
          status: 'pending',
        },
      } : {}),
      verifiedAt: new Date().toISOString(),
      stewardId,
    };
  });

  const doc = {
    schemaVersion: '0.3',
    audience: manifest['sporos:audience'] || 'classroom',
    gradeLevel: existing?.gradeLevel || gradeLevel,
    learningObjectives: existing?.learningObjectives || [
      'TODO: State one concrete thing learners should be able to explain or build after exploring this .sporos.',
    ],
    steward: existing?.steward || { id: stewardId, name: stewardName, role: 'Syllabus Steward' },
    attestations,
    gaps: existing?.gaps || [
      {
        id: 'gap-scope-boundary',
        category: 'scope',
        severity: 'advisory',
        description: 'Document prerequisite skills or advanced extensions intentionally deferred outside this unit.',
        status: 'open',
      },
    ],
  };

  fs.writeFileSync(existingPath, JSON.stringify(doc, null, 2) + '\n', 'utf8');
  return { outPath: existingPath, sporeCount: attestations.length };
}

export function packBundle(
  sourceDir,
  outFile,
  {
    signKeyPath = null,
    pqcKeyPath = null,
    signer = '#creator-1',
    signerRole = 'steward',
    strict = false,
    classroom = false,
    embedPaths = [],
    deterministicSeal = false,
  } = {}
) {
  if (!fs.existsSync(sourceDir) || !fs.statSync(sourceDir).isDirectory()) {
    throw new Error(`Source directory does not exist: ${sourceDir}`);
  }

  const fileMap = walkDir(sourceDir);
  fileMap.delete('checksums.sha256');
  fileMap.delete('signature.ed25519');
  fileMap.delete('seal.json');

  if (!fileMap.has('manifest.json')) {
    throw new Error('Source directory is missing required "manifest.json".');
  }
  if (!fileMap.has('PRIME.md')) {
    throw new Error('Source directory is missing required "PRIME.md".');
  }

  const manifest = JSON.parse(fileMap.get('manifest.json').toString('utf8'));

  // Optional --embed <child.sporos>: capsule linked syllabus units inside links/ (STORE)
  if (Array.isArray(embedPaths) && embedPaths.length > 0) {
    if (!Array.isArray(manifest['sporos:linkedBundles'])) {
      manifest['sporos:linkedBundles'] = [];
    }
    for (const childPath of embedPaths) {
      const childVal = validateBundle(childPath);
      if (!childVal.valid) {
        throw new Error(`Refusing to embed invalid child bundle "${childPath}": ${childVal.errors.join('; ')}`);
      }
      const childBuf = fs.readFileSync(childPath);
      const childName = path.basename(childPath);
      const relLink = `links/${childName}`;
      fileMap.set(relLink, childBuf);

      const childRoot = (childVal.manifest?.['@graph'] || []).find((n) => n['@id'] === './') || {};
      const childBundleId = childVal.manifest?.['sporos:bundleId'] || childName.replace(/\.sporos$/i, '');
      const existing = manifest['sporos:linkedBundles'].find((lb) => lb.bundleId === childBundleId);
      if (existing) {
        existing.embeddedPath = relLink;
        existing.pinnedRootHash = childVal.rootHash;
      } else {
        manifest['sporos:linkedBundles'].push({
          bundleId: childBundleId,
          name: childRoot.name || childName,
          pinnedRootHash: childVal.rootHash,
          embeddedPath: relLink,
          summary: childRoot.description || '',
        });
      }
    }
    fileMap.set('manifest.json', Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8'));
  }

  const { errors, warnings } = validateManifest(manifest, new Set(fileMap.keys()), { strict });
  if (errors.length > 0) {
    throw new Error(`Manifest validation failed:\n  - ${errors.join('\n  - ')}`);
  }

  // Enforce Classroom Pedagogical Stewardship Gate when audience === 'classroom' or --classroom is set
  const audit = evaluateStewardshipAndCompleteness(manifest, fileMap, { classroom });
  if (audit.enforceClassroom && !audit.classroomGatePassed) {
    throw new Error(`Classroom Stewardship Gate FAILED (Score ${audit.score}/100, Grade ${audit.grade}):\n  - ${audit.gateErrors.join('\n  - ')}`);
  }

  const graphIds = new Set((manifest['@graph'] || []).map((n) => n['@id']));
  if (fileMap.has('attract.json')) {
    const attract = JSON.parse(fileMap.get('attract.json').toString('utf8'));
    const attractErrors = validateAttract(attract, graphIds);
    if (attractErrors.length > 0) {
      throw new Error(`attract.json validation failed:\n  - ${attractErrors.join('\n  - ')}`);
    }
  }

  const offlineWarnings = checkOfflineContainment(fileMap);
  warnings.push(...offlineWarnings);
  if (strict && offlineWarnings.length > 0) {
    throw new Error(`Strict offline containment check failed:\n  - ${offlineWarnings.join('\n  - ')}`);
  }

  if (!fileMap.has('search.json')) {
    fileMap.set('search.json', buildSearchIndex(manifest, fileMap));
  }
  if (!fileMap.has('index.html')) {
    fileMap.set('index.html', buildFallbackHtml(manifest, fileMap));
  }

  const sortedPaths = [...fileMap.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const checksumLines = sortedPaths.map((p) => `${sha256Hex(fileMap.get(p))}  ${p}`);
  const checksumsBuf = Buffer.from(checksumLines.join('\n') + '\n', 'utf8');
  const rootHash = `sha256:${sha256Hex(checksumsBuf)}`;

  fileMap.set('checksums.sha256', checksumsBuf);

  const sealSignatures = [];
  const sealedAt = new Date().toISOString();

  if (signKeyPath) {
    const privPem = fs.readFileSync(signKeyPath, 'utf8');
    const privKey = crypto.createPrivateKey(privPem);
    const pubPem = crypto.createPublicKey(privKey).export({ type: 'spki', format: 'pem' }).toString();
    const sig = crypto.sign(null, checksumsBuf, privKey).toString('base64');
    const sigDoc = {
      algorithm: 'ed25519',
      signedFile: 'checksums.sha256',
      rootHash,
      publicKeyPem: pubPem,
      signatureBase64: sig,
      signedAt: sealedAt,
      signer,
    };
    fileMap.set('signature.ed25519', Buffer.from(JSON.stringify(sigDoc, null, 2) + '\n', 'utf8'));
    sealSignatures.push({
      algorithm: 'ed25519',
      quantumSafe: false,
      keyId: `sha256:${sha256Hex(Buffer.from(pubPem, 'utf8'))}`,
      signer,
      role: signerRole,
      publicKeyPem: pubPem,
      signatureBase64: sig,
      signedAt: sealedAt,
    });
  }

  if (pqcKeyPath) {
    const pqcDoc = JSON.parse(fs.readFileSync(pqcKeyPath, 'utf8'));
    if (pqcDoc.algorithm !== SLH_DSA_ALG || !pqcDoc.secretKeyBase64 || !pqcDoc.publicKeyBase64) {
      throw new Error(`Invalid SLH-DSA private key file: ${pqcKeyPath}`);
    }
    const sk = base64ToBytes(pqcDoc.secretKeyBase64);
    const pk = base64ToBytes(pqcDoc.publicKeyBase64);
    const pqcSig = slhDsaSign(checksumsBuf, sk, { deterministic: deterministicSeal });
    sealSignatures.push({
      algorithm: SLH_DSA_ALG,
      quantumSafe: true,
      keyId: keyFingerprint(pk),
      signer: pqcDoc.label || signer,
      role: pqcDoc.role || signerRole,
      publicKeyBase64: pqcDoc.publicKeyBase64,
      signatureBase64: bytesToBase64(pqcSig),
      signedAt: sealedAt,
    });
  }

  if (pqcKeyPath) {
    const sealDoc = {
      schemaVersion: '0.4',
      signedFile: 'checksums.sha256',
      rootHash,
      bundleId: manifest['sporos:bundleId'] || null,
      sealedAt,
      policy: {
        requirePostQuantum: true,
        requirePinnedKey: audit.audience === 'classroom',
        tamperNotice: 'SEAL BROKEN — THROW AWAY THIS FILE if any checksum or Post-Quantum signature fails verification.',
      },
      signatures: sealSignatures,
    };
    fileMap.set('seal.json', Buffer.from(JSON.stringify(sealDoc, null, 2) + '\n', 'utf8'));
  }

  const zipEntries = [...fileMap.entries()].map(([name, data]) => ({ name, data }));
  const zipBuf = buildZip(zipEntries);

  fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
  fs.writeFileSync(outFile, zipBuf);

  return {
    outFile,
    rootHash,
    fileCount: zipEntries.length,
    totalBytes: zipBuf.length,
    signed: Boolean(signKeyPath || pqcKeyPath),
    pqcSealed: Boolean(pqcKeyPath),
    stewardStatus: audit.stewardStatus,
    auditScore: audit.score,
    auditGrade: audit.grade,
    warnings,
  };
}

export function validateBundle(
  bundlePath,
  { strict = false, classroom = false, pubkeyPath = null, pqcPubkeyPath = null, trustedKeysPath = null } = {}
) {
  const buf = fs.readFileSync(bundlePath);
  const entries = parseZip(buf);
  const errors = [];
  const warnings = [];

  for (const required of ['manifest.json', 'PRIME.md', 'checksums.sha256']) {
    if (!entries.has(required)) {
      errors.push(`Missing required entry: "${required}".`);
    }
  }

  for (const [name, entry] of entries.entries()) {
    if (shouldStoreUncompressed(name) && entry.method !== 0) {
      errors.push(`Entry "${name}" must use STORE (method 0) for instant streaming, found method ${entry.method}.`);
    }
  }

  let manifest = null;
  if (entries.has('manifest.json')) {
    try {
      manifest = JSON.parse(entries.get('manifest.json').data.toString('utf8'));
      const res = validateManifest(manifest, new Set(entries.keys()), { strict });
      errors.push(...res.errors);
      warnings.push(...res.warnings);
    } catch (err) {
      errors.push(`manifest.json parse error: ${err.message}`);
    }
  }

  if (entries.has('attract.json') && manifest) {
    try {
      const attract = JSON.parse(entries.get('attract.json').data.toString('utf8'));
      const graphIds = new Set((manifest['@graph'] || []).map((n) => n['@id']));
      errors.push(...validateAttract(attract, graphIds));
    } catch (err) {
      errors.push(`attract.json parse error: ${err.message}`);
    }
  }

  const dataMap = new Map([...entries.entries()].map(([k, v]) => [k, v.data]));
  const offlineWarnings = checkOfflineContainment(dataMap);
  warnings.push(...offlineWarnings);
  if (strict && offlineWarnings.length > 0) {
    errors.push(...offlineWarnings.map((w) => `[strict] ${w}`));
  }

  // Run pedagogical stewardship check (enforced when audience === 'classroom' or --classroom)
  let audit = null;
  if (manifest) {
    audit = evaluateStewardshipAndCompleteness(manifest, dataMap, { classroom });
    if (audit.enforceClassroom && !audit.classroomGatePassed) {
      errors.push(...audit.gateErrors);
    }
  }

  // Verify checksums.sha256
  let rootHash = null;
  let checksumsVerified = false;
  if (entries.has('checksums.sha256')) {
    const checksumsBuf = entries.get('checksums.sha256').data;
    rootHash = `sha256:${sha256Hex(checksumsBuf)}`;
    const lines = checksumsBuf.toString('utf8').split('\n').filter(Boolean);
    const listedPaths = new Set();

    let allMatch = true;
    for (const line of lines) {
      const match = line.match(/^([a-f0-9]{64})  (.+)$/);
      if (!match) {
        errors.push(`Malformed checksum line: "${line}"`);
        allMatch = false;
        continue;
      }
      const [, expectedHash, relPath] = match;
      listedPaths.add(relPath);
      const entry = entries.get(relPath);
      if (!entry) {
        errors.push(`Checksum entry missing from archive: "${relPath}"`);
        allMatch = false;
        continue;
      }
      const actualHash = sha256Hex(entry.data);
      if (actualHash !== expectedHash) {
        errors.push(`SHA-256 mismatch for "${relPath}" (expected ${expectedHash.slice(0, 12)}…, got ${actualHash.slice(0, 12)}…).`);
        allMatch = false;
      }
    }

    // Ensure no unlisted payload files were snuck into the archive
    for (const name of entries.keys()) {
      if (name === 'checksums.sha256' || name === 'signature.ed25519' || name === 'seal.json') continue;
      if (!listedPaths.has(name)) {
        errors.push(`Unverified file present in archive (not listed in checksums.sha256): "${name}"`);
        allMatch = false;
      }
    }
    checksumsVerified = allMatch && lines.length > 0;
  }

  // Load optional pinned trusted keys registry (--trusted-keys or --pqc-pubkey)
  const trustedByKeyId = new Map();
  if (trustedKeysPath) {
    const reg = JSON.parse(fs.readFileSync(trustedKeysPath, 'utf8'));
    const list = Array.isArray(reg) ? reg : (reg.keys || []);
    for (const k of list) {
      if (k && k.keyId) trustedByKeyId.set(k.keyId, k);
    }
  }
  if (pqcPubkeyPath) {
    const pub = JSON.parse(fs.readFileSync(pqcPubkeyPath, 'utf8'));
    if (pub.publicKeyBase64) {
      const id = pub.keyId || keyFingerprint(base64ToBytes(pub.publicKeyBase64));
      trustedByKeyId.set(id, { ...pub, keyId: id });
    }
  }
  const enforcePinnedKeys = trustedByKeyId.size > 0;

  // Verify v0.4 Hybrid Post-Quantum / Passkey seal.json
  let sealStatus = 'unsigned';
  const sealSignatures = [];
  if (entries.has('seal.json')) {
    try {
      const sealDoc = JSON.parse(entries.get('seal.json').data.toString('utf8'));
      const checksumsBuf = entries.get('checksums.sha256')?.data;
      if (!checksumsBuf) {
        errors.push('Cannot verify seal.json without checksums.sha256.');
        sealStatus = 'broken-seal';
      } else if (sealDoc.rootHash !== rootHash) {
        errors.push(`SEAL BROKEN: seal.json rootHash (${sealDoc.rootHash}) does not match checksums.sha256 (${rootHash}).`);
        sealStatus = 'broken-seal';
      } else if (!Array.isArray(sealDoc.signatures) || sealDoc.signatures.length === 0) {
        errors.push('SEAL BROKEN: seal.json contains no signatures.');
        sealStatus = 'broken-seal';
      } else {
        let allValid = true;
        let hasValidPqc = false;
        let hasTrustedPqc = false;
        let hasTrustedAny = false;

        for (const sig of sealDoc.signatures) {
          let verified = false;
          let pinned = false;
          let reason = null;

          if (sig.algorithm === SLH_DSA_ALG) {
            const pkBytes = base64ToBytes(sig.publicKeyBase64 || '');
            const derivedId = keyFingerprint(pkBytes);
            if (sig.keyId && sig.keyId !== derivedId) {
              reason = 'SLH-DSA keyId does not match publicKeyBase64 fingerprint.';
            } else {
              const sigBytes = base64ToBytes(sig.signatureBase64 || '');
              verified = slhDsaVerify(checksumsBuf, sigBytes, pkBytes);
              if (!verified) reason = 'NIST FIPS 205 SLH-DSA-SHA2-128f signature verification FAILED.';
              else {
                hasValidPqc = true;
                const trusted = trustedByKeyId.get(derivedId);
                if (trusted && trusted.publicKeyBase64 === sig.publicKeyBase64) {
                  pinned = true;
                  hasTrustedPqc = true;
                  hasTrustedAny = true;
                }
              }
            }
          } else if (sig.algorithm === 'ed25519') {
            const pubKey = crypto.createPublicKey(sig.publicKeyPem);
            const sigBuf = Buffer.from(sig.signatureBase64, 'base64');
            verified = crypto.verify(null, checksumsBuf, pubKey, sigBuf);
            if (!verified) reason = 'Ed25519 seal signature verification FAILED.';
            else if (trustedByKeyId.has(sig.keyId)) {
              pinned = true;
              hasTrustedAny = true;
            }
          } else if (sig.algorithm === 'webauthn-es256') {
            const wa = sig.webauthn || {};
            const authData = Buffer.from(wa.authenticatorDataBase64 || '', 'base64');
            const clientData = Buffer.from(wa.clientDataJSONBase64 || '', 'base64');
            const clientObj = JSON.parse(clientData.toString('utf8'));
            const expectedChallenge = Buffer.from(rootHash, 'utf8').toString('base64url');
            if (clientObj.challenge !== expectedChallenge) {
              reason = 'WebAuthn Passkey challenge does not match bundle rootHash.';
            } else {
              const clientHash = crypto.createHash('sha256').update(clientData).digest();
              const signedPayload = Buffer.concat([authData, clientHash]);
              const pubDer = Buffer.from(sig.publicKeyBase64 || '', 'base64');
              const pubKey = crypto.createPublicKey({ key: pubDer, format: 'der', type: 'spki' });
              verified = crypto.verify('sha256', signedPayload, pubKey, Buffer.from(sig.signatureBase64 || '', 'base64'));
              if (!verified) reason = 'WebAuthn Passkey ES256 signature verification FAILED.';
              else if (trustedByKeyId.has(sig.keyId)) {
                pinned = true;
                hasTrustedAny = true;
              }
            }
          } else {
            reason = `Unsupported seal algorithm: ${sig.algorithm}`;
          }

          if (!verified) {
            allValid = false;
            errors.push(`SEAL BROKEN (${sig.algorithm}): ${reason || 'verification failed'}`);
          }
          sealSignatures.push({
            algorithm: sig.algorithm,
            quantumSafe: Boolean(sig.quantumSafe || sig.algorithm === SLH_DSA_ALG),
            keyId: sig.keyId,
            signer: sig.signer,
            role: sig.role || 'steward',
            verified,
            pinned,
            reason,
          });
        }

        if (!allValid) {
          sealStatus = 'broken-seal';
        } else if (enforcePinnedKeys && !hasTrustedAny) {
          errors.push('UNTRUSTED KEY: Bundle seal is mathematically valid, but was NOT signed by any pinned key in trusted-keys.json.');
          sealStatus = 'untrusted-key';
        } else if (hasTrustedPqc) {
          sealStatus = 'verified-pqc-trusted';
        } else if (hasValidPqc) {
          sealStatus = 'verified-pqc-self-contained';
        } else if (hasTrustedAny) {
          sealStatus = 'verified-classical-trusted';
        } else {
          sealStatus = 'verified-classical-self-contained';
        }
      }
    } catch (err) {
      errors.push(`SEAL BROKEN: seal.json parse/verify error: ${err.message}`);
      sealStatus = 'broken-seal';
    }
  } else if (enforcePinnedKeys) {
    errors.push('Expected a sealed bundle (--trusted-keys / --pqc-pubkey supplied), but seal.json is missing.');
    sealStatus = 'missing';
  }

  // Verify optional legacy Ed25519 signature (signature.ed25519)
  let signatureStatus = sealStatus !== 'unsigned' ? sealStatus : 'unsigned';
  if (entries.has('signature.ed25519')) {
    try {
      const sigDoc = JSON.parse(entries.get('signature.ed25519').data.toString('utf8'));
      const checksumsBuf = entries.get('checksums.sha256')?.data;
      if (sigDoc.algorithm !== 'ed25519') {
        errors.push(`Unsupported signature algorithm: ${sigDoc.algorithm}`);
        signatureStatus = 'invalid';
      } else if (!checksumsBuf) {
        errors.push('Cannot verify signature.ed25519 without checksums.sha256.');
        signatureStatus = 'invalid';
      } else {
        const keyPem = pubkeyPath ? fs.readFileSync(pubkeyPath, 'utf8') : sigDoc.publicKeyPem;
        if (pubkeyPath && sigDoc.publicKeyPem && sigDoc.publicKeyPem.trim() !== keyPem.trim()) {
          errors.push('Embedded public key does not match provided --pubkey.');
          signatureStatus = 'invalid';
        } else {
          const pubKey = crypto.createPublicKey(keyPem);
          const sigBuf = Buffer.from(sigDoc.signatureBase64, 'base64');
          const ok = crypto.verify(null, checksumsBuf, pubKey, sigBuf);
          if (!ok || sigDoc.rootHash !== rootHash) {
            errors.push('Ed25519 signature verification FAILED.');
            signatureStatus = 'invalid';
          } else if (sealStatus === 'unsigned') {
            signatureStatus = pubkeyPath ? 'verified-pinned' : 'verified-self-contained';
          }
        }
      }
    } catch (err) {
      errors.push(`signature.ed25519 error: ${err.message}`);
      signatureStatus = 'invalid';
    }
  } else if (pubkeyPath) {
    errors.push('Expected a signed bundle (--pubkey supplied), but signature.ed25519 is missing.');
    signatureStatus = 'missing';
  }

  return {
    valid: errors.length === 0,
    rootHash,
    checksumsVerified,
    signatureStatus,
    sealStatus,
    sealSignatures,
    fileCount: entries.size,
    errors,
    warnings,
    manifest,
    entries,
    audit,
  };
}

export function inspectBundle(bundlePath) {
  const result = validateBundle(bundlePath);
  const root = (result.manifest?.['@graph'] || []).find((n) => n['@id'] === './') || {};
  const spores = (result.manifest?.['@graph'] || []).filter((n) => {
    const id = n['@id'];
    return id && id !== './' && !id.startsWith('#');
  });
  const actions = (result.manifest?.['@graph'] || []).filter((n) => {
    const t = Array.isArray(n['@type']) ? n['@type'] : [n['@type']];
    return t.includes('CreateAction');
  });

  const storeCount = [...result.entries.values()].filter((e) => e.method === 0).length;
  const deflateCount = [...result.entries.values()].filter((e) => e.method === 8).length;

  return {
    name: root.name || path.basename(bundlePath),
    bundleId: result.manifest?.['sporos:bundleId'] || null,
    description: root.description || '',
    specVersion: result.manifest?.['sporos:specVersion'],
    audience: result.manifest?.['sporos:audience'] || 'personal',
    state: result.manifest?.['sporos:state'],
    immutable: result.manifest?.['sporos:immutable'],
    defaultView: result.manifest?.['sporos:defaultView'] || 'spill',
    rootHash: result.rootHash,
    valid: result.valid,
    checksumsVerified: result.checksumsVerified,
    signatureStatus: result.signatureStatus,
    stewardStatus: result.audit?.stewardStatus || 'unattested',
    auditScore: result.audit?.score ?? null,
    auditGrade: result.audit?.grade ?? null,
    fileCount: result.fileCount,
    storeCount,
    deflateCount,
    hasTheme: [...result.entries.keys()].some((k) => k.startsWith('theme/')),
    hasAttract: result.entries.has('attract.json'),
    hasStewardship: result.entries.has('stewardship.json'),
    hasSearchIndex: result.entries.has('search.json') || result.entries.has('search.db'),
    linkedBundles: result.manifest?.['sporos:linkedBundles'] || [],
    spores: spores.map((s) => ({
      id: s['@id'],
      name: s.name || s['@id'],
      type: s['@type'],
      role: s['sporos:role'] || 'source',
      weight: s['sporos:weight'] ?? 0.5,
      cluster: s['sporos:cluster'] || 'general',
      trailOrder: s['sporos:trailOrder'] ?? null,
      externalLinks: (s['sporos:relations'] || []).filter((r) => Boolean(r.targetBundle)).length,
    })),
    provenanceActions: actions.map((a) => ({
      id: a['@id'],
      name: a.name,
      instrument: a.instrument,
      layer: a['sporos:layer'] || 'probabilistic',
      promptTemplate: a['sporos:promptTemplate'] || null,
    })),
    errors: result.errors,
    warnings: result.warnings,
  };
}

/**
 * Resolves inter-Sporos foreign-key relationships across multiple .sporos bundles.
 */
export function resolveGraph(bundlePaths) {
  const loaded = [];
  const byBundleId = new Map();

  for (const p of bundlePaths) {
    const val = validateBundle(p);
    const root = (val.manifest?.['@graph'] || []).find((n) => n['@id'] === './') || {};
    const bundleId = val.manifest?.['sporos:bundleId'] || path.basename(p, '.sporos');
    const sporeMap = new Map();
    for (const n of val.manifest?.['@graph'] || []) {
      const id = n['@id'];
      if (id && id !== './' && !id.startsWith('#')) {
        sporeMap.set(id, n);
      }
    }
    const item = {
      path: p,
      bundleId,
      name: root.name || path.basename(p),
      rootHash: val.rootHash,
      valid: val.valid,
      linkedBundles: val.manifest?.['sporos:linkedBundles'] || [],
      sporeMap,
      entries: val.entries,
    };
    loaded.push(item);
    byBundleId.set(bundleId, item);
  }

  const bridges = [];
  for (const src of loaded) {
    const linkCatalog = new Map(src.linkedBundles.map((lb) => [lb.bundleId, lb]));
    for (const [sporeId, spore] of src.sporeMap.entries()) {
      for (const rel of spore['sporos:relations'] || []) {
        if (!rel.targetBundle) continue;
        const catalogEntry = linkCatalog.get(rel.targetBundle) || {};
        const peer = byBundleId.get(rel.targetBundle);

        let status = 'unresolved';
        let targetName = rel.target;
        if (peer) {
          const targetSpore = peer.sporeMap.get(rel.target);
          if (!targetSpore) {
            status = 'missing-target';
          } else {
            targetName = targetSpore.name || rel.target;
            if (catalogEntry.pinnedRootHash && catalogEntry.pinnedRootHash === peer.rootHash) {
              status = 'exact-hash';
            } else {
              status = 'version-compatible';
            }
          }
        } else if (catalogEntry.embeddedPath && src.entries.has(catalogEntry.embeddedPath)) {
          status = 'embedded-available';
        }

        bridges.push({
          fromBundle: src.bundleId,
          fromBundleName: src.name,
          fromSpore: sporeId,
          fromSporeName: spore.name || sporeId,
          relationType: rel.type,
          label: rel.label || rel.type,
          transmutation: rel.transmutation || null,
          toBundle: rel.targetBundle,
          toBundleName: peer?.name || catalogEntry.name || rel.targetBundle,
          toSpore: rel.target,
          toSporeName: targetName,
          status,
        });
      }
    }
  }

  return {
    bundles: loaded.map((b) => ({
      path: b.path,
      bundleId: b.bundleId,
      name: b.name,
      rootHash: b.rootHash,
      valid: b.valid,
      sporeCount: b.sporeMap.size,
    })),
    bridges,
  };
}

export function unpackBundle(bundlePath, outDir) {
  const res = validateBundle(bundlePath);
  if (!res.checksumsVerified) {
    throw new Error(`Refusing to unpack corrupted bundle:\n  - ${res.errors.join('\n  - ')}`);
  }
  const absOut = path.resolve(outDir);
  fs.mkdirSync(absOut, { recursive: true });
  for (const [relPath, entry] of res.entries.entries()) {
    const dest = path.resolve(absOut, relPath);
    if (!dest.startsWith(absOut + path.sep)) {
      throw new Error(`Blocked unsafe extraction path: ${relPath}`);
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, entry.data);
  }
  return { outDir: absOut, fileCount: res.entries.size, rootHash: res.rootHash };
}

export function generateKeypair(prefix) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const privFile = `${prefix}.private.pem`;
  const pubFile = `${prefix}.public.pem`;
  fs.mkdirSync(path.dirname(path.resolve(privFile)), { recursive: true });
  fs.writeFileSync(privFile, privPem, { mode: 0o600 });
  fs.writeFileSync(pubFile, pubPem, { mode: 0o644 });
  return { privFile, pubFile };
}

export function generatePqcKeypair(prefix, { label = 'Sporos Institution Hub', role = 'institution-hub', seed48 = null } = {}) {
  const kp = slhDsaKeygen(seed48);
  const createdAt = new Date().toISOString();
  const publicKeyBase64 = bytesToBase64(kp.publicKey);
  const secretKeyBase64 = bytesToBase64(kp.secretKey);

  const pubDoc = {
    algorithm: SLH_DSA_ALG,
    quantumSafe: true,
    keyId: kp.keyId,
    label,
    role,
    publicKeyBase64,
    createdAt,
  };
  const privDoc = {
    ...pubDoc,
    secretKeyBase64,
  };

  const privFile = `${prefix}.pqc.private.json`;
  const pubFile = `${prefix}.pqc.public.json`;
  fs.mkdirSync(path.dirname(path.resolve(privFile)), { recursive: true });
  fs.writeFileSync(privFile, JSON.stringify(privDoc, null, 2) + '\n', { mode: 0o600 });
  fs.writeFileSync(pubFile, JSON.stringify(pubDoc, null, 2) + '\n', { mode: 0o644 });
  return { privFile, pubFile, keyId: kp.keyId, publicKeyBase64 };
}

// ============================================================================
// CLI Entrypoint
// ============================================================================
function parseFlags(args) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = args[i + 1];
      if (!next || next.startsWith('--')) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i++;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function printHelp() {
  console.log(`Sporos CLI v0.4 — Zero-dependency .sporos packager, Post-Quantum sealer, validator, graph resolver & syllabus auditor

Usage:
  node cli/sporos.mjs pack <sourceDir> <out.sporos> [--classroom] [--embed <child.sporos[,...]>] [--pqc-sign <priv.pqc.json>] [--sign <priv.pem>] [--signer <label>] [--strict]
  node cli/sporos.mjs validate <file.sporos> [--classroom] [--strict] [--trusted-keys <trusted-keys.json>] [--pqc-pubkey <pub.pqc.json>]
  node cli/sporos.mjs audit <dir-or-file.sporos> [--classroom] [--json]
  node cli/sporos.mjs attest-init <sourceDir> [--steward <name>] [--grade <level>]
  node cli/sporos.mjs inspect <file.sporos> [--json]
  node cli/sporos.mjs graph <a.sporos> <b.sporos> [...] [--json]
  node cli/sporos.mjs unpack <file.sporos> <outDir>
  node cli/sporos.mjs keygen --out <keyPrefix> [--pqc] [--label <name>] [--role <steward|institution-hub>]
  node cli/sporos.mjs verify <file.sporos> [--pubkey <pub.pem>] [--pqc-pubkey <pub.pqc.json>] [--trusted-keys <trusted-keys.json>]
`);
}

function main() {
  const { positional, flags } = parseFlags(process.argv.slice(2));
  const cmd = positional[0];

  if (!cmd || flags.help) {
    printHelp();
    process.exit(cmd ? 0 : 1);
  }

  try {
    if (cmd === 'pack') {
      const [sourceDir, outFile] = positional.slice(1);
      if (!sourceDir || !outFile) {
        throw new Error('Usage: sporos pack <sourceDir> <out.sporos>');
      }
      const embedPaths = typeof flags.embed === 'string'
        ? flags.embed.split(',').map((s) => s.trim()).filter(Boolean)
        : [];
      const res = packBundle(sourceDir, outFile, {
        signKeyPath: flags.sign || null,
        pqcKeyPath: flags['pqc-sign'] || null,
        signer: flags.signer || '#creator-1',
        signerRole: flags.role || 'steward',
        strict: Boolean(flags.strict),
        classroom: Boolean(flags.classroom),
        embedPaths,
      });
      console.log(`Packed ${res.outFile}`);
      console.log(`  files:       ${res.fileCount}`);
      console.log(`  size:        ${(res.totalBytes / 1024).toFixed(1)} KB`);
      console.log(`  rootHash:    ${res.rootHash}`);
      console.log(`  stewardship: ${res.stewardStatus} (Grade ${res.auditGrade}, ${res.auditScore}/100)`);
      console.log(`  sealed:      ${res.pqcSealed ? 'yes (NIST FIPS 205 SLH-DSA-SHA2-128f Post-Quantum)' : (res.signed ? 'yes (Ed25519)' : 'no')}`);
      for (const w of res.warnings) console.warn(`  warning:     ${w}`);
    } else if (cmd === 'validate' || cmd === 'verify') {
      const bundlePath = positional[1];
      if (!bundlePath) throw new Error(`Usage: sporos ${cmd} <file.sporos>`);
      const res = validateBundle(bundlePath, {
        strict: Boolean(flags.strict),
        classroom: Boolean(flags.classroom),
        pubkeyPath: flags.pubkey || null,
        pqcPubkeyPath: flags['pqc-pubkey'] || null,
        trustedKeysPath: flags['trusted-keys'] || null,
      });
      if (res.valid) {
        console.log(`VALID: ${bundlePath}`);
        console.log(`  rootHash:    ${res.rootHash}`);
        console.log(`  checksums:   verified (${res.fileCount} entries)`);
        console.log(`  seal:        ${res.sealStatus !== 'unsigned' ? res.sealStatus : res.signatureStatus}`);
        if (res.audit) {
          console.log(`  stewardship: ${res.audit.stewardStatus} (audience=${res.audit.audience}, Grade ${res.audit.grade}, ${res.audit.score}/100)`);
        }
        for (const w of res.warnings) console.warn(`  warning:     ${w}`);
      } else {
        console.error(`INVALID / SEAL BROKEN: ${bundlePath}`);
        for (const e of res.errors) console.error(`  error: ${e}`);
        process.exit(1);
      }
    } else if (cmd === 'audit') {
      const target = positional[1];
      if (!target) throw new Error('Usage: sporos audit <dir-or-file.sporos> [--classroom] [--json]');
      const rep = auditTarget(target, { classroom: Boolean(flags.classroom) });
      if (flags.json) {
        console.log(JSON.stringify(rep, null, 2));
      } else {
        console.log(`Syllabus Completeness & Stewardship Audit: ${target}`);
        console.log(`  Audience:    ${rep.audience}${rep.gradeLevel ? ` (${rep.gradeLevel})` : ''}`);
        console.log(`  Stewardship: ${rep.stewardStatus.toUpperCase()} | Classroom Gate: ${rep.classroomGatePassed ? 'PASS' : 'BLOCKED'}`);
        console.log(`  Overall:     Grade ${rep.grade} (${rep.score}/100)`);
        console.log(`  Pillars:`);
        console.log(`    - Human Stewardship:       ${rep.pillars.humanStewardship.score}/${rep.pillars.humanStewardship.max} (${rep.pillars.humanStewardship.verified}/${rep.pillars.humanStewardship.total} verified, ${rep.pillars.humanStewardship.stale} stale)`);
        console.log(`    - Relational Density:      ${rep.pillars.relationalDensity.score}/${rep.pillars.relationalDensity.max} (${rep.pillars.relationalDensity.orphans.length} orphans)`);
        console.log(`    - Real-World Grounding:    ${rep.pillars.realWorldGrounding.score}/${rep.pillars.realWorldGrounding.max} (${rep.pillars.realWorldGrounding.transmutations} transmutations)`);
        console.log(`    - Pedagogical Progression: ${rep.pillars.pedagogicalProgression.score}/${rep.pillars.pedagogicalProgression.max} (${rep.pillars.pedagogicalProgression.trailCount} trail stops)`);
        console.log(`    - Gap & Offline Hygiene:   ${rep.pillars.gapAndOfflineHygiene.score}/${rep.pillars.gapAndOfflineHygiene.max} (${rep.pillars.gapAndOfflineHygiene.openCriticalGaps} open critical gaps)`);
        if (rep.gateErrors.length > 0) {
          console.log('  Classroom Gate Blockers:');
          for (const e of rep.gateErrors) console.log(`    ✗ ${e}`);
        }
        if (rep.pointers.length > 0) {
          console.log('  Actionable Pointers:');
          for (const p of rep.pointers) console.log(`    → ${p}`);
        }
      }
      if (rep.enforceClassroom && !rep.classroomGatePassed) process.exit(1);
    } else if (cmd === 'attest-init') {
      const sourceDir = positional[1];
      if (!sourceDir) throw new Error('Usage: sporos attest-init <sourceDir> [--steward <name>] [--grade <level>]');
      const res = initStewardship(sourceDir, {
        stewardName: flags.steward || 'Teacher / Author',
        gradeLevel: flags.grade || 'Grades 7-10',
      });
      console.log(`Initialized/refreshed ${res.outPath} (${res.sporeCount} spores hashed).`);
      console.log('Fill in your human rationales, comprehensionCheck answers, and gap resolutions, then run `sporos audit`.');
    } else if (cmd === 'inspect') {
      const bundlePath = positional[1];
      if (!bundlePath) throw new Error('Usage: sporos inspect <file.sporos> [--json]');
      const info = inspectBundle(bundlePath);
      if (flags.json) {
        console.log(JSON.stringify(info, null, 2));
      } else {
        console.log(`${info.name} (Sporos v${info.specVersion})`);
        if (info.bundleId) console.log(`  bundleId:   ${info.bundleId}`);
        console.log(`  state:      ${info.state} | immutable: ${info.immutable} | defaultView: ${info.defaultView}`);
        console.log(`  rootHash:   ${info.rootHash}`);
        console.log(`  integrity:  ${info.valid ? 'VALID' : 'INVALID'} (signature: ${info.signatureStatus})`);
        console.log(`  entries:    ${info.fileCount} (${info.deflateCount} DEFLATE, ${info.storeCount} STORE)`);
        console.log(`  features:   theme=${info.hasTheme} attract=${info.hasAttract} search=${info.hasSearchIndex} links=${info.linkedBundles.length}`);
        console.log(`  spores (${info.spores.length}):`);
        for (const s of info.spores) {
          const trail = s.trailOrder ? ` [trail #${s.trailOrder}]` : '';
          const ext = s.externalLinks ? ` [FK:${s.externalLinks}]` : '';
          console.log(`    - ${s.id} (${s.role}, w=${s.weight}, cluster=${s.cluster})${trail}${ext}`);
        }
        if (info.provenanceActions.length > 0) {
          console.log(`  provenance (${info.provenanceActions.length}):`);
          for (const a of info.provenanceActions) {
            console.log(`    - ${a.name} [${a.layer}] via ${a.instrument}`);
          }
        }
      }
    } else if (cmd === 'graph') {
      const bundlePaths = positional.slice(1);
      if (bundlePaths.length === 0) throw new Error('Usage: sporos graph <a.sporos> [b.sporos ...] [--json]');
      const g = resolveGraph(bundlePaths);
      if (flags.json) {
        console.log(JSON.stringify(g, null, 2));
      } else {
        console.log(`Relational Knowledge Map (${g.bundles.length} bundle(s), ${g.bridges.length} cross-bundle bridge(s)):`);
        for (const b of g.bundles) {
          console.log(`  [${b.bundleId}] ${b.name} (${b.sporeCount} spores, ${b.rootHash.slice(0, 19)}…)`);
        }
        if (g.bridges.length > 0) {
          console.log('  Bridges:');
          for (const br of g.bridges) {
            console.log(`    • ${br.fromBundle}::${br.fromSpore} --[${br.relationType}]--> ${br.toBundle}::${br.toSpore} (${br.status})`);
            if (br.transmutation) console.log(`      ↳ ${br.transmutation}`);
          }
        }
      }
    } else if (cmd === 'unpack') {
      const [bundlePath, outDir] = positional.slice(1);
      if (!bundlePath || !outDir) throw new Error('Usage: sporos unpack <file.sporos> <outDir>');
      const res = unpackBundle(bundlePath, outDir);
      console.log(`Unpacked ${res.fileCount} verified files into ${res.outDir}`);
      console.log(`  rootHash: ${res.rootHash}`);
    } else if (cmd === 'keygen') {
      const prefix = flags.out;
      if (!prefix) throw new Error('Usage: sporos keygen --out <keyPrefix> [--pqc]');
      if (flags.pqc) {
        const res = generatePqcKeypair(prefix, {
          label: flags.label || 'Sporos School Hub (SLH-DSA-SHA2-128f)',
          role: flags.role || 'institution-hub',
        });
        console.log(`Generated Post-Quantum NIST FIPS 205 (SLH-DSA-SHA2-128f) keypair:`);
        console.log(`  keyId:   ${res.keyId}`);
        console.log(`  private: ${res.privFile} (KEEP SECRET — do not commit)`);
        console.log(`  public:  ${res.pubFile} (pin in trusted-keys.json)`);
      } else {
        const res = generateKeypair(prefix);
        console.log(`Generated Ed25519 keypair:`);
        console.log(`  private: ${res.privFile}`);
        console.log(`  public:  ${res.pubFile}`);
      }
    } else {
      throw new Error(`Unknown command: "${cmd}"`);
    }
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main();
}
