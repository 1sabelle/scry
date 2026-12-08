import { describe, expect, it } from 'vitest';
import { EMPTY_DATA } from '../storage.js';
import { EMPTY_DAY } from '../days.js';
import { recordChanges } from './changes.js';
import { WrongPassphraseError, decryptDocument, deriveKey, fromBase64 } from './crypto.js';
import { APP, enableSync, resetSync, synchronize } from './engine.js';

// Behaves like the sync server: one document, saved only against the version it was read at.
function fakeServer() {
  let stored = null;
  const server = {
    puts: 0,
    get: async () => (stored ? structuredClone(stored) : null),
    put: async (baseVersion, envelope) => {
      server.puts++;
      const current = stored?.version ?? null;
      if (baseVersion !== current) return { saved: false, current: stored ? structuredClone(stored) : null };
      stored = { version: (current ?? 0) + 1, envelope };
      return { saved: true, version: stored.version };
    },
    // Another device saves in between this device's read and save.
    interfereOnce(edit) {
      const realPut = server.put;
      server.put = async (...args) => {
        server.put = realPut;
        await edit();
        return realPut(...args);
      };
    },
    read: async (key) => decryptDocument(key, stored.envelope, APP),
  };
  return server;
}

const day = (gratitude) => ({ ...EMPTY_DAY, gratitude });
const edit = (data, date, gratitude, now) => recordChanges(data, { ...data, days: { ...data.days, [date]: day(gratitude) } }, now);

describe('sync between two devices', () => {
  it('uploads the first device’s data, stamped so it wins', async () => {
    const server = fakeServer();
    const phone = { ...EMPTY_DATA, days: { '2026-11-01': { ...day('heavy') } } };
    const { key, data } = await enableSync({ passphrase: 'correct horse', remote: null, local: phone, api: server, now: 1000 });
    expect(data.days['2026-11-01']).toMatchObject({ gratitude: 'heavy', gratitudeUpdatedAt: 1000 });
    expect((await server.read(key)).days['2026-11-01'].gratitude).toBe('heavy');
  });

  it('merges a second device into the server’s copy without losing either', async () => {
    const server = fakeServer();
    const phone = edit(EMPTY_DATA, '2026-11-01', 'heavy', 1000);
    await enableSync({ passphrase: 'correct horse', remote: null, local: phone, api: server, now: 1000 });

    const laptop = { ...EMPTY_DATA, days: { '2026-11-05': { ...day('light') } } };
    const { data } = await enableSync({ passphrase: 'correct horse', remote: await server.get(), local: laptop, api: server, now: 2000 });
    expect(Object.keys(data.days)).toEqual(['2026-11-01', '2026-11-05']);
  });

  it('refuses a wrong passphrase on the second device and leaves the server alone', async () => {
    const server = fakeServer();
    await enableSync({ passphrase: 'right one', remote: null, local: edit(EMPTY_DATA, '2026-11-01', 'heavy', 1000), api: server, now: 1000 });
    const puts = server.puts;
    await expect(enableSync({ passphrase: 'wrong one', remote: await server.get(), local: EMPTY_DATA, api: server, now: 2000 })).rejects.toThrow(WrongPassphraseError);
    expect(server.puts).toBe(puts);
  });

  it('brings edits made offline on both devices together', async () => {
    const server = fakeServer();
    const first = await enableSync({ passphrase: 'pass', remote: null, local: EMPTY_DATA, api: server, now: 1000 });
    const second = await enableSync({ passphrase: 'pass', remote: await server.get(), local: EMPTY_DATA, api: server, now: 1000 });

    const phone = edit(first.data, '2026-11-01', 'medium', 2000);
    const laptop = edit(second.data, '2026-11-02', 'light', 2100);
    const afterPhone = await synchronize({ local: phone, api: server, key: first.key, salt: first.salt });
    const afterLaptop = await synchronize({ local: laptop, api: server, key: second.key, salt: second.salt });
    const phoneAgain = await synchronize({ local: afterPhone.data, api: server, key: first.key, salt: first.salt });

    expect(Object.keys(afterLaptop.data.days)).toEqual(['2026-11-01', '2026-11-02']);
    expect(phoneAgain.data).toEqual(afterLaptop.data);
  });

  it('does not save when the server already has everything', async () => {
    const server = fakeServer();
    const { key, salt, data } = await enableSync({ passphrase: 'pass', remote: null, local: EMPTY_DATA, api: server, now: 1000 });
    const puts = server.puts;
    await synchronize({ local: data, api: server, key, salt });
    expect(server.puts).toBe(puts);
  });

  it('merges and retries when another device saves at the same moment', async () => {
    const server = fakeServer();
    const phone = await enableSync({ passphrase: 'pass', remote: null, local: EMPTY_DATA, api: server, now: 1000 });
    const laptop = await enableSync({ passphrase: 'pass', remote: await server.get(), local: EMPTY_DATA, api: server, now: 1000 });

    server.interfereOnce(() => synchronize({ local: edit(laptop.data, '2026-11-02', 'light', 2000), api: server, key: laptop.key, salt: laptop.salt }));
    const { data } = await synchronize({ local: edit(phone.data, '2026-11-01', 'heavy', 2000), api: server, key: phone.key, salt: phone.salt });

    expect(Object.keys(data.days)).toEqual(['2026-11-01', '2026-11-02']);
    expect(Object.keys((await server.read(phone.key)).days)).toEqual(['2026-11-01', '2026-11-02']);
  });

  it('carries a cleared day to the other device', async () => {
    const server = fakeServer();
    const phone = await enableSync({ passphrase: 'pass', remote: null, local: edit(EMPTY_DATA, '2026-11-01', 'heavy', 1000), api: server, now: 1000 });
    const laptop = await enableSync({ passphrase: 'pass', remote: await server.get(), local: EMPTY_DATA, api: server, now: 1100 });
    expect(Object.keys(laptop.data.days)).toEqual(['2026-11-01']);

    const cleared = recordChanges(phone.data, { ...phone.data, days: {} }, 2000);
    await synchronize({ local: cleared, api: server, key: phone.key, salt: phone.salt });
    const { data } = await synchronize({ local: laptop.data, api: server, key: laptop.key, salt: laptop.salt });
    expect(data.days).toEqual({});
  });

  it('resets to a new passphrase, after which the old one no longer works', async () => {
    const server = fakeServer();
    await enableSync({ passphrase: 'forgotten', remote: null, local: edit(EMPTY_DATA, '2026-11-01', 'heavy', 1000), api: server, now: 1000 });
    const reset = await resetSync({ passphrase: 'brand new', local: edit(EMPTY_DATA, '2026-11-09', 'light', 3000), api: server, now: 3000 });
    expect(Object.keys((await server.read(reset.key)).days)).toEqual(['2026-11-09']);

    const remote = await server.get();
    const oldKey = await deriveKey('forgotten', fromBase64(remote.envelope.salt));
    await expect(decryptDocument(oldKey, remote.envelope, APP)).rejects.toThrow(WrongPassphraseError);
  });
});
