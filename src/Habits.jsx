import { PAST_DAY_TIME, isHabitDone, isHabitScheduled } from './days.js';
import { formatShort, nowTime } from './dates.js';
import { habitFrequency, streakEnding } from './insights.js';
import { t } from './language.js';

// A streak shows beside a habit from this many days in a row, when looking at today.
const MIN_STREAK_SHOWN = 2;

// Ticks off the selected day's habits, noting the time so the tick shows in the daily log. Habits are added and edited under Settings.
// A habit shows on the weekdays it is due, and on any other day it was ticked off anyway, so it can be unticked.
export default function Habits({ habits, days, today, isToday, date, day, onChange }) {
  const activeHabits = habits.filter((habit) => !habit.archived);
  const shownHabits = activeHabits.filter((habit) => isHabitScheduled(habit, date) || isHabitDone(day, habit.id));

  function toggle(habitId) {
    const habitsDone = isHabitDone(day, habitId)
      ? day.habitsDone.filter((done) => done.habitId !== habitId)
      : [...day.habitsDone, { habitId, time: isToday ? nowTime() : PAST_DAY_TIME }];
    onChange(habitsDone);
  }

  return (
    <fieldset className="habits">
      <legend>{t('habits.title')}</legend>
      {activeHabits.length === 0 ? (
        <p className="empty">{t('habits.none')}</p>
      ) : shownHabits.length === 0 ? (
        <p className="empty">{t('habits.noneDue')}</p>
      ) : (
        <div className="habit-list">
          {shownHabits.map((habit) => {
            const streak = streakEnding(days, today, (streakDay) => isHabitDone(streakDay, habit.id), (streakDate) => isHabitScheduled(habit, streakDate));
            const isDone = isHabitDone(day, habit.id);
            return (
              <button
                key={habit.id}
                className={`habit-row ${isDone ? 'on' : ''}`}
                aria-pressed={isDone}
                onClick={() => toggle(habit.id)}
              >
                <span className="habit-check" aria-hidden="true">{isDone ? '✓' : ''}</span>
                {habit.name}
                <HabitStats frequency={habitFrequency(days, habit, today)} streak={isToday && streak >= MIN_STREAK_SHOWN ? streak : null} />
              </button>
            );
          })}
        </div>
      )}
    </fieldset>
  );
}

// How often the habit is done, over all time and this month.
function HabitStats({ frequency, streak }) {
  const { firstDoneDate, shareOfDaysDone, doneDaysThisMonth } = frequency;
  if (shareOfDaysDone === null) return <span className="habit-stats">{t('habits.notDoneYet')}</span>;
  const percentDone = Math.round(shareOfDaysDone * 100);
  return (
    <span className="habit-stats" title={t('habits.frequency', percentDone, formatShort(firstDoneDate), doneDaysThisMonth)}>
      {streak !== null && `${t('habits.streak', streak)} · `}
      {t('percent', percentDone)} · {t('habits.thisMonth', doneDaysThisMonth)}
    </span>
  );
}
