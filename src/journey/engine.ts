import { addDays, addMonths, endOfMonth, format, parseISO, startOfWeek, subDays } from 'date-fns';

import type {
  AreaConfig,
  Cadence,
  ItemNeed,
  ItemWait,
  JourneyAreaRow,
  JourneyItemRow,
  JourneyNightRow,
  JourneyWeekRow,
  Season,
  WeekTarget,
} from './types';

/**
 * Journey rules, kept pure so they're easy to reason about:
 * - Every camp is two weeks. Night areas need 10 counted nights in the last 14.
 * - Week areas need both of the last 2 closed weeks kept (hard weeks count).
 * - Only nights and weeks since the camp began count, and every milestone of the camp must be done.
 * - Camps never go down. Every 8 camps climbed across all areas is one Journey Level.
 */

export const CAMPS = 15;
export const CAMPS_PER_LEVEL = 8;

export const dayKey = (d: Date) => format(d, 'yyyy-MM-dd');
/** The night a check-in belongs to: before 4 AM it's still last night. */
export const nightKey = (d: Date) => dayKey(d.getHours() < 4 ? subDays(d, 1) : d);
/** Monday of the week holding `day`. */
export const weekKey = (day: string) => dayKey(startOfWeek(parseISO(day), { weekStartsOn: 1 }));

export function gateFor(_camp: number, cadence: Cadence): { window: number; need: number } {
  return cadence === 'night' ? { window: 14, need: 10 } : { window: 2, need: 2 };
}

export function parseJson<T>(raw: string | null | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export const needOf = (it: Pick<JourneyItemRow, 'need_json'> | null | undefined): ItemNeed => parseJson<ItemNeed>(it?.need_json) ?? {};
export const waitOf = (it: Pick<JourneyItemRow, 'wait_json'>): ItemWait | null => parseJson<ItemWait>(it.wait_json);

/** Lines replace each other: the one in effect is the latest line at or below the camp. */
export function currentLine(items: JourneyItemRow[], camp: number): JourneyItemRow | null {
  let best: JourneyItemRow | null = null;
  for (const it of items) {
    if (it.kind !== 'line' || it.level > camp) continue;
    if (!best || it.level > best.level || (it.level === best.level && it.sort_order > best.sort_order)) best = it;
  }
  return best;
}

const LINE_PREFIX = /^(Daily|Night|This week|Weekly|Monthly): /;
export const stripPrefix = (t: string) => t.replace(LINE_PREFIX, '');

/** What a fragment is about, so a later "+ lights out 23:00" replaces an earlier "lights out 23:30". */
function fragmentKey(f: string): string {
  const s = f.toLowerCase();
  const keys: [RegExp, string][] = [
    [/lights out/, 'lights'],
    [/scroll/, 'scroll'],
    [/screens off/, 'screens'],
    [/no phone first/, 'phonefirst'],
    [/stay up after fajr/, 'stayup'],
    [/\bup (for|at|by|\d)/, 'wake'],
    [/water/, 'water'],
    [/retino/, 'retinol'],
    [/quran/, 'quran'],
    [/hadith/, 'hadith'],
  ];
  return keys.find(([re]) => re.test(s))?.[1] ?? s;
}

/**
 * The full text of the line in effect. Lines written as "+ something" add to the last full line,
 * and a later fragment about the same thing replaces the earlier one.
 */
export function composeLine(items: JourneyItemRow[], camp: number): string {
  const lines = items.filter((it) => it.kind === 'line' && it.level <= camp).sort((a, b) => a.level - b.level || a.sort_order - b.sort_order);
  let frags: string[] = [];
  for (const l of lines) {
    const t = stripPrefix(l.text).trim();
    if (!t.startsWith('+')) {
      frags = t.split(' · ');
      continue;
    }
    for (const add of t.replace(/^\+\s*/, '').split(' · ')) {
      const k = fragmentKey(add);
      const i = frags.findIndex((f) => fragmentKey(f) === k);
      if (i >= 0) frags[i] = add;
      else frags.push(add);
    }
  }
  const out = frags.join(' · ');
  return out.charAt(0).toUpperCase() + out.slice(1);
}

/** Rhythms carry forward by part (e.g. Money's weekly review and its salary-day routine run side by side). */
export function currentRhythms(items: JourneyItemRow[], camp: number): JourneyItemRow[] {
  const byPart = new Map<string, JourneyItemRow>();
  const reached = items.filter((it) => it.kind === 'rhythm' && it.level <= camp);
  // A rhythm that names the one it replaces (Deen's weekly chain) hides it, whatever their parts.
  const replaced = new Set(reached.map((it) => it.replaces).filter(Boolean));
  for (const it of reached) {
    if (replaced.has(it.id)) continue;
    const k = it.part ?? '';
    const prev = byPart.get(k);
    if (!prev || it.level >= prev.level) byPart.set(k, it);
  }
  return [...byPart.values()].sort((a, b) => a.level - b.level);
}

export const milestonesAt = (items: JourneyItemRow[], camp: number) =>
  items.filter((it) => it.kind === 'milestone' && it.level === camp).sort((a, b) => a.sort_order - b.sort_order);

export function seasonOn(area: Pick<JourneyAreaRow, 'config_json'>, day: string): Season | null {
  const cfg = parseJson<AreaConfig>(area.config_json);
  return cfg?.seasons?.find((s) => day >= s.from && day <= s.to) ?? null;
}

export const isCounted = (n: Pick<JourneyNightRow, 'status'>) => n.status === 'full' || n.status === 'hard';

/** The counted things in a weekly line: its own targets, or one unnamed target (key '') from count/hardCount. */
export function weekTargets(need: ItemNeed): WeekTarget[] {
  if (need.targets?.length) return need.targets;
  return need.count ? [{ key: '', label: '', count: need.count, hard: need.hardCount ?? need.count }] : [];
}

/** Taps per target key this week; the unnamed target ('') uses the plain taps column. */
export function targetTaps(w: Pick<JourneyWeekRow, 'taps' | 'target_taps'> | undefined): Record<string, number> {
  return { ...(parseJson<Record<string, number>>(w?.target_taps) ?? {}), '': w?.taps ?? 0 };
}

/** What a week's taps add up to: kept when every target is met, hard when every hard minimum is, else null. */
export function weekFill(w: JourneyWeekRow | undefined, need: ItemNeed): 'kept' | 'hard' | null {
  const targets = weekTargets(need);
  if (!w || !targets.length) return null;
  const t = targetTaps(w);
  const got = (x: WeekTarget) => t[x.key] ?? 0;
  if (targets.every((x) => got(x) >= x.count)) return 'kept';
  if (targets.every((x) => got(x) >= x.hard) && targets.some((x) => got(x) > 0)) return 'hard';
  return null;
}

/** A week counts once it's closed: by its Sunday-review answer, or by its taps if never reviewed. */
export function weekCounts(w: JourneyWeekRow | undefined, need: ItemNeed): boolean {
  if (!w) return false;
  if (w.status) return w.status === 'kept' || w.status === 'hard';
  return weekFill(w, need) !== null;
}

export type Progress = {
  counted: number;
  need: number;
  window: number;
  unit: 'nights' | 'weeks';
  /** Days or closed weeks since the camp began (a camp can't pass before `need` of them exist). */
  elapsed: number;
};

export function nightProgress(area: JourneyAreaRow, nights: JourneyNightRow[], today: string): Progress {
  const { window, need } = gateFor(area.camp, 'night');
  const from = maxDay(area.camp_started, dayKey(subDays(parseISO(today), window - 1)));
  const counted = nights.filter((n) => n.area === area.area && n.day >= from && n.day <= today && isCounted(n)).length;
  const elapsed = Math.max(0, daysBetween(area.camp_started, today) + 1);
  return { counted, need, window, unit: 'nights', elapsed };
}

/** Closed weeks (Mondays) since the camp's first week, oldest first. */
export function closedWeeks(area: JourneyAreaRow, today: string): string[] {
  const out: string[] = [];
  const thisWeek = weekKey(today);
  for (let w = weekKey(area.camp_started); w < thisWeek; w = dayKey(addDays(parseISO(w), 7))) out.push(w);
  return out;
}

export function weekProgress(area: JourneyAreaRow, weeks: JourneyWeekRow[], line: JourneyItemRow | null, today: string): Progress {
  const { window, need } = gateFor(area.camp, 'week');
  const closed = closedWeeks(area, today);
  const byWeek = new Map(weeks.filter((w) => w.area === area.area).map((w) => [w.week, w]));
  const lineNeed = needOf(line);
  const recent = closed.slice(-window);
  const counted = recent.filter((w) => weekCounts(byWeek.get(w), lineNeed)).length;
  return { counted, need, window, unit: 'weeks', elapsed: closed.length };
}

export type AreaState = {
  area: JourneyAreaRow;
  line: JourneyItemRow | null;
  /** The full line in effect (additions like "+ Quran 1 page" folded in). */
  lineText: string;
  rhythms: JourneyItemRow[];
  milestones: JourneyItemRow[];
  progress: Progress;
  /** Days/weeks gate met. */
  gateMet: boolean;
  /** Gate met and nothing left: climbs on the next evaluation. */
  canClimb: boolean;
  /** Gate met but held by a milestone that waits on a date or a doctor. */
  waiting: { item: JourneyItemRow; wait: ItemWait } | null;
  /** How many more nights/weeks are needed (0 when the gate is met). */
  left: number;
  season: Season | null;
};

export function areaState(
  area: JourneyAreaRow,
  items: JourneyItemRow[],
  nights: JourneyNightRow[],
  weeks: JourneyWeekRow[],
  today: string,
): AreaState {
  const mine = items.filter((it) => it.area === area.area);
  const line = currentLine(mine, area.camp);
  const progress = area.cadence === 'night' ? nightProgress(area, nights, today) : weekProgress(area, weeks, line, today);
  const milestones = milestonesAt(mine, area.camp);
  const open = milestones.filter((m) => !m.done_at);
  const gateMet = progress.counted >= progress.need;
  const atTop = area.camp >= CAMPS;
  // A dated wait ends on its day; a wait on someone else (the doctor) holds until it's ticked.
  const waitingItem = gateMet
    ? open.find((m) => {
        const w = waitOf(m);
        return !!w && (!w.until || today < w.until);
      })
    : undefined;
  const wait = waitingItem ? waitOf(waitingItem) : null;
  return {
    area,
    line,
    lineText: composeLine(mine, area.camp),
    rhythms: currentRhythms(mine, area.camp),
    milestones,
    progress,
    gateMet,
    canClimb: gateMet && open.length === 0 && !atTop,
    waiting: waitingItem && wait ? { item: waitingItem, wait } : null,
    left: Math.max(0, progress.need - progress.counted),
    season: area.cadence === 'night' ? seasonOn(area, today) : null,
  };
}

/** One shared level: all areas move up together, so the level is the lowest camp. */
export const sharedLevel = (camps: number[]) => (camps.length ? Math.max(1, Math.min(...camps)) : 1);

export const stageOf = (level: number) => (level <= 5 ? 'Foundation' : level <= 10 ? 'Build' : 'Mastery');

/**
 * The day to finish a level by. The ladders are dated to real months (Ramadan at Level 2, April at
 * Level 4, March 2028 at Level 15), so Level 1 ends with January 2027 and each level after it gets a month.
 */
export const levelDeadline = (level: number): string => dayKey(endOfMonth(addMonths(parseISO('2027-01-01'), level - 1)));

/**
 * The to-dos for reaching the next level: every area's tasks at this level, plus any older ones still
 * open (carried forward or brought back). Tasks left behind aren't listed.
 */
export function levelTodos(items: JourneyItemRow[], level: number): { open: JourneyItemRow[]; done: JourneyItemRow[] } {
  const tasks = items.filter((i) => i.kind === 'milestone' && !i.skipped_at && i.level <= level);
  return {
    open: tasks.filter((i) => !i.done_at),
    done: tasks.filter((i) => i.done_at && i.level === level),
  };
}

/** The area that most needs you: lowest camp, ignoring areas held only by a date or a doctor. */
export function lowestArea(states: AreaState[]): AreaState | null {
  const active = states.filter((s) => !s.waiting);
  if (!active.length) return null;
  return active.reduce((lo, s) => (s.area.camp < lo.area.camp || (s.area.camp === lo.area.camp && s.left > lo.left) ? s : lo));
}

/** Closest camps first; waiting ones last. */
export function closestCamps(states: AreaState[]): AreaState[] {
  const score = (s: AreaState) => (s.waiting ? 1e6 : 0) + s.left * (s.progress.unit === 'weeks' ? 7 : 1) + s.milestones.filter((m) => !m.done_at).length * 3;
  return [...states].filter((s) => s.area.camp < CAMPS).sort((a, b) => score(a) - score(b));
}

/** Never miss twice: after a missed night, tonight opens on the hard-day version. */
export function missedYesterday(area: JourneyAreaRow, nights: JourneyNightRow[], today: string): boolean {
  const y = dayKey(subDays(parseISO(today), 1));
  if (y < area.camp_started) return false;
  const n = nights.find((x) => x.area === area.area && x.day === y);
  return !n || n.status === 'miss';
}

function daysBetween(a: string, b: string): number {
  return Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / 86_400_000);
}

const maxDay = (a: string, b: string) => (a > b ? a : b);
