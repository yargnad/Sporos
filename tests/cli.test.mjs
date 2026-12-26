import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  packBundle,
  validateBundle,
  inspectBundle,
  resolveGraph,
  unpackBundle,
  generateKeypair,
  buildZip,
  parseZip,
  assertSafeArchivePath,
} from '../cli/sporos.mjs';

const GENESIS_DIR = path.resolve('examples/genesis');
const GEO_DIR = path.resolve('examples/geometry-foundations');
const EVERYDAY_DIR = path.resolve('examples/everyday-geometry');

function makeTmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sporos-test-'));
}

test('packs genesis.sporos deterministically with STORE media and DEFLATE text', () => {
  const tmp = makeTmpDir();
  try {
    const outA = path.join(tmp, 'a.sporos');
    const outB = path.join(tmp, 'b.sporos');
    const resA = packBundle(GENESIS_DIR, outA, { strict: true });
    const resB = packBundle(GENESIS_DIR, outB, { strict: true });

    assert.equal(resA.rootHash, resB.rootHash, 'identical sources must yield identical rootHash');
    assert.deepEqual(fs.readFileSync(outA), fs.readFileSync(outB), 'archives must be byte-identical');

    const val = validateBundle(outA, { strict: true });
    assert.equal(val.valid, true, `expected valid bundle, errors: ${val.errors.join('; ')}`);
    assert.equal(val.checksumsVerified, true);
    assert.equal(val.entries.get('theme/parallax_bg.png').method, 0, 'PNG must use STORE (0)');
    assert.equal(val.entries.get('theme/tileset.png').method, 0, 'PNG must use STORE (0)');
    assert.equal(val.entries.get('theme/sprites.png').method, 0, 'PNG must use STORE (0)');
    assert.equal(val.entries.get('PRIME.md').method, 8, 'Markdown must use DEFLATE (8)');
    assert.ok(val.entries.has('search.json'), 'must auto-generate search.json');
    assert.ok(val.entries.has('index.html'), 'must auto-generate fallback index.html');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Ed25519 signing, verification, and wrong-key rejection', () => {
  const tmp = makeTmpDir();
  try {
    const k1 = generateKeypair(path.join(tmp, 'creator1'));
    const k2 = generateKeypair(path.join(tmp, 'creator2'));
    const signedPath = path.join(tmp, 'signed.sporos');

    const res = packBundle(GENESIS_DIR, signedPath, {
      signKeyPath: k1.privFile,
      signer: '#creator-yargnad',
      strict: true,
    });
    assert.equal(res.signed, true);

    const selfCheck = validateBundle(signedPath);
    assert.equal(selfCheck.valid, true);
    assert.equal(selfCheck.signatureStatus, 'verified-self-contained');

    const pinnedOk = validateBundle(signedPath, { pubkeyPath: k1.pubFile });
    assert.equal(pinnedOk.valid, true);
    assert.equal(pinnedOk.signatureStatus, 'verified-pinned');

    const pinnedWrong = validateBundle(signedPath, { pubkeyPath: k2.pubFile });
    assert.equal(pinnedWrong.valid, false);
    assert.equal(pinnedWrong.signatureStatus, 'invalid');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('detects tampering with payload files and unlisted injected entries', () => {
  const tmp = makeTmpDir();
  try {
    const packed = path.join(tmp, 'genesis.sporos');
    packBundle(GENESIS_DIR, packed, { strict: true });
    const entries = parseZip(fs.readFileSync(packed));

    // Tamper with PRIME.md without updating checksums.sha256
    const tamperedEntries = [...entries.values()].map((e) => ({
      name: e.name,
      data: e.name === 'PRIME.md' ? Buffer.from(e.data.toString('utf8') + '\nTAMPERED', 'utf8') : e.data,
    }));
    const tamperedPath = path.join(tmp, 'tampered.sporos');
    fs.writeFileSync(tamperedPath, buildZip(tamperedEntries));

    const valTampered = validateBundle(tamperedPath);
    assert.equal(valTampered.valid, false);
    assert.equal(valTampered.checksumsVerified, false);
    assert.ok(valTampered.errors.some((e) => e.includes('SHA-256 mismatch for "PRIME.md"')));

    // Inject an unlisted file
    const injectedEntries = [
      ...[...entries.values()].map((e) => ({ name: e.name, data: e.data })),
      { name: 'evil.txt', data: Buffer.from('sneaky payload') },
    ];
    const injectedPath = path.join(tmp, 'injected.sporos');
    fs.writeFileSync(injectedPath, buildZip(injectedEntries));

    const valInjected = validateBundle(injectedPath);
    assert.equal(valInjected.valid, false);
    assert.ok(valInjected.errors.some((e) => e.includes('Unverified file present')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('strict mode flags external embedded http(s) assets (Kiwix offline containment)', () => {
  const tmp = makeTmpDir();
  try {
    const src = path.join(tmp, 'src');
    fs.cpSync(GENESIS_DIR, src, { recursive: true });
    fs.appendFileSync(path.join(src, 'corpus/brief.md'), '\n![remote](https://example.com/tracker.png)\n');
    assert.throws(
      () => packBundle(src, path.join(tmp, 'out.sporos'), { strict: true }),
      /Offline containment warning/
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('inspectBundle and unpackBundle work cleanly and reject unsafe archive paths', () => {
  const tmp = makeTmpDir();
  try {
    const packed = path.join(tmp, 'genesis.sporos');
    packBundle(GENESIS_DIR, packed, { strict: true });

    const info = inspectBundle(packed);
    assert.equal(info.valid, true);
    assert.equal(info.spores.length, 9);
    assert.equal(info.provenanceActions.length, 3);
    assert.equal(info.hasTheme, true);
    assert.equal(info.hasAttract, true);
    assert.equal(info.hasSearchIndex, true);

    const outDir = path.join(tmp, 'unpacked');
    const unp = unpackBundle(packed, outDir);
    assert.equal(unp.fileCount, info.fileCount);
    assert.ok(fs.existsSync(path.join(outDir, 'checksums.sha256')));
    assert.ok(fs.existsSync(path.join(outDir, 'index.html')));

    assert.throws(() => assertSafeArchivePath('../escape.txt'));
    assert.throws(() => assertSafeArchivePath('/abs/path.md'));
    assert.throws(() => assertSafeArchivePath('dir\\windows.md'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('resolves exact-hash and version-compatible cross-bundle bridges cleanly', () => {
  const tmp = makeTmpDir();
  try {
    const geo = path.join(tmp, 'geometry-foundations.sporos');
    const everyday = path.join(tmp, 'everyday-geometry.sporos');
    const genesis = path.join(tmp, 'genesis.sporos');
    packBundle(GEO_DIR, geo, { strict: true });
    packBundle(EVERYDAY_DIR, everyday, { strict: true });
    packBundle(GENESIS_DIR, genesis, { strict: true });

    const gExact = resolveGraph([everyday, geo, genesis]);
    assert.equal(gExact.bundles.length, 3);
    assert.equal(gExact.bridges.length, 7);
    assert.ok(gExact.bridges.every((b) => b.status === 'exact-hash'), 'all 7 pinned bridges must resolve exact-hash');

    // Simulate math teacher fixing a typo in geometry-foundations (rootHash changes, bundleId stays stable)
    const geoEditedSrc = path.join(tmp, 'geo-v2');
    fs.cpSync(GEO_DIR, geoEditedSrc, { recursive: true });
    fs.appendFileSync(path.join(geoEditedSrc, 'seed/00_seed.md'), '\n<!-- minor typo fix -->\n');
    const geoV2 = path.join(tmp, 'geometry-v2.sporos');
    packBundle(geoEditedSrc, geoV2, { strict: true });

    const gCompat = resolveGraph([everyday, geoV2]);
    assert.equal(gCompat.bridges.length, 6);
    assert.ok(gCompat.bridges.every((b) => b.status === 'version-compatible'), 'bridges must survive minor peer edits via bundleId');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('supports embedded child .sporos under links/ stored uncompressed (STORE) and rejects undeclared targetBundle', () => {
  const tmp = makeTmpDir();
  try {
    const geo = path.join(tmp, 'geometry-foundations.sporos');
    packBundle(GEO_DIR, geo, { strict: true });

    const parentSrc = path.join(tmp, 'everyday-with-embedded');
    fs.cpSync(EVERYDAY_DIR, parentSrc, { recursive: true });
    fs.mkdirSync(path.join(parentSrc, 'links'), { recursive: true });
    fs.copyFileSync(geo, path.join(parentSrc, 'links/geometry-foundations.sporos'));

    const manifestPath = path.join(parentSrc, 'manifest.json');
    const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    m['sporos:linkedBundles'][0].embeddedPath = 'links/geometry-foundations.sporos';
    fs.writeFileSync(manifestPath, JSON.stringify(m, null, 2));

    const parentOut = path.join(tmp, 'self-contained.sporos');
    packBundle(parentSrc, parentOut, { strict: true });

    const val = validateBundle(parentOut, { strict: true });
    assert.equal(val.valid, true);
    assert.equal(val.entries.get('links/geometry-foundations.sporos').method, 0, 'nested .sporos MUST be STORE (method 0)');

    // Also test packBundle --embed helper directly from clean source
    const embeddedOut = path.join(tmp, 'embedded-via-flag.sporos');
    packBundle(EVERYDAY_DIR, embeddedOut, { strict: true, embedPaths: [geo] });
    const valFlag = validateBundle(embeddedOut, { strict: true });
    assert.equal(valFlag.valid, true);
    assert.equal(valFlag.entries.get('links/geometry-foundations.sporos').method, 0);
    assert.ok(resolveGraph([embeddedOut]).bridges.every((b) => b.status === 'embedded-available'));

    // Solo graph resolution detects embedded child availability
    const soloGraph = resolveGraph([parentOut]);
    assert.ok(soloGraph.bridges.every((b) => b.status === 'embedded-available'));

    // Undeclared targetBundle must fail validation
    m['sporos:linkedBundles'] = [];
    fs.writeFileSync(manifestPath, JSON.stringify(m, null, 2));
    assert.throws(
      () => packBundle(parentSrc, path.join(tmp, 'broken.sporos'), { strict: true }),
      /not declared in "sporos:linkedBundles"/
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

