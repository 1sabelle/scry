import { describe, expect, it } from 'vitest';
import { EMPTY_DATA } from '../storage.js';
import { mergeData, sameData } from './merge.js';

const DATE = '2026-12-01';
const checkIn = (id, time, mood, updatedAt, extra = {}) => ({ id, time, mood, emotions: [], tags: [], note: '', updatedAt, ...extra });
const dayWith = (change) => ({ checkIns: [], habitsDone: [], activitiesDone: [], gratitude: '', success: '', ...change });
const withDays = (days, extra = {}) => ({ ...EMPTY_DATA, days, ...extra });

describe('mergeData', () => {
  it('keeps check-ins added on both devices to the same day, in time order', () => {
    const phone = withDays({ [DATE]: dayWith({ checkIns: [checkIn('evening', '20:00', 4, 2)] }) });
    const laptop = withDays({ [DATE]: dayWith({ checkIns: [checkIn('morning', '08:00', 2, 1)] }) });
    expect(mergeData(phone, laptop).days[DATE].checkIns.map((c) => c.id)).toEqual(['morning', 'evening']);
  });

  it('takes the newer edit of the same check-in', () => {
    const phone = withDays({ [DATE]: dayWith({ checkIns: [checkIn('c1', '08:00', 2, 5)] }) });
    const laptop = withDays({ [DATE]: dayWith({ checkIns: [checkIn('c1', '08:00', 4, 9)] }) });
    expect(mergeData(phone, laptop).days[DATE].checkIns[0].mood).toBe(4);
    expect(mergeData(laptop, phone).days[DATE].checkIns[0].mood).toBe(4);
  });

  it('merges the gratitude and success lines of one day separately', () => {
    const phone = withDays({ [DATE]: dayWith({ gratitude: 'sun', gratitudeUpdatedAt: 3 }) });
    const laptop = withDays({ [DATE]: dayWith({ success: 'ran', successUpdatedAt: 4 }) });
    expect(mergeData(phone, laptop).days[DATE]).toMatchObject({ gratitude: 'sun', success: 'ran' });
  });

  it('removes a deleted check-in unless it was edited after the deletion', () => {
    const kept = withDays({ [DATE]: dayWith({ checkIns: [checkIn('c1', '08:00', 2, 5), checkIn('c2', '09:00', 3, 20)] }) });
    const deleter = withDays({}, { tombstones: { 'checkIn:c1': 10, 'checkIn:c2': 10 } });
    expect(mergeData(kept, deleter).days[DATE].checkIns.map((c) => c.id)).toEqual(['c2']);
  });

  it('clears a line cleared on another device, and drops a day left empty', () => {
    const phone = withDays({ [DATE]: dayWith({ gratitude: 'sun', gratitudeUpdatedAt: 3 }) });
    const laptop = withDays({}, { tombstones: { [`line:${DATE}:gratitude`]: 7 } });
    expect(mergeData(phone, laptop).days).toEqual({});
  });

  it('drops ticks and picks of a habit or emotion deleted on another device', () => {
    const habit = { id: 'h1', name: 'Walk', archived: false, updatedAt: 1 };
    const calm = { id: 'calm', name: 'calm', archived: false };
    const sad = { id: 'sad', name: 'sad', archived: false };
    const phone = withDays(
      { [DATE]: dayWith({ habitsDone: [{ habitId: 'h1', time: '08:00', updatedAt: 9 }], checkIns: [checkIn('c1', '08:00', 3, 9, { emotions: ['calm', 'sad'] })] }) },
      { habits: [habit], emotions: [calm, sad] },
    );
    const laptop = withDays({}, { emotions: [calm], tombstones: { 'habit:h1': 5, 'emotion:sad': 5 } });
    const merged = mergeData(phone, laptop);
    expect(merged.habits).toEqual([]);
    expect(merged.days[DATE].habitsDone).toEqual([]);
    expect(merged.days[DATE].checkIns[0].emotions).toEqual(['calm']);
  });

  it('takes the newer start of day and keeps an emotion added on either device', () => {
    const phone = withDays({}, { dayStartTime: '04:00', dayStartTimeUpdatedAt: 8, emotions: [...EMPTY_DATA.emotions, { id: 'x', name: 'wistful', archived: false, updatedAt: 8 }] });
    const laptop = withDays({}, { dayStartTime: '03:00', dayStartTimeUpdatedAt: 2 });
    const merged = mergeData(laptop, phone);
    expect(merged.dayStartTime).toBe('04:00');
    expect(merged.emotions.map((e) => e.name)).toContain('wistful');
  });

  it('gives both devices the same result whichever side is local', () => {
    const phone = withDays({ [DATE]: dayWith({ checkIns: [checkIn('c1', '08:00', 2, 5)], gratitude: 'a', gratitudeUpdatedAt: 5 }) });
    const laptop = withDays({ [DATE]: dayWith({ checkIns: [checkIn('c1', '08:00', 4, 5)], gratitude: 'b', gratitudeUpdatedAt: 5 }) });
    expect(sameData(mergeData(phone, laptop), mergeData(laptop, phone))).toBe(true);
  });

  it('leaves data that has never been synced unchanged when merged with nothing', () => {
    const data = withDays({ [DATE]: dayWith({ checkIns: [checkIn('c1', '08:00', 2, undefined)] }) });
    expect(sameData(mergeData(data, EMPTY_DATA), data)).toBe(true);
  });
});
