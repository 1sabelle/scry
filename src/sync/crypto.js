// Encryption for sync and exports. Everything happens in the browser; the passphrase and key never leave it.
//
// Key: PBKDF2-SHA-256 over the passphrase, 600,000 iterations, a random 16-byte salt -> AES-GCM 256.
// Each encryption uses a fresh 12-byte IV. The app's name is bound in as additional data, so a Scry
// document can never be decrypted as Tide's or the other way round.

export const ITERATIONS = 600_000;
const encoder = new TextEncoder();

export class WrongPassphraseError extends Error {
  constructor() {
    super('Wrong passphrase.');
    this.name = 'WrongPassphraseError';
  }
}

export function newSalt() {
  return crypto.getRandomValues(new Uint8Array(16));
}

// The key cannot be read back out (extractable: false), only used, even by this app.
export async function deriveKey(passphrase, salt, iterations = ITERATIONS) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptDocument(key, salt, document, app) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(app) },
    key,
    encoder.encode(JSON.stringify(document)),
  );
  return { format: 1, salt: toBase64(salt), iv: toBase64(iv), ciphertext: toBase64(new Uint8Array(ciphertext)) };
}

// A wrong key (wrong passphrase, or a passphrase changed on another device) fails AES-GCM's check.
export async function decryptDocument(key, envelope, app) {
  let plaintext;
  try {
    plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(envelope.iv), additionalData: encoder.encode(app) },
      key,
      fromBase64(envelope.ciphertext),
    );
  } catch (error) {
    if (error?.name === 'OperationError') throw new WrongPassphraseError();
    throw error;
  }
  return JSON.parse(new TextDecoder().decode(plaintext));
}

export function isEnvelope(value) {
  return (
    typeof value === 'object' &&
    value !== null &&
    value.format === 1 &&
    typeof value.salt === 'string' &&
    typeof value.iv === 'string' &&
    typeof value.ciphertext === 'string'
  );
}

export function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function fromBase64(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
