import { describe, expect, it } from 'vitest';
import { OfflineError, ServerError, SignedOutError, createSyncApi } from './api.js';

// A fetch that answers data requests and the /health check separately, like the real server behind Access.
function fakeFetch({ cors, probe }) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push(init);
    const answer = url.endsWith('/health') ? probe : cors;
    if (answer === 'network-error') throw new TypeError('Failed to fetch');
    return answer;
  };
  return { fetch, calls };
}

const json = (status, body) => ({ type: 'cors', status, ok: status >= 200 && status < 300, json: async () => body });
const envelope = { format: 1, salt: 'cw==', iv: 'aQ==', ciphertext: 'Yw==' };

describe('createSyncApi', () => {
  it('reads the stored document, sending the login cookie', async () => {
    const { fetch, calls } = fakeFetch({ cors: json(200, { version: 3, envelope }) });
    const api = createSyncApi({ baseUrl: 'https://sync.example', app: 'tide', fetch });
    expect(await api.get()).toEqual({ version: 3, envelope });
    expect(calls[0]).toMatchObject({ credentials: 'include', redirect: 'manual', cache: 'no-store' });
  });

  it('reads nothing stored yet as null', async () => {
    const api = createSyncApi({ baseUrl: 'https://sync.example', app: 'tide', fetch: fakeFetch({ cors: json(404, {}) }).fetch });
    expect(await api.get()).toBeNull();
  });

  it('reports saved and conflicting saves', async () => {
    const saved = createSyncApi({ baseUrl: 'https://sync.example', app: 'tide', fetch: fakeFetch({ cors: json(200, { version: 4 }) }).fetch });
    expect(await saved.put(3, envelope)).toEqual({ saved: true, version: 4 });
    const conflict = createSyncApi({ baseUrl: 'https://sync.example', app: 'tide', fetch: fakeFetch({ cors: json(409, { version: 5, envelope }) }).fetch });
    expect(await conflict.put(3, envelope)).toEqual({ saved: false, current: { version: 5, envelope } });
    const gone = createSyncApi({ baseUrl: 'https://sync.example', app: 'tide', fetch: fakeFetch({ cors: json(409, { version: null, envelope: null }) }).fetch });
    expect(await gone.put(3, envelope)).toEqual({ saved: false, current: null });
  });

  it('reads an expired login as signed out, though the browser reports a failed request', async () => {
    const { fetch } = fakeFetch({ cors: 'network-error', probe: json(200, { ok: true }) });
    await expect(createSyncApi({ baseUrl: 'https://sync.example', app: 'tide', fetch }).get()).rejects.toThrow(SignedOutError);
  });

  it('reads no answer at all as offline', async () => {
    const { fetch } = fakeFetch({ cors: 'network-error', probe: 'network-error' });
    await expect(createSyncApi({ baseUrl: 'https://sync.example', app: 'tide', fetch }).get()).rejects.toThrow(OfflineError);
  });

  it('reads a server that is down behind Cloudflare as offline', async () => {
    const { fetch } = fakeFetch({ cors: 'network-error', probe: 'network-error' });
    await expect(createSyncApi({ baseUrl: 'https://sync.example', app: 'tide', fetch }).get()).rejects.toThrow(OfflineError);
  });

  it('reads a health check that answers with an error as offline', async () => {
    const { fetch } = fakeFetch({ cors: 'network-error', probe: json(500, {}) });
    await expect(createSyncApi({ baseUrl: 'https://sync.example', app: 'tide', fetch }).get()).rejects.toThrow(OfflineError);
  });

  it('reads a readable 401 or redirect as signed out', async () => {
    for (const response of [json(401, {}), { type: 'opaqueredirect', status: 0 }]) {
      const api = createSyncApi({ baseUrl: 'https://sync.example', app: 'tide', fetch: fakeFetch({ cors: response }).fetch });
      await expect(api.get()).rejects.toThrow(SignedOutError);
    }
  });

  it('passes on server errors with their message', async () => {
    const api = createSyncApi({ baseUrl: 'https://sync.example', app: 'tide', fetch: fakeFetch({ cors: json(500, { error: 'Something went wrong on the server.' }) }).fetch });
    await expect(api.get()).rejects.toThrow(new ServerError(500, 'Something went wrong on the server.'));
  });

  it('builds the sign-in address with the way back', () => {
    const api = createSyncApi({ baseUrl: 'https://sync.example', app: 'tide', fetch: async () => {} });
    expect(api.signInUrl('https://tide.belle.fyi/?x=1')).toBe('https://sync.example/signin?return=https%3A%2F%2Ftide.belle.fyi%2F%3Fx%3D1');
  });
});
