import { useState } from 'react';
import { isHabitDone, isHabitScheduled, moodLabel } from './days.js';
import { formatShort } from './dates.js';
import {
  MIN_DAYS_TO_COMPARE,
  TIMEFRAMES,
  compareMoodByActivity,
  compareMoodByHabit,
  countEmotions,
  isNeutralMood,
  medianMoodOn,
  moodByTag,
  periodsEnding,
  timeframeDayCount,
} from './insights.js';

// The chosen timeframe is remembered in this browser, apart from the logged data (it is not exported).
const TIMEFRAME_KEY = 'scry.patterns.timeframe';
const DEFAULT_TIMEFRAME_ID = '3-months';

function loadTimeframeId() {
  try {
    const savedId = localStorage.getItem(TIMEFRAME_KEY);
    return TIMEFRAMES.some((timeframe) => timeframe.id === savedId) ? savedId : DEFAULT_TIMEFRAME_ID;
  } catch {
    return DEFAULT_TIMEFRAME_ID;
  }
}

function saveTimeframeId(timeframeId) {
  try {
    localStorage.setItem(TIMEFRAME_KEY, timeframeId);
  } catch {
    /* it is only a convenience; the default shows next time */
  }
}

// Roughly how many date labels fit under the grid.
const TICKS_SHOWN = 6;

function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

// Middling periods are grey rather than coloured, so the good and bad stretches stand out.
function moodClass(medianMood) {
  if (medianMood === null) return '';
  return isNeutralMood(medianMood) ? 'mood-neutral' : `mood-${Math.round(medianMood)}`;
}

function describeMedianMood(medianMood) {
  if (medianMood === null) return 'no check-ins';
  return `${isNeutralMood(medianMood) ? 'neutral' : moodLabel(Math.round(medianMood))} (median ${medianMood})`;
}

function describePeriod(dates) {
  return dates.length === 1 ? formatShort(dates[0]) : `${formatShort(dates[0])} - ${formatShort(dates.at(-1))}`;
}

export default function Patterns({ data, today, onSelect }) {
  const [hovered, setHovered] = useState(null);
  const [timeframeId, setTimeframeId] = useState(loadTimeframeId);
  const { days, habits } = data;
  const timeframe = TIMEFRAMES.find((candidate) => candidate.id === timeframeId);
  const dayCount = timeframeDayCount(timeframe, days, today);
  const periods = periodsEnding(today, dayCount);
  const activeHabits = habits.filter((habit) => !habit.archived);
  const habitComparisons = compareMoodByHabit(days, habits, periods[0][0]);
  const activityComparisons = compareMoodByActivity(days, data.activities, periods[0][0]);
  const emotions = countEmotions(days, data.emotions, today, dayCount);
  const tags = moodByTag(days, data.tags, today, dayCount);
  const hasAnything = Object.keys(days).length > 0;
  const tickEvery = Math.ceil(periods.length / TICKS_SHOWN);

  return (
    <details className="patterns collapsible" open>
      <summary>Patterns</summary>
      {!hasAnything ? (
        <p className="empty">Check in and tick off habits for a while, and patterns will show here.</p>
      ) : (
        <>
          <div className="chips timeframes">
            {TIMEFRAMES.map((candidate) => (
              <button
                key={candidate.id}
                className={`chip small ${candidate.id === timeframeId ? 'on' : ''}`}
                aria-pressed={candidate.id === timeframeId}
                onClick={() => {
                  setTimeframeId(candidate.id);
                  saveTimeframeId(candidate.id);
                }}
              >
                {candidate.label}
              </button>
            ))}
          </div>
          <p className="readout">{hovered ?? ' '}</p>
          <div className="pattern-grid" style={{ gridTemplateColumns: `max-content repeat(${periods.length}, minmax(4px, 1fr))` }}>
            <span className="pattern-label">Mood</span>
            {periods.map((dates) => {
              const mood = medianMoodOn(days, dates);
              return (
                <PatternCell key={dates[0]} dates={dates} className={moodClass(mood)} description={`${describePeriod(dates)} · ${describeMedianMood(mood)}`} onHover={setHovered} onSelect={onSelect} />
              );
            })}
            {activeHabits.map((habit) => (
              <HabitRow key={habit.id} habit={habit} periods={periods} days={days} onHover={setHovered} onSelect={onSelect} />
            ))}
            <span />
            {periods.map((dates, i) => (
              <span key={dates[0]} className="pattern-tick">{i % tickEvery === 0 ? formatShort(dates[0]) : ''}</span>
            ))}
          </div>

          {habitComparisons.length > 0 && (
            <>
              <h3>Mood and habits</h3>
              <p className="subheading">Average mood on days you did each habit versus days you didn't, since you first did it in this timeframe.</p>
              <ComparisonTable heading="Habit" rows={habitComparisons.map((comparison) => ({ ...comparison, id: comparison.habit.id, name: comparison.habit.name }))} />
            </>
          )}

          {activityComparisons.length > 0 && (
            <>
              <h3>Mood and activities</h3>
              <p className="subheading">Average mood on days you did each activity versus days you didn't, since you first did it in this timeframe.</p>
              <ComparisonTable heading="Activity" rows={activityComparisons.map((comparison) => ({ ...comparison, id: comparison.activity.id, name: comparison.activity.name }))} />
            </>
          )}

          <h3>Emotions</h3>
          {emotions.length === 0 ? (
            <p className="empty">No emotions picked in check-ins yet.</p>
          ) : (
            <div className="chips">
              {emotions.map(({ emotion, count }) => (
                <span key={emotion.id} className="chip static">
                  {emotion.name} <span className="count">{count}</span>
                </span>
              ))}
            </div>
          )}

          <h3>Mood and tags</h3>
          {tags.length === 0 ? (
            <p className="empty">No tags picked in check-ins yet.</p>
          ) : (
            <>
              <p className="subheading">Average mood of the check-ins you picked each tag in.</p>
              <div className="chips">
                {tags.map(({ tag, count, averageMood }) => (
                  <span key={tag.id} className="chip static">
                    <span className={`mood-dot mood-${Math.round(averageMood)}`} />
                    {tag.name} <span className="count">{averageMood.toFixed(1)} · {count}×</span>
                  </span>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </details>
  );
}

function HabitRow({ habit, periods, days, onHover, onSelect }) {
  return (
    <>
      <span className="pattern-label">{habit.name}</span>
      {periods.map((dates) => {
        const dueDates = dates.filter((date) => isHabitScheduled(habit, date));
        const doneDayCount = dueDates.filter((date) => isHabitDone(days[date], habit.id)).length;
        const doneText = dueDates.length === 0
          ? 'not due'
          : dates.length === 1
            ? (doneDayCount === 1 ? 'done' : 'not done')
            : `done ${doneDayCount} of ${dueDates.length} days`;
        return (
          <PatternCell
            key={dates[0]}
            dates={dates}
            className={dueDates.length === 0 ? 'is-not-due' : doneDayCount > 0 ? 'is-done' : ''}
            style={{ '--done-share': doneDayCount / dueDates.length }}
            description={`${describePeriod(dates)} · ${habit.name} ${doneText}`}
            onHover={onHover}
            onSelect={onSelect}
          />
        );
      })}
    </>
  );
}

// One period in the grid; selecting it opens its most recent day.
function PatternCell({ dates, className, style, description, onHover, onSelect }) {
  return (
    <button
      className={`pattern-cell ${className}`}
      style={style}
      aria-label={description}
      onMouseEnter={() => onHover(description)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(description)}
      onBlur={() => onHover(null)}
      onClick={() => onSelect(dates.at(-1))}
    />
  );
}

// One row per habit or activity, by its name, comparing mood on days it was done and not.
function ComparisonTable({ heading, rows }) {
  return (
    <table className="comparison">
      <thead>
        <tr><th>{heading}</th><th>Done</th><th>Mood when done</th><th>Mood when not</th><th /></tr>
      </thead>
      <tbody>
        {rows.map((comparison) => (
          <ComparisonRow key={comparison.id} comparison={comparison} />
        ))}
      </tbody>
    </table>
  );
}

function ComparisonRow({ comparison }) {
  const { name, doneCount, skippedCount, moodWhenDone, moodWhenSkipped, hasEnoughDays } = comparison;
  const difference = hasEnoughDays ? moodWhenDone - moodWhenSkipped : null;
  return (
    <tr>
      <td>{name}</td>
      <td>{plural(doneCount, 'day')}</td>
      <td>{moodWhenDone === null ? '-' : moodWhenDone.toFixed(1)}</td>
      <td>{moodWhenSkipped === null ? '-' : moodWhenSkipped.toFixed(1)}</td>
      <td className="hint">
        {hasEnoughDays
          ? `${difference >= 0 ? '+' : ''}${difference.toFixed(1)}`
          : `Needs ${MIN_DAYS_TO_COMPARE} days each way (${doneCount} done, ${skippedCount} not)`}
      </td>
    </tr>
  );
}
