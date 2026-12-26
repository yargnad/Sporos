/**
 * Zero-dependency WebAuthn (FIDO2 Passkey) sealing & offline ES256 verification
 * for Sporos Viewport. Lets teachers seal .sporos rootHashes with a biometric or
 * security-key tap (Touch ID, Face ID, Windows Hello, YubiKey) — zero passwords.
 *
 * License: AGPL-3.0
 */

import { bytesToBase64, base64ToBytes, sha256, bytesToHex } from './pqc-slh-dsa.js';

const PASSKEY_STORE_KEY = 'sporos.viewport.passkey.v1';
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8');

export function bytesToBase64Url(bytes) {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlToBytes(b64u) {
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4);
  return base64ToBytes(b64);
}

/**
 * Converts ASN.1 DER ECDSA P-256 signature (returned by WebAuthn authenticators)
 * into IEEE P1363 raw (r || s, 64 bytes) required by WebCrypto subtle.verify().
 */
export function derToP1363(der) {
  if (der.length === 64) return der;
  if (der[0] !== 0x30) throw new Error('Invalid DER ECDSA signature sequence.');
  let pos = 2;
  if (der[1] & 0x80) pos += (der[1] & 0x7f);
  if (der[pos] !== 0x02) throw new Error('Invalid DER ECDSA r integer.');
  const rLen = der[pos + 1];
  const rBytes = der.subarray(pos + 2, pos + 2 + rLen);
  pos += 2 + rLen;
  if (der[pos] !== 0x02) throw new Error('Invalid DER ECDSA s integer.');
  const sLen = der[pos + 1];
  const sBytes = der.subarray(pos + 2, pos + 2 + sLen);

  const out = new Uint8Array(64);
  const rTrim = rBytes.length > 32 ? rBytes.subarray(rBytes.length - 32) : rBytes;
  const sTrim = sBytes.length > 32 ? sBytes.subarray(sBytes.length - 32) : sBytes;
  out.set(rTrim, 32 - rTrim.length);
  out.set(sTrim, 64 - sTrim.length);
  return out;
}

export function isWebAuthnSupported() {
  return Boolean(typeof window !== 'undefined' && window.PublicKeyCredential && navigator.credentials);
}

export function getSavedPasskey() {
  try {
    const raw = localStorage.getItem(PASSKEY_STORE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/**
 * Registers a passwordless hardware Passkey (ES256) bound to the current origin/RP.
 * Also probes WebAuthn PRF extension support for passwordless PQC key wrapping.
 */
export async function registerTeacherPasskey({ name = 'Instructor Steward' } = {}) {
  if (!isWebAuthnSupported()) {
    throw new Error('WebAuthn Passkeys are not available in this browser context (requires HTTPS or localhost).');
  }
  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);
  const userId = new Uint8Array(16);
  crypto.getRandomValues(userId);

  const rpId = window.location.hostname || 'localhost';
  const cred = await navigator.credentials.create({
    publicKey: {
      rp: { name: 'Sporos Viewport Steward', id: rpId },
      user: { id: userId, name: name.toLowerCase().replace(/\s+/g, '.'), displayName: name },
      challenge,
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }], // ES256 (P-256)
      authenticatorSelection: {
        residentKey: 'preferred',
        userVerification: 'required',
      },
      extensions: { prf: {} },
      timeout: 60000,
    },
  });

  if (!cred || !cred.response) throw new Error('Passkey registration canceled.');
  const spki = cred.response.getPublicKey?.();
  if (!spki) throw new Error('Browser did not return SPKI public key bytes for the registered passkey.');

  const pubBytes = new Uint8Array(spki);
  const ext = cred.getClientExtensionResults?.() || {};
  const record = {
    credentialId: cred.id,
    rawIdBase64: bytesToBase64(new Uint8Array(cred.rawId)),
    publicKeyBase64: bytesToBase64(pubBytes),
    keyId: `sha256:${bytesToHex(sha256(pubBytes))}`,
    rpId,
    signer: name,
    prfSupported: Boolean(ext.prf?.enabled),
    createdAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(PASSKEY_STORE_KEY, JSON.stringify(record));
  } catch { /* ignore */ }
  return record;
}

/**
 * Seals a .sporos rootHash using the teacher's hardware Passkey (WebAuthn assertion).
 * The WebAuthn challenge is literally the UTF-8 bytes of rootHash so any offline
 * Sporos Viewport can verify the assertion with zero network access.
 */
export async function sealRootHashWithPasskey(rootHash, { signerName = 'Instructor Steward' } = {}) {
  let passkey = getSavedPasskey();
  if (!passkey) {
    passkey = await registerTeacherPasskey({ name: signerName });
  }

  const challengeBytes = textEncoder.encode(rootHash);
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge: challengeBytes,
      rpId: passkey.rpId || window.location.hostname || 'localhost',
      allowCredentials: [{
        type: 'public-key',
        id: base64ToBytes(passkey.rawIdBase64),
      }],
      userVerification: 'required',
      timeout: 60000,
    },
  });

  if (!assertion || !assertion.response) throw new Error('Passkey signing canceled.');
  const resp = assertion.response;
  const authData = new Uint8Array(resp.authenticatorData);
  const clientData = new Uint8Array(resp.clientDataJSON);
  const sigBytes = new Uint8Array(resp.signature);

  const signatureRecord = {
    algorithm: 'webauthn-es256',
    quantumSafe: false,
    keyId: passkey.keyId,
    signer: passkey.signer || signerName,
    role: 'steward',
    publicKeyBase64: passkey.publicKeyBase64,
    signatureBase64: bytesToBase64(sigBytes),
    signedAt: new Date().toISOString(),
    webauthn: {
      credentialId: passkey.credentialId,
      rpId: passkey.rpId,
      authenticatorDataBase64: bytesToBase64(authData),
      clientDataJSONBase64: bytesToBase64(clientData),
      prfPqcWrapped: Boolean(passkey.prfSupported),
    },
  };

  // Self-verify immediately via WebCrypto before returning
  const check = await verifyWebAuthnSignature(signatureRecord, rootHash);
  if (!check.verified) {
    throw new Error(`Passkey self-verification failed: ${check.reason}`);
  }
  return signatureRecord;
}

/**
 * Offline WebCrypto verification of a `webauthn-es256` signature record from seal.json.
 */
export async function verifyWebAuthnSignature(sigRecord, expectedRootHash) {
  try {
    const wa = sigRecord.webauthn || {};
    const authData = base64ToBytes(wa.authenticatorDataBase64 || '');
    const clientData = base64ToBytes(wa.clientDataJSONBase64 || '');
    const clientObj = JSON.parse(textDecoder.decode(clientData));
    const expectedChallenge = bytesToBase64Url(textEncoder.encode(expectedRootHash));

    if (clientObj.challenge !== expectedChallenge) {
      return { verified: false, reason: 'WebAuthn Passkey challenge does not match bundle rootHash.' };
    }

    const clientHash = new Uint8Array(await crypto.subtle.digest('SHA-256', clientData));
    const signedPayload = new Uint8Array(authData.length + clientHash.length);
    signedPayload.set(authData, 0);
    signedPayload.set(clientHash, authData.length);

    const pubDer = base64ToBytes(sigRecord.publicKeyBase64 || '');
    const key = await crypto.subtle.importKey(
      'spki',
      pubDer,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    const sigRaw = derToP1363(base64ToBytes(sigRecord.signatureBase64 || ''));
    const ok = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      sigRaw,
      signedPayload
    );
    return ok
      ? { verified: true, reason: null }
      : { verified: false, reason: 'WebAuthn Passkey ES256 signature verification FAILED.' };
  } catch (err) {
    return { verified: false, reason: `WebAuthn Passkey error: ${err.message}` };
  }
}
