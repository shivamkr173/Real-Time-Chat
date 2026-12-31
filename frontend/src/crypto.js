// Web Crypto API End-to-End Encryption (ECDH P-256 + AES-256-GCM)

function bufToB64(buf) {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function b64ToBuf(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export function isCryptoAvailable() {
  return Boolean(window.crypto && window.crypto.subtle);
}

export function keysMatch(a, b) {
  if (!a || !b) return false;
  return Boolean(a.x && a.y && b.x && b.y && a.x === b.x && a.y === b.y);
}

function readBundle(storageKey) {
  try {
    const saved = localStorage.getItem(storageKey);
    if (!saved) return null;
    const parsed = JSON.parse(saved);
    if (parsed?.publicKeyJwk && parsed?.privateKeyJwk) return parsed;
  } catch {}
  return null;
}

export function getCachedKeyPair(username) {
  if (!isCryptoAvailable() || !username) return null;
  const trimmed = String(username).trim();
  if (!trimmed) return null;
  return readBundle(`krcc_e2ee_${trimmed.toLowerCase()}`) || readBundle(`krcc_e2ee_${trimmed}`);
}

export async function ensureKeyPair(username, legacyAlias = null) {
  if (!isCryptoAvailable() || !username) return null;
  const canonicalKey = `krcc_e2ee_${username.trim().toLowerCase()}`;
  const exactKey = `krcc_e2ee_${username.trim()}`;

  // 1. Reuse existing canonical or exact-case key
  const existing = readBundle(canonicalKey) || readBundle(exactKey);
  if (existing) {
    if (!readBundle(canonicalKey)) {
      try { localStorage.setItem(canonicalKey, JSON.stringify(existing)); } catch {}
    }
    return existing;
  }

  // 2. Migrate legacy email-prefix key if user previously logged in with Gmail
  if (legacyAlias) {
    const aliasClean = String(legacyAlias).trim();
    const aliasBundle =
      readBundle(`krcc_e2ee_${aliasClean}`) ||
      readBundle(`krcc_e2ee_${aliasClean.toLowerCase()}`);
    if (aliasBundle) {
      try { localStorage.setItem(canonicalKey, JSON.stringify(aliasBundle)); } catch {}
      return aliasBundle;
    }
  }

  // 3. Otherwise generate a fresh ECDH P-256 key pair
  const keyPair = await window.crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey', 'deriveBits']
  );

  const publicKeyJwk = await window.crypto.subtle.exportKey('jwk', keyPair.publicKey);
  const privateKeyJwk = await window.crypto.subtle.exportKey('jwk', keyPair.privateKey);
  const bundle = { publicKeyJwk, privateKeyJwk };
  try { localStorage.setItem(canonicalKey, JSON.stringify(bundle)); } catch {}
  return bundle;
}

// Collect all locally saved E2EE private keys so older messages encrypted
// before the email-prefix key bug can still be decrypted on the same browser.
export function getLocalPrivateKeys(primaryPrivateJwk = null) {
  const seen = new Set();
  const list = [];
  const push = (jwk) => {
    if (!jwk || !jwk.d || seen.has(jwk.d)) return;
    seen.add(jwk.d);
    list.push(jwk);
  };
  push(primaryPrivateJwk);
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('krcc_e2ee_')) {
        const b = readBundle(k);
        if (b?.privateKeyJwk) push(b.privateKeyJwk);
      }
    }
  } catch {}
  return list;
}

export function getAllLocalKeyBundles() {
  const seen = new Set();
  const list = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('krcc_e2ee_')) {
        const b = readBundle(k);
        const x = b?.publicKeyJwk?.x;
        if (x && b?.privateKeyJwk?.d && !seen.has(x)) {
          seen.add(x);
          list.push(b);
        }
      }
    }
  } catch {}
  return list;
}

export function saveSyncedKeyVault(username, primaryBundle, historyBundles = []) {
  if (!username) return;
  const canonicalKey = `krcc_e2ee_${String(username).trim().toLowerCase()}`;
  if (primaryBundle?.publicKeyJwk?.x && primaryBundle?.privateKeyJwk?.d) {
    try {
      localStorage.setItem(canonicalKey, JSON.stringify(primaryBundle));
    } catch {}
  }
  if (Array.isArray(historyBundles)) {
    for (const b of historyBundles) {
      const x = b?.publicKeyJwk?.x;
      if (x && b?.privateKeyJwk?.d) {
        try {
          localStorage.setItem(`krcc_e2ee_hist_${x.slice(0, 20)}`, JSON.stringify(b));
        } catch {}
      }
    }
  }
}

export async function deriveSharedKey(myPrivateKeyJwk, peerPublicKeyJwk) {
  if (!isCryptoAvailable() || !myPrivateKeyJwk || !peerPublicKeyJwk) return null;
  const priv = await window.crypto.subtle.importKey(
    'jwk',
    myPrivateKeyJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveKey']
  );
  const pub = await window.crypto.subtle.importKey(
    'jwk',
    peerPublicKeyJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
  return window.crypto.subtle.deriveKey(
    { name: 'ECDH', public: pub },
    priv,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function deriveRoomKey(passphrase, roomName) {
  if (!isCryptoAvailable() || !passphrase) return null;
  const enc = new TextEncoder();
  const baseKey = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: enc.encode(`krcc-private-room-${roomName}`),
      iterations: 100000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptText(aesKey, plaintext) {
  if (!aesKey || !plaintext) return null;
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuf = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    encoded
  );
  return {
    ciphertext: bufToB64(cipherBuf),
    iv: bufToB64(iv.buffer),
  };
}

export async function decryptText(aesKey, ciphertextB64, ivB64) {
  if (!aesKey || !ciphertextB64 || !ivB64) return null;
  try {
    const plainBuf = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(b64ToBuf(ivB64)) },
      aesKey,
      b64ToBuf(ciphertextB64)
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    return null;
  }
}
