import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getKeepInTouch } from '../db/keepInTouchRepos';
import { contactStates, titleOf, type ContactState } from '../services/keepInTouch';
import type { NotifPrefs } from './prefs';

export type KeepInTouchPlanned = { id: string; at: number; title: string; body: string; url: string; data: Record<string, unknown> };

const dayKey = (d: Date) => format(d, 'yyyy-MM-dd');

/**
 * The weekend check-in: every Saturday and Sunday evening, who to call this week (late or due within
 * 7 days; Sunday leaves out anyone you've been in touch with since Saturday). With nobody due it names
 * the next one, so it still comes every week. People set to "Weekends + due day" also get their due day,
 * repeating every 3 days while late.
 */
export async function planKeepInTouch(db: SQLiteDatabase, p: NotifPrefs, now: number, days: Date[]): Promise<KeepInTouchPlanned[]> {
  const { contacts, logs } = await getKeepInTouch(db);
  const states = contactStates(contacts, logs, dayKey(new Date(now))).filter((s) => s.contact.remind !== 'off');
  if (!states.length) return [];
  const out: KeepInTouchPlanned[] = [];
  const timeOn = (d: Date, t: string, fallback: [number, number]) => {
    const [h, m] = t.split(':').map(Number);
    const at = new Date(d);
    at.setHours(Number.isFinite(h) ? h! : fallback[0], Number.isFinite(m) ? m! : fallback[1], 0, 0);
    return at.getTime();
  };
  for (const d of days) {
    const day = dayKey(d);
    const dow = d.getDay();
    const weekend = dow === 6 || dow === 0;
    if (weekend) {
      const at = dow === 6 ? timeOn(d, p.keepInTouchSat, [19, 0]) : timeOn(d, p.keepInTouchSun, [17, 30]);
      if (at <= now) continue;
      const saturday = dayKey(addDays(d, dow === 0 ? -1 : 0));
      const weekEnd = dayKey(addDays(d, 6));
      const on = states
        .filter((s) => s.due <= weekEnd && !(s.last && s.last >= saturday))
        .sort((a, b) => a.due.localeCompare(b.due));
      if (on.length) {
        const one = on.length === 1 ? on[0]! : null;
        out.push({
          id: `keep-in-touch-${day}`,
          at,
          title: one ? `Weekend call: ${titleOf(one.contact)} · ${whenText(one, day)}` : `Weekend calls: ${on.length} people`,
          body: one ? (one.contact.note ?? 'A few minutes keeps the tie strong.') : on.map((s) => `${titleOf(s.contact)} (${whenText(s, day)})`).join('\n'),
          url: 'ihsan://keep-in-touch',
          data: { kind: 'keep-in-touch' },
        });
      } else {
        const next = [...states].sort((a, b) => a.due.localeCompare(b.due))[0]!;
        out.push({
          id: `keep-in-touch-${day}`,
          at,
          title: 'Keep in touch · all caught up',
          body: `Nobody's due this week. Next: ${titleOf(next.contact)}, ${whenText(next, day)}. A call anyway never hurts.`,
          url: 'ihsan://keep-in-touch',
          data: { kind: 'keep-in-touch' },
        });
      }
      continue;
    }
    // Weekdays: only the due day, for people who asked for it.
    const on = states.filter((s) => s.contact.remind === 'due' && day >= s.due && differenceInCalendarDays(parseISO(day), parseISO(s.due)) % 3 === 0);
    const at = timeOn(d, p.keepInTouchTime, [19, 30]);
    if (!on.length || at <= now) continue;
    const one = on.length === 1 ? on[0]! : null;
    out.push({
      id: `keep-in-touch-${day}`,
      at,
      title: one ? `${titleOf(one.contact)} · ${whenText(one, day)}` : `Keep in touch: ${on.length} people`,
      body: one ? (one.contact.note ?? 'A few minutes keeps the tie strong.') : on.map((s) => `${titleOf(s.contact)} (${whenText(s, day)})`).join('\n'),
      url: 'ihsan://keep-in-touch',
      data: { kind: 'keep-in-touch' },
    });
  }
  return out;
}

function whenText(s: ContactState, day: string): string {
  const late = differenceInCalendarDays(parseISO(day), parseISO(s.due));
  if (late > 0) return `${late} day${late === 1 ? '' : 's'} late`;
  if (late === 0) return 'due today';
  return `due ${format(parseISO(s.due), 'EEE')}`;
}
