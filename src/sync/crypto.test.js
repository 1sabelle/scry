import { describe, expect, it } from 'vitest';
import { ITERATIONS, WrongPassphraseError, decryptDocument, deriveKey, encryptDocument, fromBase64, isEnvelope, newSalt, toBase64 } from './crypto.js';

const document = { logs: { '2026-11-01': { flow: 'light', notes: 'Åre ☕' } } };

describe('encryption', () => {
  it('uses 600,000 PBKDF2 iterations', () => {
    expect(ITERATIONS).toBe(600_000);
  });

  it('decrypts what it encrypted', async () => {
    const salt = newSalt();
    const key = await deriveKey('correct horse battery staple', salt);
    const envelope = await encryptDocument(key, salt, document, 'tide');
    expect(isEnvelope(envelope)).toBe(true);
    expect(envelope.salt).toBe(toBase64(salt));
    expect(JSON.stringify(envelope)).not.toContain('Åre');
    expect(await decryptDocument(key, envelope, 'tide')).toEqual(document);
  });

  it('derives the same key from the same passphrase and salt', async () => {
    const salt = newSalt();
    const envelope = await encryptDocument(await deriveKey('passphrase one', salt), salt, document, 'tide');
    expect(await decryptDocument(await deriveKey('passphrase one', fromBase64(envelope.salt)), envelope, 'tide')).toEqual(document);
  });

  it('reports a wrong passphrase', async () => {
    const salt = newSalt();
    const envelope = await encryptDocument(await deriveKey('right', salt), salt, document, 'tide');
    await expect(decryptDocument(await deriveKey('wrong', salt), envelope, 'tide')).rejects.toThrow(WrongPassphraseError);
  });

  it('will not open another app’s document', async () => {
    const salt = newSalt();
    const key = await deriveKey('same passphrase', salt);
    const scry = await encryptDocument(key, salt, document, 'scry');
    await expect(decryptDocument(key, scry, 'tide')).rejects.toThrow(WrongPassphraseError);
  });

  it('uses a fresh IV every time', async () => {
    const salt = newSalt();
    const key = await deriveKey('passphrase', salt);
    const first = await encryptDocument(key, salt, document, 'tide');
    const second = await encryptDocument(key, salt, document, 'tide');
    expect(first.iv).not.toBe(second.iv);
    expect(first.ciphertext).not.toBe(second.ciphertext);
  });

  it('keeps the key from being read out', async () => {
    const key = await deriveKey('passphrase', newSalt());
    expect(key.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow();
  });

  it('round-trips base64 for large data', () => {
    const bytes = crypto.getRandomValues(new Uint8Array(200_000).subarray(0, 65_536));
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
  });
});
