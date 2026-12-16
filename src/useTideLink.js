import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SYNC_URL, createSyncApi } from './sync/api.js';
import { predictCycles } from './tide/cycle.js';
import { forgetTideLink, linkTide, loadTideLink, refreshTide, saveTideCopy, saveTideLink, TIDE_APP } from './tideLink.js';
import { describeFailure } from './useSync.js';

// Keeps this device's copy of Tide's cycle data fresh: on open, when the tab is shown again and when the
// connection comes back. A failed refresh keeps the last copy and only changes the status.
//
// status.state: unavailable (no sync server, e.g. in development), loading, off, refreshing, linked, offline,
// signed-out, wrong-passphrase, error. prediction is Tide's cycle prediction, or null.
export function useTideLink(today) {
  const api = useMemo(() => (SYNC_URL ? createSyncApi({ app: TIDE_APP }) : null), []);
  const [status, setStatus] = useState(api ? { state: 'loading' } : { state: 'unavailable' });
  const [copy, setCopy] = useState(null);
  const link = useRef(null);

  const refresh = useCallback(async () => {
    const current = link.current;
    if (!current) return;
    setStatus((previous) => ({ state: 'refreshing', syncedAt: previous.syncedAt }));
    try {
      const fresh = await refreshTide(current, await api.get());
      if (link.current !== current) return;
      setCopy(fresh);
      setStatus({ state: 'linked', syncedAt: fresh.fetchedAt });
      await saveTideCopy(fresh);
    } catch (error) {
      if (link.current === current) setStatus((previous) => describeFailure(error, previous.syncedAt));
    }
  }, [api]);

  useEffect(() => {
    if (!api) return;
    let cancelled = false;
    loadTideLink()
      .then((stored) => {
        if (cancelled) return;
        if (!stored) return setStatus({ state: 'off' });
        link.current = stored.link;
        setCopy(stored.copy);
        setStatus({ state: 'linked', syncedAt: stored.copy?.fetchedAt });
        refresh();
      })
      .catch(() => !cancelled && setStatus({ state: 'off' }));
    const onVisibility = () => document.visibilityState === 'visible' && refresh();
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [api, refresh]);

  // Throws WrongPassphraseError, NothingInTideError, SignedOutError or OfflineError for the form to show.
  async function turnOn(passphrase) {
    const result = await linkTide(passphrase, await api.get());
    await saveTideLink(result.link, result.copy);
    link.current = result.link;
    setCopy(result.copy);
    setStatus({ state: 'linked', syncedAt: result.copy.fetchedAt });
  }

  async function turnOff() {
    link.current = null;
    setCopy(null);
    setStatus({ state: 'off' });
    await forgetTideLink();
  }

  const prediction = useMemo(() => (copy ? predictCycles(copy.logs, copy.settings, today) : null), [copy, today]);

  return { status, isOn: status.state !== 'off' && status.state !== 'loading' && status.state !== 'unavailable', prediction, refresh, turnOn, turnOff };
}
