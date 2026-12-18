import { describe, expect, it } from 'vitest';
import { EMPTY_DAY, countPicks, findOptionByName, groupByTone, hasDailyLine, normaliseOptionName, sortByTimeOfDay, upsertById } from './days.js';

describe('hasDailyLine', () => {
  it('is true when gratitude or success is written, ignoring whitespace', () => {
    expect(hasDailyLine(EMPTY_DAY)).toBe(false);
    expect(hasDailyLine({ ...EMPTY_DAY, gratitude: '  ' })).toBe(false);
    expect(hasDailyLine({ ...EMPTY_DAY, gratitude: 'tea' })).toBe(true);
    expect(hasDailyLine({ ...EMPTY_DAY, success: 'ran' })).toBe(true);
  });
});

describe('upsertById', () => {
  it('orders entries through a day that starts after midnight', () => {
    const late = { id: 'late', time: '01:30' };
    const evening = { id: 'evening', time: '22:00' };
    const morning = { id: 'morning', time: '08:00' };
    expect(upsertById([late, evening], morning, '04:00').map((entry) => entry.id)).toEqual(['morning', 'evening', 'late']);
    expect(upsertById([late, evening], morning, '00:00').map((entry) => entry.id)).toEqual(['late', 'morning', 'evening']);
  });
});

describe('normaliseOptionName', () => {
  it('lowercases and tidies the spacing', () => {
    expect(normaliseOptionName('  Screen   Time ')).toBe('screen time');
  });
});

describe('findOptionByName', () => {
  const options = [{ id: 'a', name: 'happy' }, { id: 'b', name: 'Screen time' }];

  it('matches whatever the case or spacing', () => {
    expect(findOptionByName(options, 'Happy')?.id).toBe('a');
    expect(findOptionByName(options, ' screen  TIME')?.id).toBe('b');
  });

  it('returns null for a new name', () => {
    expect(findOptionByName(options, 'hap')).toBeNull();
  });
});

describe('countPicks', () => {
  it('counts each check-in that picked an option', () => {
    const checkIn = (emotions) => ({ emotions, tags: [] });
    const days = { '2026-11-01': { checkIns: [checkIn(['a', 'b']), checkIn(['a'])] }, '2026-11-02': { checkIns: [checkIn(['a'])] } };
    expect(countPicks(days, 'emotions')).toEqual(new Map([['a', 3], ['b', 1]]));
  });
});

describe('sortByTimeOfDay', () => {
  it('puts entries without a time first', () => {
    const entries = [{ time: '09:00' }, { time: null }, { time: '08:00' }];
    expect(sortByTimeOfDay(entries, '00:00').map((entry) => entry.time)).toEqual([null, '08:00', '09:00']);
  });
});

describe('groupByTone', () => {
  it('puts positive options first, then neutral (also never graded), then negative, each in the order given', () => {
    const options = [
      { id: 'a', tone: 'negative' },
      { id: 'b' },
      { id: 'c', tone: 'positive' },
      { id: 'd', tone: 'negative' },
      { id: 'e', tone: 'positive' },
    ];
    expect(groupByTone(options).map(({ tone, options }) => [tone, options.map((option) => option.id)])).toEqual([
      ['positive', ['c', 'e']],
      ['neutral', ['b']],
      ['negative', ['a', 'd']],
    ]);
  });

  it('leaves out tones with nothing in them', () => {
    expect(groupByTone([{ id: 'a', tone: 'negative' }]).map((group) => group.tone)).toEqual(['negative']);
  });
});
