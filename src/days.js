import { minutesOfDay, weekdayMondayFirst } from './dates.js';

// A day holds the mood check-ins, habits done, activities done, and one optional gratitude and success logged on that date.
// Days are stored by ISO date ("2026-11-26"); a day with nothing logged is not stored at all.
// A habit done is `{ habitId, time }`; ticks saved before their time was kept have time null.
// An activity done is `{ id, activityId, time, note }`; unlike a habit, the same activity can be done more than once a day.

// Check-ins, habits and activities logged on past days default to midday, since the real time is unknown.
export const PAST_DAY_TIME = '12:00';

export const MOODS = [
  { level: 1, label: 'awful' },
  { level: 2, label: 'low' },
  { level: 3, label: 'okay' },
  { level: 4, label: 'good' },
  { level: 5, label: 'great' },
];
export const MOOD_LEVELS = MOODS.map((mood) => mood.level);

// The emotions offered until the user edits the list. Their names double as ids, which is what
// check-ins stored before emotions became editable, so those check-ins still point at them.
export const DEFAULT_EMOTIONS = [
  'calm', 'content', 'grateful', 'hopeful', 'proud', 'excited', 'loved', 'focused',
  'tired', 'bored', 'lonely', 'anxious', 'stressed', 'overwhelmed', 'frustrated', 'sad',
].map((name) => ({ id: name, name, archived: false }));

// The tags offered until the user edits the list, picked on a check-in to say what was going on around it.
// They were called activities until activities became entries of their own, so their names double as ids too.
export const DEFAULT_TAGS = [
  'work', 'study', 'exercise', 'outdoors', 'friends', 'family', 'partner', 'rest', 'chores', 'reading', 'gaming', 'screen time',
].map((name) => ({ id: name, name, archived: false }));

// The two optional lines a day can hold beside its check-ins, by the day's field that stores each.
export const DAILY_LINES = [
  { field: 'gratitude', label: 'Grateful for', placeholder: 'One thing you are grateful for today' },
  { field: 'success', label: 'Daily success', placeholder: 'One thing that went well today' },
];

export const EMPTY_DAY = { checkIns: [], habitsDone: [], activitiesDone: [], gratitude: '', success: '' };

// Whether the day has a gratitude or success line written.
export function hasDailyLine(day) {
  return DAILY_LINES.some((line) => day[line.field].trim() !== '');
}

export function isEmptyDay(day) {
  return (
    day.checkIns.length === 0 &&
    day.habitsDone.length === 0 &&
    day.activitiesDone.length === 0 &&
    day.gratitude.trim() === '' &&
    day.success.trim() === ''
  );
}

// Emotions, tags and activities are typed freely, so "Happy " and "happy" name the same one. Names are kept in lowercase.
export function normaliseOptionName(text) {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

// The emotion, tag or activity with this name, whatever its case or spacing, or null.
export function findOptionByName(options, name) {
  const normalisedName = normaliseOptionName(name);
  return options.find((option) => normaliseOptionName(option.name) === normalisedName) ?? null;
}

// How many check-ins picked each emotion or tag, by its id. `optionsField` is "emotions" or "tags".
export function countPicks(days, optionsField) {
  const pickCounts = new Map();
  for (const day of Object.values(days))
    for (const checkIn of day.checkIns)
      for (const id of checkIn[optionsField]) pickCounts.set(id, (pickCounts.get(id) ?? 0) + 1);
  return pickCounts;
}

// How many times each activity was done, by its id.
export function countActivitiesDone(days) {
  const doneCounts = new Map();
  for (const day of Object.values(days)) for (const done of day.activitiesDone) doneCounts.set(done.activityId, (doneCounts.get(done.activityId) ?? 0) + 1);
  return doneCounts;
}

// A habit is due on the weekdays it lists, 0 for Monday to 6 for Sunday. A new habit is due every day.
export const EVERY_WEEKDAY = [0, 1, 2, 3, 4, 5, 6];

export function isHabitScheduled(habit, date) {
  return habit.weekdays.includes(weekdayMondayFirst(date));
}

export function isHabitDone(day, habitId) {
  return day?.habitsDone.some((done) => done.habitId === habitId) ?? false;
}

export function isActivityDone(day, activityId) {
  return day?.activitiesDone.some((done) => done.activityId === activityId) ?? false;
}

export function moodLabel(level) {
  return MOODS.find((mood) => mood.level === level)?.label;
}

// The mean mood of the day's check-ins, or null when there are none.
export function averageMood(day) {
  const checkIns = day?.checkIns ?? [];
  if (checkIns.length === 0) return null;
  return checkIns.reduce((sum, checkIn) => sum + checkIn.mood, 0) / checkIns.length;
}

// Replaces the entry with the same id, or adds it, keeping the list in order by time of day.
export function upsertById(list, entry, dayStartTime) {
  const others = list.filter((existing) => existing.id !== entry.id);
  return sortByTimeOfDay([...others, entry], dayStartTime);
}

// Entries in order through a day that starts at `dayStartTime`, so with "04:00" a 01:30 entry comes after the evening's.
// Entries without a time come first.
export function sortByTimeOfDay(entries, dayStartTime) {
  const minutesIntoDay = (time) =>
    time === null ? -1 : (minutesOfDay(time) - minutesOfDay(dayStartTime) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return [...entries].sort((a, b) => minutesIntoDay(a.time) - minutesIntoDay(b.time));
}

const MINUTES_PER_DAY = 24 * 60;

export function newId() {
  return crypto.randomUUID();
}
