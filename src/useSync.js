import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { forgetSyncKey, loadSyncKey, saveSyncKey } from './storage.js';
import { OfflineError, SYNC_URL, ServerError, SignedOutError, createSyncApi } from './sync/api.js';
import { WrongPassphraseError } from './sync/crypto.js';
import { APP, enableSync, resetSync, synchronize } from './sync/engine.js';
import { mergeData } from './sync/merge.js';
import { t } from './language.js';

const EDIT_DELAY_MS = 2000;
const SETUP_FLAG = 'scry.syncSetup';

// Keeps this device's data in step with the sync server: on open, about 2 seconds after an edit, when the
// connection comes back, and when the tab is shown or hidden. Nothing here blocks the app: data is saved
// locally first, and a failed sync only changes the status.
//
// status.state: unavailable (no server, e.g. in development), loading, off, syncing, synced, offline,
// signed-out, wrong-passphrase, error.
export function useSync(data, setData) {
  const api = useMemo(() => (SYNC_URL ? createSyncApi({ app: APP }) : null), []);
  const [status, setStatus] = useState(api ? { state: 'loading' } : { state: 'unavailable' });
  const [isOn, setIsOn] = useState(false);
  const credentials = useRef(null);
  const dataRef = useRef(data);
  const settled = useRef(null);
  const queue = useRef(Promise.resolve());
  const timer = useRef(null);
  const lastSyncedAt = useRef(null);
  const stateRef = useRef(status.state);
  stateRef.current = status.state;

  // Applies data that came from sync, keeping any edit made while the request was under way.
  const applyFromSync = useCallback(
    (sent, received) => {
      settled.current = received;
      setData((current) => (current === sent ? received : mergeData(current, received)));
    },
    [setData],
  );

  const fail = useCallback((error) => {
    setStatus(describeFailure(error, lastSyncedAt.current));
  }, []);

  const run = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = null;
    queue.current = queue.current.then(async () => {
      const current = credentials.current;
      if (!current) return;
      const local = dataRef.current;
      setStatus({ state: 'syncing', syncedAt: lastSyncedAt.current });
      try {
        const { data: merged } = await synchronize({ local, api, key: current.key, salt: current.salt });
        if (credentials.current !== current) return;
        applyFromSync(local, merged);
        lastSyncedAt.current = Date.now();
        setStatus({ state: 'synced', syncedAt: lastSyncedAt.current });
      } catch (error) {
        if (credentials.current === current) fail(error);
      }
    });
    return queue.current;
  }, [api, applyFromSync, fail]);

  // Start: load this device's key, if sync is on here.
  useEffect(() => {
    if (!api) return;
    let cancelled = false;
    loadSyncKey()
      .then((stored) => {
        if (cancelled) return;
        if (!stored) return setStatus({ state: 'off' });
        credentials.current = stored;
        setIsOn(true);
        run();
      })
      .catch(() => !cancelled && setStatus({ state: 'off' }));
    return () => {
      cancelled = true;
    };
  }, [api, run]);

  // After an edit: wait for a pause, then sync.
  useEffect(() => {
    dataRef.current = data;
    if (!credentials.current || data === settled.current || stateRef.current === 'wrong-passphrase') return;
    clearTimeout(timer.current);
    timer.current = setTimeout(run, EDIT_DELAY_MS);
  }, [data, run]);

  // Retry when the connection returns; sync when the tab is shown, and before it is put away.
  useEffect(() => {
    if (!api) return;
    const retry = () => {
      if (credentials.current && stateRef.current !== 'wrong-passphrase') run();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') retry();
      else if (timer.current) retry();
    };
    window.addEventListener('online', retry);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('online', retry);
      document.removeEventListener('visibilitychange', onVisibility);
      clearTimeout(timer.current);
    };
  }, [api, run]);

  // remote: the server's document (null if none yet), as fetched just before asking for the passphrase.
  async function turnOn(passphrase, remote) {
    const local = dataRef.current;
    const result = await enableSync({ passphrase, remote, local, api, now: Date.now() });
    await saveSyncKey({ key: result.key, salt: result.salt });
    credentials.current = { key: result.key, salt: result.salt };
    setIsOn(true);
    applyFromSync(local, result.data);
    lastSyncedAt.current = Date.now();
    setStatus({ state: 'synced', syncedAt: lastSyncedAt.current });
  }

  // After "wrong passphrase on this device": the passphrase was probably changed on another device.
  async function enterPassphraseAgain(passphrase) {
    await turnOn(passphrase, await api.get());
  }

  // Forgotten passphrase: this device's data replaces the server's copy, under a new passphrase.
  async function startOver(passphrase) {
    const local = dataRef.current;
    const result = await resetSync({ passphrase, local, api, now: Date.now() });
    await saveSyncKey({ key: result.key, salt: result.salt });
    credentials.current = { key: result.key, salt: result.salt };
    setIsOn(true);
    applyFromSync(local, result.data);
    lastSyncedAt.current = Date.now();
    setStatus({ state: 'synced', syncedAt: lastSyncedAt.current });
  }

  async function turnOff() {
    clearTimeout(timer.current);
    credentials.current = null;
    settled.current = null;
    lastSyncedAt.current = null;
    setIsOn(false);
    setStatus({ state: 'off' });
    await forgetSyncKey();
  }

  // Goes to the Access login page; it sends the browser back here, where setup carries on.
  function signIn({ continueSetup = false } = {}) {
    if (continueSetup) sessionStorage.setItem(SETUP_FLAG, '1');
    window.location.assign(api.signInUrl(window.location.href));
  }

  return {
    status,
    isOn,
    api,
    credentials: () => credentials.current,
    syncNow: run,
    turnOn,
    enterPassphraseAgain,
    startOver,
    turnOff,
    signIn,
  };
}

// True once, after coming back from signing in during setup.
export function takeSetupFlag() {
  try {
    const flagged = sessionStorage.getItem(SETUP_FLAG) === '1';
    sessionStorage.removeItem(SETUP_FLAG);
    return flagged;
  } catch {
    return false;
  }
}

export function describeFailure(error, syncedAt) {
  if (error instanceof SignedOutError) return { state: 'signed-out', syncedAt };
  if (error instanceof OfflineError) return { state: 'offline', syncedAt };
  if (error instanceof WrongPassphraseError) return { state: 'wrong-passphrase', syncedAt };
  if (error instanceof ServerError) return { state: 'error', syncedAt, message: error.message };
  return { state: 'error', syncedAt, message: error?.message ?? t('sync.somethingWentWrong') };
}
