import * as Crypto from 'expo-crypto';
import { addDays, format, parseISO } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';

import { callAiJson } from '../ai/client';
import { addLadderRow, editLadderItem } from '../db/ladderRepos';
import { areaName } from './areas';
import { composeLine, currentLine, milestonesAt, needOf, targetTaps, weekKey, weekTargets } from './engine';
import type { JourneyData } from '../db/journeyRepos';
import type { AreaKey, ItemNeed, JourneyItemRow, WeekTarget } from './types';

/**
 * When the user moves up a level, the AI looks at how each area went over the level just finished and
 * proposes at most one change per area to the next level: more when they clearly did more (prayed Maghrib
 * too on most nights), lighter when they struggled. Nothing changes until the user approves; every change
 * is a ladder edit they can undo from Ladder history.
 */

const MARK = 'Level review · ';

/** What happened in one area during the finished level, frozen before the move (camp_started resets). */
export type AreaResult = { area: AreaKey; text: string };

export type Proposal = {
  area: AreaKey;
  verdict: 'great' | 'steady' | 'struggled';
  note: string;
  /** null = keep the next level as planned. */
  change:
    | null
    | {
        type: 'line';
        /** The full new line, e.g. "Daily: Dhuhr, Asr and Maghrib on time". */
        text: string;
        hard?: string | null;
        /** Deen only: prayers the line now needs (fajr, dhuhr, asr, maghrib, isha). */
        prayers?: string[] | null;
        /** Weekly areas: the counted targets. */
        targets?: WeekTarget[] | null;
        why: string;
      }
    | { type: 'milestone'; text: string; why: string };
};

export type LevelReview = { overall: string; proposals: Proposal[] };

const PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

/** Builds each area's results for the level about to be finished. Call before moving up. */
export async function levelResults(db: SQLiteDatabase, data: JourneyData, level: number, today: string): Promise<AreaResult[]> {
  const out: AreaResult[] = [];
  for (const area of data.areas) {
    const items = data.items.filter((i) => i.area === area.area && !i.skipped_at);
    const from = area.camp_started;
    if (from > today) continue;
    const days = Math.max(1, Math.round((parseISO(today).getTime() - parseISO(from).getTime()) / 86400000) + 1);
    const line = currentLine(items, level);
    const need = needOf(line);
    const lines: string[] = [`Area: ${areaName(area.area)} (${area.area}), counted by the ${area.cadence === 'night' ? 'night' : 'week'}. Level ${level} ran ${from} to ${today} (${days} days).`];
    lines.push(`Level ${level} line: ${composeLine(items, level) || '(none)'}${line?.hard ? ` · hard-day version: ${line.hard}` : ''}${line?.need_json ? ` · needs ${line.need_json}` : ''}`);

    if (area.cadence === 'night') {
      const nights = data.nights.filter((n) => n.area === area.area && n.day >= from && n.day <= today);
      const c = (s: string) => nights.filter((n) => n.status === s).length;
      lines.push(`Nights: ${c('full')} full, ${c('hard')} hard-day, ${days - c('full') - c('hard')} missed or not checked in, out of ${days}.`);
    } else {
      const weeks: string[] = [];
      for (let w = weekKey(from); w <= today; w = format(addDays(parseISO(w), 7), 'yyyy-MM-dd')) {
        const row = data.weeks.find((x) => x.area === area.area && x.week === w);
        const taps = targetTaps(row);
        const ts = weekTargets(need);
        weeks.push(`week of ${w}: ${ts.length ? ts.map((t) => `${t.label || 'taps'} ${taps[t.key] ?? 0}/${t.count}`).join(', ') : `${row?.taps ?? 0} taps`}`);
      }
      lines.push(`Weeks: ${weeks.join('; ') || 'none yet'}.`);
    }

    if (area.area === 'deen') {
      const log = await db.getAllAsync<{ prayer: string; status: string; n: number }>(
        'SELECT prayer, status, COUNT(*) AS n FROM fard_prayer_log WHERE day >= ? AND day <= ? GROUP BY prayer, status',
        [from, today],
      );
      const per = PRAYERS.map((p) => {
        const rows = log.filter((r) => r.prayer === p);
        return `${p}: ${rows.map((r) => `${r.n} ${r.status}`).join(', ') || 'none logged'}`;
      });
      lines.push(`Salah log over the level (${days} days): ${per.join(' | ')}.`);
    }

    if (area.area === 'body') {
      const h = await db.getAllAsync<{ steps: number | null; sleep_min: number | null; workouts_json: string | null }>(
        'SELECT steps, sleep_min, workouts_json FROM health_days WHERE day >= ? AND day <= ?',
        [from, today],
      );
      if (h.length) {
        const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0);
        const steps = h.map((x) => x.steps ?? 0).filter(Boolean);
        const sleep = h.map((x) => x.sleep_min ?? 0).filter(Boolean);
        const workouts = h.reduce((t, x) => t + (x.workouts_json ? (JSON.parse(x.workouts_json) as unknown[]).length : 0), 0);
        lines.push(`Fitbit: ${h.length} days, average ${avg(steps)} steps, average sleep ${Math.floor(avg(sleep) / 60)}h${avg(sleep) % 60}m, ${workouts} workouts.`);
      }
    }

    const ms = milestonesAt(items, level);
    const carried = items.filter((i) => i.kind === 'milestone' && i.level < level && !i.done_at);
    if (ms.length || carried.length) {
      lines.push(`Tasks: ${[...ms, ...carried].map((m) => `${m.done_at ? '[done]' : '[open]'} ${m.text}`).join(' | ')}`);
    }

    const next = level + 1;
    const nextLine = currentLine(items, next);
    const nextMs = milestonesAt(items, next);
    lines.push(
      `Planned for Level ${next}: line ${nextLine && nextLine.level === next ? `"${composeLine(items, next)}"${nextLine.hard ? ` (hard: ${nextLine.hard})` : ''}${nextLine.need_json ? ` needs ${nextLine.need_json}` : ''}` : '(same line continues)'}; tasks: ${nextMs.map((m) => m.text).join(' | ') || 'none'}.`,
    );
    out.push({ area: area.area, text: lines.join('\n') });
  }
  return out;
}

/** Asks the AI to judge each area and propose at most one change each to the next level. */
export async function reviewLevel(results: AreaResult[], level: number): Promise<LevelReview> {
  const { value } = await callAiJson<LevelReview>({
    feature: 'level_review',
    tier: 'smart',
    system: `You review a finished level of the user's Journey: a two-week step on a 15-level ladder per area of life (deen, habits, body, money, career, business, self-care). All areas move up together. Judge each area from its numbers and propose AT MOST ONE change to the NEXT level, or none.

Rules:
- great: they kept the line on most days/weeks (about 80%+) AND did clearly more than asked over the level (e.g. prayed Maghrib on most days when only Dhuhr and Asr were asked; 3 workouts when 1 was asked). Then make the next level's line include that extra, so the ladder catches up with them. Only build on what they actually did consistently; never jump two steps.
- steady: kept it mostly, nothing extra worth locking in. change: null.
- struggled: kept it on under about half the days/weeks. Propose a lighter next line (keep the same habit, smaller), or null if the planned next level is already light.
- A one-off good day or week is not a pattern. Few check-ins means you don't know: steady, null.
- type "line": the FULL new next-level line text in the ladder's style ("Daily: …", "Night: …", "This week: …"), with hard (the hard-day/hard-week version), for deen the prayers list it needs (fajr, dhuhr, asr, maghrib, isha), for weekly areas the targets [{key,label,count,hard}] (reuse existing keys like stretch, legs, sleep, steps, gym, run). Keep everything else the planned next line asks.
- type "milestone": only when a clear one-off step follows from what they did.
- Be kind and specific. note: one sentence with their numbers. why: one short sentence.
Reply with only JSON: {"overall": "one warm sentence about the level", "proposals": [{"area": "deen", "verdict": "great|steady|struggled", "note": "...", "change": null | {"type": "line", "text": "...", "hard": "...", "prayers": [...] | null, "targets": [...] | null, "why": "..."} | {"type": "milestone", "text": "...", "why": "..."}}]}`,
    messages: [{ role: 'user', content: [{ type: 'text', text: `Level ${level} just finished.\n\n${results.map((r) => r.text).join('\n\n')}` }] }],
    maxTokens: 4000,
  });
  const known = new Set(results.map((r) => r.area));
  const proposals = (Array.isArray(value.proposals) ? value.proposals : [])
    .filter((p) => p && known.has(p.area))
    .map((p) => ({ ...p, note: String(p.note ?? ''), change: p.change && typeof p.change.text === 'string' && p.change.text.trim() ? p.change : null }));
  return { overall: String(value.overall ?? ''), proposals };
}

/** Applies the approved proposals to the next level as ladder edits. Returns how many changed. */
export async function applyProposals(db: SQLiteDatabase, items: JourneyItemRow[], next: number, proposals: Proposal[]): Promise<number> {
  let n = 0;
  for (const p of proposals) {
    const c = p.change;
    if (!c) continue;
    const own = items.filter((i) => i.area === p.area && !i.skipped_at);
    if (c.type === 'milestone') {
      await addLadderRow(
        db,
        {
          id: Crypto.randomUUID(),
          area: p.area,
          level: next,
          kind: 'milestone',
          text: c.text,
          hard: null,
          part: 'Milestone',
          replaces: null,
          need_json: null,
          wait_json: null,
          done_at: null,
          skipped_at: null,
          sort_order: 300,
          updated_at: Date.now(),
        },
        `${MARK}added to ${areaName(p.area)}, Level ${next}: ${c.text}`,
      );
      n++;
      continue;
    }
    const base = currentLine(own, next);
    const need: ItemNeed = { ...needOf(base) };
    if (c.prayers?.length) need.prayers = c.prayers.filter((x) => PRAYERS.includes(x));
    if (c.targets?.length) {
      need.targets = c.targets;
      need.count = c.targets[0]!.count;
      need.hardCount = c.targets[0]!.hard;
    }
    const patch = { text: c.text, hard: c.hard ?? base?.hard ?? null, need_json: Object.keys(need).length ? JSON.stringify(need) : null };
    const summary = `${MARK}${p.verdict === 'struggled' ? 'lighter' : 'more'} for ${areaName(p.area)}, Level ${next}: ${c.text}`;
    if (base && base.level === next) {
      await editLadderItem(db, base, patch, summary);
    } else {
      await addLadderRow(
        db,
        {
          id: Crypto.randomUUID(),
          area: p.area,
          level: next,
          kind: 'line',
          part: base?.part ?? null,
          replaces: base?.id ?? null,
          wait_json: null,
          done_at: null,
          skipped_at: null,
          sort_order: (base?.sort_order ?? 0) + 1,
          updated_at: Date.now(),
          ...patch,
        },
        summary,
      );
    }
    n++;
  }
  return n;
}
