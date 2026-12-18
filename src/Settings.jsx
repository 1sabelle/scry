import { useState } from 'react';
import { EVERY_WEEKDAY, TONED_FIELDS, TONES, countActivitiesDone, countPicks, findOptionByName, isHabitDone, newId, normaliseOptionName, toneOf } from './days.js';
import { todayIso, weekdayNames } from './dates.js';
import { LANGUAGES, kindNouns, t } from './language.js';
import { parseData } from './storage.js';
import { WrongPassphraseError, decryptDocument, deriveKey, encryptDocument, fromBase64, isEnvelope, toBase64 } from './sync/crypto.js';
import { APP } from './sync/engine.js';
import SyncSettings from './SyncSettings.jsx';
import TideLinkSettings from './TideLinkSettings.jsx';

// sync comes from useSync, tideLink from useTideLink. startSyncSetup is true right after signing in during sync setup, so the section opens.
// language is the id of the app's language, and onLanguageChange(id) switches it.
export default function Settings({ data, onReplace, sync, tideLink, startSyncSetup, language, onLanguageChange }) {
  return (
    <details className="settings" open={startSyncSetup || undefined}>
      <summary>{t('settings.title')}</summary>
      <div className="settings-group">
        <SyncSettings sync={sync} startSetup={startSyncSetup} />
        <TideLinkSettings tideLink={tideLink} sync={sync} />
      </div>
      <DayStartSettings data={data} onReplace={onReplace} />
      <LanguageSettings language={language} onChange={onLanguageChange} />
      <HabitSettings data={data} onReplace={onReplace} />
      <OptionSettings data={data} onReplace={onReplace} optionsField="activities" usage={activitiesDone()} />
      <OptionSettings data={data} onReplace={onReplace} optionsField="emotions" usage={pickedInCheckIns('emotions')} />
      <OptionSettings data={data} onReplace={onReplace} optionsField="tags" usage={pickedInCheckIns('tags')} />
      <DataSettings data={data} onReplace={onReplace} sync={sync} />
    </details>
  );
}

// A habit's name may be cleared while typing; one left empty gets the name "Unnamed habit" so it stays valid.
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
    if (!confirm(t('settings.deleteHabit', habit.name, doneDayCount))) return;
    const days = {};
    for (const [date, day] of Object.entries(data.days)) days[date] = { ...day, habitsDone: day.habitsDone.filter((done) => done.habitId !== habit.id) };
    onReplace({ ...data, habits: data.habits.filter((h) => h.id !== habit.id), days });
  }

  return (
    <details className="settings-group" open>
      <summary>{t('settings.habits')}</summary>
      {data.habits.map((habit) => (
        <div key={habit.id} className={`habit-setting ${habit.archived ? 'is-archived' : ''}`}>
          <input
            value={habit.name}
            onChange={(e) => updateHabit(habit.id, { name: e.target.value })}
            onBlur={() => !habit.name.trim() && updateHabit(habit.id, { name: t('settings.unnamedHabit') })}
            aria-label={t('settings.habitName')}
          />
          <button onClick={() => updateHabit(habit.id, { archived: !habit.archived })}>{habit.archived ? t('restore') : t('archive')}</button>
          <button onClick={() => deleteHabit(habit)}>{t('delete')}</button>
          <HabitWeekdays weekdays={habit.weekdays} onChange={(weekdays) => updateHabit(habit.id, { weekdays })} />
        </div>
      ))}
      <form className="add-row" onSubmit={(e) => { e.preventDefault(); addHabit(); }}>
        <input placeholder={t('settings.newHabit')} value={newName} onChange={(e) => setNewName(e.target.value)} />
        <button type="submit" disabled={!newName.trim()}>{t('settings.addHabit')}</button>
      </form>
    </details>
  );
}

// The weekdays a habit is due, each toggled on or off, shown by their first letter. The last one left cannot be turned off.
function HabitWeekdays({ weekdays, onChange }) {
  const weekdayNamesMondayFirst = weekdayNames('long');
  function toggle(weekday) {
    const isDue = weekdays.includes(weekday);
    onChange(isDue ? weekdays.filter((due) => due !== weekday) : [...weekdays, weekday].sort((a, b) => a - b));
  }

  return (
    <div className="habit-weekdays" role="group" aria-label={t('settings.daysDue')}>
      {EVERY_WEEKDAY.map((weekday) => {
        const isDue = weekdays.includes(weekday);
        const isOnlyDay = isDue && weekdays.length === 1;
        return (
          <button
            key={weekday}
            className={`chip small ${isDue ? 'on' : ''}`}
            aria-pressed={isDue}
            aria-label={weekdayNamesMondayFirst[weekday]}
            title={weekdayNamesMondayFirst[weekday]}
            disabled={isOnlyDay}
            onClick={() => toggle(weekday)}
          >
            {weekdayNamesMondayFirst[weekday][0].toUpperCase()}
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
    howAdded: t('settings.pickedHowAdded'),
    uses: t('settings.pickedUses'),
    countUses: (days) => countPicks(days, optionsField),
    replaceUses: (days, replaceIds) => replacePicks(days, optionsField, replaceIds),
    describeDeletion: (count) => t('settings.pickedDeletion', count),
    describeCount: (count) => t('settings.pickedCount', count),
  };
}

function activitiesDone() {
  return {
    howAdded: t('settings.doneHowAdded'),
    uses: t('settings.doneUses'),
    countUses: countActivitiesDone,
    replaceUses: replaceActivitiesDone,
    describeDeletion: (count) => t('settings.doneDeletion', count),
    describeCount: (count) => t('settings.doneCount', count),
  };
}

// The emotions, tags or activities kept in `data[optionsField]`, used as `usage` describes.
function OptionSettings({ data, onReplace, optionsField, usage }) {
  const kind = kindNouns(optionsField);
  const options = data[optionsField];
  const useCounts = usage.countUses(data.days);
  const updateOption = (id, change) =>
    onReplace({ ...data, [optionsField]: options.map((option) => (option.id === id ? { ...option, ...change } : option)) });

  // A name left empty becomes "unnamed emotion". A name another emotion already has offers to merge the two.
  function finishRenaming(option) {
    const name = normaliseOptionName(option.name);
    if (!name) return updateOption(option.id, { name: t('settings.unnamedOption', kind) });
    const namesake = findOptionByName(options.filter((other) => other.id !== option.id), name);
    const useCount = useCounts.get(option.id) ?? 0;
    if (namesake && confirm(t('settings.merge', namesake.name, useCount, usage.uses)))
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
    if (!confirm(t('settings.deleteUnusedConfirm', unused.length, kind, names))) return;
    const unusedIds = new Set(unused.map((option) => option.id));
    onReplace({ ...data, [optionsField]: options.filter((option) => !unusedIds.has(option.id)) });
  }

  // Deleting an option also removes it from everywhere it was used. Archiving keeps that history.
  function deleteOption(option) {
    const useCount = useCounts.get(option.id) ?? 0;
    if (!confirm(t('settings.deleteOption', option.name, usage.describeDeletion(useCount)))) return;
    const days = usage.replaceUses(data.days, (ids) => ids.filter((id) => id !== option.id));
    onReplace({ ...data, [optionsField]: options.filter((o) => o.id !== option.id), days });
  }

  return (
    <details className="settings-group" open>
      <summary>{kind.title}</summary>
      <p className="hint">{t('settings.optionsHint', kind, usage.howAdded, usage.uses)}</p>
      {options.map((option) => (
        <div key={option.id} className={`option-setting ${option.archived ? 'is-archived' : ''}`}>
          <input
            value={option.name}
            onChange={(e) => updateOption(option.id, { name: e.target.value.toLowerCase() })}
            onBlur={() => finishRenaming(option)}
            aria-label={t('settings.optionName', kind)}
          />
          <button onClick={() => updateOption(option.id, { archived: !option.archived })}>{option.archived ? t('restore') : t('archive')}</button>
          <button onClick={() => deleteOption(option)}>{t('delete')}</button>
          <UseCount description={usage.describeCount(useCounts.get(option.id) ?? 0)} count={useCounts.get(option.id) ?? 0} />
          {TONED_FIELDS.includes(optionsField) && <ToneSetting option={option} onChange={(tone) => updateOption(option.id, { tone })} />}
        </div>
      ))}
      <div className="add-row">
        <button
          onClick={deleteUnused}
          disabled={unused.length === 0}
          title={unused.length === 0 ? t('settings.allInUse', kind) : t('settings.deleteUnusedHint', kind)}
        >
          {unused.length === 0 ? t('settings.deleteAllUnused') : t('settings.deleteAllUnusedCount', unused.length)}
        </button>
      </div>
    </details>
  );
}

// Grades an emotion or tag positive, neutral or negative, shown in the colour of the mood good, okay or awful. Neutral is stored as no tone.
function ToneSetting({ option, onChange }) {
  const current = toneOf(option);
  return (
    <div className="tone-setting" role="radiogroup" aria-label={t('settings.tone', option.name)}>
      {TONES.map((tone) => (
        <button
          key={tone}
          role="radio"
          aria-checked={tone === current}
          className={`tone-button tone-${tone} ${tone === current ? 'on' : ''}`}
          title={t(`tone.${tone}`)}
          aria-label={t(`tone.${tone}`)}
          onClick={() => onChange(tone === 'neutral' ? undefined : tone)}
        >
          <span className="tone-dot" />
        </button>
      ))}
    </div>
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

function DayStartSettings({ data, onReplace }) {
  return (
    <div className="settings-group">
      <h3>{t('settings.dayStart')}</h3>
      <p className="hint">{t('settings.dayStartHint')}</p>
      <input
        type="time"
        value={data.dayStartTime}
        onChange={(e) => e.target.value && onReplace({ ...data, dayStartTime: e.target.value })}
        aria-label={t('settings.dayStart')}
      />
    </div>
  );
}

// Each language is named in itself, so it can be found whichever one the app is in.
function LanguageSettings({ language, onChange }) {
  return (
    <div className="settings-group">
      <h3>{t('settings.language')}</h3>
      <div className="chips">
        {LANGUAGES.map((candidate) => (
          <button
            key={candidate.id}
            lang={candidate.id}
            className={`chip small ${candidate.id === language ? 'on' : ''}`}
            aria-pressed={candidate.id === language}
            onClick={() => onChange(candidate.id)}
          >
            {candidate.name}
          </button>
        ))}
      </div>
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
      if (json.app !== undefined && json.app !== APP) throw new Error(t('settings.otherAppBackup', json.app));
      const own = sync.credentials();
      if (own && toBase64(own.salt) === json.salt) return replaceWith(await decryptDocument(own.key, json, APP), file.name);
      setImportMessages([]);
      setLockedImport({ envelope: json, name: file.name });
    } catch (error) {
      setImportMessages([t('settings.couldNotRead', file.name, error.message)]);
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
      if (!confirm(t('settings.replaceConfirm', dayCount, fileName))) return;
      onReplace(imported);
      setImportMessages([t('settings.imported', dayCount), ...errors.map((error) => t('settings.skipped', error))]);
    } catch (error) {
      setImportMessages([t('settings.couldNotRead', fileName, error.message)]);
    }
  }

  return (
    <div className="settings-group">
      <h3>{t('settings.backups')}</h3>
      <p className="hint">{sync.isOn ? t('settings.backupsSynced') : t('settings.backupsLocal')}</p>
      <div className="data-actions">
        <button onClick={exportData} disabled={!sync.isOn}>{t('settings.export')}</button>
        <label className="button">
          {t('settings.import')}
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
      setProblem(error instanceof WrongPassphraseError ? t('settings.wrongFilePassphrase') : error.message);
      setIsWorking(false);
    }
  }

  return (
    <form className="passphrase-form" onSubmit={submit}>
      <p className="hint">{t('settings.encryptedFile', name)}</p>
      <label>
        {t('passphrase')}
        <input type="password" autoComplete="current-password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} autoFocus />
      </label>
      <div className="sync-actions">
        <button type="submit" disabled={isWorking}>{isWorking ? t('settings.opening') : t('settings.open')}</button>
        <button type="button" className="quiet" onClick={onCancel} disabled={isWorking}>{t('cancel')}</button>
      </div>
      {problem && <p className="warning">{problem}</p>}
    </form>
  );
}
