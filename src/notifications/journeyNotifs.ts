import type { SQLiteDatabase } from 'expo-sqlite';
import { addDays, format, isSaturday, parseISO, startOfDay, subDays } from 'date-fns';

import { getChallenges } from '../db/challengeRepos';
import { getJourney, getJourneyStart } from '../db/journeyRepos';
import { areaName } from '../journey/areas';
import { deenTonight, prayerGate } from '../journey/autoTicks';
import { habitsKept, habitsOn } from '../journey/tonight';
import { monthKey } from '../journey/challenges';
import { areaState, currentLine, dayKey, isCounted, levelDeadline, levelTodos, needOf, nightKey, parseJson, sharedLevel, targetTaps, weekKey, weekTargets } from '../journey/engine';
import type { NotifPrefs } from './prefs';

/**
 * Journey's reminders: the night check-in (with what's still open tonight), "don't miss twice" the
 * morning after a slip, and the week-closing nudge when a weekly target still needs taps. They're
 * re-planned after every change in the app, so a check-in clears tonight's reminder.
 */

export type JourneyPlanned = { id: string; at: number; title: string; body: string; url: string; data: Record<string, unknown> };

const atTime = (day: Date, hm: string) => {
  const [h, m] = hm.split(':').map(Number);
  const d = new Date(day);
  d.setHours(h ?? 0, m ?? 0, 0, 0);
  return d.getTime();
};

export async function planJourney(db: SQLiteDatabase, p: NotifPrefs, now: number, habitsLeft: string[]): Promise<JourneyPlanned[]> {
  const data = await getJourney(db, new Date(now));
  if (!data.areas.length) return [];
  const start = (await getJourneyStart()) ?? data.areas.map((a) => a.camp_started).sort()[0]!;
  const today = startOfDay(now);
  const night = nightKey(new Date(now));
  const out: JourneyPlanned[] = [];
  const states = data.areas.map((a) => areaState(a, data.items, data.nights, data.weeks, night));
  const nightAreas = states.filter((s) => s.area.cadence === 'night');
  const has = (a: string) => states.some((s) => s.area.area === a);
  const row = (area: string, day: string) => data.nights.find((n) => n.area === area && n.day === day);
  // A night counts from the prayer card for Deen; Habits not logged count as kept.
  const deenNeed = needOf(nightAreas.find((s) => s.area.area === 'deen')?.line);
  const maxCigs = needOf(nightAreas.find((s) => s.area.area === 'habits')?.line).maxCigs ?? 0;
  const keptOn = async (area: string, day: string) =>
    area === 'deen' ? (await deenTonight(db, day, deenNeed)).prayersOk : area === 'habits' ? habitsKept(habitsOn(data.nights, day), maxCigs) : !!row(area, day) && isCounted(row(area, day)!);
  const prayedTonight = has('deen') ? await keptOn('deen', night) : true;

  const { challenges, days } = await getChallenges(db);
  const challengeOn = (day: string) => challenges.find((c) => c.month === monthKey(day) && c.kind === 'daily' && c.start_day <= day && c.end_day >= day);

  // What's still open tonight, in the order the Daily card shows it.
  const openTonight = (day: string, isTonight: boolean): string[] => {
    const left: string[] = [];
    if (has('deen') && !(isTonight && prayedTonight)) left.push('Prayers');
    if (has('selfcare') && !(isTonight && parseJson<{ routine?: boolean }>(row('selfcare', day)?.answers_json)?.routine)) left.push('Night routine');
    const c = challengeOn(day);
    if (c && !(isTonight && (days[c.id] ?? []).includes(day))) left.push(c.title);
    return left;
  };

  for (let i = 0; i < 7; i += 1) {
    const d = addDays(today, i);
    const key = dayKey(d);
    if (key < start) continue;

    if (p.journeyNight) {
      const isTonight = key === night;
      const left = openTonight(key, isTonight);
      const habits = isTonight ? habitsLeft : [];
      if (left.length || habits.length) {
        out.push({
          id: `journey-night-${key}`,
          at: atTime(d, p.journeyNightTime),
          title: 'Night check-in',
          body: [left.length ? `Left tonight: ${left.join(' · ')}` : null, habits.length ? `Habits to tick: ${habits.slice(0, 3).join(' · ')}` : null]
            .filter(Boolean)
            .join('\n'),
          url: 'ihsan://journey',
          data: { kind: 'journey' },
        });
      }
    }

    // Don't miss twice: this morning if last night slipped; tomorrow morning if tonight isn't counted yet
    // (re-planning after tonight's check-in takes that one away).
    if (p.journeyMissed && i <= 1) {
      const before = i === 0 ? dayKey(subDays(d, 1)) : night;
      const slipped: typeof nightAreas = [];
      for (const s of nightAreas) if (before >= s.area.camp_started && before >= start && !(await keptOn(s.area.area, before))) slipped.push(s);
      if (slipped.length) {
        out.push({
          id: `journey-missed-${key}`,
          at: atTime(d, p.journeyMissedTime),
          title: "Don't miss twice",
          body: `Last night ${slipped.map((s) => areaName(s.area.area)).join(' and ')} slipped. Tonight the basics are enough.`,
          url: 'ihsan://journey',
          data: { kind: 'journey' },
        });
      }
    }

    // The week closes on Sunday: on Saturday evening, name the weekly targets still short.
    if (p.journeyWeek && isSaturday(d) && weekKey(key) === weekKey(dayKey(today))) {
      const short: string[] = [];
      for (const s of states.filter((x) => x.area.cadence === 'week' && x.area.camp_started <= key)) {
        const w = data.weeks.find((x) => x.area === s.area.area && x.week === weekKey(key));
        const taps = targetTaps(w);
        for (const t of weekTargets(needOf(s.line))) {
          const got = taps[t.key] ?? 0;
          if (got < t.count) short.push(`${t.label || areaName(s.area.area)} ${got} of ${t.count}`);
        }
      }
      if (short.length) {
        out.push({
          id: `journey-week-${key}`,
          at: atTime(d, p.journeyWeekTime),
          title: 'The week closes tomorrow',
          body: `${short.slice(0, 4).join(' · ')}${short.length > 4 ? ` · +${short.length - 4} more` : ''}\nA hard week still counts.`,
          url: 'ihsan://journey',
          data: { kind: 'journey' },
        });
      }
    }
  }
  return out;
}

/** One line for the morning brief: the journey day, the level, and what's left for the next one. */
export async function journeyBriefLine(db: SQLiteDatabase, now: number): Promise<string | null> {
  const data = await getJourney(db, new Date(now));
  if (!data.areas.length) return null;
  const today = dayKey(new Date(now));
  const start = (await getJourneyStart()) ?? data.areas.map((a) => a.camp_started).sort()[0]!;
  if (today < start) return `Journey starts ${format(parseISO(start), 'd MMM')}`;
  const day = Math.round((parseISO(today).getTime() - parseISO(start).getTime()) / 86_400_000) + 1;
  const level = sharedLevel(data.areas.map((a) => a.camp));
  const left = levelTodos(data.items, level).open.length;
  const deen = data.areas.find((a) => a.area === 'deen');
  const gate = deen ? await prayerGate(db, level, deen.camp_started, today, needOf(currentLine(data.items.filter((i) => i.area === 'deen'), level))).catch(() => null) : null;
  const prayerDays = gate && !gate.met ? gate.need - gate.kept : 0;
  const parts = [left ? `${left} to-do${left === 1 ? '' : 's'}` : null, prayerDays ? `${prayerDays} prayer day${prayerDays === 1 ? '' : 's'}` : null].filter(Boolean);
  return `Day ${day} · Level ${level} · ${parts.length ? `${parts.join(' and ')} left for Level ${level + 1} by ${format(parseISO(levelDeadline(level)), 'd MMM')}` : `ready for Level ${level + 1}`}`;
}
