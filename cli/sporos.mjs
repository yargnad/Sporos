#!/usr/bin/env node
/**
 * Sporos CLI (v0.1) — Zero-dependency packager, validator, inspector, unpacker, and Ed25519 signer.
 * License: AGPL-3.0 (see LICENSE-AGPL-3.0)
 *
 * Uses only Node.js built-in modules (`fs`, `path`, `zlib`, `crypto`).
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const STORE_EXTENSIONS = new Set([
  '.wav', '.mp3', '.ogg', '.flac', '.m4a',
  '.png', '.jpg', '.jpeg', '.webp', '.gif',
  '.pdf', '.db', '.sqlite', '.sqlite3',
  '.sporos',
]);

const VALID_STATES = new Set(['captured', 'scouted', 'hydrated', 'dormant']);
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

export function packBundle(sourceDir, outFile, { signKeyPath = null, signer = '#creator-1', strict = false, embedPaths = [] } = {}) {
  if (!fs.existsSync(sourceDir) || !fs.statSync(sourceDir).isDirectory()) {
    throw new Error(`Source directory does not exist: ${sourceDir}`);
  }

  const fileMap = walkDir(sourceDir);
  // Ignore stale generated integrity/signature files from source dir
  fileMap.delete('checksums.sha256');
  fileMap.delete('signature.ed25519');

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

  // Auto-generate search.json unless already present
  if (!fileMap.has('search.json')) {
    fileMap.set('search.json', buildSearchIndex(manifest, fileMap));
  }

  // Auto-generate fallback index.html unless already present
  if (!fileMap.has('index.html')) {
    fileMap.set('index.html', buildFallbackHtml(manifest, fileMap));
  }

  // Build checksums.sha256 (sorted lexicographically, covers every file including manifest.json)
  const sortedPaths = [...fileMap.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const checksumLines = sortedPaths.map((p) => `${sha256Hex(fileMap.get(p))}  ${p}`);
  const checksumsBuf = Buffer.from(checksumLines.join('\n') + '\n', 'utf8');
  const rootHash = `sha256:${sha256Hex(checksumsBuf)}`;

  fileMap.set('checksums.sha256', checksumsBuf);

  // Optional Ed25519 signature over checksums.sha256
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
      signedAt: new Date().toISOString(),
      signer,
    };
    fileMap.set('signature.ed25519', Buffer.from(JSON.stringify(sigDoc, null, 2) + '\n', 'utf8'));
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
    signed: Boolean(signKeyPath),
    warnings,
  };
}

export function validateBundle(bundlePath, { strict = false, pubkeyPath = null } = {}) {
  const buf = fs.readFileSync(bundlePath);
  const entries = parseZip(buf);
  const errors = [];
  const warnings = [];

  for (const required of ['manifest.json', 'PRIME.md', 'checksums.sha256']) {
    if (!entries.has(required)) {
      errors.push(`Missing required entry: "${required}".`);
    }
  }

  // Enforce STORE rule for media & binary indexes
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

  // Check offline containment
  const dataMap = new Map([...entries.entries()].map(([k, v]) => [k, v.data]));
  const offlineWarnings = checkOfflineContainment(dataMap);
  warnings.push(...offlineWarnings);
  if (strict && offlineWarnings.length > 0) {
    errors.push(...offlineWarnings.map((w) => `[strict] ${w}`));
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
      if (name === 'checksums.sha256' || name === 'signature.ed25519') continue;
      if (!listedPaths.has(name)) {
        errors.push(`Unverified file present in archive (not listed in checksums.sha256): "${name}"`);
        allMatch = false;
      }
    }
    checksumsVerified = allMatch && lines.length > 0;
  }

  // Verify optional Ed25519 signature
  let signatureStatus = 'unsigned';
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
          } else {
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
    fileCount: entries.size,
    errors,
    warnings,
    manifest,
    entries,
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
    state: result.manifest?.['sporos:state'],
    immutable: result.manifest?.['sporos:immutable'],
    defaultView: result.manifest?.['sporos:defaultView'] || 'spill',
    rootHash: result.rootHash,
    valid: result.valid,
    checksumsVerified: result.checksumsVerified,
    signatureStatus: result.signatureStatus,
    fileCount: result.fileCount,
    storeCount,
    deflateCount,
    hasTheme: [...result.entries.keys()].some((k) => k.startsWith('theme/')),
    hasAttract: result.entries.has('attract.json'),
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
  console.log(`Sporos CLI v0.2 — Zero-dependency .sporos packager, validator & relational graph resolver

Usage:
  node cli/sporos.mjs pack <sourceDir> <out.sporos> [--embed <child.sporos[,...]>] [--sign <priv.pem>] [--signer <#id>] [--strict]
  node cli/sporos.mjs validate <file.sporos> [--strict]
  node cli/sporos.mjs inspect <file.sporos> [--json]
  node cli/sporos.mjs graph <a.sporos> <b.sporos> [...] [--json]
  node cli/sporos.mjs unpack <file.sporos> <outDir>
  node cli/sporos.mjs keygen --out <keyPrefix>
  node cli/sporos.mjs verify <file.sporos> [--pubkey <pub.pem>]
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
        signer: flags.signer || '#creator-1',
        strict: Boolean(flags.strict),
        embedPaths,
      });
      console.log(`Packed ${res.outFile}`);
      console.log(`  files:     ${res.fileCount}`);
      console.log(`  size:      ${(res.totalBytes / 1024).toFixed(1)} KB`);
      console.log(`  rootHash:  ${res.rootHash}`);
      console.log(`  signed:    ${res.signed ? 'yes (Ed25519)' : 'no'}`);
      for (const w of res.warnings) console.warn(`  warning:   ${w}`);
    } else if (cmd === 'validate' || cmd === 'verify') {
      const bundlePath = positional[1];
      if (!bundlePath) throw new Error(`Usage: sporos ${cmd} <file.sporos>`);
      const res = validateBundle(bundlePath, {
        strict: Boolean(flags.strict),
        pubkeyPath: flags.pubkey || null,
      });
      if (res.valid) {
        console.log(`VALID: ${bundlePath}`);
        console.log(`  rootHash:   ${res.rootHash}`);
        console.log(`  checksums:  verified (${res.fileCount} entries)`);
        console.log(`  signature:  ${res.signatureStatus}`);
        for (const w of res.warnings) console.warn(`  warning:    ${w}`);
      } else {
        console.error(`INVALID: ${bundlePath}`);
        for (const e of res.errors) console.error(`  error: ${e}`);
        process.exit(1);
      }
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
      if (!prefix) throw new Error('Usage: sporos keygen --out <keyPrefix>');
      const res = generateKeypair(prefix);
      console.log(`Generated Ed25519 keypair:`);
      console.log(`  private: ${res.privFile}`);
      console.log(`  public:  ${res.pubFile}`);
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
