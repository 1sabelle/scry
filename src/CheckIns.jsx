import { Fragment, useEffect, useRef, useState } from 'react';
import { MOOD_LEVELS, PAST_DAY_TIME, countActivitiesDone, countPicks, findOptionByName, groupByTone, moodLabel, newId, normaliseOptionName, sortByTimeOfDay, toneOf, upsertById } from './days.js';
import { formatLong, nowTime } from './dates.js';
import { kindNouns, t } from './language.js';

const NO_ADDED_OPTIONS = { emotions: [], tags: [] };

// A new check-in today has time null until its time is changed: it is then saved at the time it is checked in,
// so it lands after anything logged while it was being written.
function blankCheckIn(isToday) {
  return { id: null, time: isToday ? null : PAST_DAY_TIME, mood: null, emotions: [], tags: [], note: '' };
}

function blankDraft(date, isToday, isOpen = false) {
  return { date, checkIn: blankCheckIn(isToday), addedOptions: NO_ADDED_OPTIONS, isOpen };
}

// The check-in being written or edited on `date`, shared by the list (to pick one to edit) and the sheet with the form.
// The sheet is open while a check-in is being written; saving or cancelling closes it. Switching to another day starts a blank one.
// An emotion or tag typed for the first time waits in `addedOptions` and joins the lists when the check-in is saved,
// so one picked and then removed again never shows up anywhere. `onChange(checkIns, addedOptions)` saves both.
export function useCheckInDraft(date, isToday, checkIns, dayStartTime, onChange) {
  const [drafted, setDrafted] = useState(() => blankDraft(date, isToday));
  if (drafted.date !== date) setDrafted(blankDraft(date, isToday));
  const draft = drafted.checkIn;
  const setDraft = (checkIn) => setDrafted({ ...drafted, checkIn });
  const addedOptions = {
    emotions: drafted.addedOptions.emotions.filter((option) => draft.emotions.includes(option.id)),
    tags: drafted.addedOptions.tags.filter((option) => draft.tags.includes(option.id)),
  };
  const isEditing = draft.id !== null;
  const hasUnsavedChanges = isEditing
    ? JSON.stringify(draft) !== JSON.stringify(checkIns.find((checkIn) => checkIn.id === draft.id))
    : draft.mood !== null || draft.emotions.length > 0 || draft.tags.length > 0 || draft.note.trim() !== '';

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
    // Picks a new emotion or tag named `name`. `optionsField` is "emotions" or "tags".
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

// The day's check-ins, habits done and activities done, in order by time. A check-in is one compact line; opening it shows
// its whole note and lets it be edited or deleted. Opening a habit done lets its time be changed; it is unticked under Habits.
// Opening an activity done lets its time and note be changed, or it be deleted.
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

// An activity is logged from a small form under the log; a name typed for the first time joins the activities when logged.
// `onActivitiesDoneChange(activitiesDone, addedActivities)` saves both.
export function DailyLog({ date, day, days, cycle, isToday, habits, emotions, tags, activities, dayStartTime, checkInDraft, onHabitsDoneChange, onActivitiesDoneChange }) {
  const [openIds, setOpenIds] = useState([]);
  const [isLoggingActivity, setIsLoggingActivity] = useState(false);
  const toggle = (id) => setOpenIds(openIds.includes(id) ? openIds.filter((openId) => openId !== id) : [...openIds, id]);
  const habitsDone = day.habitsDone.flatMap((done) => {
    const habit = habits.find((candidate) => candidate.id === done.habitId);
    return habit ? [{ ...done, habit }] : [];
  });
  const activitiesDone = day.activitiesDone.flatMap((done) => {
    const activity = activities.find((candidate) => candidate.id === done.activityId);
    return activity ? [{ ...done, activity }] : [];
  });
  const entries = sortByTimeOfDay([...day.checkIns, ...habitsDone, ...activitiesDone], dayStartTime);
  const changeHabitTime = (habitId, time) =>
    onHabitsDoneChange(day.habitsDone.map((done) => (done.habitId === habitId ? { ...done, time } : done)));
  const changeActivityDone = (id, change) =>
    onActivitiesDoneChange(day.activitiesDone.map((done) => (done.id === id ? { ...done, ...change } : done)), []);
  const deleteActivityDone = (id) => onActivitiesDoneChange(day.activitiesDone.filter((done) => done.id !== id), []);
  const logActivity = (activityDone, addedActivities) => {
    onActivitiesDoneChange(upsertById(day.activitiesDone, activityDone, dayStartTime), addedActivities);
    setIsLoggingActivity(false);
  };
  const entryListRef = useScrollToNewEntry(entries.map(entryKey));

  return (
    <section className="daily-log">
      <h2>
        {t('log.title')} <span className="heading-date">{formatLong(date)}</span>
      </h2>
      {cycle && <CycleLine cycle={cycle} />}
      {entries.length === 0 ? (
        <p className="empty">{t('log.empty')}</p>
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
            if (entry.activity) {
              return (
                <ActivityDoneEntry
                  key={entry.id}
                  done={entry}
                  isOpen={openIds.includes(entry.id)}
                  onToggle={() => toggle(entry.id)}
                  onChange={(change) => changeActivityDone(entry.id, change)}
                  onDelete={() => deleteActivityDone(entry.id)}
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
                  <PickedNames checkIn={checkIn} emotions={emotions} tags={tags} />
                  {checkIn.note && <span className="check-in-note">{checkIn.note}</span>}
                </button>
                {isOpen && (
                  <div className="check-in-actions">
                    <button onClick={() => checkInDraft.edit(checkIn)} disabled={isEditing}>{isEditing ? t('log.editing') : t('log.edit')}</button>
                    <button onClick={() => checkInDraft.remove(checkIn.id)}>{t('delete')}</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {isLoggingActivity ? (
        <ActivityForm activities={activities} days={days} isToday={isToday} onLog={logActivity} onCancel={() => setIsLoggingActivity(false)} />
      ) : (
        <div className="daily-log-actions">
          <button onClick={() => setIsLoggingActivity(true)}>{t('log.logActivity')}</button>
          <button className="primary" onClick={checkInDraft.startNew}>{t('log.newCheckIn')}</button>
        </div>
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
export function CheckInSheet({ date, days, emotions, tags, checkInDraft }) {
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
    if (!hasUnsavedChanges || confirm(t('checkIn.discard'))) cancel();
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
      aria-label={t('checkIn.title')}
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
        aria-label={t('checkIn.resize')}
        tabIndex={0}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && setSheetWidth(clampSheetWidth(window.innerWidth - e.clientX))}
        onKeyDown={resizeWithKeys}
      />
      {isOpen && <CheckInForm date={date} days={days} emotions={emotions} tags={tags} checkInDraft={checkInDraft} onClose={close} />}
    </dialog>
  );
}

// Emotions and tags are typed in; new ones are added as they are picked. Settings renames, merges and deletes them.
function CheckInForm({ date, days, emotions, tags, checkInDraft, onClose }) {
  const { draft, isEditing, addedOptions, update, addOption, save } = checkInDraft;

  return (
    <div className="check-ins">
      <div className="sheet-heading">
        <h2>{formatLong(date)}</h2>
        <button className="sheet-close" onClick={onClose} aria-label={t('checkIn.close')}>×</button>
      </div>
      <fieldset>
        <legend>
          {isEditing ? t('checkIn.editAt', draft.time) : t('checkIn.howAreYou')}
          <input type="time" className="time-input" value={draft.time ?? nowTime()} onChange={(e) => e.target.value && update({ time: e.target.value })} aria-label={t('log.time')} />
        </legend>
        <div className="chips">
          {MOOD_LEVELS.map((level) => (
            <button
              key={level}
              className={`chip mood-chip mood-${level} ${draft.mood === level ? 'on' : ''}`}
              aria-pressed={draft.mood === level}
              onClick={() => update({ mood: level })}
            >
              <span className={`mood-dot mood-${level}`} />
              {moodLabel(level)}
            </button>
          ))}
        </div>
      </fieldset>

      <OptionPicker
        title={kindNouns('emotions').title}
        kind={kindNouns('emotions')}
        options={[...emotions, ...addedOptions.emotions]}
        pickCounts={countPicks(days, 'emotions')}
        pickedIds={draft.emotions}
        onChange={(ids) => update({ emotions: ids })}
        onAdd={(name) => addOption('emotions', name)}
        byTone
      />
      <OptionPicker
        title={kindNouns('tags').title}
        kind={kindNouns('tags')}
        options={[...tags, ...addedOptions.tags]}
        pickCounts={countPicks(days, 'tags')}
        pickedIds={draft.tags}
        onChange={(ids) => update({ tags: ids })}
        onAdd={(name) => addOption('tags', name)}
        byTone
      />

      <textarea rows={4} placeholder={t('checkIn.notePlaceholder')} value={draft.note} onChange={(e) => update({ note: e.target.value })} />
      <div className="form-actions">
        <button className="primary" disabled={draft.mood === null} onClick={save}>
          {isEditing ? t('checkIn.save') : t('checkIn.checkIn')}
        </button>
        <button onClick={onClose}>{t('cancel')}</button>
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
          {t('log.doneAt')}
          <input type="time" value={done.time ?? ''} onChange={(e) => e.target.value && onTimeChange(e.target.value)} />
        </label>
      )}
    </li>
  );
}

// An activity done is one line like a habit done, with its note after the name.
function ActivityDoneEntry({ done, isOpen, onToggle, onChange, onDelete }) {
  return (
    <li className={`activity-done ${isOpen ? 'is-open' : ''}`}>
      <button className="entry-body" onClick={onToggle} aria-expanded={isOpen}>
        <span className="entry-time">{done.time}</span>
        <span className="activity-mark" aria-hidden="true">◆</span>
        <span className="activity-name">{done.activity.name}</span>
        {done.note && !isOpen && <span className="check-in-note">{done.note}</span>}
      </button>
      {isOpen && (
        <div className="activity-done-edit">
          <textarea
            rows={2}
            placeholder={t('log.notePlaceholder')}
            value={done.note}
            onChange={(e) => onChange({ note: e.target.value })}
            onBlur={() => done.note !== done.note.trim() && onChange({ note: done.note.trim() })}
            aria-label={t('log.note')}
          />
          <div className="check-in-actions">
            <input type="time" value={done.time} onChange={(e) => e.target.value && onChange({ time: e.target.value })} aria-label={t('log.doneAt')} />
            <button onClick={onDelete}>{t('delete')}</button>
          </div>
        </div>
      )}
    </li>
  );
}

// Logs one activity, picked or typed in. A new activity logged today with its time untouched gets the time it is logged at.
function ActivityForm({ activities, days, isToday, onLog, onCancel }) {
  const [activityId, setActivityId] = useState(null);
  const [addedActivity, setAddedActivity] = useState(null);
  const [time, setTime] = useState(isToday ? null : PAST_DAY_TIME);
  const [note, setNote] = useState('');
  const options = addedActivity ? [...activities, addedActivity] : activities;
  const isAddedActivityPicked = addedActivity !== null && addedActivity.id === activityId;

  function addActivity(name) {
    const activity = { id: newId(), name, archived: false };
    setAddedActivity(activity);
    setActivityId(activity.id);
  }

  function log() {
    onLog({ id: newId(), activityId, time: time ?? nowTime(), note: note.trim() }, isAddedActivityPicked ? [addedActivity] : []);
  }

  return (
    <div className="activity-form">
      <OptionPicker
        title={t('log.activity')}
        kind={kindNouns('activities')}
        options={options}
        pickCounts={countActivitiesDone(days)}
        pickedIds={activityId ? [activityId] : []}
        onChange={(ids) => setActivityId(ids.at(-1) ?? null)}
        onAdd={addActivity}
      />
      <div className="activity-form-row">
        <input type="time" className="time-input" value={time ?? nowTime()} onChange={(e) => e.target.value && setTime(e.target.value)} aria-label={t('log.time')} />
        <input placeholder={t('log.notePlaceholder')} value={note} onChange={(e) => setNote(e.target.value)} aria-label={t('log.note')} />
      </div>
      <div className="form-actions">
        <button className="primary" disabled={activityId === null} onClick={log}>{t('log.logActivity')}</button>
        <button onClick={onCancel}>{t('cancel')}</button>
      </div>
    </div>
  );
}

// The emotions a check-in picked, then its tags: "tired, calm · migraine", each name coloured by its tone.
function PickedNames({ checkIn, emotions, tags }) {
  const optionsOf = (pickedIds, options) => pickedIds.flatMap((id) => options.filter((option) => option.id === id));
  const groups = [optionsOf(checkIn.emotions, emotions), optionsOf(checkIn.tags, tags)].filter((picked) => picked.length > 0);
  if (groups.length === 0) return null;
  return (
    <span className="check-in-options">
      {groups.map((picked, groupIndex) => (
        <Fragment key={groupIndex}>
          {groupIndex > 0 && ' · '}
          {picked.map((option, i) => (
            <Fragment key={option.id}>
              {i > 0 && ', '}
              <span className={`picked-name tone-${toneOf(option)}`}>{option.name}</span>
            </Fragment>
          ))}
        </Fragment>
      ))}
    </span>
  );
}

// A box to type emotions, tags or an activity into, with the picked ones as chips inside it.
// Under it, the most picked ones to click, or while typing the ones that match; Tab completes the first match and Enter picks.
// With nothing typed, "Show all" lists every one to browse, still most picked first. A name not seen before is added with `onAdd`.
// `kind` holds the words for what is picked (see kindNouns). With `byTone` (emotions and tags), each chip is tinted like the mood good, okay or awful by
// its tone, and with nothing typed the suggestions are grouped positive, then neutral, then negative.
function OptionPicker({ title, kind, options, pickCounts, pickedIds, onChange, onAdd, byTone = false }) {
  const [typed, setTyped] = useState('');
  const [isShowingAll, setIsShowingAll] = useState(false);
  const typedName = normaliseOptionName(typed);
  const picked = pickedIds.map((id) => options.find((option) => option.id === id));
  const matches = suggestOptions(options, pickedIds, pickCounts, typedName);
  const isBrowsingAll = isShowingAll && !typedName;
  const suggestions = isBrowsingAll ? matches : matches.slice(0, SUGGESTION_COUNT);
  const hasMoreToShow = !typedName && matches.length > SUGGESTION_COUNT;
  const completion = typedName && suggestions[0] && normaliseOptionName(suggestions[0].name) !== typedName ? suggestions[0] : null;
  const isNewName = typedName !== '' && !findOptionByName(options, typedName);
  const toneClass = (option) => (byTone ? `tone-${toneOf(option)}` : '');
  const isGrouped = byTone && !typedName;
  const suggestionGroups = isGrouped ? groupByTone(suggestions).map((group) => group.options) : [suggestions];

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
            className={`chip small on ${toneClass(option)}`}
            onClick={() => onChange(pickedIds.filter((id) => id !== option.id))}
            aria-label={t('picker.remove', option.name)}
          >
            {option.name} <span aria-hidden="true">×</span>
          </button>
        ))}
        <input value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={handleKeyDown} placeholder={t('picker.placeholder', kind)} aria-label={title} />
      </div>
      {(suggestions.length > 0 || isNewName) && (
        <div className="chips option-suggestions">
          {suggestionGroups.map((group, i) => (
            <div key={i} className={isGrouped ? 'chips option-group' : 'option-flat'}>
              {group.map((option) => (
                <button key={option.id} className={`chip small ${toneClass(option)}`} onClick={() => pick(option.name)}>
                  {option.name}
                  {option === completion && <kbd>Tab</kbd>}
                </button>
              ))}
            </div>
          ))}
          {isNewName && (
            <button className="chip small is-new" onClick={() => pick(typedName)}>
              {t('picker.add', typedName)}
            </button>
          )}
          {hasMoreToShow && (
            <button className="chip small show-all" onClick={() => setIsShowingAll(!isShowingAll)} aria-expanded={isShowingAll}>
              {isShowingAll ? t('picker.showFewer') : t('picker.showAll', matches.length)}
            </button>
          )}
        </div>
      )}
    </fieldset>
  );
}

const SUGGESTION_COUNT = 12;

// With nothing typed, every option, most picked first; otherwise those starting with the typed name, then those containing it.
// Archived and already picked ones are left out.
function suggestOptions(options, pickedIds, pickCounts, typedName) {
  const offered = options
    .filter((option) => !option.archived && !pickedIds.includes(option.id))
    .sort((a, b) => (pickCounts.get(b.id) ?? 0) - (pickCounts.get(a.id) ?? 0));
  if (!typedName) return offered;
  const startsWithTyped = offered.filter((option) => normaliseOptionName(option.name).startsWith(typedName));
  const containsTyped = offered.filter((option) => !startsWithTyped.includes(option) && normaliseOptionName(option.name).includes(typedName));
  return [...startsWithTyped, ...containsTyped];
}

// Where the day falls in the cycle Tide predicts: "Cycle day 4 · menstrual".
function CycleLine({ cycle }) {
  return (
    <p className={`cycle-line phase-${cycle.phase}`}>
      <i className="phase-dot" /> {t('cycle.dayAndPhase', cycle.cycleDay, t(`cycle.${cycle.phase}`))}
      {cycle.isPredictedPeriod && ` · ${t('cycle.expected')}`}
    </p>
  );
}
