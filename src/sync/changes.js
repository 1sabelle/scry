// Stamps what changed between two versions of the app's data, so sync can tell which device's copy is newer.
// Every user edit goes through here; data that arrives from sync does not, so it keeps the times it came with.
//
// The units, each with its own updatedAt, and the tombstone recorded when one is removed:
//   a habit, emotion, tag or activity          habit:<id>, emotion:<id>, tag:<id>, activity:<id>
//   a check-in, a logged activity              checkIn:<id>, activityDone:<id>
//   a habit tick (by date and habit)           habitDone:<date>:<habitId>
//   grateful for / daily success (by date)     line:<date>:gratitude, line:<date>:success
//   start of day                               (never removed)
// Lines keep their time beside them (gratitudeUpdatedAt, successUpdatedAt), as does dayStartTimeUpdatedAt.
// Clearing a line is recorded as a tombstone too, because a day left empty is not stored at all.

export const LISTS = [
  { field: 'habits', kind: 'habit' },
  { field: 'emotions', kind: 'emotion' },
  { field: 'tags', kind: 'tag' },
  { field: 'activities', kind: 'activity' },
];
export const LINE_FIELDS = ['gratitude', 'success'];

// How each kind of entry in a day is told apart, and the tombstone it leaves.
export const DAY_ENTRIES = [
  { field: 'checkIns', keyOf: (checkIn) => checkIn.id, tombstoneOf: (date, checkIn) => `checkIn:${checkIn.id}` },
  { field: 'activitiesDone', keyOf: (done) => done.id, tombstoneOf: (date, done) => `activityDone:${done.id}` },
  { field: 'habitsDone', keyOf: (done) => done.habitId, tombstoneOf: (date, done) => `habitDone:${date}:${done.habitId}` },
];

const NO_DAY = { checkIns: [], habitsDone: [], activitiesDone: [], gratitude: '', success: '' };

export function lineTombstone(date, field) {
  return `line:${date}:${field}`;
}

export function recordChanges(previous, next, now) {
  if (next === previous) return previous;
  const tombstones = combineTombstones(previous.tombstones, next.tombstones);
  const result = { ...next, tombstones };
  for (const { field, kind } of LISTS) {
    result[field] = stampEntries(previous[field] ?? [], next[field] ?? [], (item) => item.id, (item) => `${kind}:${item.id}`, tombstones, now);
  }
  result.days = stampDays(previous.days, next.days, tombstones, now);
  if (previous.dayStartTime !== next.dayStartTime) result.dayStartTimeUpdatedAt = now;
  return result;
}

function stampDays(previousDays, nextDays, tombstones, now) {
  const days = {};
  for (const date of new Set([...Object.keys(previousDays), ...Object.keys(nextDays)])) {
    const before = previousDays[date];
    const after = nextDays[date];
    if (after === before) {
      if (after) days[date] = after;
      continue;
    }
    const was = before ?? NO_DAY;
    const is = after ?? NO_DAY;
    const day = { ...is };
    for (const { field, keyOf, tombstoneOf } of DAY_ENTRIES) {
      day[field] = stampEntries(was[field], is[field], keyOf, (entry) => tombstoneOf(date, entry), tombstones, now);
    }
    for (const field of LINE_FIELDS) {
      if (was[field] === is[field]) continue;
      day[`${field}UpdatedAt`] = now;
      if (is[field].trim() === '') tombstones[lineTombstone(date, field)] = now;
      else delete tombstones[lineTombstone(date, field)];
    }
    if (after) days[date] = day;
  }
  return days;
}

// Entries whose content is unchanged keep their time; others are stamped. Entries no longer there leave a tombstone.
// Content is compared, not just the object: renaming or merging an emotion in Settings rebuilds every check-in,
// and only the ones that picked it should count as edited.
function stampEntries(before, after, keyOf, tombstoneOf, tombstones, now) {
  const beforeByKey = new Map(before.map((entry) => [keyOf(entry), entry]));
  let changed = before.length !== after.length;
  const stamped = after.map((entry) => {
    const previous = beforeByKey.get(keyOf(entry));
    if (previous === entry) return entry;
    changed = true;
    if (previous && sameContent(previous, entry)) return previous;
    delete tombstones[tombstoneOf(entry)];
    return { ...entry, updatedAt: now };
  });
  const afterKeys = new Set(after.map(keyOf));
  for (const entry of before) if (!afterKeys.has(keyOf(entry))) tombstones[tombstoneOf(entry)] = now;
  return changed ? stamped : after;
}

function sameContent(first, second) {
  const { updatedAt: _first, ...firstContent } = first;
  const { updatedAt: _second, ...secondContent } = second;
  return JSON.stringify(firstContent) === JSON.stringify(secondContent);
}

// Every unit stamped now: used when sync is first turned on, so this device's data wins on the server.
export function stampEverything(data, now) {
  const stamp = (entry) => ({ ...entry, updatedAt: now });
  const result = { ...data, dayStartTimeUpdatedAt: now };
  for (const { field } of LISTS) result[field] = data[field].map(stamp);
  result.days = Object.fromEntries(
    Object.entries(data.days).map(([date, day]) => {
      const stampedDay = { ...day };
      for (const { field } of DAY_ENTRIES) stampedDay[field] = day[field].map(stamp);
      for (const field of LINE_FIELDS) stampedDay[`${field}UpdatedAt`] = now;
      return [date, stampedDay];
    }),
  );
  return result;
}

// Keeps the later deletion time for each key.
export function combineTombstones(first = {}, second = {}) {
  const combined = { ...first };
  for (const [key, deletedAt] of Object.entries(second)) combined[key] = Math.max(combined[key] ?? 0, deletedAt);
  return combined;
}
