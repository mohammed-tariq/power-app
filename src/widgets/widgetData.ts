import { format, parseISO } from 'date-fns';

import { getDatabase } from '../db/connection';
import { getFardPrayersInRange, upsertFardPrayer } from '../db/prayerRepos';
import { getChallenges } from '../db/challengeRepos';
import { getJourney, getJourneyStart } from '../db/journeyRepos';
import { areaName } from '../journey/areas';
import { challengeLength } from '../journey/challenges';
import { areaState, closestCamps, isCounted, journeyLevel, nightKey, parseJson } from '../journey/engine';
import type { FardPrayerKey } from '../db/types';
import { getDhikr, getDhikrList, saveDhikr, withTap, type DhikrItem, type DhikrState } from '../services/deenLocal';
import { FARD_ORDER, duePrayers, findNextPrayer, formatCountdown, formatShortTime, formatTime, loadPrayerDays } from '../services/prayerTimes';

/**
 * Data for the home-screen widgets. Runs in the app or in Android's headless widget task,
 * so it opens the same SQLite file the app uses rather than relying on React context.
 */

// Same self-healing connection as the app (one handle when both run in the same process).
export const widgetDb = getDatabase;

const dayKey = (d = new Date()) => format(d, 'yyyy-MM-dd');
const isPrayed = (status?: string) => status === 'on_time' || status === 'late';

export type PrayerWidgetData = {
  next: { name: string; time: string; countdown: string; tomorrow: boolean } | null;
  /** Most recent prayer that's due and not logged yet: the widget's "Mark …" button. */
  pending: { key: FardPrayerKey; name: string } | null;
  /** `due`: its time has started, so the widget may mark it prayed. */
  prayers: { key: FardPrayerKey; short: string; time: string; prayed: boolean; isNext: boolean; due: boolean }[];
  prayedCount: number;
};

export async function getPrayerWidgetData(): Promise<PrayerWidgetData> {
  const db = await widgetDb();
  const today = dayKey();
  const [days, logs] = await Promise.all([loadPrayerDays(db).catch(() => null), getFardPrayersInRange(db, today, today)]);
  const status = new Map(logs.map((l) => [l.prayer, l.status]));
  const now = Date.now();
  const next = days ? findNextPrayer(days.today, days.tomorrow, now) : null;
  const due = days ? duePrayers(days.today, now) : [];
  const pendingKey = [...due].reverse().find((k) => !isPrayed(status.get(k)));
  return {
    next: next ? { name: next.name, time: formatTime(next.at), countdown: formatCountdown(next.at - now), tomorrow: next.tomorrow } : null,
    pending: pendingKey ? { key: pendingKey, name: FARD_ORDER.find((p) => p.key === pendingKey)!.name } : null,
    prayers: FARD_ORDER.map((p) => ({
      key: p.key,
      short: p.short,
      time: days ? formatShortTime(days.today.times[p.key]) : '--',
      prayed: isPrayed(status.get(p.key)),
      isNext: !!next && !next.tomorrow && next.key === p.key,
      due: due.includes(p.key),
    })),
    prayedCount: FARD_ORDER.filter((p) => isPrayed(status.get(p.key))).length,
  };
}

/** Marks a prayer on time, but only once its time has started (a stale widget can't log ahead). */
export async function markPrayedFromWidget(key: FardPrayerKey): Promise<void> {
  const db = await widgetDb();
  const days = await loadPrayerDays(db).catch(() => null);
  if (!days || !duePrayers(days.today, Date.now()).includes(key)) return;
  await upsertFardPrayer(db, dayKey(), key, 'on_time');
}

export type JourneyWidgetData = {
  level: number;
  stage: 'Foundation' | 'Build' | 'Mastery';
  /** Levels into this stage (1–5), for the stage bar. */
  intoStage: number;
  toNext: number;
  /** Day N of the journey, or the day it starts. */
  day: number | null;
  startsOn: string | null;
  tonight: { done: number; of: number };
  closest: { area: string; left: number; unit: string } | null;
  challenge: { title: string; done: number; of: number } | null;
};

/** Level, tonight's check-in and the closest camp, read straight from the Journey tables. */
export async function getJourneyWidgetData(): Promise<JourneyWidgetData | null> {
  const db = await widgetDb();
  const now = new Date();
  const data = await getJourney(db, now);
  if (!data.areas.length) return null;
  const night = nightKey(now);
  const start = (await getJourneyStart()) ?? data.areas.map((a) => a.camp_started).sort()[0]!;
  const states = data.areas.map((a) => areaState(a, data.items, data.nights, data.weeks, night));
  const lv = journeyLevel(data.areas.map((a) => a.camp));
  const row = (area: string) => data.nights.find((n) => n.area === area && n.day === night);
  const has = (area: string) => data.areas.some((a) => a.area === area);
  // Same three answers as Journey's Daily card.
  const checks = [
    has('deen') ? !!row('deen') && isCounted(row('deen')!) : null,
    has('habits') ? parseJson<{ pmo?: boolean | null }>(row('habits')?.answers_json)?.pmo != null : null,
    has('selfcare') ? !!parseJson<{ routine?: boolean }>(row('selfcare')?.answers_json)?.routine : null,
  ].filter((x): x is boolean => x !== null);
  const close = closestCamps(states).find((s) => s.left > 0);
  const { challenges, days } = await getChallenges(db);
  const c = challenges.find((x) => x.month === night.slice(0, 7));
  const started = night >= start;
  return {
    level: lv.level,
    stage: lv.level <= 5 ? 'Foundation' : lv.level <= 10 ? 'Build' : 'Mastery',
    intoStage: ((lv.level - 1) % 5) + 1,
    toNext: lv.toNext,
    day: started ? Math.round((parseISO(night).getTime() - parseISO(start).getTime()) / 86_400_000) + 1 : null,
    startsOn: started ? null : format(parseISO(start), 'd MMM'),
    tonight: { done: checks.filter(Boolean).length, of: checks.length },
    closest: close
      ? { area: areaName(close.area.area), left: close.left, unit: close.progress.unit === 'nights' ? (close.left === 1 ? 'night' : 'nights') : close.left === 1 ? 'week' : 'weeks' }
      : null,
    challenge: c
      ? c.kind === 'daily'
        ? { title: c.title, done: (days[c.id] ?? []).length, of: challengeLength(c) }
        : { title: c.title, done: c.done_at ? 1 : 0, of: 1 }
      : null,
  };
}

export type DhikrWidgetData = { state: DhikrState; item: DhikrItem; list: DhikrItem[] };

export async function getDhikrWidgetData(): Promise<DhikrWidgetData> {
  const [state, list] = await Promise.all([getDhikr(), getDhikrList()]);
  return { state, list, item: list.find((d) => d.id === state.selected) ?? list[0]! };
}

/** One tap on the widget's circle; wraps to 1 after the target like the in-app counter. */
export async function tapDhikrFromWidget(): Promise<void> {
  const { state, item } = await getDhikrWidgetData();
  const count = state.count >= item.target ? 1 : state.count + 1;
  await saveDhikr(withTap(state, item.id, count));
}

/** Switch to the next dhikr in the user's list. */
export async function nextDhikrFromWidget(): Promise<void> {
  const { state, list, item } = await getDhikrWidgetData();
  const i = list.findIndex((d) => d.id === item.id);
  await saveDhikr({ ...state, selected: list[(i + 1) % list.length]!.id, count: 0 });
}
