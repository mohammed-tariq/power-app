import AsyncStorage from '@react-native-async-storage/async-storage';
import { addDays, addMonths, differenceInCalendarDays, endOfMonth, format, parseISO, startOfMonth } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';
import type { Ionicons } from '@expo/vector-icons';

import { labelForCategoryId, normalizeExpenseCategoryId } from '../data/expenseCategories';
import { getJourney } from '../db/journeyRepos';
import { getKeepInTouch, logContact } from '../db/keepInTouchRepos';
import { currentLine, needOf, sharedLevel } from '../journey/engine';
import { getQadha, makeUpDay } from '../journey/qadha';
import type { FardPrayerKey } from '../db/types';
import { addDebtPayment, getAllContributions, getDebts, getPurchaseGoals, updateDebt } from '../db/moneyRepos';
import { getFardPrayersForDay, upsertFardPrayer } from '../db/prayerRepos';
import { getExpenseCategoryTargets, getExpenseTotalsByCategoryInRange, getSubscriptions, getTasks, setTaskCompleted } from '../db/repos';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { formatAed } from '../utils/money';
import { savingsPlan } from '../utils/savings';
import { isTaskOpen } from '../utils/taskExpiry';
import { getAutoLogSince } from './autoLog';
import { findNewPayments } from './expenseImport';
import { findTransfers } from './transfers';
import { contactStates, dueText, titleOf } from './keepInTouch';
import { FARD_ORDER, duePrayers, formatShortTime, loadPrayerDays, prayerWindowEnd } from './prayerTimes';
import { getIncome, getMonthlySaving } from './savingsAdvisor';
import { getMailNeeds, openInGmail, setMailState } from './mail';

export type NeedGroup = 'today' | 'money' | 'email' | 'info';

/** One thing waiting on the user, with the one tap that handles it (or the screen that does). */
export type NeedItem = {
  key: string;
  group: NeedGroup;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  sub: string;
  /** Lower comes first: things with a deadline lead. */
  rank: number;
  warm?: boolean;
  action: { label: string; run?: (db: SQLiteDatabase) => Promise<string | void>; to?: { name: keyof RootStackParamList; params?: object } };
};

const SNOOZE_KEY = '@power_app_needs_snooze';
const DAY = 86_400_000;

async function getSnoozed(): Promise<Record<string, number>> {
  try {
    return JSON.parse((await AsyncStorage.getItem(SNOOZE_KEY)) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
}

/** Hides an item until tomorrow morning (or until `until`). */
export async function snoozeNeed(key: string, until?: number): Promise<void> {
  const all = await getSnoozed();
  const now = Date.now();
  for (const k of Object.keys(all)) if (all[k]! < now) delete all[k];
  const tomorrow = new Date(addDays(new Date(), 1).setHours(6, 0, 0, 0)).getTime();
  await AsyncStorage.setItem(SNOOZE_KEY, JSON.stringify({ ...all, [key]: until ?? tomorrow }));
}

/** Each source is read on its own, so one failing (no prayer times offline…) never hides the rest. */
async function safe<T>(f: () => Promise<T[]>): Promise<T[]> {
  try {
    return await f();
  } catch (e) {
    console.warn('[needs you]', e);
    return [];
  }
}

export async function getNeeds(db: SQLiteDatabase): Promise<NeedItem[]> {
  const now = Date.now();
  const today = format(now, 'yyyy-MM-dd');
  const parts = await Promise.all([
    // The prayers this Journey level asks for, once their time has come today and they aren't logged.
    safe<NeedItem>(async () => {
      const journey = await getJourney(db, new Date());
      const level = sharedLevel(journey.areas.map((a) => a.camp));
      const required = new Set(needOf(currentLine(journey.items.filter((i) => i.area === 'deen'), level)).prayers ?? []);
      if (!required.size) return [];
      const days = await loadPrayerDays(db);
      if (!days) return [];
      const logged = await getFardPrayersForDay(db, today);
      // Never miss twice: if yesterday's prayers weren't kept, today's matter more, and yesterday can still be made up.
      const yesterday = format(addDays(now, -1), 'yyyy-MM-dd');
      const yLogged = await getFardPrayersForDay(db, yesterday);
      const qadha = await getQadha();
      const yMissing = [...required].filter((k) => {
        const s = yLogged[k as FardPrayerKey]?.status;
        return !(s === 'on_time' || s === 'late') && !qadha.has(`${yesterday}:${k}`);
      }) as FardPrayerKey[];
      const out: NeedItem[] = [];
      if (yMissing.length) {
        const names = yMissing.map((k) => FARD_ORDER.find((p) => p.key === k)!.name).join(' + ');
        out.push({
          key: `qadha:${yesterday}`,
          group: 'today',
          icon: 'refresh-outline',
          title: `Make up yesterday's ${names}`,
          sub: 'Prayed it as qadha? It saves the day for your Journey',
          rank: 1,
          action: {
            label: 'Made up',
            run: async (d) => {
              await makeUpDay(d, yesterday, yMissing);
              return `${names} made up`;
            },
          },
        });
      }
      return out.concat(duePrayers(days.today, now)
        .filter((k) => required.has(k) && !logged[k])
        .map((k) => {
          const end = prayerWindowEnd(k, days.today, days.tomorrow);
          const name = FARD_ORDER.find((p) => p.key === k)!.name;
          const open = end > now;
          return {
            key: `prayer:${today}:${k}`,
            group: 'today',
            icon: 'moon-outline',
            title: `${name} not logged`,
            sub: `${yMissing.length ? "Missed yesterday · don't miss twice" : 'For your Journey level'} · ${open ? `ends ${formatShortTime(end)}` : 'its time has passed'}`,
            rank: open ? 0 : 1,
            warm: open || yMissing.length > 0,
            action: {
              label: 'Prayed',
              run: async (d) => {
                await upsertFardPrayer(d, today, k, open ? 'on_time' : 'late');
                return `${name} logged`;
              },
            },
          } satisfies NeedItem;
        }));
    }),
    // Loans and pay-later instalments due within 5 days (or late).
    safe<NeedItem>(async () =>
      (await getDebts(db))
        .filter((d) => d.status === 'open' && d.kind !== 'owed_to_me' && d.due_date && (d.monthly_payment ?? 0) > 0)
        .filter((d) => differenceInCalendarDays(parseISO(d.due_date!), now) <= 5)
        .map((d) => {
          const days = differenceInCalendarDays(parseISO(d.due_date!), now);
          return {
            key: `debt:${d.id}:${d.due_date}`,
            group: 'today',
            icon: 'card-outline',
            title: `${d.title ?? d.person} due ${days < 0 ? `${-days} days ago` : days === 0 ? 'today' : format(parseISO(d.due_date!), 'd MMM')}`,
            sub: `${d.person} · ${formatAed(d.monthly_payment!)}`,
            rank: days < 0 ? 0 : 2 + days,
            warm: days <= 1,
            action: {
              label: 'Paid',
              run: async (x) => {
                await addDebtPayment(x, d.id, d.monthly_payment!, 'Paid (Needs you)');
                await updateDebt(x, d.id, { due_date: format(addMonths(parseISO(d.due_date!), 1), 'yyyy-MM-dd') });
                return `${d.person} payment recorded`;
              },
            },
          } satisfies NeedItem;
        }),
    ),
    // Tasks past their due time.
    safe<NeedItem>(async () =>
      (await getTasks(db))
        .filter((t) => t.due_at && t.due_at < now && isTaskOpen(t))
        .slice(0, 5)
        .map((t) => ({
          key: `task:${t.id}:${t.due_at}`,
          group: 'today',
          icon: 'checkbox-outline',
          title: t.title,
          sub: `Was due ${format(t.due_at!, 'EEE d MMM')}`,
          rank: 3,
          action: {
            label: 'Done',
            run: async (d) => {
              await setTaskCompleted(d, t.id, true);
              return 'Task done';
            },
          },
        })),
    ),
    // People due a call, message or visit.
    safe<NeedItem>(async () => {
      const { contacts, logs } = await getKeepInTouch(db);
      return contactStates(contacts, logs, today)
        .filter((s) => s.section === 'due')
        .map((s) => ({
          key: `kit:${s.contact.id}:${s.due}`,
          group: 'today',
          icon: 'call-outline',
          title: titleOf(s.contact),
          sub: dueText(s),
          rank: s.late > 0 ? 4 : 5,
          warm: s.late > 2,
          action: {
            label: s.contact.how === 'call' ? 'Called' : s.contact.how === 'visit' ? 'Visited' : 'Messaged',
            run: async (d) => {
              await logContact(d, s.contact.id, today);
              return `${s.contact.name} done`;
            },
          },
        }));
    }),
    // Money to or from people: never counted until the user says what it was for.
    safe<NeedItem>(async () => {
      const since = await getAutoLogSince();
      if (!since) return [];
      return (await findTransfers(db, since)).slice(0, 3).map((t) => ({
        key: `transfer:${t.key}`,
        group: 'money' as const,
        icon: 'swap-horizontal-outline' as const,
        title: t.dir === 'out' ? `Sent ${formatAed(t.amount)} to ${t.person ?? 'someone'}` : `${t.person ?? 'Someone'} sent you ${formatAed(t.amount)}`,
        sub: 'What was it for? Not counted until you say',
        rank: 5,
        action: { label: 'Answer', to: { name: 'PaymentsImport' as const } },
      }));
    }),
    // Bank payments that need a decision.
    safe<NeedItem>(async () => {
      const since = await getAutoLogSince();
      if (!since) return [];
      const unclear = (await findNewPayments(db, since)).fresh.filter((p) => !p.suggested && p.flag !== 'transfer');
      if (!unclear.length) return [];
      return [
        {
          key: `payments:${unclear.map((p) => p.key).join(',').length}:${unclear[0]!.key}`,
          group: 'money',
          icon: 'chatbox-ellipses-outline',
          title: `${unclear.length} payment${unclear.length > 1 ? 's' : ''} need a look`,
          sub: unclear
            .slice(0, 2)
            .map((p) => `${p.title} ${formatAed(p.amount)}`)
            .join(' · '),
          rank: 6,
          action: { label: 'Review', to: { name: 'PaymentsImport' } },
        },
      ];
    }),
    // Categories over budget this month.
    safe<NeedItem>(async () => {
      const [targets, spent] = await Promise.all([
        getExpenseCategoryTargets(db),
        getExpenseTotalsByCategoryInRange(db, startOfMonth(now).getTime(), endOfMonth(now).getTime()),
      ]);
      const by = new Map<string, number>();
      for (const r of spent) by.set(normalizeExpenseCategoryId(r.category), (by.get(normalizeExpenseCategoryId(r.category)) ?? 0) + r.total);
      return targets
        .map((t) => ({ c: normalizeExpenseCategoryId(t.category), over: (by.get(normalizeExpenseCategoryId(t.category)) ?? 0) - t.max_amount_aed }))
        .filter((x) => x.over > 0)
        .sort((a, b) => b.over - a.over)
        .slice(0, 2)
        .map((x) => ({
          key: `budget:${format(now, 'yyyy-MM')}:${x.c}`,
          group: 'money',
          icon: 'pie-chart-outline',
          title: `${labelForCategoryId(x.c)} ${formatAed(Math.round(x.over))} over`,
          sub: `Budget for ${format(now, 'MMMM')}`,
          rank: 8,
          warm: true,
          action: { label: 'See', to: { name: 'Months' } },
        }));
    }),
    // Subscriptions renewing in the next 3 days.
    safe<NeedItem>(async () =>
      (await getSubscriptions(db))
        .filter((s) => {
          const d = differenceInCalendarDays(parseISO(s.renews_on), now);
          return d >= 0 && d <= 3;
        })
        .map((s) => ({
          key: `sub:${s.id}:${s.renews_on}`,
          group: 'money',
          icon: 'repeat-outline',
          title: `${s.title} renews ${format(parseISO(s.renews_on), 'EEE d MMM')}`,
          sub: `${s.currency === 'AED' ? formatAed(s.amount) : `${s.currency} ${s.amount}`} · still worth it?`,
          rank: 7,
          action: {
            label: 'Keep',
            // Kept: quiet until the day after it renews.
            run: async () => {
              await snoozeNeed(`sub:${s.id}:${s.renews_on}`, parseISO(s.renews_on).getTime() + 2 * DAY);
              return `Keeping ${s.title}`;
            },
          },
        })),
    ),
    // Something saved up for and past its cooling-off.
    safe<NeedItem>(async () => {
      const goals = await getPurchaseGoals(db);
      const plan = savingsPlan(goals, await getAllContributions(db), await getMonthlySaving());
      return plan.queue
        .filter((q) => q.ready === 'now' && !q.cooling)
        .map((q) => ({
          key: `buy:${q.goal.id}`,
          group: 'money',
          icon: 'flag-outline',
          title: `${q.goal.title} is ready to buy`,
          sub: `${formatAed(q.goal.price)} saved up`,
          rank: 9,
          action: { label: 'Open', to: { name: 'SavingsGoal', params: { id: q.goal.id } } },
        }));
    }),
    // Emails that need a reply or a look (the Gmail script + AI triage). Opening one clears it.
    safe<NeedItem>(async () =>
      (await getMailNeeds(db)).map((m) => {
        const reply = m.need_kind === 'reply';
        const dueIn = m.due_day ? differenceInCalendarDays(parseISO(m.due_day), now) : null;
        const due = dueIn == null ? null : dueIn <= 0 ? 'Today' : dueIn === 1 ? 'Tomorrow' : `Due ${format(parseISO(m.due_day!), 'd MMM')}`;
        return {
          key: `mail:${m.id}`,
          group: 'email' as const,
          icon: reply ? ('mail-unread-outline' as const) : ('mail-outline' as const),
          title: m.title ?? m.subject ?? 'Email',
          sub: [due, m.need_sub].filter(Boolean).join(' · ') || (m.from_name ?? ''),
          rank: dueIn != null && dueIn <= 1 ? 2 : reply ? 6 : 10,
          warm: reply || (dueIn != null && dueIn <= 1),
          action: {
            label: 'Open',
            run: async (x) => {
              await openInGmail(m);
              await setMailState(x, m.id, 'done');
            },
          },
        };
      }),
    ),
    // Details only the user can give.
    safe<NeedItem>(async () => {
      const out: NeedItem[] = [];
      for (const d of (await getDebts(db)).filter((x) => x.status === 'open' && x.kind === 'loan' && x.principal <= 0)) {
        out.push({
          key: `info:debt:${d.id}`,
          group: 'info',
          icon: 'help-circle-outline',
          title: `${d.person} loan: how much is left?`,
          sub: 'So Debts can show when it ends',
          rank: 20,
          action: { label: 'Add', to: { name: 'Debt', params: { id: d.id } } },
        });
      }
      if (!(await getIncome())) {
        out.push({
          key: 'info:income',
          group: 'info',
          icon: 'wallet-outline',
          title: 'Add your monthly income',
          sub: 'For budgets and what you can afford',
          rank: 21,
          action: { label: 'Add', to: { name: 'SavingsGoals' } },
        });
      }
      return out;
    }),
  ]);
  const snoozed = await getSnoozed();
  return parts
    .flat()
    .filter((i) => !(snoozed[i.key] && snoozed[i.key]! > now))
    .sort((a, b) => a.rank - b.rank);
}
