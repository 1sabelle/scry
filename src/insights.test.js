import { describe, expect, it } from 'vitest';
import {
  TIMEFRAMES,
  averageMoodOver,
  compareMoodByActivity,
  compareMoodByHabit,
  habitFrequency,
  countEmotions,
  isNeutralMood,
  medianMoodOn,
  moodByTag,
  periodsEnding,
  streakEnding,
  timeframeDayCount,
} from './insights.js';

const walk = { id: 'walk', name: 'Walk', archived: false, weekdays: [0, 1, 2, 3, 4, 5, 6] };
// Due on Mondays and Fridays only.
const floss = { id: 'floss', name: 'Floss', archived: false, weekdays: [0, 4] };

function day(mood, habitsDone = [], emotions = [], tags = [], activitiesDone = []) {
  return {
    checkIns: [{ id: `c${mood}`, time: '12:00', mood, emotions, tags, note: '' }],
    habitsDone: habitsDone.map((habitId) => ({ habitId, time: '12:00' })),
    activitiesDone: activitiesDone.map((activityId) => ({ id: `${activityId}-done`, activityId, time: '12:00', note: '' })),
    gratitude: '',
    success: '',
  };
}

describe('compareMoodByHabit', () => {
  it('compares mood on done and skipped days from the first day the habit was done', () => {
    const days = {
      '2026-11-01': day(1), // before the habit started: ignored
      '2026-11-02': day(5, ['walk']),
      '2026-11-03': day(4, ['walk']),
      '2026-11-04': day(2),
      '2026-11-05': day(3, ['walk']),
      '2026-11-06': day(2),
      '2026-11-07': day(2),
    };
    const [comparison] = compareMoodByHabit(days, [walk], '2026-01-01');
    expect(comparison).toMatchObject({ doneCount: 3, skippedCount: 3, moodWhenDone: 4, moodWhenSkipped: 2, hasEnoughDays: true });
  });

  it('ignores days before the timeframe starts', () => {
    const days = { '2026-11-01': day(5, ['walk']), '2026-11-02': day(1) };
    const [comparison] = compareMoodByHabit(days, [walk], '2026-11-02');
    expect(comparison).toMatchObject({ doneCount: 0, skippedCount: 0 });
  });

  it('says when there are too few days to compare', () => {
    const [comparison] = compareMoodByHabit({ '2026-11-02': day(5, ['walk']) }, [walk], '2026-01-01');
    expect(comparison.hasEnoughDays).toBe(false);
  });

  it('leaves out archived habits', () => {
    expect(compareMoodByHabit({}, [{ ...walk, archived: true }], '2026-01-01')).toEqual([]);
  });

  it('compares only the days the habit is due', () => {
    const days = {
      '2026-11-02': day(5, ['floss']), // Monday
      '2026-11-03': day(1), // Tuesday, not due: ignored
      '2026-11-04': day(4, ['floss']), // Wednesday, not due: ignored though done
      '2026-11-06': day(2), // Friday, skipped
    };
    const [comparison] = compareMoodByHabit(days, [floss], '2026-01-01');
    expect(comparison).toMatchObject({ doneCount: 1, skippedCount: 1, moodWhenDone: 5, moodWhenSkipped: 2 });
  });
});

describe('compareMoodByActivity', () => {
  const reading = { id: 'reading', name: 'reading', archived: false };

  it('compares mood on days with and without the activity, from the first day it was done', () => {
    const days = {
      '2026-11-01': day(1),
      '2026-11-02': day(5, [], [], [], ['reading', 'reading']),
      '2026-11-03': day(2),
    };
    const [comparison] = compareMoodByActivity(days, [reading], '2026-01-01');
    expect(comparison).toMatchObject({ activity: reading, doneCount: 1, skippedCount: 1, moodWhenDone: 5, moodWhenSkipped: 2, hasEnoughDays: false });
  });

  it('leaves out activities not done in the timeframe', () => {
    expect(compareMoodByActivity({ '2026-11-01': day(3, [], [], [], ['reading']) }, [reading], '2026-11-02')).toEqual([]);
  });
});

describe('periodsEnding', () => {
  it('uses single days up to three months', () => {
    const periods = periodsEnding('2026-11-26', 7);
    expect(periods).toHaveLength(7);
    expect(periods[0]).toEqual(['2026-11-20']);
    expect(periods.at(-1)).toEqual(['2026-11-26']);
  });

  it('uses weeks ending today up to a year, reaching back to fill the oldest week', () => {
    const periods = periodsEnding('2026-11-26', 365);
    expect(periods).toHaveLength(53);
    expect(periods.every((dates) => dates.length === 7)).toBe(true);
    expect(periods.at(-1).at(-1)).toBe('2026-11-26');
  });

  it('uses 30-day stretches beyond a year', () => {
    const periods = periodsEnding('2026-11-26', 400);
    expect(periods).toHaveLength(14);
    expect(periods[0]).toHaveLength(30);
  });
});

describe('timeframeDayCount', () => {
  const allTime = TIMEFRAMES.find((timeframe) => timeframe.id === 'all-time');

  it('uses the fixed length of a timeframe', () => {
    expect(timeframeDayCount(TIMEFRAMES[0], {}, '2026-11-26')).toBe(7);
  });

  it('reaches back to the first logged day for all time', () => {
    expect(timeframeDayCount(allTime, { '2026-11-20': day(3), '2026-11-24': day(3) }, '2026-11-26')).toBe(7);
  });
});

describe('countEmotions and averageMoodOver', () => {
  const days = {
    '2026-11-26': day(4, [], ['calm', 'tired']),
    '2026-11-25': day(2, [], ['tired']),
    '2026-11-01': day(1, [], ['sad']),
  };

  it('counts emotions within the window, most frequent first', () => {
    const calm = { id: 'calm', name: 'calm', archived: false };
    const tired = { id: 'tired', name: 'worn out', archived: true };
    expect(countEmotions(days, [calm, tired], '2026-11-26', 7)).toEqual([
      { emotion: tired, count: 2 },
      { emotion: calm, count: 1 },
    ]);
  });

  it('takes the median mood across all check-ins on the given dates', () => {
    expect(medianMoodOn(days, ['2026-11-25', '2026-11-26'])).toBe(3);
    expect(medianMoodOn({ ...days, '2026-11-24': day(5) }, ['2026-11-24', '2026-11-25', '2026-11-26'])).toBe(4);
    expect(medianMoodOn(days, ['2026-11-24'])).toBeNull();
  });

  it('counts a median strictly between low and good as neutral', () => {
    expect([2, 2.5, 3, 3.5, 4].map(isNeutralMood)).toEqual([false, true, true, true, false]);
  });

  it('averages mood within the window', () => {
    expect(averageMoodOver(days, '2026-11-26', 7)).toBe(3);
    expect(averageMoodOver({}, '2026-11-26', 7)).toBeNull();
  });
});

describe('streakEnding', () => {
  const checkedIn = (logged) => logged.checkIns.length > 0;
  const days = { '2026-11-23': day(3), '2026-11-24': day(3), '2026-11-25': day(3) };

  it('counts back from yesterday while today is not done yet', () => {
    expect(streakEnding(days, '2026-11-26', checkedIn)).toBe(3);
  });

  it('includes today once it is done', () => {
    expect(streakEnding({ ...days, '2026-11-26': day(3) }, '2026-11-26', checkedIn)).toBe(4);
  });

  it('is zero after a missed yesterday', () => {
    expect(streakEnding(days, '2026-11-27', checkedIn)).toBe(0);
  });

  it('passes over days that are not scheduled, done or not', () => {
    const flossed = (logged) => logged.habitsDone.some((done) => done.habitId === 'floss');
    const isFlossDay = (date) => floss.weekdays.includes((new Date(date).getUTCDay() + 6) % 7);
    // Fri 13, Mon 16 and Fri 20 Nov done; Wed 18 done too, but not a flossing day; today is Sun 22.
    const flossDays = { '2026-11-13': day(3, ['floss']), '2026-11-16': day(3, ['floss']), '2026-11-18': day(3, ['floss']), '2026-11-20': day(3, ['floss']) };
    expect(streakEnding(flossDays, '2026-11-22', flossed, isFlossDay)).toBe(3);
    // Monday 23 is not done yet, so it does not break the streak; Tuesday 24 it has.
    expect(streakEnding(flossDays, '2026-11-23', flossed, isFlossDay)).toBe(3);
    expect(streakEnding(flossDays, '2026-11-24', flossed, isFlossDay)).toBe(0);
  });
});

describe('moodByTag', () => {
  it('averages the mood of check-ins with each tag, most picked first', () => {
    const work = { id: 'work', name: 'work', archived: false };
    const friends = { id: 'friends', name: 'friends', archived: false };
    const reading = { id: 'reading', name: 'reading', archived: false };
    const days = {
      '2026-11-26': day(4, [], [], ['work', 'friends']),
      '2026-11-25': day(2, [], [], ['work']),
      '2026-11-01': day(1, [], [], ['reading']),
    };
    expect(moodByTag(days, [work, friends, reading], '2026-11-26', 7)).toEqual([
      { tag: work, count: 2, averageMood: 3 },
      { tag: friends, count: 1, averageMood: 4 },
    ]);
  });
});

describe('habitFrequency', () => {
  const days = { '2026-10-30': day(3, ['walk']), '2026-11-01': day(3, ['walk']), '2026-11-02': day(3), '2026-11-03': day(3, ['walk']) };

  it('shares the days done since the first day done, and counts the days done this month', () => {
    expect(habitFrequency(days, walk, '2026-11-03')).toEqual({ firstDoneDate: '2026-10-30', shareOfDaysDone: 3 / 5, doneDaysThisMonth: 2 });
  });

  it('has no share for a habit never done', () => {
    expect(habitFrequency(days, { ...walk, id: 'read' }, '2026-11-03')).toEqual({ firstDoneDate: null, shareOfDaysDone: null, doneDaysThisMonth: 0 });
  });

  it('counts only the days the habit is due', () => {
    // Mon 2 and Fri 6 Nov done, Mon 9 missed, Wed 4 done but not due; today is Tue 10.
    const flossDays = { '2026-11-02': day(3, ['floss']), '2026-11-04': day(3, ['floss']), '2026-11-06': day(3, ['floss']) };
    expect(habitFrequency(flossDays, floss, '2026-11-10')).toEqual({ firstDoneDate: '2026-11-02', shareOfDaysDone: 2 / 3, doneDaysThisMonth: 2 });
  });
});
