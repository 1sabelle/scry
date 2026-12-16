import { useEffect, useState } from 'react';
import { SignedOutError } from './sync/api.js';
import { WrongPassphraseError } from './sync/crypto.js';
import { describeFailure } from './useSync.js';
import { locale, t } from './language.js';

const MIN_PASSPHRASE_LENGTH = 8;

// The Sync block in "Settings and data". sync comes from useSync. startSetup is true right after coming back
// from signing in, so setup carries on where it stopped.
export default function SyncSettings({ sync, startSetup }) {
  const [step, setStep] = useState(null); // null, checking, sign-in, choose, enter
  const [remote, setRemote] = useState(null);
  const [problem, setProblem] = useState(null);
  const now = useNow(30_000);

  useEffect(() => {
    if (startSetup) begin();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startSetup]);

  async function begin() {
    setProblem(null);
    setStep('checking');
    try {
      const document = await sync.api.get();
      setRemote(document);
      setStep(document ? 'enter' : 'choose');
    } catch (error) {
      if (error instanceof SignedOutError) return setStep('sign-in');
      setStep(null);
      setProblem(describeProblem(error));
    }
  }

  async function finishSetup(passphrase) {
    await sync.turnOn(passphrase, remote);
    setStep(null);
  }

  if (sync.status.state === 'unavailable') {
    return (
      <div className="sync">
        <h3>{t('sync.title')}</h3>
        <p className="hint">{t('sync.unavailable')}</p>
      </div>
    );
  }
  if (sync.status.state === 'loading') return null;

  return (
    <div className="sync">
      <h3>{t('sync.title')}</h3>
      {sync.isOn ? (
        <SyncOn sync={sync} now={now} />
      ) : (
        <>
          {step === null && (
            <>
              <p className="hint">{t('sync.intro')}</p>
              <button onClick={begin}>{t('sync.start')}</button>
            </>
          )}
          {step === 'checking' && <p className="hint">{t('sync.checking')}</p>}
          {step === 'sign-in' && (
            <>
              <p className="hint">{t('sync.signInFirst')}</p>
              <div className="sync-actions">
                <button onClick={() => sync.signIn({ continueSetup: true })}>{t('sync.signIn')}</button>
                <button className="quiet" onClick={() => setStep(null)}>{t('cancel')}</button>
              </div>
            </>
          )}
          {step === 'choose' && (
            <PassphraseForm
              isNew
              intro={t('sync.choosePassphrase')}
              submitLabel={t('sync.turnOn')}
              onSubmit={finishSetup}
              onCancel={() => setStep(null)}
            />
          )}
          {step === 'enter' && (
            <PassphraseForm
              intro={t('sync.enterPassphrase')}
              submitLabel={t('sync.turnOn')}
              onSubmit={finishSetup}
              onCancel={() => setStep(null)}
            />
          )}
          {problem && <p className="warning">{problem}</p>}
        </>
      )}
    </div>
  );
}

function SyncOn({ sync, now }) {
  const { state, syncedAt, message } = sync.status;
  const [isStartingOver, setIsStartingOver] = useState(false);

  async function turnOff() {
    if (!confirm(t('sync.turnOffConfirm'))) return;
    await sync.turnOff();
  }

  return (
    <>
      <p className={`sync-status ${['synced', 'syncing'].includes(state) ? '' : 'is-problem'}`}>{describeStatus(state, syncedAt, now, message)}</p>
      {state === 'signed-out' && (
        <div className="sync-actions">
          <button onClick={() => sync.signIn()}>{t('sync.signInAgain')}</button>
        </div>
      )}
      {state === 'wrong-passphrase' && !isStartingOver && (
        <>
          <PassphraseForm
            intro={t('sync.passphraseChanged')}
            submitLabel={t('sync.continue')}
            onSubmit={(passphrase) => sync.enterPassphraseAgain(passphrase)}
          />
          <button className="link" onClick={() => setIsStartingOver(true)}>
            {t('sync.forgotPassphrase')}
          </button>
        </>
      )}
      {state === 'wrong-passphrase' && isStartingOver && (
        <PassphraseForm
          isNew
          intro={t('sync.startOverIntro')}
          submitLabel={t('sync.startOver')}
          onSubmit={async (passphrase) => {
            await sync.startOver(passphrase);
            setIsStartingOver(false);
          }}
          onCancel={() => setIsStartingOver(false)}
        />
      )}
      <div className="sync-actions">
        {state !== 'wrong-passphrase' && (
          <button onClick={() => sync.syncNow()} disabled={state === 'syncing'}>
            {t('sync.now')}
          </button>
        )}
        <button className="quiet" onClick={turnOff}>
          {t('sync.turnOff')}
        </button>
      </div>
    </>
  );
}

export function PassphraseForm({ isNew = false, intro, submitLabel, onSubmit, onCancel }) {
  const [passphrase, setPassphrase] = useState('');
  const [repeated, setRepeated] = useState('');
  const [understood, setUnderstood] = useState(false);
  const [problem, setProblem] = useState(null);
  const [isWorking, setIsWorking] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (isNew && passphrase.length < MIN_PASSPHRASE_LENGTH) return setProblem(t('sync.passphraseTooShort', MIN_PASSPHRASE_LENGTH));
    if (isNew && passphrase !== repeated) return setProblem(t('sync.passphrasesDiffer'));
    if (isNew && !understood) return setProblem(t('sync.confirmWarning'));
    setProblem(null);
    setIsWorking(true);
    try {
      await onSubmit(passphrase);
    } catch (error) {
      setProblem(error instanceof WrongPassphraseError ? t('sync.wrongPassphrase') : describeProblem(error));
      setIsWorking(false);
    }
  }

  return (
    <form className="passphrase-form" onSubmit={submit}>
      <p className="hint">{intro}</p>
      <label>
        {t('passphrase')}
        <input type="password" autoComplete={isNew ? 'new-password' : 'current-password'} value={passphrase} onChange={(e) => setPassphrase(e.target.value)} autoFocus />
      </label>
      {isNew && (
        <>
          <label>
            {t('sync.sameAgain')}
            <input type="password" autoComplete="new-password" value={repeated} onChange={(e) => setRepeated(e.target.value)} />
          </label>
          <p className="warning">{t('sync.noRecovery')}</p>
          <label className="checkbox">
            <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
            {t('sync.understood')}
          </label>
        </>
      )}
      <div className="sync-actions">
        <button type="submit" disabled={isWorking}>
          {isWorking ? t('sync.working') : submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="quiet" onClick={onCancel} disabled={isWorking}>
            {t('cancel')}
          </button>
        )}
      </div>
      {problem && <p className="warning">{problem}</p>}
    </form>
  );
}

function describeStatus(state, syncedAt, now, message) {
  const last = syncedAt ? t('sync.lastSynced', formatAgo(syncedAt, now)) : '';
  switch (state) {
    case 'syncing':
      return t('sync.syncing');
    case 'synced':
      return t('sync.synced', formatAgo(syncedAt, now));
    case 'offline':
      return t('sync.offline') + last;
    case 'signed-out':
      return t('sync.signedOut') + last;
    case 'wrong-passphrase':
      return t('sync.wrongPassphraseHere');
    default:
      return t('sync.failed', message ?? t('sync.somethingWrong')) + last;
  }
}

export function formatAgo(time, now) {
  const minutes = Math.floor((now - time) / 60_000);
  if (minutes < 1) return t('sync.justNow');
  if (minutes < 60) return t('sync.minutesAgo', minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('sync.hoursAgo', hours);
  return t('sync.onDate', new Date(time).toLocaleDateString(locale(), { day: 'numeric', month: 'short' }));
}

export function describeProblem(error) {
  const status = describeFailure(error, null);
  if (status.state === 'offline') return t('sync.serverUnreachable');
  if (status.state === 'signed-out') return t('sync.signedOutTryAgain');
  return status.message ?? t('sync.somethingWentWrong');
}

export function useNow(intervalMs) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
