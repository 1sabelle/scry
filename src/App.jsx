import { useCallback, useEffect, useState } from 'react';
import { EMPTY_DAY, isEmptyDay } from './days.js';
import { formatLong, todayIso } from './dates.js';
import { chooseLanguage, currentLanguage, t } from './language.js';
import { saveData } from './storage.js';
import { recordChanges } from './sync/changes.js';
import { useSync } from './useSync.js';
import { useTideLink } from './useTideLink.js';
import { cycleOn } from './tideLink.js';
import Summary from './Summary.jsx';
import Calendar from './Calendar.jsx';
import { CheckInSheet, DailyLog, useCheckInDraft } from './CheckIns.jsx';
import DailyLines from './DailyLines.jsx';
import Habits from './Habits.jsx';
import Patterns from './Patterns.jsx';
import Search from './Search.jsx';
import Settings from './Settings.jsx';
import Starfield from './Starfield.jsx';
import { leaveForSister } from './handoff.js';

const SISTER_URL = import.meta.env.DEV ? 'http://localhost:5173' : 'https://tide.belle.fyi';

// initialData is read from storage before the first render (see main.jsx). startSyncSetup is true right after
// signing in during sync setup.
export default function App({ initialData, startSyncSetup = false }) {
  const [data, setStoredData] = useState(initialData);
  const sync = useSync(data, setStoredData);

  // Every edit goes through here, so sync knows what changed and when. Data from sync uses setStoredData directly.
  const setData = useCallback((next) => {
    setStoredData((current) => recordChanges(current, typeof next === 'function' ? next(current) : next, Date.now()));
  }, []);

  const [selectedDate, setSelectedDate] = useState(() => todayIso(data.dayStartTime));
  const [saveFailed, setSaveFailed] = useState(false);
  const [language, setLanguage] = useState(currentLanguage);
  const today = todayIso(data.dayStartTime);
  const tideLink = useTideLink(today);
  const prediction = tideLink.prediction;
  const selectedDay = data.days[selectedDate] ?? EMPTY_DAY;
  const isToday = selectedDate === today;
  const checkInDraft = useCheckInDraft(selectedDate, isToday, selectedDay.checkIns, data.dayStartTime, (checkIns, addedOptions) => {
    setData((current) => ({
      ...current,
      emotions: [...current.emotions, ...addedOptions.emotions],
      tags: [...current.tags, ...addedOptions.tags],
    }));
    updateSelectedDay({ checkIns });
  });

  useEffect(() => {
    let current = true;
    saveData(data).then((saved) => current && setSaveFailed(!saved));
    return () => {
      current = false;
    };
  }, [data]);

  // The whole app renders again in the new language, since every part of it is rendered from here.
  function changeLanguage(id) {
    chooseLanguage(id);
    setLanguage(id);
  }

  // Applies `change` to the selected day's log; a day left empty is removed.
  function updateSelectedDay(change) {
    setData((current) => {
      const day = { ...EMPTY_DAY, ...current.days[selectedDate], ...change };
      const days = { ...current.days };
      if (isEmptyDay(day)) delete days[selectedDate];
      else days[selectedDate] = day;
      return { ...current, days };
    });
  }

  return (
    <div className="app">
      <Starfield />
      <header>
        <h1>
          <img className="wordmark" src="/scry-wordmark.svg" alt="Scry" width={80} height={50} />
        </h1>
        <a className="sister" href={`${SISTER_URL}/?from=scry`} onClick={leaveForSister}>
          <img className="wordmark" src="/tide-wordmark.svg" alt="Tide" width={58} height={28} />
        </a>
        {saveFailed && <p className="warning">{t('app.saveFailed')}</p>}
      </header>
      <Summary data={data} today={today} />
      <Search days={data.days} onSelect={setSelectedDate} />
      <main className="layout">
        <Calendar days={data.days} prediction={prediction} today={today} selectedDate={selectedDate} onSelect={setSelectedDate} />
        <DailyLog
          key={selectedDate}
          date={selectedDate}
          day={selectedDay}
          days={data.days}
          cycle={prediction && cycleOn(selectedDate, prediction)}
          isToday={isToday}
          habits={data.habits}
          emotions={data.emotions}
          tags={data.tags}
          activities={data.activities}
          dayStartTime={data.dayStartTime}
          checkInDraft={checkInDraft}
          onHabitsDoneChange={(habitsDone) => updateSelectedDay({ habitsDone })}
          onActivitiesDoneChange={(activitiesDone, addedActivities) => {
            setData((current) => ({ ...current, activities: [...current.activities, ...addedActivities] }));
            updateSelectedDay({ activitiesDone });
          }}
        />
        <section className="day-panel">
          <h2>
            {t('app.dailyTasks')} <span className="heading-date">{formatLong(selectedDate)}</span>
          </h2>
          <div className="day-panel-body">
            <DailyLines day={selectedDay} onChange={updateSelectedDay} />
            <Habits
              habits={data.habits}
              days={data.days}
              today={today}
              isToday={isToday}
              date={selectedDate}
              day={selectedDay}
              onChange={(habitsDone) => updateSelectedDay({ habitsDone })}
            />
          </div>
        </section>
      </main>
      <CheckInSheet date={selectedDate} days={data.days} emotions={data.emotions} tags={data.tags} checkInDraft={checkInDraft} />
      <Patterns data={data} prediction={prediction} today={today} onSelect={setSelectedDate} />
      <Settings data={data} onReplace={setData} sync={sync} tideLink={tideLink} startSyncSetup={startSyncSetup} language={language} onLanguageChange={changeLanguage} />
      <footer>
        {sync.isOn ? t('app.storedAndSynced') : t('app.storedHere')}
      </footer>
    </div>
  );
}
