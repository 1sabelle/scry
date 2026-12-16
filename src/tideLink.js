// Shows Tide's cycle in Scry. Scry only reads Tide's synced document, never writes it: it is decrypted with Tide's
// sync passphrase, entered once on this device, and only what cycle prediction needs is kept (each day's flow and
// ovulation test, and the cycle settings). See sync/docs/app-links-spec.md.
import { averageMood } from './days.js';
import { idbDelete, idbGet, idbPut } from './idb.js';
import { openScryDatabase } from './storage.js';
import { decryptDocument, deriveKey, fromBase64 } from './sync/crypto.js';
import { DEFAULT_SETTINGS, findCycleContaining } from './tide/cycle.js';
import { addDays, daysBetween, isIsoDate } from './tide/dates.js';

export const TIDE_APP = 'tide';
export const PHASES = ['menstrual', 'follicular', 'ovulatory', 'luteal'];
const FLOWS = ['none', 'spotting', 'light', 'medium', 'heavy'];
const OVULATION_TEST_RESULTS = ['negative', 'positive'];
// As in Tide's cycle.js: the ovulatory phase is the possible ovulation days and one day either side.
const OVULATORY_DAYS_AROUND_OVULATION = 1;
// As in Tide: a longer gap between periods is most likely missed logs, so no phase is guessed inside it.
const MAX_PLAUSIBLE_CYCLE_LENGTH = 60;
const STORE_KEY = 'tide';

export class NothingInTideError extends Error {
  constructor() {
    super('Tide has nothing synced yet.');
    this.name = 'NothingInTideError';
  }
}

// The part of Tide's document Scry keeps: days with bleeding or an ovulation test, and the cycle settings.
export function reduceTideDocument(document) {
  if (typeof document !== 'object' || document === null || typeof document.logs !== 'object' || document.logs === null) {
    throw new Error('This is not a Tide document.');
  }
  const logs = {};
  for (const [date, log] of Object.entries(document.logs)) {
    if (!isIsoDate(date) || typeof log !== 'object' || log === null) continue;
    const flow = FLOWS.includes(log.flow) ? log.flow : 'none';
    const ovulationTest = OVULATION_TEST_RESULTS.includes(log.ovulationTest) ? log.ovulationTest : null;
    if (flow !== 'none' || ovulationTest !== null) logs[date] = { flow, ovulationTest };
  }
  const settings = { ...DEFAULT_SETTINGS };
  for (const name of Object.keys(DEFAULT_SETTINGS)) {
    const value = document.settings?.[name];
    if (Number.isInteger(value) && value > 0 && value <= 90) settings[name] = value;
  }
  return { logs, settings };
}

// Links this device to Tide with Tide's passphrase. remote is Tide's stored document from the sync API.
// A wrong passphrase throws WrongPassphraseError.
export async function linkTide(passphrase, remote) {
  if (!remote) throw new NothingInTideError();
  const salt = fromBase64(remote.envelope.salt);
  const key = await deriveKey(passphrase, salt);
  const copy = await readTide(key, remote);
  return { link: { key, salt }, copy };
}

// A fresh copy of Tide's data with the key this device already has.
export async function refreshTide(link, remote) {
  if (!remote) throw new NothingInTideError();
  return readTide(link.key, remote);
}

async function readTide(key, remote) {
  return { ...reduceTideDocument(await decryptDocument(key, remote.envelope, TIDE_APP)), fetchedAt: Date.now() };
}

export async function loadTideLink() {
  const db = await openScryDatabase();
  const link = await idbGet(db, 'keys', STORE_KEY);
  if (!link) return null;
  return { link, copy: (await idbGet(db, 'data', STORE_KEY)) ?? null };
}

export async function saveTideLink(link, copy) {
  const db = await openScryDatabase();
  await idbPut(db, 'keys', STORE_KEY, link);
  await idbPut(db, 'data', STORE_KEY, copy);
}

export async function saveTideCopy(copy) {
  await idbPut(await openScryDatabase(), 'data', STORE_KEY, copy);
}

export async function forgetTideLink() {
  const db = await openScryDatabase();
  await idbDelete(db, 'keys', STORE_KEY);
  await idbDelete(db, 'data', STORE_KEY);
}

// Where `date` falls in the cycle Tide predicts, or null before the first logged period or inside a gap too long to
// be a real cycle (logged period days still count). isPeriod is a logged period day; isPredictedPeriod an expected
// one that is not logged yet.
export function cycleOn(date, prediction) {
  const cycle = findCycleContaining(date, prediction);
  if (!cycle) return null;
  const isWithin = (start, end) => date >= start && date <= end;
  const isPeriod = prediction.periods.some((period) => isWithin(period.start, period.end));
  // Also a current cycle that has run this long, as when Tide has not been used for a while.
  if (!isPeriod && daysBetween(cycle.start, cycle.nextStartLatest) > MAX_PLAUSIBLE_CYCLE_LENGTH) return null;
  const isPredictedPeriod = !isPeriod && cycle.predictedPeriod !== null && isWithin(cycle.predictedPeriod.start, cycle.predictedPeriod.end);
  return {
    cycleDay: daysBetween(cycle.start, date) + 1,
    phase: phaseOn(date, cycle, isPeriod || isPredictedPeriod),
    isPeriod,
    isPredictedPeriod,
  };
}

function phaseOn(date, cycle, isMenstrual) {
  if (isMenstrual) return 'menstrual';
  if (date < addDays(cycle.ovulationEarliest, -OVULATORY_DAYS_AROUND_OVULATION)) return 'follicular';
  if (date <= addDays(cycle.ovulationLatest, OVULATORY_DAYS_AROUND_OVULATION)) return 'ovulatory';
  return 'luteal';
}

// For each phase: how many days with a check-in from `since` up to `today` fall in it, and their average mood
// (each day's own average, as the habit and activity comparisons use).
export function moodByPhase(days, prediction, since, today) {
  const moodsByPhase = new Map(PHASES.map((phase) => [phase, []]));
  for (const [date, day] of Object.entries(days)) {
    if (date < since || date > today) continue;
    const mood = averageMood(day);
    const phase = mood === null ? null : cycleOn(date, prediction)?.phase;
    if (phase) moodsByPhase.get(phase).push(mood);
  }
  return PHASES.map((phase) => {
    const moods = moodsByPhase.get(phase);
    return {
      phase,
      dayCount: moods.length,
      averageMood: moods.length === 0 ? null : moods.reduce((sum, mood) => sum + mood, 0) / moods.length,
    };
  });
}
