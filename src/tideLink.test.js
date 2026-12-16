import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { closeScryDatabase } from './storage.js';
import { WrongPassphraseError, deriveKey, encryptDocument, newSalt } from './sync/crypto.js';
import { predictCycles } from './tide/cycle.js';
import {
  NothingInTideError,
  cycleOn,
  forgetTideLink,
  linkTide,
  loadTideLink,
  moodByPhase,
  reduceTideDocument,
  refreshTide,
  saveTideLink,
} from './tideLink.js';

const TODAY = '2026-12-16';
const SETTINGS = { cycleLength: 28, periodLength: 5, lutealLength: 14 };

// Periods starting 1 Oct, 27 Oct, 19 Nov and 13 Dec (ongoing today).
function tideLogs() {
  const logs = {};
  for (const [start, days] of [['2026-10-01', 5], ['2026-10-27', 4], ['2026-11-19', 3], ['2026-12-13', 4]]) {
    for (let i = 0; i < days; i++) {
      const date = new Date(Date.parse(start) + i * 86400000).toISOString().slice(0, 10);
      logs[date] = { flow: 'medium', ovulationTest: null };
    }
  }
  return logs;
}

const prediction = predictCycles(tideLogs(), SETTINGS, TODAY);

beforeEach(() => {
  closeScryDatabase();
  globalThis.indexedDB = new IDBFactory();
});

describe('reduceTideDocument', () => {
  it('keeps only bleeding, ovulation tests and cycle settings', () => {
    const reduced = reduceTideDocument({
      logs: {
        '2026-12-13': { flow: 'heavy', cramps: 2, symptoms: ['migraine'], notes: 'private', unprotectedSex: true },
        '2026-12-01': { flow: 'none', ovulationTest: 'positive', libido: 'high' },
        '2026-12-02': { flow: 'none', notes: 'only a note' },
        'not a date': { flow: 'heavy' },
      },
      settings: { cycleLength: 26, periodLength: 400, lutealLength: 12, updatedAt: 5 },
      tombstones: { 'log:2026-01-01': 1 },
    });
    expect(reduced).toEqual({
      logs: {
        '2026-12-13': { flow: 'heavy', ovulationTest: null },
        '2026-12-01': { flow: 'none', ovulationTest: 'positive' },
      },
      settings: { cycleLength: 26, periodLength: 5, lutealLength: 12 },
    });
  });

  it('refuses something that is not a Tide document', () => {
    expect(() => reduceTideDocument({ days: {} })).toThrow();
  });
});

describe('cycleOn', () => {
  it('is null before the first logged period', () => {
    expect(cycleOn('2026-09-15', prediction)).toBeNull();
  });

  it('gives the cycle day and phase of each day', () => {
    expect(cycleOn('2026-12-14', prediction)).toEqual({ cycleDay: 2, phase: 'menstrual', isPeriod: true, isPredictedPeriod: false });
    // The cycle from 19 Nov ended on 12 Dec: ovulation 14 days before the next period, on 29 Nov.
    expect(cycleOn('2026-11-25', prediction).phase).toBe('follicular');
    expect(cycleOn('2026-11-28', prediction).phase).toBe('ovulatory');
    expect(cycleOn('2026-11-30', prediction).phase).toBe('ovulatory');
    expect(cycleOn('2026-12-01', prediction).phase).toBe('luteal');
    expect(cycleOn('2026-12-12', prediction)).toMatchObject({ cycleDay: 24, phase: 'luteal' });
  });

  it('marks the next period as expected', () => {
    const next = prediction.nextPeriod.start;
    expect(cycleOn(next, prediction)).toMatchObject({ cycleDay: 1, phase: 'menstrual', isPeriod: false, isPredictedPeriod: true });
  });

  it('guesses no phase inside a gap too long to be one cycle', () => {
    const logs = { '2026-01-01': { flow: 'heavy', ovulationTest: null }, '2026-06-01': { flow: 'heavy', ovulationTest: null } };
    const gapPrediction = predictCycles(logs, SETTINGS, TODAY);
    expect(cycleOn('2026-03-01', gapPrediction)).toBeNull();
    expect(cycleOn('2026-06-01', gapPrediction)).toMatchObject({ cycleDay: 1, phase: 'menstrual' });
  });
});

describe('moodByPhase', () => {
  const checkIn = (mood) => ({ id: `c${mood}`, time: '12:00', mood, emotions: [], tags: [], note: '' });
  const day = (...moods) => ({ checkIns: moods.map(checkIn), habitsDone: [], activitiesDone: [], gratitude: '', success: '' });

  it('averages each day with a check-in by the phase it falls in', () => {
    const days = {
      '2026-12-14': day(2, 4),
      '2026-12-15': day(2),
      '2026-11-25': day(5),
      '2026-12-05': day(1),
      '2026-12-06': { ...day(), gratitude: 'no check-in' },
      '2026-09-01': day(5),
    };
    expect(moodByPhase(days, prediction, '2026-11-01', TODAY)).toEqual([
      { phase: 'menstrual', dayCount: 2, averageMood: 2.5 },
      { phase: 'follicular', dayCount: 1, averageMood: 5 },
      { phase: 'ovulatory', dayCount: 0, averageMood: null },
      { phase: 'luteal', dayCount: 1, averageMood: 1 },
    ]);
  });
});

describe('linking', () => {
  async function tideDocument(passphrase, document) {
    const salt = newSalt();
    const key = await deriveKey(passphrase, salt);
    return { version: 3, envelope: await encryptDocument(key, salt, document, 'tide') };
  }
  const document = { logs: { '2026-12-13': { flow: 'heavy', notes: 'private' } }, settings: SETTINGS };

  it("links with Tide's passphrase and reads a reduced copy", async () => {
    const remote = await tideDocument('tide passphrase', document);
    const { link, copy } = await linkTide('tide passphrase', remote);
    expect(copy.logs).toEqual({ '2026-12-13': { flow: 'heavy', ovulationTest: null } });
    expect(copy.fetchedAt).toBeTypeOf('number');
    expect((await refreshTide(link, remote)).logs).toEqual(copy.logs);
  });

  it('refuses a wrong passphrase, and nothing synced in Tide', async () => {
    const remote = await tideDocument('tide passphrase', document);
    await expect(linkTide('scry passphrase', remote)).rejects.toBeInstanceOf(WrongPassphraseError);
    await expect(linkTide('tide passphrase', null)).rejects.toBeInstanceOf(NothingInTideError);
  });

  it("will not read a Scry document as Tide's", async () => {
    const salt = newSalt();
    const key = await deriveKey('same passphrase', salt);
    const scry = { version: 1, envelope: await encryptDocument(key, salt, document, 'scry') };
    await expect(linkTide('same passphrase', scry)).rejects.toBeInstanceOf(WrongPassphraseError);
  });

  it('keeps the link on this device until it is forgotten', async () => {
    expect(await loadTideLink()).toBeNull();
    const { link, copy } = await linkTide('tide passphrase', await tideDocument('tide passphrase', document));
    await saveTideLink(link, copy);
    const stored = await loadTideLink();
    expect(stored.copy).toEqual(copy);
    expect(stored.link.key).toBeDefined();
    await forgetTideLink();
    expect(await loadTideLink()).toBeNull();
  });
});
