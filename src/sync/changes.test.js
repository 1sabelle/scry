import { describe, expect, it } from 'vitest';
import { EMPTY_DATA } from '../storage.js';
import { recordChanges, stampEverything } from './changes.js';

const DATE = '2026-12-01';
const checkIn = (id, mood, extra = {}) => ({ id, time: '09:00', mood, emotions: [], tags: [], note: '', ...extra });
const dayWith = (change) => ({ checkIns: [], habitsDone: [], activitiesDone: [], gratitude: '', success: '', ...change });
const withDay = (data, day) => ({ ...data, days: { ...data.days, [DATE]: day } });

describe('recordChanges', () => {
  it('stamps an added check-in and leaves the others alone', () => {
    const first = checkIn('c1', 3);
    const before = withDay(EMPTY_DATA, dayWith({ checkIns: [first] }));
    const after = recordChanges(before, withDay(before, dayWith({ checkIns: [first, checkIn('c2', 4)] })), 500);
    expect(after.days[DATE].checkIns).toEqual([first, { ...checkIn('c2', 4), updatedAt: 500 }]);
  });

  it('records a deleted check-in, and a whole day removed, as tombstones', () => {
    const before = withDay(EMPTY_DATA, dayWith({ checkIns: [checkIn('c1', 3)], habitsDone: [{ habitId: 'h1', time: null }], gratitude: 'tea' }));
    const after = recordChanges(before, { ...before, days: {} }, 700);
    expect(after.tombstones).toEqual({
      'checkIn:c1': 700,
      [`habitDone:${DATE}:h1`]: 700,
      [`line:${DATE}:gratitude`]: 700,
    });
  });

  it('stamps a line with its own time, and a tick again after unticking clears its tombstone', () => {
    let data = withDay(EMPTY_DATA, dayWith({ habitsDone: [{ habitId: 'h1', time: '08:00' }] }));
    data = recordChanges(data, withDay(data, { ...data.days[DATE], habitsDone: [], gratitude: 'sun' }), 100);
    expect(data.days[DATE].gratitudeUpdatedAt).toBe(100);
    expect(data.days[DATE].successUpdatedAt).toBeUndefined();
    expect(data.tombstones).toEqual({ [`habitDone:${DATE}:h1`]: 100 });
    data = recordChanges(data, withDay(data, { ...data.days[DATE], habitsDone: [{ habitId: 'h1', time: '09:00' }] }), 200);
    expect(data.tombstones).toEqual({});
    expect(data.days[DATE].habitsDone).toEqual([{ habitId: 'h1', time: '09:00', updatedAt: 200 }]);
  });

  it('stamps only the check-ins whose content changed when Settings rebuilds every day', () => {
    const before = withDay(EMPTY_DATA, dayWith({ checkIns: [checkIn('c1', 3, { updatedAt: 1 }), checkIn('c2', 4, { emotions: ['sad'], updatedAt: 1 })] }));
    // As renaming "sad" into "calm" in Settings does: every check-in is a new object.
    const rebuilt = before.days[DATE].checkIns.map((c) => ({ ...c, emotions: c.emotions.map((id) => (id === 'sad' ? 'calm' : id)) }));
    const after = recordChanges(before, withDay(before, { ...before.days[DATE], checkIns: rebuilt }), 900);
    expect(after.days[DATE].checkIns.map((c) => c.updatedAt)).toEqual([1, 900]);
  });

  it('records a deleted habit, emotion, tag or activity, and stamps the start of day', () => {
    const calm = { id: 'calm', name: 'calm', archived: false };
    const sad = { id: 'sad', name: 'sad', archived: false };
    const before = { ...EMPTY_DATA, habits: [{ id: 'h1', name: 'Walk', archived: false }], emotions: [calm, sad] };
    const after = recordChanges(before, { ...before, habits: [], emotions: [sad], dayStartTime: '04:00' }, 300);
    expect(after.tombstones).toEqual({ 'habit:h1': 300, 'emotion:calm': 300 });
    expect(after.dayStartTimeUpdatedAt).toBe(300);
    expect(after.tags).toBe(before.tags);
  });

  it('stamps every unit when sync is first turned on', () => {
    const data = stampEverything(withDay(EMPTY_DATA, dayWith({ checkIns: [checkIn('c1', 3)] })), 50);
    expect(data.emotions.every((emotion) => emotion.updatedAt === 50)).toBe(true);
    expect(data.days[DATE]).toMatchObject({ gratitudeUpdatedAt: 50, successUpdatedAt: 50, checkIns: [{ updatedAt: 50 }] });
    expect(data.dayStartTimeUpdatedAt).toBe(50);
  });
});
