// Talks to the sync server at sync.belle.fyi (the sync repo). Cloudflare Access signs the user in; the browser
// sends its Access cookie with every request (credentials: 'include').
//
// In development there is no server unless VITE_SYNC_URL is set: the Access cookie belongs to belle.fyi and
// would not be sent from localhost.
export const SYNC_URL = import.meta.env.VITE_SYNC_URL ?? (import.meta.env.DEV ? null : 'https://sync.belle.fyi');

export class SignedOutError extends Error {
  constructor() {
    super('Signed out of sync.');
    this.name = 'SignedOutError';
  }
}

export class OfflineError extends Error {
  constructor() {
    super('Could not reach the sync server.');
    this.name = 'OfflineError';
  }
}

export class ServerError extends Error {
  constructor(status, message) {
    super(message ?? `The sync server answered ${status}.`);
    this.name = 'ServerError';
    this.status = status;
  }
}

export function createSyncApi({ baseUrl = SYNC_URL, app, fetch = globalThis.fetch.bind(globalThis) }) {
  const dataUrl = `${baseUrl}/api/data/${app}`;

  async function call(init = {}) {
    let response;
    try {
      response = await fetch(dataUrl, { credentials: 'include', redirect: 'manual', cache: 'no-store', ...init });
    } catch {
      throw await explainFailedRequest();
    }
    if (response.type === 'opaqueredirect' || response.status === 401 || (response.status >= 300 && response.status < 400)) {
      throw new SignedOutError();
    }
    return response;
  }

  // When the Access session has expired, Access answers with a redirect to its login page. That answer has no
  // CORS headers, so the browser reports it as a failed request, exactly like being offline or the server being
  // down. /health is let through without signing in: if it answers, the server is up and the failure was the
  // login.
  async function explainFailedRequest() {
    try {
      const health = await fetch(`${baseUrl}/health`, { cache: 'no-store' });
      if (health.ok) return new SignedOutError();
    } catch {
      /* the server cannot be reached either */
    }
    return new OfflineError();
  }

  // The stored document, { version, envelope }, or null when nothing is stored yet.
  async function get() {
    const response = await call();
    if (response.status === 404) return null;
    if (!response.ok) throw new ServerError(response.status, await errorText(response));
    return response.json();
  }

  // baseVersion is the version the envelope was merged with, or null for the first upload.
  // Returns { saved: true, version } or { saved: false, current }, current being the newer stored document or null.
  async function put(baseVersion, envelope) {
    const response = await call({
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseVersion, envelope }),
    });
    if (response.ok) return { saved: true, version: (await response.json()).version };
    if (response.status === 409) {
      const current = await response.json();
      return { saved: false, current: current.version === null ? null : current };
    }
    throw new ServerError(response.status, await errorText(response));
  }

  // Access asks for the email PIN on this page, then the server sends the browser back to returnTo.
  function signInUrl(returnTo) {
    return `${baseUrl}/signin?return=${encodeURIComponent(returnTo)}`;
  }

  return { get, put, signInUrl };
}

async function errorText(response) {
  try {
    return (await response.json()).error;
  } catch {
    return undefined;
  }
}
