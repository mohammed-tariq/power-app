import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';

import { useDatabase } from '../context/DatabaseContext';
import { evaluateJourney, getJourney, getJourneyStart, raiseTargetTaps, type JourneyData } from '../db/journeyRepos';
import { courseSessionsInWeek } from './autoTicks';
import { areaState, dayKey, journeyLevel, weekKey, type AreaState } from './engine';

/** Learning's target that course sessions fill in. */
const COURSE_TARGET = 'upskill';

/** The planned first day, matching the ladders loaded into your account. */
const DEFAULT_START = '2027-01-01';

export type Journey = {
  data: JourneyData;
  states: AreaState[];
  level: ReturnType<typeof journeyLevel>;
  today: string;
  /** The journey hasn't begun yet (camps start counting on `startDay`). */
  startDay: string | null;
  /** Day 1 of the journey, for "Day N". */
  firstDay: string;
};

/**
 * Loads Journey, pulls auto-ticks in (course sessions for Learning), climbs any finished camps,
 * and returns every area's state. Reloads on focus and after any DB change.
 */
export function useJourney() {
  const { db, revision, bump } = useDatabase();
  const [data, setData] = useState<JourneyData | null>(null);
  const [savedStart, setSavedStart] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!db) return;
    const now = new Date();
    const week = weekKey(dayKey(now));
    try {
      // Extras (course sessions, climbing) never stop the screen from showing your journey.
      try {
        const sessions = await courseSessionsInWeek(db, week);
        if (sessions > 0) await raiseTargetTaps(db, 'learning', week, COURSE_TARGET, sessions);
      } catch (e) {
        console.warn('[journey] course sessions', e);
      }
      let d = await getJourney(db, now);
      try {
        const ups = await evaluateJourney(db, d, now);
        if (ups.length) {
          d = await getJourney(db, now);
          bump();
        }
      } catch (e) {
        console.warn('[journey] climb', e);
      }
      setSavedStart(await getJourneyStart());
      setData(d);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [db, bump]);

  useEffect(() => {
    void load();
  }, [load, revision]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const journey = useMemo<Journey | null>(() => {
    if (!data) return null;
    const today = dayKey(new Date());
    const states = data.areas.map((a) => areaState(a, data.items, data.nights, data.weeks, today));
    const starts = data.areas.map((a) => a.camp_started).sort();
    // Day 1 is the day you pressed Start, else the planned start (camps later restart their own counts).
    const firstDay = savedStart ?? (starts[0] && starts[0] < DEFAULT_START ? starts[0] : DEFAULT_START);
    // Not begun until Day 1 (an area that just climbed starts its next camp tomorrow; that isn't "not started").
    const startDay = firstDay > today ? firstDay : null;
    return { data, states, level: journeyLevel(data.areas.map((a) => a.camp)), today, startDay, firstDay };
  }, [data, savedStart]);

  return { journey, error, reload: load };
}
