import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { EMPTY_DATA, LEGACY_EMOTIONS, LEGACY_TAGS, closeScryDatabase, forgetSyncKey, loadData, loadSyncKey, parseData, saveData, saveSyncKey } from './storage.js';

function memoryStorage(items = {}) {
  const map = new Map(Object.entries(items));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    items: () => Object.fromEntries(map),
  };
}

const oldData = { habits: [{ id: 'h1', name: 'Walk' }], dayStartTime: '04:00', days: { '2026-11-01': { checkIns: [], habitsDone: ['h1'], gratitude: 'tea' } } };

beforeEach(() => {
  closeScryDatabase();
  globalThis.indexedDB = new IDBFactory();
});

describe('loadData and saveData', () => {
  it('starts empty', async () => {
    expect(await loadData(memoryStorage())).toBe(EMPTY_DATA);
  });

  it('reads back what it saved', async () => {
    const data = parseData(oldData).data;
    expect(await saveData(data, memoryStorage())).toBe(true);
    expect(await loadData(memoryStorage())).toEqual(data);
  });

  it('moves data from localStorage into IndexedDB and keeps the old copy aside', async () => {
    const storage = memoryStorage({ 'scry.v1': JSON.stringify(oldData) });
    const data = await loadData(storage);
    expect(data.days['2026-11-01']).toMatchObject({ gratitude: 'tea', habitsDone: [{ habitId: 'h1', time: null }] });
    expect(data.dayStartTime).toBe('04:00');
    expect(storage.items()).toEqual({ 'scry.v1.migrated': JSON.stringify(oldData) });
    // The next load reads IndexedDB, even with localStorage now empty.
    expect(await loadData(memoryStorage())).toEqual(data);
  });

  it('leaves localStorage untouched when the copy fails', async () => {
    const storage = memoryStorage({ 'scry.v1': JSON.stringify(oldData) });
    const realOpen = indexedDB.open.bind(indexedDB);
    let opened;
    indexedDB.open = (...args) => {
      const request = realOpen(...args);
      request.addEventListener('success', () => {
        opened = request.result;
        opened.transaction = () => {
          throw new Error('disk full');
        };
      });
      return request;
    };
    const data = await loadData(storage).catch(() => 'threw');
    expect(storage.items()).toEqual({ 'scry.v1': JSON.stringify(oldData) });
    expect(data).not.toBe('threw');
  });

  it('falls back to localStorage when IndexedDB is not available', async () => {
    delete globalThis.indexedDB;
    const storage = memoryStorage({ 'scry.v1': JSON.stringify(oldData) });
    expect((await loadData(storage)).days['2026-11-01'].gratitude).toBe('tea');
    const data = parseData({ days: {} }).data;
    expect(await saveData(data, storage)).toBe(true);
    expect(JSON.parse(storage.getItem('scry.v1')).days).toEqual({});
  });

  it('keeps unreadable localStorage data aside', async () => {
    const storage = memoryStorage({ 'scry.v1': '{not json' });
    expect(await loadData(storage)).toBe(EMPTY_DATA);
    expect(storage.getItem('scry.v1.corrupt')).toBe('{not json');
    expect(storage.getItem('scry.v1')).toBe('{not json');
  });
});

describe('sync key', () => {
  it('stores a key that cannot be read out, and forgets it', async () => {
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const salt = new Uint8Array([1, 2, 3]);
    await saveSyncKey({ key, salt });
    const stored = await loadSyncKey();
    expect(stored.salt).toEqual(salt);
    expect(stored.key.extractable).toBe(false);
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: new Uint8Array(12) }, stored.key, new Uint8Array([1]));
    await forgetSyncKey();
    expect(await loadSyncKey()).toBeUndefined();
  });
});


const habit = { id: 'h1', name: 'Walk', archived: false, weekdays: [0, 1, 2, 3, 4, 5, 6] };

describe('parseData', () => {
  it('keeps valid data and fills in optional fields', () => {
    const { data, errors } = parseData({
      habits: [{ id: 'h1', name: 'Walk' }],
      days: {
        '2026-11-20': {
          checkIns: [{ id: 'c1', time: '08:30', mood: 4 }],
          habitsDone: ['h1'],
        },
      },
    });
    expect(errors).toEqual([]);
    expect(data.habits).toEqual([habit]);
    expect(data.dayStartTime).toBe('00:00');
    expect(data.tags).toEqual(LEGACY_TAGS);
    expect(data.activities).toEqual([]);
    expect(data.days['2026-11-20']).toEqual({
      checkIns: [{ id: 'c1', time: '08:30', mood: 4, emotions: [], tags: [], note: '' }],
      habitsDone: [{ habitId: 'h1', time: null }],
      activitiesDone: [],
      gratitude: '',
      success: '',
    });
  });

  it('drops the journal, prompts and reflection prompts of data saved while the journal existed', () => {
    const { data, errors } = parseData({
      habits: [{ id: 'h1', name: 'Walk', reflectionPrompt: 'How was it?' }],
      prompts: [{ id: 'p1', text: 'Why?' }],
      days: {
        '2026-11-20': { checkIns: [], habitsDone: ['h1'], journal: [{ id: 'j1', time: '21:00', text: 'Nice day' }] },
        '2026-11-21': { checkIns: [], habitsDone: [], journal: [{ id: 'j2', time: '21:00', text: 'Only words' }] },
      },
    });
    expect(errors).toEqual([]);
    expect(data).toEqual({
      habits: [habit],
      emotions: LEGACY_EMOTIONS,
      tags: LEGACY_TAGS,
      activities: [],
      dayStartTime: '00:00',
      days: { '2026-11-20': { checkIns: [], habitsDone: [{ habitId: 'h1', time: null }], activitiesDone: [], gratitude: '', success: '' } },
      tombstones: {},
    });
  });

  it('reports every problem in one pass and keeps the valid entries', () => {
    const { data, errors } = parseData({
      habits: [habit],
      days: {
        '2026-02-30': { checkIns: [] },
        '2026-11-20': {
          checkIns: [
            { id: 'c1', time: '25:00', mood: 9, emotions: ['smug'] },
            { id: 'c2', time: '09:00', mood: 3 },
          ],
          habitsDone: [{ habitId: 'h1', time: '07:15' }, 'gone', { habitId: 'h1', time: '7am' }],
        },
      },
    });
    expect(errors).toEqual([
      '2026-02-30: "2026-02-30" is not a date in YYYY-MM-DD format.',
      '2026-11-20 checkIns[0]: time "25:00" is not a time in HH:MM format.',
      '2026-11-20 checkIns[0]: mood "9" is not one of 1, 2, 3, 4, 5.',
      '2026-11-20 checkIns[0]: emotion "smug" is not the id of an emotion.',
      '2026-11-20: habitsDone "gone" is not the id of a habit.',
      '2026-11-20: habitsDone "h1": time "7am" is not a time in HH:MM format.',
    ]);
    expect(data.days['2026-11-20'].checkIns.map((checkIn) => checkIn.id)).toEqual(['c2']);
    expect(data.days['2026-11-20'].habitsDone).toEqual([{ habitId: 'h1', time: '07:15' }]);
  });

  it('keeps the weekdays a habit is due, in order, and rejects any that are not weekdays', () => {
    const { data, errors } = parseData({
      habits: [{ id: 'h1', name: 'Floss', weekdays: [4, 0] }, { id: 'h2', name: 'Run', weekdays: [] }, { id: 'h3', name: 'Swim', weekdays: [7] }],
      days: {},
    });
    expect(data.habits).toEqual([{ id: 'h1', name: 'Floss', archived: false, weekdays: [0, 4] }]);
    expect(errors).toEqual([
      'habits[1]: weekdays "[]" is not a list of different weekdays, 0 for Monday to 6 for Sunday.',
      'habits[2]: weekdays "[7]" is not a list of different weekdays, 0 for Monday to 6 for Sunday.',
    ]);
  });

  it('gives data saved before emotions were editable the emotions it picked from then', () => {
    const { data, errors } = parseData({ days: { '2026-11-20': { checkIns: [{ id: 'c1', time: '08:00', mood: 3, emotions: ['calm'] }] } } });
    expect(errors).toEqual([]);
    expect(data.emotions).toEqual(LEGACY_EMOTIONS);
    expect(data.days['2026-11-20'].checkIns[0].emotions).toEqual(['calm']);
  });

  it('checks check-in emotions against the saved emotions', () => {
    const { data, errors } = parseData({
      emotions: [{ id: 'e1', name: 'cosy' }],
      days: { '2026-11-20': { checkIns: [{ id: 'c1', time: '08:00', mood: 3, emotions: ['e1'] }, { id: 'c2', time: '09:00', mood: 3, emotions: ['calm'] }] } },
    });
    expect(errors).toEqual(['2026-11-20 checkIns[1]: emotion "calm" is not the id of an emotion.']);
    expect(data.emotions).toEqual([{ id: 'e1', name: 'cosy', archived: false }]);
    expect(data.days['2026-11-20'].checkIns.map((checkIn) => checkIn.id)).toEqual(['c1']);
  });

  it('keeps a day that only has a gratitude, and checks tags and the start of day', () => {
    const { data, errors } = parseData({
      dayStartTime: '4am',
      tags: [{ id: 't1', name: 'migraine' }],
      days: {
        '2026-11-20': { gratitude: 'Sunshine', success: 7 },
        '2026-11-21': { checkIns: [{ id: 'c1', time: '08:00', mood: 3, tags: ['t1', 'work'] }] },
      },
    });
    expect(errors).toEqual([
      'dayStartTime: "4am" is not a time in HH:MM format, so the day starts at 00:00.',
      '2026-11-20: success "7" is not text.',
      '2026-11-21 checkIns[0]: tag "work" is not the id of a tag.',
    ]);
    expect(data.dayStartTime).toBe('00:00');
    expect(data.days).toEqual({ '2026-11-20': { checkIns: [], habitsDone: [], activitiesDone: [], gratitude: 'Sunshine', success: '' } });
  });

  it("keeps an emotion's or tag's tone, leaves neutral out, and reports an unknown one", () => {
    const { data, errors } = parseData({
      emotions: [{ id: 'e1', name: 'lugn', tone: 'positive' }, { id: 'e2', name: 'ängslig', tone: 'negative' }],
      tags: [
        { id: 't1', name: 'med familj', tone: 'positive' },
        { id: 't2', name: 'jobb', tone: 'neutral' },
        { id: 't3', name: 'migraine', tone: 'negative' },
        { id: 't4', name: 'ältar', tone: 'sad' },
      ],
      days: {},
    });
    expect(errors).toEqual(['tags[3]: tone "sad" is not positive, neutral or negative.']);
    expect(data.emotions).toEqual([
      { id: 'e1', name: 'lugn', archived: false, tone: 'positive' },
      { id: 'e2', name: 'ängslig', archived: false, tone: 'negative' },
    ]);
    expect(data.tags).toEqual([
      { id: 't1', name: 'med familj', archived: false, tone: 'positive' },
      { id: 't2', name: 'jobb', archived: false },
      { id: 't3', name: 'migraine', archived: false, tone: 'negative' },
    ]);
  });

  it('turns the activities of data saved before tags existed into tags', () => {
    const { data, errors } = parseData({
      activities: [{ id: 'a1', name: 'med familj' }],
      days: { '2026-11-20': { checkIns: [{ id: 'c1', time: '08:00', mood: 3, activities: ['a1'] }] } },
    });
    expect(errors).toEqual([]);
    expect(data.tags).toEqual([{ id: 'a1', name: 'med familj', archived: false }]);
    expect(data.activities).toEqual([]);
    expect(data.days['2026-11-20'].checkIns[0].tags).toEqual(['a1']);
  });

  it('gives data saved before activities were editable the tags it picked from then', () => {
    const { data, errors } = parseData({ days: { '2026-11-20': { checkIns: [{ id: 'c1', time: '08:00', mood: 3, activities: ['work'] }] } } });
    expect(errors).toEqual([]);
    expect(data.tags).toEqual(LEGACY_TAGS);
    expect(data.days['2026-11-20'].checkIns[0].tags).toEqual(['work']);
  });

  it('keeps the valid activities done and reports the rest', () => {
    const { data, errors } = parseData({
      tags: [],
      activities: [{ id: 'a1', name: 'reading' }],
      days: {
        '2026-11-20': {
          activitiesDone: [
            { id: 'd1', activityId: 'a1', time: '21:00', note: 'A chapter' },
            { id: 'd2', activityId: 'a1', time: '22:15' },
            { id: 'd3', activityId: 'gone', time: '9pm', note: 4 },
          ],
        },
      },
    });
    expect(errors).toEqual([
      '2026-11-20 activitiesDone[2]: activity "gone" is not the id of an activity.',
      '2026-11-20 activitiesDone[2]: time "9pm" is not a time in HH:MM format.',
      '2026-11-20 activitiesDone[2]: note "4" is not text.',
    ]);
    expect(data.days['2026-11-20'].activitiesDone).toEqual([
      { id: 'd1', activityId: 'a1', time: '21:00', note: 'A chapter' },
      { id: 'd2', activityId: 'a1', time: '22:15', note: '' },
    ]);
  });

  it('drops days left with nothing valid', () => {
    const { data } = parseData({ days: { '2026-11-20': { checkIns: [{ id: 'c1', time: '08:00', mood: 0 }] } } });
    expect(data.days).toEqual({});
  });

  it('rejects data without days', () => {
    expect(() => parseData({ logs: {} })).toThrow('Expected an object with a "days" field.');
  });

  it('keeps the times and tombstones sync needs, and drops invalid ones', () => {
    const { data, errors } = parseData({
      habits: [{ id: 'h1', name: 'Walk', updatedAt: 5 }, { id: 'h2', name: 'Read', updatedAt: -1 }],
      dayStartTime: '04:00',
      dayStartTimeUpdatedAt: 7,
      days: {
        '2026-11-20': {
          checkIns: [{ id: 'c1', time: '08:30', mood: 4, updatedAt: 9 }],
          habitsDone: [{ habitId: 'h1', time: null, updatedAt: 3 }],
          gratitude: 'tea',
          gratitudeUpdatedAt: 4,
          successUpdatedAt: 'soon',
        },
      },
      tombstones: { 'checkIn:c9': 10, 'line:2026-11-19:success': 11, 'nonsense': 12, 'tag:x': 'later' },
    });
    expect(data.habits).toEqual([{ ...habit, updatedAt: 5 }, { ...habit, id: 'h2', name: 'Read' }]);
    expect(data.dayStartTimeUpdatedAt).toBe(7);
    expect(data.days['2026-11-20']).toMatchObject({ gratitudeUpdatedAt: 4, checkIns: [{ updatedAt: 9 }], habitsDone: [{ updatedAt: 3 }] });
    expect(data.days['2026-11-20'].successUpdatedAt).toBeUndefined();
    expect(data.tombstones).toEqual({ 'checkIn:c9': 10, 'line:2026-11-19:success': 11 });
    expect(errors).toHaveLength(2);
  });
});
