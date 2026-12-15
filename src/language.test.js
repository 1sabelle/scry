import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { KIND_NOUNS, MESSAGES } from './language.js';

const SOURCE_DIR = new URL('.', import.meta.url);

// Every key passed to t('...') as plain text anywhere in the app.
function keysUsedInSource() {
  const keys = new Set();
  for (const file of readdirSync(SOURCE_DIR, { recursive: true })) {
    if (!/\.jsx?$/.test(file) || file.endsWith('.test.js')) continue;
    for (const match of readFileSync(new URL(file, SOURCE_DIR), 'utf8').matchAll(/\bt\('([^']+)'/g)) keys.add(match[1]);
  }
  return keys;
}

describe('language', () => {
  it('has the same messages, taking the same values, in every language', () => {
    const [english, ...others] = Object.values(MESSAGES);
    for (const other of others) {
      expect(Object.keys(other).sort()).toEqual(Object.keys(english).sort());
      const shape = (message) => (typeof message === 'function' ? `takes ${message.length}` : typeof message);
      for (const key of Object.keys(english)) expect([key, shape(other[key])]).toEqual([key, shape(english[key])]);
    }
  });

  it('has the same words for emotions, tags and activities in every language', () => {
    const [english, ...others] = Object.values(KIND_NOUNS);
    for (const other of others) {
      expect(Object.keys(other).sort()).toEqual(Object.keys(english).sort());
      for (const kind of Object.keys(english)) expect(Object.keys(other[kind]).sort()).toEqual(Object.keys(english[kind]).sort());
    }
  });

  it('has a message for every key the app asks for', () => {
    const missing = [...keysUsedInSource()].filter((key) => !(key in MESSAGES.en));
    expect(missing).toEqual([]);
  });
});
