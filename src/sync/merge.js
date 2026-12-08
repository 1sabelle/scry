import { isEmptyDay, sortByTimeOfDay } from '../days.js';
import { DAY_ENTRIES, LINE_FIELDS, LISTS, combineTombstones, lineTombstone } from './changes.js';

// Combines this device's data with another copy, unit by unit (see changes.js for the units). For each unit the
// copy with the later updatedAt wins; a tombstone removes it when at least as recent as its newest edit.
// Afterwards, references to removed habits, emotions, tags and activities are dropped, the same way deleting one
// in Settings removes it everywhere: a habit deleted on one device and ticked on another stays deleted.
//
// The result does not depend on which side is local, so two devices merging the same copies end up identical.
export function mergeData(local, remote) {
  const tombstones = combineTombstones(local.tombstones, remote.tombstones);
  const start = newerValue(
    { value: local.dayStartTime, updatedAt: local.dayStartTimeUpdatedAt ?? 0 },
    { value: remote.dayStartTime, updatedAt: remote.dayStartTimeUpdatedAt ?? 0 },
  );
  const merged = { dayStartTime: start.value, tombstones };
  if (start.updatedAt) merged.dayStartTimeUpdatedAt = start.updatedAt;
  for (const { field, kind } of LISTS) {
    merged[field] = mergeEntries(local[field], remote[field], (item) => item.id, (item) => `${kind}:${item.id}`, tombstones);
  }

  merged.days = {};
  const dates = [...new Set([...Object.keys(local.days), ...Object.keys(remote.days)])].sort();
  for (const date of dates) {
    const ours = local.days[date];
    const theirs = remote.days[date];
    const day = {};
    for (const { field, keyOf, tombstoneOf } of DAY_ENTRIES) {
      day[field] = mergeEntries(ours?.[field] ?? [], theirs?.[field] ?? [], keyOf, (entry) => tombstoneOf(date, entry), tombstones);
    }
    day.checkIns = sortByTimeOfDay(day.checkIns, merged.dayStartTime);
    day.activitiesDone = sortByTimeOfDay(day.activitiesDone, merged.dayStartTime);
    for (const field of LINE_FIELDS) {
      const line = mergeLine(ours, theirs, field, tombstones[lineTombstone(date, field)]);
      day[field] = line.value;
      if (line.updatedAt) day[`${field}UpdatedAt`] = line.updatedAt;
    }
    if (!isEmptyDay(day)) merged.days[date] = day;
  }
  return removeDanglingReferences(merged);
}

// Whether two copies hold the same data, whatever order their keys are in.
export function sameData(first, second) {
  return stableStringify(first) === stableStringify(second);
}

// Both sides' entries, newer edit winning, in this device's order with the other side's new ones after.
function mergeEntries(ours, theirs, keyOf, tombstoneOf, tombstones) {
  const byKey = new Map();
  for (const entry of [...ours, ...theirs]) byKey.set(keyOf(entry), newer(byKey.get(keyOf(entry)), entry));
  return [...byKey.values()].filter((entry) => {
    const deletedAt = tombstones[tombstoneOf(entry)];
    return deletedAt === undefined || (entry.updatedAt ?? 0) > deletedAt;
  });
}

function mergeLine(ours, theirs, field, deletedAt) {
  const sides = [ours, theirs].filter(Boolean).map((day) => ({ value: day[field] ?? '', updatedAt: day[`${field}UpdatedAt`] ?? 0 }));
  const line = sides.reduce((best, side) => newerValue(best, side), { value: '', updatedAt: 0 });
  if (deletedAt !== undefined && deletedAt >= line.updatedAt) return { value: '', updatedAt: deletedAt };
  return line;
}

function removeDanglingReferences(data) {
  const known = (list) => new Set(list.map((item) => item.id));
  const habitIds = known(data.habits);
  const emotionIds = known(data.emotions);
  const tagIds = known(data.tags);
  const activityIds = known(data.activities);
  const days = {};
  for (const [date, day] of Object.entries(data.days)) {
    const cleaned = {
      ...day,
      checkIns: day.checkIns.map((checkIn) => {
        const emotions = checkIn.emotions.filter((id) => emotionIds.has(id));
        const tags = checkIn.tags.filter((id) => tagIds.has(id));
        return emotions.length === checkIn.emotions.length && tags.length === checkIn.tags.length ? checkIn : { ...checkIn, emotions, tags };
      }),
      habitsDone: day.habitsDone.filter((done) => habitIds.has(done.habitId)),
      activitiesDone: day.activitiesDone.filter((done) => activityIds.has(done.activityId)),
    };
    if (!isEmptyDay(cleaned)) days[date] = cleaned;
  }
  return { ...data, days };
}

function newer(first, second) {
  if (first === undefined) return second;
  if (second === undefined) return first;
  const firstTime = first.updatedAt ?? 0;
  const secondTime = second.updatedAt ?? 0;
  if (firstTime !== secondTime) return firstTime > secondTime ? first : second;
  // Same time on both devices: pick by content, so both devices make the same choice.
  return stableStringify(first) >= stableStringify(second) ? first : second;
}

function newerValue(first, second) {
  if (first.updatedAt !== second.updatedAt) return first.updatedAt > second.updatedAt ? first : second;
  return stableStringify(first.value) >= stableStringify(second.value) ? first : second;
}

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.keys(value)
      .sort()
      .filter((key) => value[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}
