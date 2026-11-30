import { useEffect, useRef, useState } from 'react';
import { MOODS, PAST_DAY_TIME, countPicks, findOptionByName, moodLabel, newId, normaliseOptionName, sortByTimeOfDay, upsertById } from './days.js';
import { formatLong, nowTime } from './dates.js';

const NO_ADDED_OPTIONS = { emotions: [], activities: [] };

// A new check-in today has time null until its time is changed: it is then saved at the time it is checked in,
// so it lands after anything logged while it was being written.
function blankCheckIn(isToday) {
  return { id: null, time: isToday ? null : PAST_DAY_TIME, mood: null, emotions: [], activities: [], note: '' };
}

function blankDraft(date, isToday, isOpen = false) {
  return { date, checkIn: blankCheckIn(isToday), addedOptions: NO_ADDED_OPTIONS, isOpen };
}

// The check-in being written or edited on `date`, shared by the list (to pick one to edit) and the sheet with the form.
// The sheet is open while a check-in is being written; saving or cancelling closes it. Switching to another day starts a blank one.
// An emotion or activity typed for the first time waits in `addedOptions` and joins the lists when the check-in is saved,
// so one picked and then removed again never shows up anywhere. `onChange(checkIns, addedOptions)` saves both.
export function useCheckInDraft(date, isToday, checkIns, dayStartTime, onChange) {
  const [drafted, setDrafted] = useState(() => blankDraft(date, isToday));
  if (drafted.date !== date) setDrafted(blankDraft(date, isToday));
  const draft = drafted.checkIn;
  const setDraft = (checkIn) => setDrafted({ ...drafted, checkIn });
  const addedOptions = {
    emotions: drafted.addedOptions.emotions.filter((option) => draft.emotions.includes(option.id)),
    activities: drafted.addedOptions.activities.filter((option) => draft.activities.includes(option.id)),
  };
  const isEditing = draft.id !== null;
  const hasUnsavedChanges = isEditing
    ? JSON.stringify(draft) !== JSON.stringify(checkIns.find((checkIn) => checkIn.id === draft.id))
    : draft.mood !== null || draft.emotions.length > 0 || draft.activities.length > 0 || draft.note.trim() !== '';

  // The browser asks before closing or reloading the page while a check-in is half written.
  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const warn = (event) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasUnsavedChanges]);

  return {
    draft,
    isEditing,
    isOpen: drafted.isOpen,
    hasUnsavedChanges,
    addedOptions,
    update: (change) => setDraft({ ...draft, ...change }),
    startNew: () => setDrafted(blankDraft(date, isToday, true)),
    edit: (checkIn) => setDrafted({ date, checkIn, addedOptions: NO_ADDED_OPTIONS, isOpen: true }),
    cancel: () => setDrafted(blankDraft(date, isToday)),
    // Picks a new emotion or activity named `name`. `optionsField` is "emotions" or "activities".
    addOption(optionsField, name) {
      const option = { id: newId(), name, archived: false };
      setDrafted({
        ...drafted,
        checkIn: { ...draft, [optionsField]: [...draft[optionsField], option.id] },
        addedOptions: { ...addedOptions, [optionsField]: [...addedOptions[optionsField], option] },
      });
    },
    save() {
      onChange(upsertById(checkIns, { ...draft, id: draft.id ?? newId(), time: draft.time ?? nowTime(), note: draft.note.trim() }, dayStartTime), addedOptions);
      setDrafted(blankDraft(date, isToday));
    },
    remove(id) {
      onChange(checkIns.filter((checkIn) => checkIn.id !== id), NO_ADDED_OPTIONS);
      if (draft.id === id) setDrafted(blankDraft(date, isToday));
    },
  };
}

// The day's check-ins and habits done, in order by time. A check-in is one compact line; opening it shows its whole note
// and lets it be edited or deleted. Opening a habit done lets its time be changed; it is unticked under Habits.
function entryKey(entry) {
  return entry.habit ? `habit-${entry.habitId}` : entry.id;
}

// The log shows a few entries and scrolls the rest. It opens on the day's latest entries,
// and an entry added while it is shown is scrolled into sight (not the page, just the list).
function useScrollToNewEntry(keys) {
  const entryListRef = useRef(null);
  const shownKeys = useRef(null);
  const keysText = keys.join(' ');
  useEffect(() => {
    const entryList = entryListRef.current;
    const previousKeys = shownKeys.current;
    shownKeys.current = keys;
    if (!entryList) return;
    if (previousKeys === null) {
      entryList.scrollTop = entryList.scrollHeight;
      return;
    }
    const addedIndex = keys.findIndex((key) => !previousKeys.includes(key));
    if (addedIndex === -1) return;
    const added = entryList.children[addedIndex];
    const addedTop = added.offsetTop;
    if (addedTop < entryList.scrollTop) entryList.scrollTop = addedTop;
    else if (addedTop + added.offsetHeight > entryList.scrollTop + entryList.clientHeight)
      entryList.scrollTop = addedTop + added.offsetHeight - entryList.clientHeight;
  }, [keysText]);
  return entryListRef;
}

export function DailyLog({ date, day, habits, emotions, activities, dayStartTime, checkInDraft, onHabitsDoneChange }) {
  const [openIds, setOpenIds] = useState([]);
  const toggle = (id) => setOpenIds(openIds.includes(id) ? openIds.filter((openId) => openId !== id) : [...openIds, id]);
  const habitsDone = day.habitsDone.flatMap((done) => {
    const habit = habits.find((candidate) => candidate.id === done.habitId);
    return habit ? [{ ...done, habit }] : [];
  });
  const entries = sortByTimeOfDay([...day.checkIns, ...habitsDone], dayStartTime);
  const changeHabitTime = (habitId, time) =>
    onHabitsDoneChange(day.habitsDone.map((done) => (done.habitId === habitId ? { ...done, time } : done)));
  const entryListRef = useScrollToNewEntry(entries.map(entryKey));

  return (
    <section className="daily-log">
      <div className="daily-log-heading">
        <h2>
          Daily log <span className="heading-date">{formatLong(date)}</span>
        </h2>
        <button className="primary" onClick={checkInDraft.startNew}>New check-in</button>
      </div>
      {entries.length === 0 ? (
        <p className="empty">Nothing logged on this day yet.</p>
      ) : (
        <ul className="entry-list" ref={entryListRef}>
          {entries.map((entry) => {
            if (entry.habit) {
              const openId = entryKey(entry);
              return (
                <HabitDoneEntry
                  key={openId}
                  done={entry}
                  isOpen={openIds.includes(openId)}
                  onToggle={() => toggle(openId)}
                  onTimeChange={(time) => changeHabitTime(entry.habitId, time)}
                />
              );
            }
            const checkIn = entry;
            const isOpen = openIds.includes(checkIn.id);
            const isEditing = checkIn.id === checkInDraft.draft.id;
            return (
              <li key={checkIn.id} className={`check-in ${isOpen ? 'is-open' : ''} ${isEditing ? 'is-editing' : ''}`}>
                <button className="entry-body" onClick={() => toggle(checkIn.id)} aria-expanded={isOpen}>
                  <span className="entry-time">{checkIn.time}</span>
                  <span className={`mood-dot mood-${checkIn.mood}`} />
                  <span className="check-in-mood">{moodLabel(checkIn.mood)}</span>
                  <PickedNames checkIn={checkIn} emotions={emotions} activities={activities} />
                  {checkIn.note && <span className="check-in-note">{checkIn.note}</span>}
                </button>
                {isOpen && (
                  <div className="check-in-actions">
                    <button onClick={() => checkInDraft.edit(checkIn)} disabled={isEditing}>{isEditing ? 'Editing' : 'Edit'}</button>
                    <button onClick={() => checkInDraft.remove(checkIn.id)}>Delete</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const SHEET_MIN_WIDTH = 360;
// However wide the sheet is dragged, this much of the page stays showing beside it.
const PAGE_MIN_SHOWN = 160;
const SHEET_RESIZE_KEY_STEP = 40;

function clampSheetWidth(width) {
  return Math.round(Math.min(Math.max(width, SHEET_MIN_WIDTH), window.innerWidth - PAGE_MIN_SHOWN));
}

// The check-in form in a sheet over the right side of the page (all of it on a phone).
// Its left edge can be dragged, or moved with the arrow keys, to make it wider or narrower; the width holds until the page reloads.
// Closing it with Escape, the backdrop or Cancel asks first if the check-in has unsaved changes.
export function CheckInSheet({ date, days, emotions, activities, checkInDraft }) {
  const dialogRef = useRef(null);
  const [sheetWidth, setSheetWidth] = useState(null);
  const { isOpen, hasUnsavedChanges, cancel } = checkInDraft;
  const shownWidth = () => sheetWidth ?? dialogRef.current.offsetWidth;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (isOpen && !dialog.open) dialog.showModal();
    else if (!isOpen && dialog.open) dialog.close();
  }, [isOpen]);

  function close() {
    if (!hasUnsavedChanges || confirm('Discard this check-in?')) cancel();
  }

  function resizeWithKeys(event) {
    const step = { ArrowLeft: SHEET_RESIZE_KEY_STEP, ArrowRight: -SHEET_RESIZE_KEY_STEP }[event.key];
    if (!step) return;
    event.preventDefault();
    setSheetWidth(clampSheetWidth(shownWidth() + step));
  }

  return (
    <dialog
      ref={dialogRef}
      className="sheet"
      style={sheetWidth ? { '--sheet-width': `${sheetWidth}px` } : undefined}
      aria-label="Check-in"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      // The sheet's content fills the dialog, so a click on the dialog itself is a click on the backdrop.
      onClick={(e) => e.target === dialogRef.current && close()}
    >
      <div
        className="sheet-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize the check-in sheet"
        tabIndex={0}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && setSheetWidth(clampSheetWidth(window.innerWidth - e.clientX))}
        onKeyDown={resizeWithKeys}
      />
      {isOpen && <CheckInForm date={date} days={days} emotions={emotions} activities={activities} checkInDraft={checkInDraft} onClose={close} />}
    </dialog>
  );
}

// Emotions and activities are typed in; new ones are added as they are picked. Settings renames, merges and deletes them.
function CheckInForm({ date, days, emotions, activities, checkInDraft, onClose }) {
  const { draft, isEditing, addedOptions, update, addOption, save } = checkInDraft;

  return (
    <div className="check-ins">
      <div className="sheet-heading">
        <h2>{formatLong(date)}</h2>
        <button className="sheet-close" onClick={onClose} aria-label="Close">×</button>
      </div>
      <fieldset>
        <legend>
          {isEditing ? `Edit the ${draft.time} check-in` : 'How are you feeling?'}
          <input type="time" className="time-input" value={draft.time ?? nowTime()} onChange={(e) => e.target.value && update({ time: e.target.value })} aria-label="Time" />
        </legend>
        <div className="chips">
          {MOODS.map((mood) => (
            <button
              key={mood.level}
              className={`chip mood-chip mood-${mood.level} ${draft.mood === mood.level ? 'on' : ''}`}
              aria-pressed={draft.mood === mood.level}
              onClick={() => update({ mood: mood.level })}
            >
              <span className={`mood-dot mood-${mood.level}`} />
              {mood.label}
            </button>
          ))}
        </div>
      </fieldset>

      <OptionPicker
        title="Emotions"
        singular="emotion"
        options={[...emotions, ...addedOptions.emotions]}
        pickCounts={countPicks(days, 'emotions')}
        pickedIds={draft.emotions}
        onChange={(ids) => update({ emotions: ids })}
        onAdd={(name) => addOption('emotions', name)}
      />
      <OptionPicker
        title="Activities"
        singular="activity"
        options={[...activities, ...addedOptions.activities]}
        pickCounts={countPicks(days, 'activities')}
        pickedIds={draft.activities}
        onChange={(ids) => update({ activities: ids })}
        onAdd={(name) => addOption('activities', name)}
      />

      <textarea rows={4} placeholder="A note about this moment (optional)" value={draft.note} onChange={(e) => update({ note: e.target.value })} />
      <div className="form-actions">
        <button className="primary" disabled={draft.mood === null} onClick={save}>
          {isEditing ? 'Save check-in' : 'Check in'}
        </button>
        <button onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}

function HabitDoneEntry({ done, isOpen, onToggle, onTimeChange }) {
  return (
    <li className={`habit-done ${isOpen ? 'is-open' : ''}`}>
      <button className="entry-body" onClick={onToggle} aria-expanded={isOpen}>
        <span className="entry-time">{done.time}</span>
        <span className="habit-check" aria-hidden="true">✓</span>
        <span>{done.habit.name}</span>
      </button>
      {isOpen && (
        <label className="habit-done-time">
          Done at
          <input type="time" value={done.time ?? ''} onChange={(e) => e.target.value && onTimeChange(e.target.value)} />
        </label>
      )}
    </li>
  );
}

// The emotions a check-in picked, then its activities: "tired, calm · work".
function PickedNames({ checkIn, emotions, activities }) {
  const namesOf = (pickedIds, options) => pickedIds.map((id) => options.find((option) => option.id === id)?.name);
  const groups = [namesOf(checkIn.emotions, emotions), namesOf(checkIn.activities, activities)].filter((names) => names.length > 0);
  if (groups.length === 0) return null;
  return <span className="check-in-options">{groups.map((names) => names.join(', ')).join(' · ')}</span>;
}

// A box to type emotions or activities into, with the picked ones as chips inside it.
// Under it, the most picked ones to click, or while typing the ones that match; Tab completes the first match and Enter picks.
// A name not seen before is added with `onAdd`.
function OptionPicker({ title, singular, options, pickCounts, pickedIds, onChange, onAdd }) {
  const [typed, setTyped] = useState('');
  const typedName = normaliseOptionName(typed);
  const picked = pickedIds.map((id) => options.find((option) => option.id === id));
  const suggestions = suggestOptions(options, pickedIds, pickCounts, typedName);
  const completion = typedName && suggestions[0] && normaliseOptionName(suggestions[0].name) !== typedName ? suggestions[0] : null;
  const isNewName = typedName !== '' && !findOptionByName(options, typedName);

  function pick(name) {
    const option = findOptionByName(options, name);
    if (!option) onAdd(normaliseOptionName(name));
    else if (!pickedIds.includes(option.id)) onChange([...pickedIds, option.id]);
    setTyped('');
  }

  function handleKeyDown(event) {
    if (event.key === 'Tab' && completion) {
      event.preventDefault();
      setTyped(completion.name);
    } else if (event.key === 'Enter' && typedName) {
      event.preventDefault();
      pick(typedName);
    } else if (event.key === 'Backspace' && typed === '' && pickedIds.length > 0) {
      onChange(pickedIds.slice(0, -1));
    }
  }

  return (
    <fieldset>
      <legend>{title}</legend>
      <div className="option-input">
        {picked.map((option) => (
          <button
            key={option.id}
            className="chip small on"
            onClick={() => onChange(pickedIds.filter((id) => id !== option.id))}
            aria-label={`Remove ${option.name}`}
          >
            {option.name} <span aria-hidden="true">×</span>
          </button>
        ))}
        <input value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={handleKeyDown} placeholder={`Type ${article(singular)} ${singular}`} aria-label={title} />
      </div>
      {(suggestions.length > 0 || isNewName) && (
        <div className="chips option-suggestions">
          {suggestions.map((option) => (
            <button key={option.id} className="chip small" onClick={() => pick(option.name)}>
              {option.name}
              {option === completion && <kbd>Tab</kbd>}
            </button>
          ))}
          {isNewName && (
            <button className="chip small is-new" onClick={() => pick(typedName)}>
              Add "{typedName}"
            </button>
          )}
        </div>
      )}
    </fieldset>
  );
}

const SUGGESTION_COUNT = 12;

// With nothing typed, the most picked emotions or activities; otherwise those starting with the typed name, then those containing it.
// Archived and already picked ones are left out.
function suggestOptions(options, pickedIds, pickCounts, typedName) {
  const offered = options
    .filter((option) => !option.archived && !pickedIds.includes(option.id))
    .sort((a, b) => (pickCounts.get(b.id) ?? 0) - (pickCounts.get(a.id) ?? 0));
  if (!typedName) return offered.slice(0, SUGGESTION_COUNT);
  const startsWithTyped = offered.filter((option) => normaliseOptionName(option.name).startsWith(typedName));
  const containsTyped = offered.filter((option) => !startsWithTyped.includes(option) && normaliseOptionName(option.name).includes(typedName));
  return [...startsWithTyped, ...containsTyped].slice(0, SUGGESTION_COUNT);
}

function article(word) {
  return /^[aeiou]/.test(word) ? 'an' : 'a';
}
