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

export async function ensureKeyPair(username) {
  if (!isCryptoAvailable()) return null;
  const storageKey = `krcc_e2ee_${username}`;
  const saved = localStorage.getItem(storageKey);
  if (saved) {
    try {
      const parsed = JSON.parse(saved);
      if (parsed.publicKeyJwk && parsed.privateKeyJwk) {
        return parsed;
      }
    } catch {}
  }

  const keyPair = await window.crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey', 'deriveBits']
  );

  const publicKeyJwk = await window.crypto.subtle.exportKey('jwk', keyPair.publicKey);
  const privateKeyJwk = await window.crypto.subtle.exportKey('jwk', keyPair.privateKey);
  const bundle = { publicKeyJwk, privateKeyJwk };
  localStorage.setItem(storageKey, JSON.stringify(bundle));
  return bundle;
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
