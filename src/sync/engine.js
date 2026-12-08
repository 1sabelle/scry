import { parseData } from '../storage.js';
import { stampEverything } from './changes.js';
import { decryptDocument, deriveKey, encryptDocument, fromBase64, newSalt } from './crypto.js';
import { mergeData, sameData } from './merge.js';

export const APP = 'scry';
const ATTEMPTS = 3;

// Brings this device and the server to the same data: reads the server's copy, merges, and saves the result
// if the server's copy was missing something. A save refused because another device saved first (409) is
// merged with that newer copy and tried again.
//
// Returns { data }: the merged data, to show on this device.
export async function synchronize({ local, api, key, salt }) {
  let remote = await api.get();
  let data = local;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const remoteData = remote ? await readDocument(key, remote.envelope) : null;
    data = remoteData ? mergeData(data, remoteData) : data;
    if (remoteData && sameData(data, remoteData)) return { data };
    const result = await api.put(remote?.version ?? null, await encryptDocument(key, salt, data, APP));
    if (result.saved) return { data };
    remote = result.current;
  }
  throw new Error('Another device kept saving at the same moment. Sync will try again.');
}

// Turns sync on with a passphrase. remote is the server's document, or null if there is none yet.
// With a document, the passphrase must be the one chosen on the first device (otherwise WrongPassphraseError),
// and this device's data is merged into it. Without one, this device's data is stamped so it wins, and uploaded.
export async function enableSync({ passphrase, remote, local, api, now }) {
  const salt = remote ? fromBase64(remote.envelope.salt) : newSalt();
  const key = await deriveKey(passphrase, salt);
  if (remote) await readDocument(key, remote.envelope);
  const start = remote ? local : stampEverything(local, now);
  const { data } = await synchronize({ local: start, api, key, salt });
  return { key, salt, data };
}

// For a forgotten passphrase: replaces the server's copy with this device's data under a new passphrase.
// Other devices then ask for the new passphrase.
export async function resetSync({ passphrase, local, api, now }) {
  const salt = newSalt();
  const key = await deriveKey(passphrase, salt);
  const data = stampEverything(local, now);
  let remote = await api.get();
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const result = await api.put(remote?.version ?? null, await encryptDocument(key, salt, data, APP));
    if (result.saved) return { key, salt, data };
    remote = result.current;
  }
  throw new Error('Another device kept saving at the same moment. Try again.');
}

async function readDocument(key, envelope) {
  return parseData(await decryptDocument(key, envelope, APP)).data;
}
