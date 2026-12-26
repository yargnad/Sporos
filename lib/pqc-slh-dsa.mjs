/**
 * Zero-dependency NIST FIPS 205 SLH-DSA-SHA2-128f Post-Quantum Digital Signatures.
 * Pure stateless hash-based cryptography relying solely on SHA-256 (FIPS 180-4).
 * Works identically in Node.js 22+ and offline browsers (Sporos Viewport).
 *
 * Parameters (FIPS 205 Table 2 — SLH-DSA-SHA2-128f):
 *   n = 16, h = 66, d = 22, h' = 3, a = 6, k = 33, w = 16 (lg_w = 4), m = 34
 *   Public key:  32 bytes  (PK.seed || PK.root)
 *   Secret key:  64 bytes  (SK.seed || SK.prf || PK.seed || PK.root)
 *   Signature:   17,088 bytes (R || SIG_FORS || SIG_HT)
 *
 * License: AGPL-3.0
 */

export const SLH_DSA_ALG = 'slh-dsa-sha2-128f';
export const N = 16;
export const H = 66;
export const D = 22;
export const HP = 3;      // h / d
export const A = 6;
export const K = 33;
export const W = 16;
export const LG_W = 4;
export const LEN1 = 32;   // 8 * N / LG_W
export const LEN2 = 3;    // floor(log2(LEN1 * (W - 1)) / LG_W) + 1
export const LEN = 35;    // LEN1 + LEN2
export const M_BYTES = 34; // ceil(K*A/8) + ceil((H-HP)/8) + ceil(HP/8) = 25 + 8 + 1
export const PK_BYTES = 32;
export const SK_BYTES = 64;
export const SIG_BYTES = N + K * (A + 1) * N + D * (LEN + HP) * N; // 17,088 bytes

const WOTS_HASH = 0;
const WOTS_PK = 1;
const TREE = 2;
const FORS_TREE = 3;
const FORS_ROOTS = 4;
const WOTS_PRF = 5;
const FORS_PRF = 6;

// ============================================================================
// Pure Synchronous FIPS 180-4 SHA-256 (Zero dependencies, fast in Node & Browser)
// ============================================================================
const K256 = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const W_SCHED = new Uint32Array(64);

export function sha256(data) {
  const len = data.length;
  const totalBlocks = ((len + 9 + 63) >> 6);
  const padded = new Uint8Array(totalBlocks << 6);
  padded.set(data, 0);
  padded[len] = 0x80;
  const bitLenHi = Math.floor(len / 0x20000000);
  const bitLenLo = (len << 3) >>> 0;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 8, bitLenHi, false);
  dv.setUint32(padded.length - 4, bitLenLo, false);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;

  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) {
      W_SCHED[i] =
        (padded[off + i * 4] << 24) |
        (padded[off + i * 4 + 1] << 16) |
        (padded[off + i * 4 + 2] << 8) |
        padded[off + i * 4 + 3];
    }
    for (let i = 16; i < 64; i++) {
      const w15 = W_SCHED[i - 15];
      const w2 = W_SCHED[i - 2];
      const s0 = ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3);
      const s1 = ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10);
      W_SCHED[i] = (W_SCHED[i - 16] + s0 + W_SCHED[i - 7] + s1) | 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K256[i] + W_SCHED[i]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) | 0;
      h = g; g = f; f = e; e = (d + temp1) | 0;
      d = c; c = b; b = a; a = (temp1 + temp2) | 0;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
  }

  const out = new Uint8Array(32);
  const ov = new DataView(out.buffer);
  ov.setUint32(0, h0 >>> 0, false);
  ov.setUint32(4, h1 >>> 0, false);
  ov.setUint32(8, h2 >>> 0, false);
  ov.setUint32(12, h3 >>> 0, false);
  ov.setUint32(16, h4 >>> 0, false);
  ov.setUint32(20, h5 >>> 0, false);
  ov.setUint32(24, h6 >>> 0, false);
  ov.setUint32(28, h7 >>> 0, false);
  return out;
}

function hmacSha256(key, msg) {
  const block = new Uint8Array(64);
  if (key.length > 64) block.set(sha256(key), 0);
  else block.set(key, 0);

  const inner = new Uint8Array(64 + msg.length);
  const outer = new Uint8Array(64 + 32);
  for (let i = 0; i < 64; i++) {
    inner[i] = block[i] ^ 0x36;
    outer[i] = block[i] ^ 0x5c;
  }
  inner.set(msg, 64);
  outer.set(sha256(inner), 64);
  return sha256(outer);
}

function mgf1Sha256(seed, outLen) {
  const out = new Uint8Array(outLen);
  const buf = new Uint8Array(seed.length + 4);
  buf.set(seed, 0);
  const dv = new DataView(buf.buffer);
  let pos = 0;
  for (let counter = 0; pos < outLen; counter++) {
    dv.setUint32(seed.length, counter, false);
    const block = sha256(buf);
    const take = Math.min(32, outLen - pos);
    out.set(block.subarray(0, take), pos);
    pos += take;
  }
  return out;
}

function concat(...arrays) {
  let total = 0;
  for (const a of arrays) total += a.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrays) {
    out.set(a, off);
    off += a.length;
  }
  return out;
}

function bytesEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export function bytesToHex(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, '0');
  return s;
}

export function bytesToBase64(bytes) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

export function base64ToBytes(b64) {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(b64, 'base64'));
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function keyFingerprint(publicKeyBytes) {
  return `sha256:${bytesToHex(sha256(publicKeyBytes))}`;
}

function randomBytes(len) {
  const out = new Uint8Array(len);
  globalThis.crypto.getRandomValues(out);
  return out;
}

// ============================================================================
// FIPS 205 Compressed ADRS (22 bytes) & Tweaked SHA-256 Primitives
// ============================================================================
// ADRS^c layout (22 bytes):
// [0]     layer (1B)
// [1..8]  tree address (8B big-endian BigInt)
// [9]     type (1B)
// [10..13] word 0: keyPairAddress (4B)
// [14..17] word 1: chainAddress / treeHeight (4B)
// [18..21] word 2: hashAddress / treeIndex (4B)
function makeAdrs(layer = 0, tree = 0n, type = 0) {
  const adrs = new Uint8Array(22);
  adrs[0] = layer & 0xff;
  setTreeAddress(adrs, tree);
  adrs[9] = type & 0xff;
  return adrs;
}

function cloneAdrs(src) {
  return new Uint8Array(src);
}

function setLayerAddress(adrs, layer) {
  adrs[0] = layer & 0xff;
}

function setTreeAddress(adrs, treeBigInt) {
  let t = BigInt(treeBigInt);
  for (let i = 8; i >= 1; i--) {
    adrs[i] = Number(t & 0xffn);
    t >>= 8n;
  }
}

function setTypeAndClear(adrs, type) {
  adrs[9] = type & 0xff;
  adrs.fill(0, 10, 22);
}

function setWord(adrs, wordIdx, val) {
  const off = 10 + wordIdx * 4;
  adrs[off] = (val >>> 24) & 0xff;
  adrs[off + 1] = (val >>> 16) & 0xff;
  adrs[off + 2] = (val >>> 8) & 0xff;
  adrs[off + 3] = val & 0xff;
}

function getWord(adrs, wordIdx) {
  const off = 10 + wordIdx * 4;
  return ((adrs[off] << 24) | (adrs[off + 1] << 16) | (adrs[off + 2] << 8) | adrs[off + 3]) >>> 0;
}

const setKeyPairAddress = (a, v) => setWord(a, 0, v);
const getKeyPairAddress = (a) => getWord(a, 0);
const setChainAddress = (a, v) => setWord(a, 1, v);
const setTreeHeight = (a, v) => setWord(a, 1, v);
const setHashAddress = (a, v) => setWord(a, 2, v);
const setTreeIndex = (a, v) => setWord(a, 2, v);

// Fast SHA-256 block prefix helper: SHA-256(PK.seed || 48 zero bytes || ADRS^c || data)
function sha256Tweaked(pkSeed, adrs, data) {
  const buf = new Uint8Array(64 + 22 + data.length);
  buf.set(pkSeed, 0);
  // bytes 16..63 are 0x00 (PAD48)
  buf.set(adrs, 64);
  buf.set(data, 86);
  return sha256(buf).subarray(0, N);
}

const F = (pkSeed, adrs, m1) => sha256Tweaked(pkSeed, adrs, m1);
const H_node = (pkSeed, adrs, m1, m2) => {
  const pair = new Uint8Array(N * 2);
  pair.set(m1, 0);
  pair.set(m2, N);
  return sha256Tweaked(pkSeed, adrs, pair);
};
const T_l = (pkSeed, adrs, m) => sha256Tweaked(pkSeed, adrs, m);
const PRF = (pkSeed, skSeed, adrs) => sha256Tweaked(pkSeed, adrs, skSeed);

function PRF_msg(skPrf, optRand, msgPrime) {
  return hmacSha256(skPrf, concat(optRand, msgPrime)).subarray(0, N);
}

function H_msg(R, pkSeed, pkRoot, msgPrime) {
  const inner = sha256(concat(R, pkSeed, pkRoot, msgPrime));
  return mgf1Sha256(concat(R, pkSeed, inner), M_BYTES);
}

// ============================================================================
// WOTS+ (FIPS 205 Section 5)
// ============================================================================
function base2b(bytes, b, outLen) {
  let total = 0;
  let bits = 0;
  let inIdx = 0;
  const mask = (1 << b) - 1;
  const out = new Uint32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    while (bits < b) {
      total = (total << 8) | bytes[inIdx++];
      bits += 8;
    }
    bits -= b;
    out[i] = (total >>> bits) & mask;
  }
  return out;
}

function wotsChain(X, start, steps, pkSeed, adrs) {
  let tmp = X;
  for (let j = start; j < start + steps; j++) {
    setHashAddress(adrs, j);
    tmp = F(pkSeed, adrs, tmp);
  }
  return tmp;
}

function wotsMsgToBaseW(msg) {
  const msgW = base2b(msg, LG_W, LEN1);
  let csum = 0;
  for (let i = 0; i < LEN1; i++) csum += (W - 1) - msgW[i];
  // Left-shift checksum into byte-aligned big-endian buffer (LEN2=3, LG_W=4 -> 12 bits, shift 4)
  csum <<= (8 - ((LEN2 * LG_W) % 8)) % 8;
  const csumBytes = new Uint8Array([(csum >>> 8) & 0xff, csum & 0xff]);
  const csumW = base2b(csumBytes, LG_W, LEN2);
  const full = new Uint32Array(LEN);
  full.set(msgW, 0);
  full.set(csumW, LEN1);
  return full;
}

function wotsPkGen(skSeed, pkSeed, adrs) {
  const skAdrs = cloneAdrs(adrs);
  setTypeAndClear(skAdrs, WOTS_PRF);
  setKeyPairAddress(skAdrs, getKeyPairAddress(adrs));

  const chainAdrs = cloneAdrs(adrs);
  const tmp = new Uint8Array(LEN * N);
  for (let i = 0; i < LEN; i++) {
    setChainAddress(skAdrs, i);
    const sk = PRF(pkSeed, skSeed, skAdrs);
    setChainAddress(chainAdrs, i);
    const pkPart = wotsChain(sk, 0, W - 1, pkSeed, chainAdrs);
    tmp.set(pkPart, i * N);
  }

  const pkAdrs = cloneAdrs(adrs);
  setTypeAndClear(pkAdrs, WOTS_PK);
  setKeyPairAddress(pkAdrs, getKeyPairAddress(adrs));
  return T_l(pkSeed, pkAdrs, tmp);
}

function wotsSign(msg, skSeed, pkSeed, adrs) {
  const lengths = wotsMsgToBaseW(msg);
  const skAdrs = cloneAdrs(adrs);
  setTypeAndClear(skAdrs, WOTS_PRF);
  setKeyPairAddress(skAdrs, getKeyPairAddress(adrs));

  const chainAdrs = cloneAdrs(adrs);
  const sig = new Uint8Array(LEN * N);
  for (let i = 0; i < LEN; i++) {
    setChainAddress(skAdrs, i);
    const sk = PRF(pkSeed, skSeed, skAdrs);
    setChainAddress(chainAdrs, i);
    const part = wotsChain(sk, 0, lengths[i], pkSeed, chainAdrs);
    sig.set(part, i * N);
  }
  return sig;
}

function wotsPkFromSig(sig, msg, pkSeed, adrs) {
  const lengths = wotsMsgToBaseW(msg);
  const chainAdrs = cloneAdrs(adrs);
  const tmp = new Uint8Array(LEN * N);
  for (let i = 0; i < LEN; i++) {
    setChainAddress(chainAdrs, i);
    const sigPart = sig.subarray(i * N, (i + 1) * N);
    const pkPart = wotsChain(sigPart, lengths[i], (W - 1) - lengths[i], pkSeed, chainAdrs);
    tmp.set(pkPart, i * N);
  }
  const pkAdrs = cloneAdrs(adrs);
  setTypeAndClear(pkAdrs, WOTS_PK);
  setKeyPairAddress(pkAdrs, getKeyPairAddress(adrs));
  return T_l(pkSeed, pkAdrs, tmp);
}

// ============================================================================
// XMSS Subtree (FIPS 205 Section 6)
// ============================================================================
function xmssNode(skSeed, idx, z, pkSeed, adrs) {
  if (z === 0) {
    const leafAdrs = cloneAdrs(adrs);
    setTypeAndClear(leafAdrs, WOTS_HASH);
    setKeyPairAddress(leafAdrs, idx);
    return wotsPkGen(skSeed, pkSeed, leafAdrs);
  }
  const lNode = xmssNode(skSeed, 2 * idx, z - 1, pkSeed, adrs);
  const rNode = xmssNode(skSeed, 2 * idx + 1, z - 1, pkSeed, adrs);
  const treeAdrs = cloneAdrs(adrs);
  setTypeAndClear(treeAdrs, TREE);
  setTreeHeight(treeAdrs, z);
  setTreeIndex(treeAdrs, idx);
  return H_node(pkSeed, treeAdrs, lNode, rNode);
}

function xmssSign(msg, skSeed, idx, pkSeed, adrs) {
  const sigWotsAdrs = cloneAdrs(adrs);
  setTypeAndClear(sigWotsAdrs, WOTS_HASH);
  setKeyPairAddress(sigWotsAdrs, idx);
  const sigWots = wotsSign(msg, skSeed, pkSeed, sigWotsAdrs);

  const auth = new Uint8Array(HP * N);
  for (let j = 0; j < HP; j++) {
    const siblingIdx = (idx >>> j) ^ 1;
    auth.set(xmssNode(skSeed, siblingIdx, j, pkSeed, adrs), j * N);
  }
  return concat(sigWots, auth);
}

function xmssPkFromSig(idx, sigXmss, msg, pkSeed, adrs) {
  const sigWots = sigXmss.subarray(0, LEN * N);
  const auth = sigXmss.subarray(LEN * N, (LEN + HP) * N);

  const wotsAdrs = cloneAdrs(adrs);
  setTypeAndClear(wotsAdrs, WOTS_HASH);
  setKeyPairAddress(wotsAdrs, idx);
  let node = wotsPkFromSig(sigWots, msg, pkSeed, wotsAdrs);

  const treeAdrs = cloneAdrs(adrs);
  setTypeAndClear(treeAdrs, TREE);
  let curIdx = idx;
  for (let k = 0; k < HP; k++) {
    setTreeHeight(treeAdrs, k + 1);
    const authNode = auth.subarray(k * N, (k + 1) * N);
    if ((curIdx & 1) === 0) {
      curIdx >>>= 1;
      setTreeIndex(treeAdrs, curIdx);
      node = H_node(pkSeed, treeAdrs, node, authNode);
    } else {
      curIdx = (curIdx - 1) >>> 1;
      setTreeIndex(treeAdrs, curIdx);
      node = H_node(pkSeed, treeAdrs, authNode, node);
    }
  }
  return node;
}

// ============================================================================
// Hypertree (FIPS 205 Section 7)
// ============================================================================
function htSign(msg, skSeed, pkSeed, idxTree, idxLeaf) {
  const adrs = makeAdrs(0, idxTree, 0);
  const parts = [];
  let sigTmp = xmssSign(msg, skSeed, idxLeaf, pkSeed, adrs);
  parts.push(sigTmp);
  let root = xmssPkFromSig(idxLeaf, sigTmp, msg, pkSeed, adrs);

  let curTree = idxTree;
  for (let j = 1; j < D; j++) {
    const leaf = Number(curTree & BigInt((1 << HP) - 1));
    curTree >>= BigInt(HP);
    setLayerAddress(adrs, j);
    setTreeAddress(adrs, curTree);
    sigTmp = xmssSign(root, skSeed, leaf, pkSeed, adrs);
    parts.push(sigTmp);
    if (j < D - 1) {
      root = xmssPkFromSig(leaf, sigTmp, root, pkSeed, adrs);
    }
  }
  return concat(...parts);
}

function htVerify(msg, sigHt, pkSeed, idxTree, idxLeaf, pkRoot) {
  const adrs = makeAdrs(0, idxTree, 0);
  const xmssSize = (LEN + HP) * N;
  let root = xmssPkFromSig(idxLeaf, sigHt.subarray(0, xmssSize), msg, pkSeed, adrs);

  let curTree = idxTree;
  for (let j = 1; j < D; j++) {
    const leaf = Number(curTree & BigInt((1 << HP) - 1));
    curTree >>= BigInt(HP);
    setLayerAddress(adrs, j);
    setTreeAddress(adrs, curTree);
    const sigTmp = sigHt.subarray(j * xmssSize, (j + 1) * xmssSize);
    root = xmssPkFromSig(leaf, sigTmp, root, pkSeed, adrs);
  }
  return bytesEqual(root, pkRoot);
}

// ============================================================================
// FORS Few-Time Signature (FIPS 205 Section 8)
// ============================================================================
function forsSkGen(skSeed, pkSeed, adrs, idx) {
  const skAdrs = cloneAdrs(adrs);
  setTypeAndClear(skAdrs, FORS_PRF);
  setKeyPairAddress(skAdrs, getKeyPairAddress(adrs));
  setTreeIndex(skAdrs, idx);
  return PRF(pkSeed, skSeed, skAdrs);
}

function forsNode(skSeed, idx, z, pkSeed, adrs) {
  if (z === 0) {
    const sk = forsSkGen(skSeed, pkSeed, adrs, idx);
    const leafAdrs = cloneAdrs(adrs);
    setTreeHeight(leafAdrs, 0);
    setTreeIndex(leafAdrs, idx);
    return F(pkSeed, leafAdrs, sk);
  }
  const lNode = forsNode(skSeed, 2 * idx, z - 1, pkSeed, adrs);
  const rNode = forsNode(skSeed, 2 * idx + 1, z - 1, pkSeed, adrs);
  const nodeAdrs = cloneAdrs(adrs);
  setTreeHeight(nodeAdrs, z);
  setTreeIndex(nodeAdrs, idx);
  return H_node(pkSeed, nodeAdrs, lNode, rNode);
}

function forsSign(md, skSeed, pkSeed, adrs) {
  const indices = base2b(md, A, K);
  const sig = new Uint8Array(K * (A + 1) * N);
  let off = 0;
  for (let i = 0; i < K; i++) {
    const leafGlobalIdx = (i << A) + indices[i];
    sig.set(forsSkGen(skSeed, pkSeed, adrs, leafGlobalIdx), off);
    off += N;
    for (let j = 0; j < A; j++) {
      const siblingIdx = (indices[i] >>> j) ^ 1;
      const node = forsNode(skSeed, (i << (A - j)) + siblingIdx, j, pkSeed, adrs);
      sig.set(node, off);
      off += N;
    }
  }
  return sig;
}

function forsPkFromSig(sigFors, md, pkSeed, adrs) {
  const indices = base2b(md, A, K);
  const roots = new Uint8Array(K * N);
  const treeAdrs = cloneAdrs(adrs);
  let off = 0;

  for (let i = 0; i < K; i++) {
    const sk = sigFors.subarray(off, off + N);
    off += N;
    let nodeIdx = (i << A) + indices[i];
    setTreeHeight(treeAdrs, 0);
    setTreeIndex(treeAdrs, nodeIdx);
    let node = F(pkSeed, treeAdrs, sk);

    for (let j = 0; j < A; j++) {
      const auth = sigFors.subarray(off, off + N);
      off += N;
      setTreeHeight(treeAdrs, j + 1);
      if ((nodeIdx & 1) === 0) {
        nodeIdx >>>= 1;
        setTreeIndex(treeAdrs, nodeIdx);
        node = H_node(pkSeed, treeAdrs, node, auth);
      } else {
        nodeIdx = (nodeIdx - 1) >>> 1;
        setTreeIndex(treeAdrs, nodeIdx);
        node = H_node(pkSeed, treeAdrs, auth, node);
      }
    }
    roots.set(node, i * N);
  }

  const pkAdrs = cloneAdrs(adrs);
  setTypeAndClear(pkAdrs, FORS_ROOTS);
  setKeyPairAddress(pkAdrs, getKeyPairAddress(adrs));
  return T_l(pkSeed, pkAdrs, roots);
}

// ============================================================================
// Public Pure SLH-DSA-SHA2-128f API (FIPS 205 Section 10.2)
// ============================================================================
function domainSeparate(message, context = new Uint8Array(0)) {
  if (context.length > 255) throw new Error('SLH-DSA context cannot exceed 255 bytes.');
  const prefix = new Uint8Array(2 + context.length);
  prefix[0] = 0x00;
  prefix[1] = context.length;
  prefix.set(context, 2);
  return concat(prefix, message);
}

function splitDigest(digest) {
  const mdLen = Math.ceil((K * A) / 8);         // 25 bytes
  const treeLen = Math.ceil((H - HP) / 8);      // 8 bytes (63 bits)
  const leafLen = Math.ceil(HP / 8);            // 1 byte (3 bits)

  const md = digest.subarray(0, mdLen);
  const treeBytes = digest.subarray(mdLen, mdLen + treeLen);
  const leafBytes = digest.subarray(mdLen + treeLen, mdLen + treeLen + leafLen);

  let idxTree = 0n;
  for (let i = 0; i < treeBytes.length; i++) idxTree = (idxTree << 8n) | BigInt(treeBytes[i]);
  idxTree &= (1n << BigInt(H - HP)) - 1n;

  let idxLeaf = 0;
  for (let i = 0; i < leafBytes.length; i++) idxLeaf = (idxLeaf << 8) | leafBytes[i];
  idxLeaf &= (1 << HP) - 1;

  return { md, idxTree, idxLeaf };
}

/**
 * Generates an SLH-DSA-SHA2-128f post-quantum keypair (or deterministic from 48-byte seed).
 */
export function slhDsaKeygen(seed48 = null) {
  const seed = seed48 ? new Uint8Array(seed48) : randomBytes(N * 3);
  if (seed.length !== N * 3) throw new Error(`Expected ${N * 3}-byte seed.`);
  const skSeed = seed.subarray(0, N);
  const skPrf = seed.subarray(N, N * 2);
  const pkSeed = seed.subarray(N * 2, N * 3);

  const adrs = makeAdrs(D - 1, 0n, 0);
  const pkRoot = xmssNode(skSeed, 0, HP, pkSeed, adrs);

  const publicKey = concat(pkSeed, pkRoot);
  const secretKey = concat(skSeed, skPrf, pkSeed, pkRoot);
  return {
    algorithm: SLH_DSA_ALG,
    quantumSafe: true,
    publicKey,
    secretKey,
    keyId: keyFingerprint(publicKey),
  };
}

/**
 * Signs arbitrary message bytes with SLH-DSA-SHA2-128f (FIPS 205 Pure mode).
 */
export function slhDsaSign(message, secretKey, { context = new Uint8Array(0), deterministic = false } = {}) {
  const msgBytes = message instanceof Uint8Array ? message : new Uint8Array(message);
  const sk = secretKey instanceof Uint8Array ? secretKey : new Uint8Array(secretKey);
  if (sk.length !== SK_BYTES) throw new Error(`Invalid SLH-DSA secret key length (${sk.length}, expected ${SK_BYTES}).`);

  const skSeed = sk.subarray(0, N);
  const skPrf = sk.subarray(N, N * 2);
  const pkSeed = sk.subarray(N * 2, N * 3);
  const pkRoot = sk.subarray(N * 3, N * 4);

  const msgPrime = domainSeparate(msgBytes, context);
  const optRand = deterministic ? pkSeed : randomBytes(N);
  const R = PRF_msg(skPrf, optRand, msgPrime);
  const digest = H_msg(R, pkSeed, pkRoot, msgPrime);
  const { md, idxTree, idxLeaf } = splitDigest(digest);

  const forsAdrs = makeAdrs(0, idxTree, FORS_TREE);
  setKeyPairAddress(forsAdrs, idxLeaf);
  const sigFors = forsSign(md, skSeed, pkSeed, forsAdrs);
  const pkFors = forsPkFromSig(sigFors, md, pkSeed, forsAdrs);
  const sigHt = htSign(pkFors, skSeed, pkSeed, idxTree, idxLeaf);

  return concat(R, sigFors, sigHt);
}

/**
 * Verifies an SLH-DSA-SHA2-128f signature offline (~15-25 ms in Node & Browser).
 */
export function slhDsaVerify(message, signature, publicKey, { context = new Uint8Array(0) } = {}) {
  const msgBytes = message instanceof Uint8Array ? message : new Uint8Array(message);
  const sig = signature instanceof Uint8Array ? signature : new Uint8Array(signature);
  const pk = publicKey instanceof Uint8Array ? publicKey : new Uint8Array(publicKey);

  if (pk.length !== PK_BYTES || sig.length !== SIG_BYTES) return false;

  const pkSeed = pk.subarray(0, N);
  const pkRoot = pk.subarray(N, N * 2);
  const msgPrime = domainSeparate(msgBytes, context);

  const R = sig.subarray(0, N);
  const forsSize = K * (A + 1) * N;
  const sigFors = sig.subarray(N, N + forsSize);
  const sigHt = sig.subarray(N + forsSize);

  const digest = H_msg(R, pkSeed, pkRoot, msgPrime);
  const { md, idxTree, idxLeaf } = splitDigest(digest);

  const forsAdrs = makeAdrs(0, idxTree, FORS_TREE);
  setKeyPairAddress(forsAdrs, idxLeaf);
  const pkFors = forsPkFromSig(sigFors, md, pkSeed, forsAdrs);
  return htVerify(pkFors, sigHt, pkSeed, idxTree, idxLeaf, pkRoot);
}
