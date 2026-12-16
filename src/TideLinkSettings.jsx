import { useState } from 'react';
import { t } from './language.js';
import { PassphraseForm, formatAgo, useNow } from './SyncSettings.jsx';
import { NothingInTideError } from './tideLink.js';

// The "Show Tide in Scry" block in "Settings and data". tideLink comes from useTideLink, sync from useSync (for
// signing in, which both share).
export default function TideLinkSettings({ tideLink, sync }) {
  const [isAsking, setIsAsking] = useState(false);
  const now = useNow(30_000);
  const { state, syncedAt, message } = tideLink.status;
  if (state === 'unavailable' || state === 'loading') return null;

  async function turnOn(passphrase) {
    try {
      await tideLink.turnOn(passphrase);
    } catch (error) {
      if (error instanceof NothingInTideError) throw new Error(t('tide.nothingSynced'));
      throw error;
    }
    setIsAsking(false);
  }

  async function turnOff() {
    if (!confirm(t('tide.turnOffConfirm'))) return;
    await tideLink.turnOff();
  }

  const form = (intro) => (
    <PassphraseForm intro={intro} submitLabel={t('tide.link')} onSubmit={turnOn} onCancel={state === 'off' ? () => setIsAsking(false) : undefined} />
  );

  return (
    <div className="sync tide-link">
      <h3>{t('tide.title')}</h3>
      {state === 'off' ? (
        isAsking ? form(t('tide.enterPassphrase')) : (
          <>
            <p className="hint">{t('tide.intro')}</p>
            <button onClick={() => setIsAsking(true)}>{t('tide.start')}</button>
          </>
        )
      ) : (
        <>
          <p className={`sync-status ${['linked', 'refreshing'].includes(state) ? '' : 'is-problem'}`}>{describeLinkStatus(state, syncedAt, now, message)}</p>
          {state === 'signed-out' && (
            <div className="sync-actions">
              <button onClick={() => sync.signIn()}>{t('sync.signInAgain')}</button>
            </div>
          )}
          {state === 'wrong-passphrase' && form(t('tide.passphraseChanged'))}
          <div className="sync-actions">
            {state !== 'wrong-passphrase' && (
              <button onClick={() => tideLink.refresh()} disabled={state === 'refreshing'}>{t('tide.refresh')}</button>
            )}
            <button className="quiet" onClick={turnOff}>{t('tide.turnOff')}</button>
          </div>
        </>
      )}
    </div>
  );
}

function describeLinkStatus(state, syncedAt, now, message) {
  const last = syncedAt ? t('tide.lastRead', formatAgo(syncedAt, now)) : '';
  switch (state) {
    case 'refreshing':
      return t('tide.refreshing');
    case 'linked':
      return syncedAt ? t('tide.linked', formatAgo(syncedAt, now)) : t('tide.refreshing');
    case 'offline':
      return t('sync.serverUnreachable') + last;
    case 'signed-out':
      return t('tide.signedOut') + last;
    case 'wrong-passphrase':
      return t('tide.wrongPassphrase');
    default:
      return t('sync.failed', message ?? t('sync.somethingWrong')) + last;
  }
}
