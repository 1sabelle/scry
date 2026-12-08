import { useEffect, useState } from 'react';
import { SignedOutError } from './sync/api.js';
import { WrongPassphraseError } from './sync/crypto.js';
import { describeFailure } from './useSync.js';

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
        <h3>Sync</h3>
        <p className="hint">Sync works on scry.belle.fyi. In development, set VITE_SYNC_URL to try it.</p>
      </div>
    );
  }
  if (sync.status.state === 'loading') return null;

  return (
    <div className="sync">
      <h3>Sync</h3>
      {sync.isOn ? (
        <SyncOn sync={sync} now={now} />
      ) : (
        <>
          {step === null && (
            <>
              <p className="hint">
                See the same data on your phone and laptop. Everything is encrypted on this device with a passphrase
                only you know, before it leaves.
              </p>
              <button onClick={begin}>Sync between devices</button>
            </>
          )}
          {step === 'checking' && <p className="hint">Checking…</p>}
          {step === 'sign-in' && (
            <>
              <p className="hint">First, sign in with your email. You will get a code, then come straight back here.</p>
              <div className="sync-actions">
                <button onClick={() => sync.signIn({ continueSetup: true })}>Sign in</button>
                <button className="quiet" onClick={() => setStep(null)}>Cancel</button>
              </div>
            </>
          )}
          {step === 'choose' && (
            <PassphraseForm
              isNew
              intro="Choose a sync passphrase. You will enter it once on each device you sync."
              submitLabel="Turn on sync"
              onSubmit={finishSetup}
              onCancel={() => setStep(null)}
            />
          )}
          {step === 'enter' && (
            <PassphraseForm
              intro="Sync is already set up on another device. Enter the sync passphrase you chose there. Your data on this device is combined with it, nothing is lost."
              submitLabel="Turn on sync"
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
    if (!confirm('Turn off sync on this device? Your data stays here, and other devices keep syncing.')) return;
    await sync.turnOff();
  }

  return (
    <>
      <p className={`sync-status ${['synced', 'syncing'].includes(state) ? '' : 'is-problem'}`}>{describeStatus(state, syncedAt, now, message)}</p>
      {state === 'signed-out' && (
        <div className="sync-actions">
          <button onClick={() => sync.signIn()}>Sign in again</button>
        </div>
      )}
      {state === 'wrong-passphrase' && !isStartingOver && (
        <>
          <PassphraseForm
            intro="The passphrase may have been changed on another device. Enter the current one."
            submitLabel="Continue syncing"
            onSubmit={(passphrase) => sync.enterPassphraseAgain(passphrase)}
          />
          <button className="link" onClick={() => setIsStartingOver(true)}>
            Forgot the passphrase?
          </button>
        </>
      )}
      {state === 'wrong-passphrase' && isStartingOver && (
        <PassphraseForm
          isNew
          intro="Start over: the server's copy is replaced with the data on this device, under a new passphrase. Anything only on your other devices is not included, and they will ask for the new passphrase."
          submitLabel="Replace and start over"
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
            Sync now
          </button>
        )}
        <button className="quiet" onClick={turnOff}>
          Turn off sync on this device
        </button>
      </div>
    </>
  );
}

function PassphraseForm({ isNew = false, intro, submitLabel, onSubmit, onCancel }) {
  const [passphrase, setPassphrase] = useState('');
  const [repeated, setRepeated] = useState('');
  const [understood, setUnderstood] = useState(false);
  const [problem, setProblem] = useState(null);
  const [isWorking, setIsWorking] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (isNew && passphrase.length < MIN_PASSPHRASE_LENGTH) return setProblem(`Use at least ${MIN_PASSPHRASE_LENGTH} characters.`);
    if (isNew && passphrase !== repeated) return setProblem('The two passphrases are not the same.');
    if (isNew && !understood) return setProblem('Tick the box to confirm you have read the warning.');
    setProblem(null);
    setIsWorking(true);
    try {
      await onSubmit(passphrase);
    } catch (error) {
      setProblem(error instanceof WrongPassphraseError ? 'That passphrase is not right. Try again.' : describeProblem(error));
      setIsWorking(false);
    }
  }

  return (
    <form className="passphrase-form" onSubmit={submit}>
      <p className="hint">{intro}</p>
      <label>
        Passphrase
        <input type="password" autoComplete={isNew ? 'new-password' : 'current-password'} value={passphrase} onChange={(e) => setPassphrase(e.target.value)} autoFocus />
      </label>
      {isNew && (
        <>
          <label>
            Same again
            <input type="password" autoComplete="new-password" value={repeated} onChange={(e) => setRepeated(e.target.value)} />
          </label>
          <p className="warning">
            There is no way to recover a forgotten passphrase. Nobody can reset it, not even the server: without it, the
            synced copy and encrypted exports cannot be read. Keep it in your password manager.
          </p>
          <label className="checkbox">
            <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
            I understand a forgotten passphrase cannot be recovered
          </label>
        </>
      )}
      <div className="sync-actions">
        <button type="submit" disabled={isWorking}>
          {isWorking ? 'Working…' : submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="quiet" onClick={onCancel} disabled={isWorking}>
            Cancel
          </button>
        )}
      </div>
      {problem && <p className="warning">{problem}</p>}
    </form>
  );
}

function describeStatus(state, syncedAt, now, message) {
  const last = syncedAt ? ` Last synced ${formatAgo(syncedAt, now)}.` : '';
  switch (state) {
    case 'syncing':
      return 'Syncing…';
    case 'synced':
      return `Synced ${formatAgo(syncedAt, now)}.`;
    case 'offline':
      return `Not synced: the sync server cannot be reached. Your changes are saved here and sync when it is back.${last}`;
    case 'signed-out':
      return `Not synced: signed out. Your changes are saved here and sync once you sign in again.${last}`;
    case 'wrong-passphrase':
      return 'Not synced: wrong passphrase on this device.';
    default:
      return `Not synced: ${message ?? 'something went wrong'}.${last}`;
  }
}

export function formatAgo(time, now) {
  const minutes = Math.floor((now - time) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  return `on ${new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
}

function describeProblem(error) {
  const status = describeFailure(error, null);
  if (status.state === 'offline') return 'The sync server cannot be reached right now. Try again later.';
  if (status.state === 'signed-out') return 'You are signed out. Try again to sign in.';
  return status.message ?? 'Something went wrong.';
}

function useNow(intervalMs) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
