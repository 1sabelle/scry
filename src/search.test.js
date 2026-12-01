import { describe, expect, it } from 'vitest';
import { searchWriting } from './search.js';

describe('searchWriting', () => {
  const days = {
    '2026-11-25': {
      checkIns: [{ id: 'c1', time: '09:00', mood: 3, emotions: [], tags: [], note: 'Coffee with Sam' }],
      habitsDone: [],
      activitiesDone: [{ id: 'd1', activityId: 'a1', time: '15:00', note: 'Walked to the coffee shop' }],
      gratitude: 'Good coffee',
      success: '',
    },
    '2026-11-26': {
      checkIns: [{ id: 'c2', time: '20:00', mood: 4, emotions: [], tags: [], note: 'Quiet evening' }],
      habitsDone: [],
      activitiesDone: [],
      gratitude: '',
      success: 'Skipped the coffee',
    },
  };

  it('finds notes, gratitudes and successes ignoring case, newest day first', () => {
    expect(searchWriting(days, 'COFFEE')).toEqual([
      { id: '2026-11-26-success', date: '2026-11-26', label: 'Daily success', text: 'Skipped the coffee' },
      { id: 'c1', date: '2026-11-25', label: '09:00', text: 'Coffee with Sam' },
      { id: 'd1', date: '2026-11-25', label: '15:00', text: 'Walked to the coffee shop' },
      { id: '2026-11-25-gratitude', date: '2026-11-25', label: 'Grateful for', text: 'Good coffee' },
    ]);
  });

  it('finds nothing for a blank query', () => {
    expect(searchWriting(days, '  ')).toEqual([]);
  });
});
