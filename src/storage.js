import { EVERY_WEEKDAY, MOOD_LEVELS, TONES, isEmptyDay } from './days.js';
import { MIDNIGHT, isIsoDate } from './dates.js';
import { idbDelete, idbGet, idbPut, openDatabase } from './idb.js';

// The data lives in IndexedDB. Before sync it lived in localStorage under STORAGE_KEY; on first load it is moved
// across, and the old copy is kept under MIGRATED_KEY as a safety net.
const STORAGE_KEY = 'scry.v1';
const MIGRATED_KEY = 'scry.v1.migrated';
const CORRUPT_BACKUP_KEY = 'scry.v1.corrupt';
const DATABASE = 'scry';
const STORES = ['data', 'keys'];
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
// The tombstones sync records for removed units: see sync/changes.js.
const TOMBSTONE_PATTERN = /^((habit|emotion|tag|activity|checkIn|activityDone):.+|habitDone:\d{4}-\d{2}-\d{2}:.+|line:\d{4}-\d{2}-\d{2}:(gratitude|success))$/;

// The emotions and tags every check-in had to pick from before they became editable. Their names double as ids,
// which is what those check-ins stored, so data saved back then gets them to keep its check-ins pointing at them.
// Tags were called activities until activities became entries of their own.
export const LEGACY_EMOTIONS = [
  'calm', 'content', 'grateful', 'hopeful', 'proud', 'excited', 'loved', 'focused',
  'tired', 'bored', 'lonely', 'anxious', 'stressed', 'overwhelmed', 'frustrated', 'sad',
].map((name) => ({ id: name, name, archived: false }));
export const LEGACY_TAGS = [
  'work', 'study', 'exercise', 'outdoors', 'friends', 'family', 'partner', 'rest', 'chores', 'reading', 'gaming', 'screen time',
].map((name) => ({ id: name, name, archived: false }));

// A new user starts with nothing: every habit, emotion, tag and activity is their own.
export const EMPTY_DATA = {
  habits: [],
  emotions: [],
  tags: [],
  activities: [],
  dayStartTime: MIDNIGHT,
  days: {},
  tombstones: {},
};

let databasePromise = null;

export function openScryDatabase() {
  databasePromise ??= openDatabase(DATABASE, STORES).catch((error) => {
    databasePromise = null;
    throw error;
  });
  return databasePromise;
}

// For tests: forget the open database, so the next call opens a fresh one.
export function closeScryDatabase() {
  databasePromise?.then((db) => db.close(), () => {});
  databasePromise = null;
}

export async function loadData(storage = globalThis.localStorage) {
  let db;
  try {
    db = await openScryDatabase();
  } catch {
    // No IndexedDB (rare): carry on with localStorage, as before.
    return loadFromLocalStorage(storage);
  }
  let saved;
  try {
    saved = await idbGet(db, 'data', 'current');
  } catch {
    // IndexedDB opened but cannot be read (for example a full disk): same as having none.
    return loadFromLocalStorage(storage);
  }
  if (saved !== undefined) {
    try {
      return parseData(saved).data;
    } catch {
      // Keep the unreadable data aside instead of overwriting it on the next save.
      await idbPut(db, 'data', 'corrupt', saved).catch(() => {});
      return EMPTY_DATA;
    }
  }
  return moveFromLocalStorage(db, storage);
}

async function moveFromLocalStorage(db, storage) {
  const raw = readItem(storage, STORAGE_KEY);
  if (raw === null) return EMPTY_DATA;
  const data = loadFromLocalStorage(storage);
  if (data === EMPTY_DATA) return EMPTY_DATA;
  try {
    await idbPut(db, 'data', 'current', data);
    const copied = await idbGet(db, 'data', 'current');
    if (JSON.stringify(copied) !== JSON.stringify(data)) return data;
    storage.setItem(MIGRATED_KEY, raw);
    storage.removeItem(STORAGE_KEY);
  } catch {
    // The copy failed: localStorage keeps the data, and the next load tries again.
  }
  return data;
}

function loadFromLocalStorage(storage) {
  const raw = readItem(storage, STORAGE_KEY);
  if (raw === null) return EMPTY_DATA;
  try {
    return parseData(JSON.parse(raw)).data;
  } catch {
    try {
      storage.setItem(CORRUPT_BACKUP_KEY, raw);
    } catch {
      /* nothing more we can do */
    }
    return EMPTY_DATA;
  }
}

function readItem(storage, key) {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

// Asks the browser not to clear this site's storage on its own (for example when disk space runs low).
export function requestPersistentStorage() {
  navigator.storage?.persist?.().catch(() => {});
}

// Resolves true once the data is safely stored.
export async function saveData(data, storage = globalThis.localStorage) {
  try {
    await idbPut(await openScryDatabase(), 'data', 'current', data);
    return true;
  } catch {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(data));
      return true;
    } catch {
      return false;
    }
  }
}

// The sync key for this device: { key, salt }, where key is a CryptoKey that cannot be read out, only used.
export async function loadSyncKey() {
  return idbGet(await openScryDatabase(), 'keys', 'sync');
}

export async function saveSyncKey(syncKey) {
  await idbPut(await openScryDatabase(), 'keys', 'sync', syncKey);
}

export async function forgetSyncKey() {
  await idbDelete(await openScryDatabase(), 'keys', 'sync');
}

// Validates every entry and reports all problems at once; invalid entries are skipped.
export function parseData(savedJson) {
  if (typeof savedJson !== 'object' || savedJson === null || typeof savedJson.days !== 'object' || savedJson.days === null) {
    throw new Error('Expected an object with a "days" field.');
  }
  const json = savedJson.tags === undefined ? renameActivitiesToTags(savedJson) : savedJson;
  const errors = [];
  const habits = parseList(json.habits, 'habits', errors, collectHabitErrors, stamped(normalizeHabit));
  // Data saved before emotions or tags became editable has none of them, and gets the ones it picked from then.
  const emotions = json.emotions === undefined ? LEGACY_EMOTIONS : parseList(json.emotions, 'emotions', errors, collectTonedOptionErrors, stamped(normalizeTonedOption));
  const tags = json.tags === undefined ? LEGACY_TAGS : parseList(json.tags, 'tags', errors, collectTonedOptionErrors, stamped(normalizeTonedOption));
  const activities = parseList(json.activities, 'activities', errors, collectOptionErrors, stamped(normalizeOption));
  const dayStartTime = parseDayStartTime(json.dayStartTime, errors);
  const habitIds = new Set(habits.map((habit) => habit.id));
  const optionIds = { emotions: idsOf(emotions), tags: idsOf(tags) };
  const activityIds = idsOf(activities);
  const days = {};
  for (const [date, savedDay] of Object.entries(json.days)) {
    const day = parseDay(date, savedDay, habitIds, optionIds, activityIds, errors);
    if (day && !isEmptyDay(day)) days[date] = day;
  }
  const data = { habits, emotions, tags, activities, dayStartTime, days, tombstones: parseTombstones(json.tombstones, errors) };
  return { data: withUpdatedAt(data, 'dayStartTimeUpdatedAt', json.dayStartTimeUpdatedAt), errors };
}

// Sync's record of when a unit last changed (milliseconds since 1970). Units saved before sync have none; an
// invalid one is dropped the same way, so the unit counts as older than any edit.
function withUpdatedAt(normalized, field, updatedAt) {
  return Number.isSafeInteger(updatedAt) && updatedAt > 0 ? { ...normalized, [field]: updatedAt } : normalized;
}

function stamped(normalize) {
  return (entry) => withUpdatedAt(normalize(entry), 'updatedAt', entry.updatedAt);
}

function parseTombstones(tombstones, errors) {
  if (tombstones === undefined) return {};
  if (!isObject(tombstones)) {
    errors.push(`tombstones: expected an object, got "${JSON.stringify(tombstones)}".`);
    return {};
  }
  const parsed = {};
  for (const [key, deletedAt] of Object.entries(tombstones)) {
    if (!TOMBSTONE_PATTERN.test(key)) errors.push(`tombstones: "${key}" is not something sync records as removed.`);
    else if (!Number.isSafeInteger(deletedAt) || deletedAt < 0) errors.push(`tombstones: "${key}" has no valid time.`);
    else parsed[key] = deletedAt;
  }
  return parsed;
}

// Data saved before tags existed called them activities: the list and each check-in's picks become tags,
// and the activities logged as entries of their own start empty.
function renameActivitiesToTags(json) {
  const days = {};
  for (const [date, day] of Object.entries(json.days)) {
    const hasCheckIns = isObject(day) && Array.isArray(day.checkIns);
    days[date] = hasCheckIns
      ? { ...day, checkIns: day.checkIns.map((checkIn) => (isObject(checkIn) ? { ...checkIn, tags: checkIn.activities } : checkIn)) }
      : day;
  }
  return { ...json, tags: json.activities, activities: [], days };
}

function idsOf(list) {
  return new Set(list.map((entry) => entry.id));
}

function parseDayStartTime(dayStartTime, errors) {
  if (dayStartTime === undefined) return MIDNIGHT;
  if (TIME_PATTERN.test(dayStartTime)) return dayStartTime;
  errors.push(`dayStartTime: "${dayStartTime}" is not a time in HH:MM format, so the day starts at ${MIDNIGHT}.`);
  return MIDNIGHT;
}

function parseList(list, name, errors, collectErrors, normalize) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) {
    errors.push(`${name}: "${JSON.stringify(list)}" is not a list.`);
    return [];
  }
  const parsed = [];
  list.forEach((entry, i) => {
    const entryErrors = collectErrors(entry, `${name}[${i}]`);
    if (entryErrors.length > 0) errors.push(...entryErrors);
    else parsed.push(normalize(entry));
  });
  return parsed;
}

function collectHabitErrors(habit, where) {
  if (!isObject(habit)) return [`${where}: expected an object, got "${JSON.stringify(habit)}".`];
  const errors = [];
  if (!isNonEmptyText(habit.id)) errors.push(`${where}: id "${habit.id}" is not text.`);
  // An empty name is allowed: it can be saved mid-edit, while the name is being retyped.
  if (typeof habit.name !== 'string') errors.push(`${where}: name "${habit.name}" is not text.`);
  if (habit.archived !== undefined && typeof habit.archived !== 'boolean')
    errors.push(`${where}: archived "${habit.archived}" is not true or false.`);
  if (habit.weekdays !== undefined && !isWeekdayList(habit.weekdays))
    errors.push(`${where}: weekdays "${JSON.stringify(habit.weekdays)}" is not a list of different weekdays, 0 for Monday to 6 for Sunday.`);
  return errors;
}

function isWeekdayList(weekdays) {
  return Array.isArray(weekdays) && weekdays.length > 0 && new Set(weekdays).size === weekdays.length && weekdays.every((weekday) => EVERY_WEEKDAY.includes(weekday));
}

// Habits saved before they could be set to certain weekdays are due every day.
function normalizeHabit(habit) {
  const weekdays = habit.weekdays === undefined ? EVERY_WEEKDAY : [...habit.weekdays].sort((a, b) => a - b);
  return { id: habit.id, name: habit.name, archived: habit.archived ?? false, weekdays };
}

// An option is an emotion or tag a check-in can pick, or an activity a day can log.
function collectOptionErrors(option, where) {
  if (!isObject(option)) return [`${where}: expected an object, got "${JSON.stringify(option)}".`];
  const errors = [];
  if (!isNonEmptyText(option.id)) errors.push(`${where}: id "${option.id}" is not text.`);
  // An empty name is allowed: it can be saved mid-edit, while the name is being retyped.
  if (typeof option.name !== 'string') errors.push(`${where}: name "${option.name}" is not text.`);
  if (option.archived !== undefined && typeof option.archived !== 'boolean')
    errors.push(`${where}: archived "${option.archived}" is not true or false.`);
  return errors;
}

function normalizeOption(option) {
  return { id: option.id, name: option.name, archived: option.archived ?? false };
}

// Emotions and tags also have a tone. Neutral is left out, so ones never graded stay as they were saved.
function collectTonedOptionErrors(option, where) {
  const errors = collectOptionErrors(option, where);
  if (isObject(option) && option.tone !== undefined && !TONES.includes(option.tone))
    errors.push(`${where}: tone "${option.tone}" is not positive, neutral or negative.`);
  return errors;
}

function normalizeTonedOption(saved) {
  const option = normalizeOption(saved);
  return saved.tone === 'positive' || saved.tone === 'negative' ? { ...option, tone: saved.tone } : option;
}

// A day keeps its valid entries; each invalid entry is reported and dropped on its own.
function parseDay(date, day, habitIds, optionIds, activityIds, errors) {
  if (!isIsoDate(date)) {
    errors.push(`${date}: "${date}" is not a date in YYYY-MM-DD format.`);
    return null;
  }
  if (!isObject(day)) {
    errors.push(`${date}: expected an object, got "${JSON.stringify(day)}".`);
    return null;
  }
  const checkIns = parseList(
    day.checkIns,
    `${date} checkIns`,
    errors,
    (checkIn, where) => collectCheckInErrors(checkIn, where, optionIds),
    stamped(normalizeCheckIn),
  );
  const habitsDone = [];
  if (day.habitsDone !== undefined && !Array.isArray(day.habitsDone)) errors.push(`${date}: habitsDone "${day.habitsDone}" is not a list.`);
  for (const savedDone of Array.isArray(day.habitsDone) ? day.habitsDone : []) {
    const done = parseHabitDone(savedDone, `${date}: habitsDone`, habitIds, errors);
    if (done) habitsDone.push(done);
  }
  const activitiesDone = parseList(
    day.activitiesDone,
    `${date} activitiesDone`,
    errors,
    (done, where) => collectActivityDoneErrors(done, where, activityIds),
    stamped(normalizeActivityDone),
  );
  const gratitude = parseOptionalText(day.gratitude, `${date}: gratitude`, errors);
  const success = parseOptionalText(day.success, `${date}: success`, errors);
  let parsed = { checkIns, habitsDone, activitiesDone, gratitude, success };
  parsed = withUpdatedAt(parsed, 'gratitudeUpdatedAt', day.gratitudeUpdatedAt);
  return withUpdatedAt(parsed, 'successUpdatedAt', day.successUpdatedAt);
}

function collectActivityDoneErrors(done, where, activityIds) {
  if (!isObject(done)) return [`${where}: expected an object, got "${JSON.stringify(done)}".`];
  const errors = [];
  if (!isNonEmptyText(done.id)) errors.push(`${where}: id "${done.id}" is not text.`);
  if (!activityIds.has(done.activityId)) errors.push(`${where}: activity "${done.activityId}" is not the id of an activity.`);
  if (!TIME_PATTERN.test(done.time)) errors.push(`${where}: time "${done.time}" is not a time in HH:MM format.`);
  if (done.note !== undefined && typeof done.note !== 'string') errors.push(`${where}: note "${done.note}" is not text.`);
  return errors;
}

function normalizeActivityDone(done) {
  return { id: done.id, activityId: done.activityId, time: done.time, note: done.note ?? '' };
}

// Data saved before a habit's tick kept its time holds just the habit's id; those ticks get time null.
function parseHabitDone(savedDone, where, habitIds, errors) {
  const done = typeof savedDone === 'string' ? { habitId: savedDone, time: null } : savedDone;
  if (!isObject(done)) {
    errors.push(`${where}: expected a habit's id or { habitId, time }, got "${JSON.stringify(savedDone)}".`);
    return null;
  }
  const time = done.time ?? null;
  const entryErrors = [];
  if (!habitIds.has(done.habitId)) entryErrors.push(`${where} "${done.habitId}" is not the id of a habit.`);
  if (time !== null && !TIME_PATTERN.test(time)) entryErrors.push(`${where} "${done.habitId}": time "${time}" is not a time in HH:MM format.`);
  errors.push(...entryErrors);
  return entryErrors.length === 0 ? withUpdatedAt({ habitId: done.habitId, time }, 'updatedAt', done.updatedAt) : null;
}

function parseOptionalText(text, where, errors) {
  if (text === undefined) return '';
  if (typeof text === 'string') return text;
  errors.push(`${where} "${text}" is not text.`);
  return '';
}

function collectCheckInErrors(checkIn, where, optionIds) {
  if (!isObject(checkIn)) return [`${where}: expected an object, got "${JSON.stringify(checkIn)}".`];
  const errors = [];
  if (!isNonEmptyText(checkIn.id)) errors.push(`${where}: id "${checkIn.id}" is not text.`);
  if (!TIME_PATTERN.test(checkIn.time)) errors.push(`${where}: time "${checkIn.time}" is not a time in HH:MM format.`);
  if (!MOOD_LEVELS.includes(checkIn.mood)) errors.push(`${where}: mood "${checkIn.mood}" is not one of ${MOOD_LEVELS.join(', ')}.`);
  errors.push(...collectPickedOptionErrors(checkIn.emotions, optionIds.emotions, 'emotions', 'emotion', where));
  errors.push(...collectPickedOptionErrors(checkIn.tags, optionIds.tags, 'tags', 'tag', where));
  if (checkIn.note !== undefined && typeof checkIn.note !== 'string') errors.push(`${where}: note "${checkIn.note}" is not text.`);
  return errors;
}

function collectPickedOptionErrors(pickedIds, optionIds, field, singular, where) {
  if (pickedIds === undefined) return [];
  if (!Array.isArray(pickedIds)) return [`${where}: ${field} "${pickedIds}" is not a list.`];
  const article = /^[aeiou]/.test(singular) ? 'an' : 'a';
  return pickedIds.filter((id) => !optionIds.has(id)).map((id) => `${where}: ${singular} "${id}" is not the id of ${article} ${singular}.`);
}

function normalizeCheckIn(checkIn) {
  return {
    id: checkIn.id,
    time: checkIn.time,
    mood: checkIn.mood,
    emotions: checkIn.emotions ?? [],
    tags: checkIn.tags ?? [],
    note: checkIn.note ?? '',
  };
}

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyText(value) {
  return typeof value === 'string' && value.trim() !== '';
}
