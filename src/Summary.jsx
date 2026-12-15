import { averageMood, isHabitDone, isHabitScheduled, moodLabel } from './days.js';
import { averageMoodOver, streakEnding } from './insights.js';
import { formatDecimal, t } from './language.js';

// Streak lengths worth looking forward to; within a few days of one, the summary says so.
const STREAK_MILESTONES = [3, 7, 14, 30, 50, 75, 100, 150, 200, 300, 365];
const DAYS_TO_MILESTONE_SHOWN = 3;

function describeMood(mood) {
  return mood === null ? '-' : moodLabel(Math.round(mood));
}

// A nudge under the streak: the next milestone when it is close, or what keeps the streak going.
function describeStreak(streak, hasCheckedInToday) {
  if (streak === 0) return t('summary.startStreak');
  const nextMilestone = STREAK_MILESTONES.find((milestone) => milestone > streak);
  const daysToMilestone = nextMilestone - streak;
  if (daysToMilestone <= DAYS_TO_MILESTONE_SHOWN) return t('summary.daysToMilestone', daysToMilestone, nextMilestone);
  return hasCheckedInToday ? t('summary.checkedInToday') : t('summary.keepStreak');
}

export default function Summary({ data, today }) {
  const todayLog = data.days[today];
  const todayMood = averageMood(todayLog);
  const weekMood = averageMoodOver(data.days, today, 7);
  const activeHabits = data.habits.filter((habit) => !habit.archived);
  const habitsDueToday = activeHabits.filter((habit) => isHabitScheduled(habit, today));
  const habitsDoneToday = habitsDueToday.filter((habit) => isHabitDone(todayLog, habit.id)).length;
  const checkInCount = todayLog?.checkIns.length ?? 0;
  const checkInStreak = streakEnding(data.days, today, (day) => day.checkIns.length > 0);

  return (
    <section className="summary">
      <div className={`stat ${todayMood !== null ? `mood-${Math.round(todayMood)}` : ''}`}>
        <span className="label">{t('summary.today')}</span>
        <span className="value">{describeMood(todayMood)}</span>
        <span className="detail">{checkInCount === 0 ? t('summary.noCheckInsYet') : t('checkIns', checkInCount)}</span>
      </div>
      <div className={`stat ${weekMood !== null ? `mood-${Math.round(weekMood)}` : ''}`}>
        <span className="label">{t('summary.last7Days')}</span>
        <span className="value">{describeMood(weekMood)}</span>
        <span className="detail">{weekMood === null ? t('summary.nothingLogged') : t('summary.averageOf5', formatDecimal(weekMood))}</span>
      </div>
      <div className="stat streak">
        <span className="label">{t('summary.checkInStreak')}</span>
        <span className="value">{checkInStreak === 0 ? '-' : t('days', checkInStreak)}</span>
        <span className="detail">{describeStreak(checkInStreak, checkInCount > 0)}</span>
      </div>
      <div className="stat habits">
        <span className="label">{t('summary.habitsToday')}</span>
        <span className="value">{habitsDueToday.length === 0 ? '-' : t('summary.doneOf', habitsDoneToday, habitsDueToday.length)}</span>
        <span className="detail">{activeHabits.length === 0 ? t('summary.addHabits') : habitsDueToday.length === 0 ? t('summary.noneDueToday') : t('summary.done')}</span>
      </div>
    </section>
  );
}
