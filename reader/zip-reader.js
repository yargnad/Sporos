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
