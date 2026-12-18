import { useState } from 'react';
import { isHabitDone, isHabitScheduled, moodLabel, toneOf } from './days.js';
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
import { formatDecimal, t } from './language.js';
import { moodByPhase } from './tideLink.js';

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

// Middling periods are grey rather than coloured, so the good and bad stretches stand out.
function moodClass(medianMood) {
  if (medianMood === null) return '';
  return isNeutralMood(medianMood) ? 'mood-neutral' : `mood-${Math.round(medianMood)}`;
}

function describeMedianMood(medianMood) {
  if (medianMood === null) return t('patterns.noCheckIns');
  const mood = isNeutralMood(medianMood) ? t('mood.neutral') : moodLabel(Math.round(medianMood));
  return t('patterns.medianMood', mood, formatDecimal(medianMood, Number.isInteger(medianMood) ? 0 : 1));
}

function describePeriod(dates) {
  return dates.length === 1 ? formatShort(dates[0]) : `${formatShort(dates[0])} - ${formatShort(dates.at(-1))}`;
}

// prediction is Tide's cycle prediction when Scry is linked to Tide, or null.
export default function Patterns({ data, prediction, today, onSelect }) {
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
  const phases = prediction ? moodByPhase(days, prediction, periods[0][0], today) : null;
  const tags = moodByTag(days, data.tags, today, dayCount);
  const hasAnything = Object.keys(days).length > 0;
  const tickEvery = Math.ceil(periods.length / TICKS_SHOWN);

  return (
    <details className="patterns collapsible" open>
      <summary>{t('patterns.title')}</summary>
      {!hasAnything ? (
        <p className="empty">{t('patterns.empty')}</p>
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
                {t(`timeframe.${candidate.id}`)}
              </button>
            ))}
          </div>
          <p className="readout">{hovered ?? ' '}</p>
          <div className="pattern-grid" style={{ gridTemplateColumns: `max-content repeat(${periods.length}, minmax(4px, 1fr))` }}>
            <span className="pattern-label">{t('patterns.mood')}</span>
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
              <h3>{t('patterns.moodAndHabits')}</h3>
              <p className="subheading">{t('patterns.moodAndHabitsHint')}</p>
              <ComparisonTable heading={t('patterns.habit')} rows={habitComparisons.map((comparison) => ({ ...comparison, id: comparison.habit.id, name: comparison.habit.name }))} />
            </>
          )}

          {activityComparisons.length > 0 && (
            <>
              <h3>{t('patterns.moodAndActivities')}</h3>
              <p className="subheading">{t('patterns.moodAndActivitiesHint')}</p>
              <ComparisonTable heading={t('patterns.activity')} rows={activityComparisons.map((comparison) => ({ ...comparison, id: comparison.activity.id, name: comparison.activity.name }))} />
            </>
          )}

          {phases && (
            <>
              <h3>{t('patterns.moodAndCycle')}</h3>
              <p className="subheading">{t('patterns.moodAndCycleHint')}</p>
              <table className="comparison">
                <thead>
                  <tr><th>{t('patterns.phase')}</th><th>{t('patterns.daysHeading')}</th><th>{t('patterns.averageMood')}</th></tr>
                </thead>
                <tbody>
                  {phases.map(({ phase, dayCount, averageMood }) => (
                    <tr key={phase}>
                      <td><i className={`phase-dot phase-${phase}`} /> {t(`cycle.${phase}`)}</td>
                      <td>{t('days', dayCount)}</td>
                      <td>
                        {averageMood === null ? '-' : formatDecimal(averageMood)}
                        {averageMood !== null && dayCount < MIN_DAYS_TO_COMPARE && <span className="hint"> {t('patterns.fewDays')}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          <h3>{t('patterns.emotions')}</h3>
          {emotions.length === 0 ? (
            <p className="empty">{t('patterns.noEmotions')}</p>
          ) : (
            <div className="chips">
              {emotions.map(({ emotion, count }) => (
                <span key={emotion.id} className={`chip static tone-${toneOf(emotion)}`}>
                  {emotion.name} <span className="count">{count}</span>
                </span>
              ))}
            </div>
          )}

          <h3>{t('patterns.moodAndTags')}</h3>
          {tags.length === 0 ? (
            <p className="empty">{t('patterns.noTags')}</p>
          ) : (
            <>
              <p className="subheading">{t('patterns.moodAndTagsHint')}</p>
              <div className="chips">
                {tags.map(({ tag, count, averageMood }) => (
                  <span key={tag.id} className="chip static">
                    <span className={`mood-dot mood-${Math.round(averageMood)}`} />
                    {tag.name} <span className="count">{formatDecimal(averageMood)} · {count}×</span>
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
          ? t('patterns.notDue')
          : dates.length === 1
            ? (doneDayCount === 1 ? t('patterns.done') : t('patterns.notDone'))
            : t('patterns.doneOfDays', doneDayCount, dueDates.length);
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
        <tr><th>{heading}</th><th>{t('patterns.doneHeading')}</th><th>{t('patterns.moodWhenDone')}</th><th>{t('patterns.moodWhenNot')}</th><th /></tr>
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
      <td>{t('days', doneCount)}</td>
      <td>{moodWhenDone === null ? '-' : formatDecimal(moodWhenDone)}</td>
      <td>{moodWhenSkipped === null ? '-' : formatDecimal(moodWhenSkipped)}</td>
      <td className="hint">
        {hasEnoughDays
          ? formatDecimal(difference, 1, { signDisplay: 'always' })
          : t('patterns.needsDays', MIN_DAYS_TO_COMPARE, doneCount, skippedCount)}
      </td>
    </tr>
  );
}
