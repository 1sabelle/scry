import { useState } from 'react';
import { EVERY_WEEKDAY, countActivitiesDone, countPicks, findOptionByName, isHabitDone, newId, normaliseOptionName } from './days.js';
import { todayIso } from './dates.js';
import { parseData } from './storage.js';
import { WrongPassphraseError, decryptDocument, deriveKey, encryptDocument, fromBase64, isEnvelope, toBase64 } from './sync/crypto.js';
import { APP } from './sync/engine.js';
import SyncSettings from './SyncSettings.jsx';

// A habit's name may be cleared while typing; one left empty gets this name so it stays valid.
// Emotions, tags and activities get "unnamed emotion", "unnamed tag" and "unnamed activity" the same way.
const UNNAMED_HABIT = 'Unnamed habit';
// By weekday, 0 for Monday: what a habit's weekdays show as, and their names for screen readers.
const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// sync comes from useSync. startSyncSetup is true right after signing in during sync setup, so the section opens.
export default function Settings({ data, onReplace, sync, startSyncSetup }) {
  return (
    <details className="settings" open={startSyncSetup || undefined}>
      <summary>Settings and data</summary>
      <div className="settings-group">
        <SyncSettings sync={sync} startSetup={startSyncSetup} />
      </div>
      <DayStartSettings data={data} onReplace={onReplace} />
      <HabitSettings data={data} onReplace={onReplace} />
      <OptionSettings data={data} onReplace={onReplace} title="Activities" optionsField="activities" singular="activity" usage={ACTIVITIES_DONE} />
      <OptionSettings data={data} onReplace={onReplace} title="Emotions" optionsField="emotions" singular="emotion" usage={pickedInCheckIns('emotions')} />
      <OptionSettings data={data} onReplace={onReplace} title="Tags" optionsField="tags" singular="tag" usage={pickedInCheckIns('tags')} />
      <DataSettings data={data} onReplace={onReplace} sync={sync} />
    </details>
  );
}

function HabitSettings({ data, onReplace }) {
  const [newName, setNewName] = useState('');
  const updateHabit = (id, change) =>
    onReplace({ ...data, habits: data.habits.map((habit) => (habit.id === id ? { ...habit, ...change } : habit)) });

  function addHabit() {
    const name = newName.trim();
    if (!name) return;
    onReplace({ ...data, habits: [...data.habits, { id: newId(), name, archived: false, weekdays: EVERY_WEEKDAY }] });
    setNewName('');
  }

  // Deleting a habit also removes it from every day it was ticked off. Archiving keeps that history.
  function deleteHabit(habit) {
    const doneDayCount = Object.values(data.days).filter((day) => isHabitDone(day, habit.id)).length;
    if (!confirm(`Delete "${habit.name}" and its ${doneDayCount} logged days? Archive it instead to keep the history.`)) return;
    const days = {};
    for (const [date, day] of Object.entries(data.days)) days[date] = { ...day, habitsDone: day.habitsDone.filter((done) => done.habitId !== habit.id) };
    onReplace({ ...data, habits: data.habits.filter((h) => h.id !== habit.id), days });
  }

  return (
    <details className="settings-group" open>
      <summary>Habits</summary>
      {data.habits.map((habit) => (
        <div key={habit.id} className={`habit-setting ${habit.archived ? 'is-archived' : ''}`}>
          <input
            value={habit.name}
            onChange={(e) => updateHabit(habit.id, { name: e.target.value })}
            onBlur={() => !habit.name.trim() && updateHabit(habit.id, { name: UNNAMED_HABIT })}
            aria-label="Habit name"
          />
          <button onClick={() => updateHabit(habit.id, { archived: !habit.archived })}>{habit.archived ? 'Restore' : 'Archive'}</button>
          <button onClick={() => deleteHabit(habit)}>Delete</button>
          <HabitWeekdays weekdays={habit.weekdays} onChange={(weekdays) => updateHabit(habit.id, { weekdays })} />
        </div>
      ))}
      <form className="add-row" onSubmit={(e) => { e.preventDefault(); addHabit(); }}>
        <input placeholder="New habit" value={newName} onChange={(e) => setNewName(e.target.value)} />
        <button type="submit" disabled={!newName.trim()}>Add habit</button>
      </form>
    </details>
  );
}

// The weekdays a habit is due, each toggled on or off. The last one left cannot be turned off.
function HabitWeekdays({ weekdays, onChange }) {
  function toggle(weekday) {
    const isDue = weekdays.includes(weekday);
    onChange(isDue ? weekdays.filter((due) => due !== weekday) : [...weekdays, weekday].sort((a, b) => a - b));
  }

  return (
    <div className="habit-weekdays" role="group" aria-label="Days due">
      {EVERY_WEEKDAY.map((weekday) => {
        const isDue = weekdays.includes(weekday);
        const isOnlyDay = isDue && weekdays.length === 1;
        return (
          <button
            key={weekday}
            className={`chip small ${isDue ? 'on' : ''}`}
            aria-pressed={isDue}
            aria-label={WEEKDAY_NAMES[weekday]}
            title={WEEKDAY_NAMES[weekday]}
            disabled={isOnlyDay}
            onClick={() => toggle(weekday)}
          >
            {WEEKDAY_NAMES[weekday][0]}
          </button>
        );
      })}
    </div>
  );
}

// Where an option is used: the emotions and tags each check-in picked, or the activities done each day.
// `replaceUses(days, replaceIds)` passes every use's ids through `replaceIds`; an id it leaves out is no longer used there.
function pickedInCheckIns(optionsField) {
  return {
    howAdded: 'typing them in a check-in',
    uses: 'check-ins',
    countUses: (days) => countPicks(days, optionsField),
    replaceUses: (days, replaceIds) => replacePicks(days, optionsField, replaceIds),
    describeDeletion: (count) => `remove it from ${count} check-ins`,
    describeCount: (count) => (count === 1 ? 'Picked in 1 check-in' : `Picked in ${count} check-ins`),
  };
}

const ACTIVITIES_DONE = {
  howAdded: 'logging them in the daily log',
  uses: 'logged activities',
  countUses: countActivitiesDone,
  replaceUses: replaceActivitiesDone,
  describeDeletion: (count) => `its ${count} logged activities`,
  describeCount: (count) => (count === 1 ? 'Logged once' : `Logged ${count} times`),
};

// The emotions, tags or activities kept in `data[optionsField]`, used as `usage` describes.
function OptionSettings({ data, onReplace, title, optionsField, singular, usage }) {
  const options = data[optionsField];
  const useCounts = usage.countUses(data.days);
  const updateOption = (id, change) =>
    onReplace({ ...data, [optionsField]: options.map((option) => (option.id === id ? { ...option, ...change } : option)) });

  // A name left empty becomes "unnamed emotion". A name another emotion already has offers to merge the two.
  function finishRenaming(option) {
    const name = normaliseOptionName(option.name);
    if (!name) return updateOption(option.id, { name: `unnamed ${singular}` });
    const namesake = findOptionByName(options.filter((other) => other.id !== option.id), name);
    const useCount = useCounts.get(option.id) ?? 0;
    if (namesake && confirm(`Merge into the existing "${namesake.name}"? Its ${useCount} ${usage.uses} will use "${namesake.name}" instead.`))
      return mergeOption(option, namesake);
    updateOption(option.id, { name });
  }

  function mergeOption(option, namesake) {
    const days = usage.replaceUses(data.days, (ids) => [...new Set(ids.map((id) => (id === option.id ? namesake.id : id)))]);
    onReplace({ ...data, [optionsField]: options.filter((o) => o.id !== option.id), days });
  }

  // Clears out every option nothing uses, such as default emotions never picked. Used ones are left alone.
  const unused = options.filter((option) => !useCounts.has(option.id));
  function deleteUnused() {
    const names = unused.map((option) => `"${option.name}"`).join(', ');
    if (!confirm(`Delete ${unused.length} unused ${title.toLowerCase()}? ${names}`)) return;
    const unusedIds = new Set(unused.map((option) => option.id));
    onReplace({ ...data, [optionsField]: options.filter((option) => !unusedIds.has(option.id)) });
  }

  // Deleting an option also removes it from everywhere it was used. Archiving keeps that history.
  function deleteOption(option) {
    const useCount = useCounts.get(option.id) ?? 0;
    if (!confirm(`Delete "${option.name}" and ${usage.describeDeletion(useCount)}? Archive it instead to keep the history.`)) return;
    const days = usage.replaceUses(data.days, (ids) => ids.filter((id) => id !== option.id));
    onReplace({ ...data, [optionsField]: options.filter((o) => o.id !== option.id), days });
  }

  return (
    <details className="settings-group" open>
      <summary>{title}</summary>
      <p className="hint">
        New {title.toLowerCase()} are added by {usage.howAdded}. Renaming {article(singular)} {singular} renames it in past {usage.uses} too, and
        giving it the name of another merges the two.
      </p>
      {options.map((option) => (
        <div key={option.id} className={`option-setting ${option.archived ? 'is-archived' : ''}`}>
          <input
            value={option.name}
            onChange={(e) => updateOption(option.id, { name: e.target.value.toLowerCase() })}
            onBlur={() => finishRenaming(option)}
            aria-label={`Name of the ${singular}`}
          />
          <button onClick={() => updateOption(option.id, { archived: !option.archived })}>{option.archived ? 'Restore' : 'Archive'}</button>
          <button onClick={() => deleteOption(option)}>Delete</button>
          <UseCount description={usage.describeCount(useCounts.get(option.id) ?? 0)} count={useCounts.get(option.id) ?? 0} />
        </div>
      ))}
      <div className="add-row">
        <button
          onClick={deleteUnused}
          disabled={unused.length === 0}
          title={unused.length === 0 ? `Every ${singular} is in use` : `Delete the ${title.toLowerCase()} nothing uses`}
        >
          {unused.length === 0 ? 'Delete all unused' : `Delete all unused (${unused.length})`}
        </button>
      </div>
    </details>
  );
}

// Every check-in's picks in `optionsField`, passed through `replace`.
function replacePicks(days, optionsField, replace) {
  const replaced = {};
  for (const [date, day] of Object.entries(days))
    replaced[date] = { ...day, checkIns: day.checkIns.map((checkIn) => ({ ...checkIn, [optionsField]: replace(checkIn[optionsField]) })) };
  return replaced;
}

// Every activity done, its activity id passed through `replaceIds`; one whose id is left out is removed.
function replaceActivitiesDone(days, replaceIds) {
  const replaced = {};
  for (const [date, day] of Object.entries(days))
    replaced[date] = { ...day, activitiesDone: day.activitiesDone.flatMap((done) => replaceIds([done.activityId]).map((activityId) => ({ ...done, activityId }))) };
  return replaced;
}

function UseCount({ count, description }) {
  return <span className="picked-count" title={description} aria-label={description}>{count}</span>;
}

function article(word) {
  return /^[aeiou]/.test(word) ? 'an' : 'a';
}

function DayStartSettings({ data, onReplace }) {
  return (
    <div className="settings-group">
      <h3>Start of day</h3>
      <p className="hint">Check-ins before this time count towards the day before, so a late night stays part of the evening it belongs to.</p>
      <input
        type="time"
        value={data.dayStartTime}
        onChange={(e) => e.target.value && onReplace({ ...data, dayStartTime: e.target.value })}
        aria-label="Start of day"
      />
    </div>
  );
}

function DataSettings({ data, onReplace, sync }) {
  const [importMessages, setImportMessages] = useState([]);
  const [lockedImport, setLockedImport] = useState(null); // an encrypted file waiting for its passphrase

  // Exports are encrypted with the sync passphrase, so a backup file left lying around is as unreadable as the
  // server's copy.
  async function exportData() {
    const { key, salt } = sync.credentials();
    const envelope = await encryptDocument(key, salt, data, APP);
    const blob = new Blob([JSON.stringify({ app: APP, ...envelope }, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `scry-backup-${todayIso()}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  // Takes plain exports made before sync, and encrypted ones: with this device's key when it made them, otherwise
  // after asking for the passphrase they were made with.
  async function importData(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    setLockedImport(null);
    try {
      const json = JSON.parse(await file.text());
      if (!isEnvelope(json)) return replaceWith(json, file.name);
      if (json.app !== undefined && json.app !== APP) throw new Error(`this is a backup from ${json.app}, not Scry.`);
      const own = sync.credentials();
      if (own && toBase64(own.salt) === json.salt) return replaceWith(await decryptDocument(own.key, json, APP), file.name);
      setImportMessages([]);
      setLockedImport({ envelope: json, name: file.name });
    } catch (error) {
      setImportMessages([`Could not read "${file.name}": ${error.message}`]);
    }
  }

  async function unlockImport(passphrase) {
    const key = await deriveKey(passphrase, fromBase64(lockedImport.envelope.salt));
    const document = await decryptDocument(key, lockedImport.envelope, APP);
    const { name } = lockedImport;
    setLockedImport(null);
    replaceWith(document, name);
  }

  function replaceWith(json, fileName) {
    try {
      const { data: imported, errors } = parseData(json);
      const dayCount = Object.keys(imported.days).length;
      if (!confirm(`Replace your current data with ${dayCount} logged days from "${fileName}"?`)) return;
      onReplace(imported);
      setImportMessages([`Imported ${dayCount} days.`, ...errors.map((error) => `Skipped ${error}`)]);
    } catch (error) {
      setImportMessages([`Could not read "${fileName}": ${error.message}`]);
    }
  }

  return (
    <div className="settings-group">
      <h3>Backups</h3>
      <p className="hint">
        {sync.isOn
          ? 'Your data is stored in this browser and synced, encrypted, to your other devices. Exports are encrypted with your sync passphrase: keep it, or they cannot be opened.'
          : 'Your data is stored only in this browser. Exports are encrypted with your sync passphrase, so turn on sync to export.'}
      </p>
      <div className="data-actions">
        <button onClick={exportData} disabled={!sync.isOn}>Export</button>
        <label className="button">
          Import
          <input type="file" accept="application/json,.json" onChange={importData} hidden />
        </label>
      </div>
      {lockedImport && <UnlockForm name={lockedImport.name} onUnlock={unlockImport} onCancel={() => setLockedImport(null)} />}
      {importMessages.length > 0 && (
        <ul className="import-messages">
          {importMessages.map((message, i) => (
            <li key={i}>{message}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Asks for the passphrase an encrypted backup was made with, when it is not this device's sync passphrase.
function UnlockForm({ name, onUnlock, onCancel }) {
  const [passphrase, setPassphrase] = useState('');
  const [problem, setProblem] = useState(null);
  const [isWorking, setIsWorking] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setIsWorking(true);
    try {
      await onUnlock(passphrase);
    } catch (error) {
      setProblem(error instanceof WrongPassphraseError ? 'That passphrase does not open this file.' : error.message);
      setIsWorking(false);
    }
  }

  return (
    <form className="passphrase-form" onSubmit={submit}>
      <p className="hint">"{name}" is encrypted. Enter the sync passphrase it was exported with.</p>
      <label>
        Passphrase
        <input type="password" autoComplete="current-password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} autoFocus />
      </label>
      <div className="sync-actions">
        <button type="submit" disabled={isWorking}>{isWorking ? 'Opening…' : 'Open'}</button>
        <button type="button" className="quiet" onClick={onCancel} disabled={isWorking}>Cancel</button>
      </div>
      {problem && <p className="warning">{problem}</p>}
    </form>
  );
}
