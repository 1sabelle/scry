import { addDays, daysBetween } from './dates.js';
import { EMPTY_DAY, averageMood, isActivityDone, isHabitDone, isHabitScheduled } from './days.js';

// Fewer days than this on either side and a mood comparison says more about chance than the habit or activity.
export const MIN_DAYS_TO_COMPARE = 3;

// The timeframes patterns can be viewed over, ending today. All time has no fixed length.
export const TIMEFRAMES = [
  { id: 'week', label: 'Past week', dayCount: 7 },
  { id: 'month', label: 'Past month', dayCount: 30 },
  { id: '3-months', label: 'Past 3 months', dayCount: 91 },
  { id: '6-months', label: 'Past 6 months', dayCount: 182 },
  { id: 'year', label: 'Past year', dayCount: 365 },
  { id: 'all-time', label: 'All time', dayCount: null },
];

// How many days the timeframe covers, ending `today`. All time reaches back to the first logged day.
export function timeframeDayCount(timeframe, days, today) {
  if (timeframe.dayCount !== null) return timeframe.dayCount;
  const firstLoggedDate = Object.keys(days).sort()[0];
  return firstLoggedDate ? Math.max(daysBetween(firstLoggedDate, today) + 1, 1) : 1;
}

// The `dayCount` days ending `today`, split into periods few enough to show side by side:
// single days up to three months, weeks up to a year, 30-day stretches beyond that.
// Each period is a list of dates, oldest first; the oldest period reaches back past the
// timeframe's start rather than being cut short.
export function periodsEnding(today, dayCount) {
  const periodLength = dayCount <= 91 ? 1 : dayCount <= 366 ? 7 : 30;
  const periodCount = Math.ceil(dayCount / periodLength);
  const firstDate = addDays(today, -(periodCount * periodLength - 1));
  return Array.from({ length: periodCount }, (_, period) =>
    Array.from({ length: periodLength }, (_, i) => addDays(firstDate, period * periodLength + i)),
  );
}

// The median mood across all check-ins on the given dates, or null. The median keeps one
// awful check-in from dragging a good stretch into the middle.
export function medianMoodOn(days, dates) {
  const moods = dates.flatMap((date) => (days[date]?.checkIns ?? []).map((checkIn) => checkIn.mood)).sort((a, b) => a - b);
  if (moods.length === 0) return null;
  const middle = Math.floor(moods.length / 2);
  return moods.length % 2 === 1 ? moods[middle] : (moods[middle - 1] + moods[middle]) / 2;
}

// A median strictly between low and good is neutral: shown grey, so the good and bad stretches stand out.
export function isNeutralMood(medianMood) {
  return medianMood > 2 && medianMood < 4;
}

// How many days in a row, ending today, `isKept(day)` holds for. A today that isn't kept yet
// doesn't break the streak: it counts back from yesterday until the day is over.
// Days `isScheduled(date)` rules out are passed over: they neither break the streak nor add to it.
export function streakEnding(days, today, isKept, isScheduled = () => true) {
  const isKeptOn = (date) => isKept(days[date] ?? EMPTY_DAY);
  let streak = 0;
  for (let date = isKeptOn(today) ? today : addDays(today, -1); ; date = addDays(date, -1)) {
    if (!isScheduled(date)) continue;
    if (!isKeptOn(date)) return streak;
    streak++;
  }
}

// How often a habit is done on the days it is due: the share of them it was done since the first one it was,
// up to today, and how many of them in today's month it was done. A habit never done on one of them has no share.
export function habitFrequency(days, habit, today) {
  const doneDates = Object.keys(days).filter((date) => date <= today && isHabitScheduled(habit, date) && isHabitDone(days[date], habit.id));
  if (doneDates.length === 0) return { firstDoneDate: null, shareOfDaysDone: null, doneDaysThisMonth: 0 };
  const firstDoneDate = doneDates.reduce((earliest, date) => (date < earliest ? date : earliest));
  const thisMonth = today.slice(0, 7);
  return {
    firstDoneDate,
    shareOfDaysDone: doneDates.length / countScheduledDates(habit, firstDoneDate, today),
    doneDaysThisMonth: doneDates.filter((date) => date.startsWith(thisMonth)).length,
  };
}

function countScheduledDates(habit, firstDate, lastDate) {
  let count = 0;
  for (let i = 0; i <= daysBetween(firstDate, lastDate); i++) if (isHabitScheduled(habit, addDays(firstDate, i))) count++;
  return count;
}

// For each active habit: the average mood on days it was done versus days it was not.
// Only days the habit is due with a check-in from `since` on count, starting from the first day the habit
// was done, so days before you started a habit don't count against it.
export function compareMoodByHabit(days, habits, since) {
  return habits
    .filter((habit) => !habit.archived)
    .map((habit) => ({
      habit,
      ...compareMoodWhenDone(days, since, (day) => isHabitDone(day, habit.id), (date) => isHabitScheduled(habit, date)),
    }));
}

// The same comparison for each active activity done at least once from `since` on.
export function compareMoodByActivity(days, activities, since) {
  return activities
    .filter((activity) => !activity.archived)
    .map((activity) => ({ activity, ...compareMoodWhenDone(days, since, (day) => isActivityDone(day, activity.id)) }))
    .filter((comparison) => comparison.doneCount > 0);
}

function compareMoodWhenDone(days, since, isDoneOn, isScheduled = () => true) {
  const datesWithMood = Object.keys(days).filter((date) => date >= since && isScheduled(date) && averageMood(days[date]) !== null).sort();
  const firstDoneOn = datesWithMood.find((date) => isDoneOn(days[date]));
  const comparedDates = firstDoneOn ? datesWithMood.filter((date) => date >= firstDoneOn) : [];
  const doneMoods = [];
  const skippedMoods = [];
  for (const date of comparedDates) {
    const mood = averageMood(days[date]);
    if (isDoneOn(days[date])) doneMoods.push(mood);
    else skippedMoods.push(mood);
  }
  return {
    doneCount: doneMoods.length,
    skippedCount: skippedMoods.length,
    moodWhenDone: mean(doneMoods),
    moodWhenSkipped: mean(skippedMoods),
    hasEnoughDays: doneMoods.length >= MIN_DAYS_TO_COMPARE && skippedMoods.length >= MIN_DAYS_TO_COMPARE,
  };
}

// How often each emotion was picked in check-ins over the `dayCount` days ending `today`, most frequent first.
export function countEmotions(days, emotions, today, dayCount) {
  const counts = new Map();
  for (let i = 0; i < dayCount; i++) {
    for (const checkIn of days[addDays(today, -i)]?.checkIns ?? []) {
      for (const emotionId of checkIn.emotions) counts.set(emotionId, (counts.get(emotionId) ?? 0) + 1);
    }
  }
  return emotions
    .filter((emotion) => counts.has(emotion.id))
    .map((emotion) => ({ emotion, count: counts.get(emotion.id) }))
    .sort((a, b) => b.count - a.count);
}

// For each tag picked in check-ins over the `dayCount` days ending `today`: how often,
// and the average mood of those check-ins. Most picked first.
export function moodByTag(days, tags, today, dayCount) {
  const moodsByTagId = new Map();
  for (let i = 0; i < dayCount; i++) {
    for (const checkIn of days[addDays(today, -i)]?.checkIns ?? []) {
      for (const tagId of checkIn.tags) moodsByTagId.set(tagId, [...(moodsByTagId.get(tagId) ?? []), checkIn.mood]);
    }
  }
  return tags
    .filter((tag) => moodsByTagId.has(tag.id))
    .map((tag) => ({ tag, count: moodsByTagId.get(tag.id).length, averageMood: mean(moodsByTagId.get(tag.id)) }))
    .sort((a, b) => b.count - a.count);
}

// The average mood across all check-ins over the `dayCount` days ending `today`, or null.
export function averageMoodOver(days, today, dayCount) {
  const moods = [];
  for (let i = 0; i < dayCount; i++) for (const checkIn of days[addDays(today, -i)]?.checkIns ?? []) moods.push(checkIn.mood);
  return mean(moods);
}

function mean(values) {
  return values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;
}
