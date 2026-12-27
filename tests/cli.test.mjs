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
  auditTarget,
  initStewardship,
  unpackBundle,
  generateKeypair,
  generatePqcKeypair,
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

    // Simulate math teacher fixing a typo in geometry-foundations and re-verifying (rootHash changes, bundleId stays stable)
    const geoEditedSrc = path.join(tmp, 'geo-v2');
    fs.cpSync(GEO_DIR, geoEditedSrc, { recursive: true });
    fs.appendFileSync(path.join(geoEditedSrc, 'seed/00_seed.md'), '\n<!-- minor typo fix -->\n');
    const geoV2 = path.join(tmp, 'geometry-v2.sporos');
    // Before re-attesting, classroom gate MUST catch the stale contentSha256!
    assert.throws(
      () => packBundle(geoEditedSrc, geoV2, { strict: true }),
      /stale attestation.*changed after human verification/i
    );
    // Teacher refreshes hashes via attest-init while keeping existing rationales
    initStewardship(geoEditedSrc);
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

test('pedagogical stewardship gate blocks unattested classroom bundles while allowing personal/commons bundles', () => {
  const tmp = makeTmpDir();
  try {
    // Commons bundle (genesis) packs freely without stewardship.json and reports unattested honestly
    const genOut = path.join(tmp, 'genesis.sporos');
    const genPack = packBundle(GENESIS_DIR, genOut, { strict: true });
    assert.equal(genPack.stewardStatus, 'unattested');
    const genVal = validateBundle(genOut, { strict: true });
    assert.equal(genVal.audit.audience, 'commons');
    assert.equal(genVal.audit.classroomGatePassed, true);

    // Forcing --classroom on genesis without stewardship.json MUST block
    assert.throws(
      () => packBundle(GENESIS_DIR, path.join(tmp, 'genesis-class.sporos'), { classroom: true }),
      /Classroom Stewardship Gate FAILED/
    );

    // Classroom bundle missing stewardship.json MUST block
    const unattestedClassroom = path.join(tmp, 'unattested-classroom');
    fs.cpSync(EVERYDAY_DIR, unattestedClassroom, { recursive: true });
    fs.rmSync(path.join(unattestedClassroom, 'stewardship.json'));
    assert.throws(
      () => packBundle(unattestedClassroom, path.join(tmp, 'blocked.sporos'), { strict: true }),
      /requires "stewardship.json"/
    );

    // Valid classroom bundle packs with Grade A (100/100) and steward-verified status
    const validClassroom = path.join(tmp, 'everyday.sporos');
    const packRes = packBundle(EVERYDAY_DIR, validClassroom, { strict: true });
    assert.equal(packRes.stewardStatus, 'steward-verified');
    assert.equal(packRes.auditScore, 100);
    assert.equal(packRes.auditGrade, 'A');

    const audited = auditTarget(validClassroom);
    assert.equal(audited.stewardStatus, 'steward-verified');
    assert.equal(audited.classroomGatePassed, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('classroom gate enforces AI comprehension checks, detects stale hashes, and blocks open critical gaps', () => {
  const tmp = makeTmpDir();
  try {
    // 1. AI-assisted (probabilistic) spore without passed comprehensionCheck MUST fail
    const noCheckDir = path.join(tmp, 'no-comp-check');
    fs.cpSync(EVERYDAY_DIR, noCheckDir, { recursive: true });
    const stewPath1 = path.join(noCheckDir, 'stewardship.json');
    const stew1 = JSON.parse(fs.readFileSync(stewPath1, 'utf8'));
    const solarAtt = stew1.attestations.find((a) => a.sporeId === 'corpus/solar_panel_tilt.md');
    solarAtt.comprehensionCheck.status = 'pending';
    fs.writeFileSync(stewPath1, JSON.stringify(stew1, null, 2));

    assert.throws(
      () => packBundle(noCheckDir, path.join(tmp, 'no-check.sporos')),
      /comprehensionCheck/
    );

    // 2. Open critical gap MUST block classroom packing
    const critGapDir = path.join(tmp, 'crit-gap');
    fs.cpSync(EVERYDAY_DIR, critGapDir, { recursive: true });
    const stewPath2 = path.join(critGapDir, 'stewardship.json');
    const stew2 = JSON.parse(fs.readFileSync(stewPath2, 'utf8'));
    stew2.gaps.push({
      id: 'gap-missing-safety-note',
      category: 'accuracy',
      severity: 'critical',
      description: 'Missing critical load-factor safety margin warning.',
      status: 'open',
    });
    fs.writeFileSync(stewPath2, JSON.stringify(stew2, null, 2));

    assert.throws(
      () => packBundle(critGapDir, path.join(tmp, 'crit-gap.sporos')),
      /unresolved critical syllabus gap/i
    );

    // 3. Intentionally-deferred gap without resolutionNote MUST block, with resolutionNote MUST pass
    stew2.gaps[stew2.gaps.length - 1].status = 'intentionally-deferred';
    fs.writeFileSync(stewPath2, JSON.stringify(stew2, null, 2));
    assert.throws(
      () => packBundle(critGapDir, path.join(tmp, 'deferred-no-note.sporos')),
      /resolutionNote/
    );

    stew2.gaps[stew2.gaps.length - 1].resolutionNote = 'Covered directly in our supervised workshop safety lab before students build.';
    fs.writeFileSync(stewPath2, JSON.stringify(stew2, null, 2));
    const okRes = packBundle(critGapDir, path.join(tmp, 'deferred-ok.sporos'));
    assert.equal(okRes.stewardStatus, 'steward-verified');

    // 4. Short/lazy placeholder rationale (<20 chars or TODO:) MUST block
    const lazyDir = path.join(tmp, 'lazy');
    fs.cpSync(EVERYDAY_DIR, lazyDir, { recursive: true });
    const stewPath3 = path.join(lazyDir, 'stewardship.json');
    const stew3 = JSON.parse(fs.readFileSync(stewPath3, 'utf8'));
    stew3.attestations[0].rationale = 'looks fine';
    fs.writeFileSync(stewPath3, JSON.stringify(stew3, null, 2));
    assert.throws(
      () => packBundle(lazyDir, path.join(tmp, 'lazy.sporos')),
      /rationale/i
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('NIST FIPS 205 SLH-DSA-SHA2-128f Post-Quantum sealing, 1-byte tamper detection, and rogue-key rejection', () => {
  const tmp = makeTmpDir();
  try {
    const schoolKey = generatePqcKeypair(path.join(tmp, 'school-hub'), {
      label: 'Test Tech School Hub',
      role: 'institution-hub',
    });
    const rogueKey = generatePqcKeypair(path.join(tmp, 'rogue-student'), {
      label: 'WarGames Rogue Key',
      role: 'steward',
    });

    const trustedPath = path.join(tmp, 'trusted-keys.json');
    const schoolPub = JSON.parse(fs.readFileSync(schoolKey.pubFile, 'utf8'));
    fs.writeFileSync(trustedPath, JSON.stringify({ schemaVersion: '0.4', keys: [schoolPub] }, null, 2));

    // 1. Seal classroom bundle with School Hub PQC key
    const sealedPath = path.join(tmp, 'sealed-everyday.sporos');
    const packRes = packBundle(EVERYDAY_DIR, sealedPath, {
      pqcKeyPath: schoolKey.privFile,
      strict: true,
    });
    assert.equal(packRes.pqcSealed, true);

    const valOk = validateBundle(sealedPath, { trustedKeysPath: trustedPath, strict: true });
    assert.equal(valOk.valid, true, `expected valid PQC seal, got: ${valOk.errors.join('; ')}`);
    assert.equal(valOk.sealStatus, 'verified-pqc-trusted');
    assert.equal(valOk.sealSignatures[0].algorithm, 'slh-dsa-sha2-128f');
    assert.equal(valOk.sealSignatures[0].quantumSafe, true);
    assert.equal(valOk.sealSignatures[0].pinned, true);

    // 2. Tamper with 1 byte inside seal.json signature -> MUST detect broken-seal!
    const entries = parseZip(fs.readFileSync(sealedPath));
    const sealDoc = JSON.parse(entries.get('seal.json').data.toString('utf8'));
    const sigBuf = Buffer.from(sealDoc.signatures[0].signatureBase64, 'base64');
    sigBuf[42] ^= 0x01;
    sealDoc.signatures[0].signatureBase64 = sigBuf.toString('base64');
    const tamperedSealPath = path.join(tmp, 'tampered-seal.sporos');
    fs.writeFileSync(
      tamperedSealPath,
      buildZip([...entries.values()].map((e) => ({
        name: e.name,
        data: e.name === 'seal.json' ? Buffer.from(JSON.stringify(sealDoc, null, 2)) : e.data,
      })))
    );
    const valTampered = validateBundle(tamperedSealPath, { trustedKeysPath: trustedPath });
    assert.equal(valTampered.valid, false);
    assert.equal(valTampered.sealStatus, 'broken-seal');
    assert.ok(valTampered.errors.some((e) => e.includes('SEAL BROKEN')));

    // 3. Attacker alters bundle and re-signs with rogue PQC keypair -> MUST reject as untrusted-key!
    const roguePath = path.join(tmp, 'rogue-resigned.sporos');
    packBundle(EVERYDAY_DIR, roguePath, { pqcKeyPath: rogueKey.privFile, strict: true });
    const valRogue = validateBundle(roguePath, { trustedKeysPath: trustedPath });
    assert.equal(valRogue.valid, false);
    assert.equal(valRogue.sealStatus, 'untrusted-key');
    assert.ok(valRogue.errors.some((e) => e.includes('UNTRUSTED KEY')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('pre-built classroom dist bundles verify against committed viewport/trusted-keys.json', () => {
  const trustedPath = path.resolve('viewport/trusted-keys.json');
  const vGeo = validateBundle(path.resolve('dist/geometry-foundations.sporos'), { trustedKeysPath: trustedPath, strict: true });
  const vEvery = validateBundle(path.resolve('dist/everyday-geometry.sporos'), { trustedKeysPath: trustedPath, strict: true });
  assert.equal(vGeo.valid, true, `geometry-foundations failed: ${vGeo.errors.join('; ')}`);
  assert.equal(vGeo.sealStatus, 'verified-pqc-trusted');
  assert.equal(vEvery.valid, true, `everyday-geometry failed: ${vEvery.errors.join('; ')}`);
  assert.equal(vEvery.sealStatus, 'verified-pqc-trusted');
  assert.equal(vEvery.audit.grade, 'A');
});

test('outer-orbit sporos:factoids[] are preserved in packed .sporos manifests', () => {
  const everyEntries = parseZip(fs.readFileSync(path.resolve('dist/everyday-geometry.sporos')));
  const everyManifest = JSON.parse(everyEntries.get('manifest.json').data.toString('utf8'));
  assert.ok(Array.isArray(everyManifest['sporos:factoids']), 'everyday-geometry should contain sporos:factoids');
  assert.ok(everyManifest['sporos:factoids'].length >= 4, 'everyday-geometry should have 4+ outer-orbit factoids');
  assert.ok(everyManifest['sporos:factoids'].every((f) => f.title && f.domain && f.fact && f.targetSpore));

  const geoEntries = parseZip(fs.readFileSync(path.resolve('dist/geometry-foundations.sporos')));
  const geoManifest = JSON.parse(geoEntries.get('manifest.json').data.toString('utf8'));
  assert.ok(Array.isArray(geoManifest['sporos:factoids']) && geoManifest['sporos:factoids'].length >= 2);
});

test('browser Germinator packager produces strict CLI-valid, PQC-sealed, Steward-Verified classroom .sporos bundles', async () => {
  const { buildAndSealSporosBundle, generateStewardPqcKey, extractPublicKeyRecord } = await import('../viewport/packager.js');
  const { STARTER_BLUEPRINTS } = await import('../viewport/ai-engine.js');
  const tmp = makeTmpDir();
  try {
    const bp = structuredClone(STARTER_BLUEPRINTS[0]);
    const draft = {
      title: bp.label,
      subject: bp.subject,
      gradeLevel: bp.gradeLevel,
      stewardName: 'Ms. Rivera',
      audience: 'classroom',
      thesis: bp.thesis,
      learningObjectives: bp.learningObjectives,
      spores: bp.spores.map((s) => ({
        ...s,
        rationale: s.rationale || 'Reviewed and customized for Grade 9 electrical lab safety and clarity.',
        ...(s.layer === 'probabilistic'
          ? {
              comprehensionCheck: {
                ...s.comprehensionCheck,
                humanResponse: 'Decreasing resistance at fixed voltage multiplies current I = V/R, which risks overheating wire or popping an unprotected LED.',
                status: 'passed',
              },
            }
          : {}),
      })),
      factoids: bp.factoids,
      gaps: bp.gaps.map((g) => ({
        ...g,
        status: 'addressed',
        resolutionNote: 'Addressed explicitly during our supervised 9V benchtop safety briefing.',
      })),
      aiModelLabel: 'sporos-germinator:offline-coach',
    };

    const pqcKey = await generateStewardPqcKey('Ms. Rivera Browser Steward Key');
    const built = await buildAndSealSporosBundle(draft, { pqcKey });
    assert.equal(built.pqcSealed, true);
    assert.equal(built.audit.grade, 'A');
    assert.equal(built.audit.classroomGatePassed, true);

    const outPath = path.join(tmp, built.filename);
    const trustedPath = path.join(tmp, 'trusted.json');
    fs.writeFileSync(outPath, built.zipBytes);
    fs.writeFileSync(trustedPath, JSON.stringify({ schemaVersion: '0.4', keys: [extractPublicKeyRecord(pqcKey)] }, null, 2));

    const val = validateBundle(outPath, { trustedKeysPath: trustedPath, strict: true });
    assert.equal(val.valid, true, `Browser-packed bundle failed strict CLI verify: ${val.errors.join('; ')}`);
    assert.equal(val.sealStatus, 'verified-pqc-trusted');
    assert.equal(val.audit.stewardStatus, 'steward-verified');
    assert.equal(val.audit.classroomGatePassed, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

