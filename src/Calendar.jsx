import { useState } from 'react';
import { MOOD_LEVELS, averageMood, hasDailyLine, moodLabel } from './days.js';
import { formatMonth, isoForYearMonthDay, weekdayMondayFirst, weekdayNames } from './dates.js';
import { t } from './language.js';
import { cycleOn } from './tideLink.js';

// prediction is Tide's cycle prediction when Scry is linked to Tide, or null.
export default function Calendar({ days, prediction, today, selectedDate, onSelect }) {
  const [shownMonth, setShownMonth] = useState(() => {
    const [year, month] = today.split('-').map(Number);
    return { year, monthIndex: month - 1 };
  });
  const { year, monthIndex } = shownMonth;
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const leadingBlanks = weekdayMondayFirst(isoForYearMonthDay(year, monthIndex, 1));
  const dates = Array.from({ length: daysInMonth }, (_, i) => isoForYearMonthDay(year, monthIndex, i + 1));

  function shiftMonth(delta) {
    const shifted = new Date(Date.UTC(year, monthIndex + delta, 1));
    setShownMonth({ year: shifted.getUTCFullYear(), monthIndex: shifted.getUTCMonth() });
  }

  return (
    <section className="calendar">
      <div className="calendar-nav">
        <button onClick={() => shiftMonth(-1)} aria-label={t('calendar.previousMonth')}>‹</button>
        <h2>{formatMonth(year, monthIndex)}</h2>
        <button onClick={() => shiftMonth(1)} aria-label={t('calendar.nextMonth')}>›</button>
      </div>
      <div className="grid">
        {weekdayNames('short').map((weekday) => (
          <div key={weekday} className="weekday">{weekday}</div>
        ))}
        {Array.from({ length: leadingBlanks }, (_, i) => (
          <div key={`blank-${i}`} />
        ))}
        {dates.map((date) => {
          const day = days[date];
          const mood = averageMood(day);
          const cycle = prediction && cycleOn(date, prediction);
          const classes = [
            'day',
            mood !== null && `mood-${Math.round(mood)}`,
            date === today && 'is-today',
            date === selectedDate && 'is-selected',
            date > today && 'is-future',
          ].filter(Boolean);
          return (
            <button key={date} className={classes.join(' ')} onClick={() => onSelect(date)}>
              <span className="number">{Number(date.slice(8))}</span>
              <span className="marks">
                {cycle?.isPeriod && <PeriodMark />}
                {cycle?.isPredictedPeriod && <PeriodMark isPredicted />}
                {day && hasDailyLine(day) && <DailyLineMark />}
                {day?.habitsDone.length > 0 && <HabitMark count={day.habitsDone.length} />}
              </span>
            </button>
          );
        })}
      </div>
      <div className="legend">
        {MOOD_LEVELS.map((level) => (
          <span key={level}><i className={`swatch mood-${level}`} /> {moodLabel(level)}</span>
        ))}
        <span><DailyLineMark /> {t('calendar.dailyLine')}</span>
        <span><HabitMark count={1} /> {t('calendar.habitDone')}</span>
        {prediction && <span><PeriodMark /> {t('calendar.period')}</span>}
        {prediction && <span><PeriodMark isPredicted /> {t('calendar.predictedPeriod')}</span>}
      </div>
    </section>
  );
}

function DailyLineMark() {
  return <span className="daily-line-mark" aria-label={t('calendar.dailyLineWritten')}>✦</span>;
}

// One tick per habit done, up to three.
function HabitMark({ count }) {
  return <span className="habit-mark">{'✓'.repeat(Math.min(count, 3))}</span>;
}

// A period day from Tide: a filled drop when logged there, an outline when only expected.
function PeriodMark({ isPredicted = false }) {
  return (
    <span className={`period-mark ${isPredicted ? 'is-predicted' : ''}`} aria-label={isPredicted ? t('calendar.predictedPeriod') : t('calendar.period')}>
      {isPredicted ? '◌' : '●'}
    </span>
  );
}
