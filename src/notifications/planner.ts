import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';
import { addDays, endOfDay, format, getDaysInMonth, parseISO, startOfDay, startOfMonth, subDays } from 'date-fns';

import { labelForCategoryId, normalizeExpenseCategoryId } from '../data/expenseCategories';
import { getJourney } from '../db/journeyRepos';
import { getDebts } from '../db/moneyRepos';
import { currentLine, needOf, sharedLevel } from '../journey/engine';
import { getFardPrayersForDay } from '../db/prayerRepos';
import { getExpenseCategoryTargets, getExpenseTotalsByCategoryInRange, getHabitLogs, getHabits, getSubscriptions, getTasks } from '../db/repos';
import type { FardPrayerKey, TaskRow } from '../db/types';
import { FARD_ORDER, loadPrayerRange, prayerWindowEnd, type PrayerDay } from '../services/prayerTimes';
import { getDisplayName } from '../services/profile';
import { formatAed } from '../utils/money';
import { habitStreakDays } from '../utils/streaks';
import { sortTasksForHomeTopFocus } from '../utils/taskExpiry';
import { journeyBriefLine, planJourney } from './journeyNotifs';
import { planKeepInTouch } from './keepInTouchNotifs';
import { getNotifPrefs, getReminders, type NotifPrefs, type Reminder } from './prefs';
import { CHANNELS, notificationsAllowed, setupNotifications } from './setup';

/**
 * Plans every notification for the next 7 days from what's in the database, and keeps the phone's schedule
 * in step: unchanged ones stay, changed ones are replaced, stale ones cancelled. Runs when the app opens, after
 * data changes, after a notification action, and when a home-screen widget refreshes.
 */

const DAYS = 7;
const LATE_NUDGE_MIN = 30;

type Planned = {
  id: string;
  at: number;
  title: string;
  body: string;
  channel: string;
  category?: string;
  url?: string;
  data?: Record<string, unknown>;
  /** Not moved by quiet hours (salah, the Fajr wake-up). */
  exempt?: boolean;
};

const hm = (s: string) => {
  const [h, m] = s.split(':').map(Number);
  return { h: h ?? 0, m: m ?? 0 };
};
const atTime = (day: Date, s: string) => {
  const { h, m } = hm(s);
  const d = new Date(day);
  d.setHours(h, m, 0, 0);
  return d.getTime();
};
const minutesOf = (s: string) => hm(s).h * 60 + hm(s).m;
const clock = (ms: number) => format(ms, 'h:mm a');
const dayKey = (d: Date | number) => format(d, 'yyyy-MM-dd');
const short = (s: string, n = 32) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** Inside quiet hours → moved to when they end. */
function outOfQuiet(at: number, p: NotifPrefs): number {
  if (!p.quiet) return at;
  const d = new Date(at);
  const m = d.getHours() * 60 + d.getMinutes();
  const start = minutesOf(p.quietStart);
  const end = minutesOf(p.quietEnd);
  const inQuiet = start > end ? m >= start || m < end : m >= start && m < end;
  if (!inQuiet) return at;
  const base = start > end && m >= start ? addDays(d, 1) : d;
  return atTime(base, p.quietEnd);
}

/** Once a prayer is logged: its late nudge, snoozes and anything still in the shade go away. */
export async function clearSalahReminders(day: string, key: FardPrayerKey): Promise<void> {
  for (const base of [`salah-${day}-${key}`, `late-${day}-${key}`]) {
    await Notifications.cancelScheduledNotificationAsync(base).catch(() => undefined);
    await Notifications.cancelScheduledNotificationAsync(`snooze-${base}`).catch(() => undefined);
    await Notifications.dismissNotificationAsync(base).catch(() => undefined);
    await Notifications.dismissNotificationAsync(`snooze-${base}`).catch(() => undefined);
  }
}

const isOpen = (t: TaskRow) => t.recurrence !== 'none' || t.completed_at == null;

export async function planNotifications(db: SQLiteDatabase): Promise<number> {
  await setupNotifications();
  if (!(await notificationsAllowed())) return 0;
  const p = await getNotifPrefs();
  const now = Date.now();
  const today = startOfDay(now);
  const days = Array.from({ length: DAYS }, (_, i) => addDays(today, i));
  const out: Planned[] = [];

  const [tasks, prayerDays, loggedToday, name, reminders] = await Promise.all([
    getTasks(db),
    loadPrayerRange(db, DAYS + 1).catch(() => [] as PrayerDay[]),
    getFardPrayersForDay(db, dayKey(today)),
    getDisplayName().catch(() => ''),
    getReminders(),
  ]);
  const byDay = new Map(prayerDays.map((d) => [d.day, d]));
  // The prayers this Journey level asks for: on weekends (where misses cluster) they always get a "time is ending" nudge.
  const journeyPrayers = await getJourney(db, new Date())
    .then((j) => new Set(needOf(currentLine(j.items.filter((i) => i.area === 'deen'), sharedLevel(j.areas.map((a) => a.camp)))).prayers ?? []))
    .catch(() => new Set<string>());
  // Logged in the app or from a widget: drop that prayer's snoozes and anything still in the shade.
  for (const k of Object.keys(loggedToday) as FardPrayerKey[]) await clearSalahReminders(dayKey(today), k);
  const open = tasks.filter(isOpen);

  // Salah, the late nudge and the Fajr wake-up.
  for (const [i, d] of days.entries()) {
    const pd = byDay.get(dayKey(d));
    const next = byDay.get(dayKey(addDays(d, 1)));
    if (!pd) continue;
    const logged = (k: FardPrayerKey) => i === 0 && loggedToday[k] != null;
    for (const { key, name: pname } of FARD_ORDER) {
      if (!p.prayers[key] || logged(key)) continue;
      const start = pd.times[key];
      out.push({
        id: `salah-${pd.day}-${key}`,
        at: start,
        title: `${pname} · ${clock(start)}`,
        body: 'Time for salah. Tap Prayed once you have prayed.',
        channel: CHANNELS.salah,
        category: 'salah',
        url: 'ihsan://deen',
        data: { kind: 'salah', day: pd.day, key },
        exempt: true,
      });
      const weekendNeed = journeyPrayers.has(key) && [0, 6].includes(d.getDay());
      if ((p.lateNudge || weekendNeed) && (key !== 'isha' || next)) {
        const end = prayerWindowEnd(key, pd, next ?? pd);
        const at = end - LATE_NUDGE_MIN * 60_000;
        if (at > start + 10 * 60_000) {
          out.push({
            id: `late-${pd.day}-${key}`,
            at,
            title: weekendNeed ? `Weekend: ${pname} ends at ${clock(end)}` : `${pname} ends at ${clock(end)}`,
            body: weekendNeed
              ? `${LATE_NUDGE_MIN} minutes left. Your Journey needs it; don't let the weekend break the run.`
              : `${LATE_NUDGE_MIN} minutes left and it isn't logged yet.`,
            channel: CHANNELS.salah,
            category: 'salah',
            url: 'ihsan://deen',
            data: { kind: 'salah', day: pd.day, key },
            exempt: true,
          });
        }
      }
    }
    if (p.wake && !logged('fajr')) {
      const at = Math.max(pd.times.fajr, Math.min(atTime(d, p.wakeTime), pd.sunrise - 30 * 60_000));
      out.push({
        id: `wake-${pd.day}`,
        at,
        title: 'Wake up for Fajr',
        body: `Fajr is until sunrise at ${clock(pd.sunrise)}. Get up and pray.`,
        channel: CHANNELS.wake,
        category: 'wake',
        url: 'ihsan://deen',
        data: { kind: 'wake', day: pd.day },
        exempt: true,
      });
    }
  }

  // Morning brief.
  if (p.brief) {
    const journeyLine = await journeyBriefLine(db, now).catch(() => null);
    for (const d of days) {
      const at = atTime(d, p.briefTime);
      const pd = byDay.get(dayKey(d));
      const top = sortTasksForHomeTopFocus(open, at)
        .filter((t) => !(t.recurrence !== 'none' && t.due_at != null && t.due_at > endOfDay(d).getTime()))
        .slice(0, 3);
      const overdue = open.filter((t) => t.recurrence === 'none' && t.due_at != null && t.due_at < startOfDay(d).getTime()).length;
      const salah = pd ? FARD_ORDER.filter((f) => pd.times[f.key] > at).map((f) => `${f.name} ${clock(pd.times[f.key])}`) : [];
      const lines = [
        // The journey line is only true for today; later briefs are re-planned before they fire.
        journeyLine && dayKey(d) === dayKey(today) ? journeyLine : null,
        top.length ? `Top 3: ${top.map((t) => short(t.title, 28)).join(' · ')}` : 'No tasks lined up. A good day to plan one thing.',
        salah.length ? `Salah: ${salah.join(' · ')}` : null,
        overdue ? `${overdue} overdue task${overdue === 1 ? '' : 's'}` : null,
      ].filter(Boolean);
      out.push({
        id: `brief-${dayKey(d)}`,
        at,
        title: name ? `Good morning, ${name.split(' ')[0]}` : 'Good morning',
        body: lines.join('\n'),
        channel: CHANNELS.brief,
        url: 'ihsan://today',
        data: { kind: 'brief' },
      });
    }
  }

  // Task reminder times.
  if (p.tasks) {
    for (const t of open) {
      if (!t.remind_time) continue;
      let day: Date;
      if (t.due_at != null) {
        if (t.due_at < today.getTime()) continue; // overdue: the evening check covers it
        day = startOfDay(t.due_at);
      } else {
        day = atTime(today, t.remind_time) > now ? today : addDays(today, 1);
      }
      out.push({
        id: `task-${t.id}`,
        at: atTime(day, t.remind_time),
        title: t.title,
        body: [t.priority === 'high' ? 'High priority' : null, t.due_at ? `Due ${format(t.due_at, 'EEE d MMM')}` : null, t.description?.split('\n')[0]]
          .filter(Boolean)
          .join(' · ') || 'Reminder',
        channel: CHANNELS.reminders,
        category: 'task',
        url: `ihsan://task/${t.id}`,
        data: { kind: 'task', id: t.id },
      });
    }
  }

  // Evening check: one-off tasks due by today that are still open.
  if (p.overdue) {
    for (const d of days) {
      const end = endOfDay(d).getTime();
      const list = open.filter((t) => t.recurrence === 'none' && t.due_at != null && t.due_at <= end);
      if (!list.length) continue;
      out.push({
        id: `overdue-${dayKey(d)}`,
        at: atTime(d, p.overdueTime),
        title: `${list.length} task${list.length === 1 ? '' : 's'} still open today`,
        body: `${list.slice(0, 3).map((t) => short(t.title)).join(' · ')}${list.length > 3 ? ` +${list.length - 3}` : ''}\nMove them to tomorrow?`,
        channel: CHANNELS.reminders,
        category: 'overdue',
        url: 'ihsan://plan',
        data: { kind: 'overdue', day: dayKey(d) },
      });
    }
  }

  // Streak habits at risk. With Journey's night check-in on, they're listed in it instead of their own reminder.
  const habitsLeftToday: string[] = [];
  if (p.habits) {
    const habits = (await getHabits(db)).filter((h) => h.mode === 'streak');
    const risk: { title: string; streak: number; doneToday: boolean }[] = [];
    for (const h of habits) {
      const logs = await getHabitLogs(db, h.id);
      const doneToday = logs.some((l) => l.completed && l.day === dayKey(today));
      const streak = habitStreakDays(h, logs);
      if (streak > 0) risk.push({ title: h.title, streak, doneToday });
      if (!doneToday) habitsLeftToday.push(short(h.title, 24));
    }
    for (const [i, d] of days.entries()) {
      if (p.journeyNight) break;
      const list = risk.filter((r) => !(i === 0 && r.doneToday));
      if (!list.length) continue;
      out.push({
        id: `habits-${dayKey(d)}`,
        at: atTime(d, p.habitsTime),
        title: "Don't break your streak",
        body: `${list
          .slice(0, 3)
          .map((r) => `${short(r.title, 24)} · ${r.streak + i} days`)
          .join('\n')}\nLog before midnight to keep it going.`,
        channel: CHANNELS.reminders,
        url: 'ihsan://habits',
        data: { kind: 'habits' },
      });
    }
  }

  // Journey: night check-in, don't miss twice, the week closing. A problem here never stops the rest.
  if (p.journeyNight || p.journeyMissed || p.journeyWeek) {
    try {
      for (const j of await planJourney(db, p, now, habitsLeftToday)) out.push({ ...j, channel: CHANNELS.reminders });
    } catch (e) {
      console.warn('[notifications] journey', e);
    }
  }

  // Keep in touch: one evening list of who's due.
  if (p.keepInTouch) {
    try {
      for (const k of await planKeepInTouch(db, p, now, days)) out.push({ ...k, channel: CHANNELS.reminders });
    } catch (e) {
      console.warn('[notifications] keep in touch', e);
    }
  }

  // Jumu'ah: Thursday after Maghrib, Friday late morning.
  if (p.friday) {
    for (const d of days) {
      if (d.getDay() === 4) {
        const pd = byDay.get(dayKey(d));
        out.push({
          id: `jumuah-eve-${dayKey(d)}`,
          at: pd ? pd.times.maghrib + 20 * 60_000 : atTime(d, '18:00'),
          title: "Jumu'ah begins tonight",
          body: 'Read Surah Al-Kahf before Friday Maghrib, and send salawat on the Prophet ﷺ.',
          channel: CHANNELS.reminders,
          url: 'ihsan://deen',
          data: { kind: 'friday' },
        });
      }
      if (d.getDay() === 5) {
        out.push({
          id: `jumuah-${dayKey(d)}`,
          at: atTime(d, '11:30'),
          title: "Jumu'ah Mubarak",
          body: 'Al-Kahf before Maghrib, extra salawat, and the hour of dua before sunset.',
          channel: CHANNELS.reminders,
          url: 'ihsan://deen',
          data: { kind: 'friday' },
        });
      }
    }
  }

  // Subscriptions and debts with a date.
  if (p.subscriptions) {
    for (const s of await getSubscriptions(db)) {
      if (s.suppress_reminder) continue;
      const renew = parseISO(s.renews_on);
      for (const [before, label] of [
        [2, 'renews in 2 days'],
        [0, 'renews today'],
      ] as const) {
        out.push({
          id: `sub-${s.id}-${before}`,
          at: atTime(subDays(renew, before), '10:00'),
          title: `${s.title} ${label}`,
          body: `${s.amount} ${s.currency} on ${format(renew, 'EEE d MMM')}. Cancel it now if you don't need it.`,
          channel: CHANNELS.money,
          url: 'ihsan://subscriptions',
          data: { kind: 'subscription' },
        });
      }
    }
    for (const debt of await getDebts(db)) {
      if (debt.status !== 'open' || !debt.due_date) continue;
      const due = parseISO(debt.due_date);
      const left = Math.max(0, debt.principal - debt.paid);
      const what =
        debt.kind === 'owed_to_me' ? `${debt.person} should repay you ${formatAed(left)}` : `Repay ${debt.person} ${formatAed(left)}`;
      for (const [before, label] of [
        [2, 'due in 2 days'],
        [0, 'due today'],
      ] as const) {
        out.push({
          id: `debt-${debt.id}-${before}`,
          at: atTime(subDays(due, before), '10:00'),
          title: `${what}`,
          body: `${debt.title ? `${debt.title} · ` : ''}${label}, ${format(due, 'EEE d MMM')}.`,
          channel: CHANNELS.money,
          url: `ihsan://debts`,
          data: { kind: 'debt' },
        });
      }
    }
  }

  // Weekly review on Sunday.
  if (p.review) {
    for (const d of days) {
      if (d.getDay() !== 0) continue;
      out.push({
        id: `review-${dayKey(d)}`,
        at: atTime(d, p.reviewTime),
        title: 'Your week in numbers',
        body: 'Prayers, habits and money for the week, and one focus for the next.',
        channel: CHANNELS.reminders,
        url: 'ihsan://review',
        data: { kind: 'review' },
      });
    }
  }

  // Care routines and money dates.
  if (p.reminders) {
    for (const r of reminders) {
      if (!r.on) continue;
      for (const d of days) {
        if (!occursOn(r, d)) continue;
        out.push({
          id: `rem-${r.id}-${dayKey(d)}`,
          at: atTime(d, r.time),
          title: r.title,
          body: r.body || 'Reminder',
          channel: r.group === 'money' ? CHANNELS.money : CHANNELS.reminders,
          category: 'reminder',
          data: { kind: 'reminder' },
        });
      }
    }
  }

  const planned = out
    .map((n) => ({ ...n, at: n.exempt ? n.at : outOfQuiet(n.at, p) }))
    .filter((n) => n.at > now + 5_000 && n.at < addDays(today, DAYS + 1).getTime());
  const count = await applySchedule(planned);
  await AsyncStorage.setItem(PLANNED_AT_KEY, String(Date.now()));
  return count;
}

function occursOn(r: Reminder, d: Date): boolean {
  if (r.repeat.kind === 'daily') return true;
  if (r.repeat.kind === 'weekly') return r.repeat.days.includes(d.getDay());
  // A monthly day past the month's end (e.g. 31st) falls on its last day.
  return d.getDate() === Math.min(r.repeat.day, getDaysInMonth(d));
}

/** Brings the phone's scheduled notifications in line with `planned`. Snoozes are left alone. */
async function applySchedule(planned: Planned[]): Promise<number> {
  const existing = await Notifications.getAllScheduledNotificationsAsync();
  const sigOf = (n: Planned) => `${n.at}|${n.title}|${n.body}|${n.category ?? ''}`;
  const want = new Map(planned.map((n) => [n.id, n]));
  const have = new Map<string, string>();
  for (const e of existing) {
    const id = e.identifier;
    if (id.startsWith('snooze-')) continue;
    const w = want.get(id);
    const sig = (e.content.data as { sig?: string } | null)?.sig;
    if (!w || sig !== sigOf(w)) await Notifications.cancelScheduledNotificationAsync(id);
    else have.set(id, sig);
  }
  for (const n of planned) {
    if (have.has(n.id)) continue;
    await Notifications.scheduleNotificationAsync({
      identifier: n.id,
      content: {
        title: n.title,
        body: n.body,
        categoryIdentifier: n.category,
        data: { ...n.data, url: n.url, channel: n.channel, sig: sigOf(n) },
        priority: Notifications.AndroidNotificationPriority.HIGH,
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: n.at, channelId: n.channel },
    });
  }
  return planned.length;
}

const BUDGET_ALERTED_KEY = '@power_app_budget_alerted';

/** Shows a notification the first time a category passes 80% or 100% of its monthly budget. */
export async function checkBudgets(db: SQLiteDatabase): Promise<void> {
  const p = await getNotifPrefs();
  if (!p.budget || !(await notificationsAllowed())) return;
  const targets = await getExpenseCategoryTargets(db);
  if (!targets.length) return;
  const from = startOfMonth(new Date()).getTime();
  const totals = new Map<string, number>();
  for (const r of await getExpenseTotalsByCategoryInRange(db, from, Date.now())) {
    const k = normalizeExpenseCategoryId(r.category);
    totals.set(k, (totals.get(k) ?? 0) + r.total);
  }
  const month = format(from, 'yyyy-MM');
  let alerted: string[] = [];
  try {
    alerted = JSON.parse((await AsyncStorage.getItem(BUDGET_ALERTED_KEY)) ?? '[]') as string[];
  } catch {
    alerted = [];
  }
  alerted = alerted.filter((k) => k.startsWith(month));
  for (const t of targets) {
    if (t.max_amount_aed <= 0) continue;
    const spent = totals.get(normalizeExpenseCategoryId(t.category)) ?? 0;
    const level = spent >= t.max_amount_aed ? 100 : spent >= t.max_amount_aed * 0.8 ? 80 : 0;
    const key = `${month}|${t.category}|${level}`;
    if (!level || alerted.includes(key)) continue;
    alerted.push(key, `${month}|${t.category}|80`);
    await setupNotifications();
    await Notifications.scheduleNotificationAsync({
      content: {
        title: `${labelForCategoryId(t.category)}: ${level === 100 ? 'over budget' : '80% of budget used'}`,
        body: `${formatAed(spent)} of ${formatAed(t.max_amount_aed)} this month. ${level === 100 ? 'Time to pause spending here.' : 'Go easy for the rest of the month.'}`,
        data: { kind: 'budget', url: 'ihsan://money' },
      },
      trigger: { channelId: CHANNELS.money },
    });
  }
  await AsyncStorage.setItem(BUDGET_ALERTED_KEY, JSON.stringify([...new Set(alerted)]));
}

const PLANNED_AT_KEY = '@power_app_notif_planned_at';

/** Re-plans when the last plan is older than `maxAgeMs`; used by widget refreshes so the week never runs out. */
export async function planIfStale(db: SQLiteDatabase, maxAgeMs = 6 * 3_600_000): Promise<void> {
  const last = Number((await AsyncStorage.getItem(PLANNED_AT_KEY)) ?? 0);
  if (Date.now() - last < maxAgeMs) return;
  await planNotifications(db);
}

/** Debounced so a burst of edits plans once. */
let timer: ReturnType<typeof setTimeout> | null = null;
let pendingDb: SQLiteDatabase | null = null;

const runPlan = (db: SQLiteDatabase) =>
  planNotifications(db)
    .then(() => checkBudgets(db))
    .catch((e) => console.warn('[notifications] plan failed', e));

export function planSoon(db: SQLiteDatabase, delay = 2500): void {
  if (timer) clearTimeout(timer);
  pendingDb = db;
  timer = setTimeout(() => {
    timer = null;
    pendingDb = null;
    void runPlan(db);
  }, delay);
}

/** JS timers stop in the background: run a pending plan now when the app is being left. */
export function flushPlan(): void {
  if (!timer || !pendingDb) return;
  clearTimeout(timer);
  timer = null;
  const db = pendingDb;
  pendingDb = null;
  void runPlan(db);
}
