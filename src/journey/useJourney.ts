import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';

import { useDatabase } from '../context/DatabaseContext';
import { getJourney, getJourneyStart, raiseTargetTaps, type JourneyData } from '../db/journeyRepos';
import { courseSessionsInWeek, fitbitBodyTicks, prayerGate, type PrayerGate } from './autoTicks';
import { syncHealth } from '../services/health';
import { applyPlanUpdate } from './planUpdate';
import { applyPlanUpdate2 } from './planUpdate2';
import { applyPlanUpdate3 } from './planUpdate3';
import { applyPlanUpdate4 } from './planUpdate4';
import { areaState, currentLine, dayKey, levelTodos, needOf, sharedLevel, stageOf, weekKey, type AreaState } from './engine';
import type { JourneyItemRow } from './types';

/** Learning's target that course sessions fill in. */
const COURSE_TARGET = 'upskill';

/** The planned first day, matching the ladders loaded into your account. */
const DEFAULT_START = '2027-01-01';

export type Journey = {
  data: JourneyData;
  states: AreaState[];
  /** The one shared level (1–15), its stage, and its to-dos. */
  level: { level: number; stage: ReturnType<typeof stageOf>; open: JourneyItemRow[]; done: JourneyItemRow[] };
  today: string;
  /** The journey hasn't begun yet (camps start counting on `startDay`). */
  startDay: string | null;
  /** Day 1 of the journey, for "Day N". */
  firstDay: string;
  /** The prayers needed to move up (null when there's no Deen area or it hasn't loaded). */
  prayers: PrayerGate | null;
};

/**
 * Loads Journey, pulls auto-ticks in (course sessions for Learning), and returns every area's state
 * and the shared level. Reloads on focus and after any DB change.
 */
export function useJourney() {
  const { db, revision } = useDatabase();
  const [data, setData] = useState<JourneyData | null>(null);
  const [savedStart, setSavedStart] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [prayers, setPrayers] = useState<PrayerGate | null>(null);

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
      // Body targets from the Fitbit (Health Connect): workouts, sleep and steps tick themselves.
      try {
        await syncHealth(db);
        await fitbitBodyTicks(db, week);
      } catch (e) {
        console.warn('[journey] fitbit', e);
      }
      // The December 2026 re-plans (then Career, Business, a lighter Body, and Money), once, as ladder edits you can undo from Ladder history.
      try {
        await applyPlanUpdate(db);
        await applyPlanUpdate2(db);
        await applyPlanUpdate3(db);
        await applyPlanUpdate4(db);
      } catch (e) {
        console.warn('[journey] plan update', e);
      }
      // No automatic climbing: you move up yourself, from Journey.
      const d = await getJourney(db, now);
      setSavedStart(await getJourneyStart());
      const deen = d.areas.find((a) => a.area === 'deen');
      const level = sharedLevel(d.areas.map((a) => a.camp));
      const line = currentLine(d.items.filter((i) => i.area === 'deen'), level);
      setPrayers(deen ? await prayerGate(db, level, deen.camp_started, dayKey(now), needOf(line)).catch(() => null) : null);
      setData(d);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [db]);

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
    const lv = sharedLevel(data.areas.map((a) => a.camp));
    return { data, states, level: { level: lv, stage: stageOf(lv), ...levelTodos(data.items, lv) }, today, startDay, firstDay, prayers };
  }, [data, savedStart, prayers]);

  return { journey, error, reload: load };
}
