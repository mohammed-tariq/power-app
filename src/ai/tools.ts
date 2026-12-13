import { endOfDay, endOfMonth, endOfWeek, format, parseISO, startOfDay, startOfMonth, startOfWeek, subMonths, subWeeks } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';

import { EXPENSE_CATEGORIES, labelForCategoryId, normalizeExpenseCategoryId } from '../data/expenseCategories';
import {
  addFlashcards,
  getCourses,
  getLibraryItems,
  parseAnalysis,
  insertLibraryItem,
} from '../db/learningRepos';
import {
  addContribution,
  addDebtPayment,
  deleteDebt,
  deletePurchaseGoal,
  getDebts,
  getPurchaseGoals,
  insertDebt,
  insertPurchaseGoal,
  type DebtKind,
} from '../db/moneyRepos';
import { clearFardPrayer, getFardPrayersForDay, getFardPrayersInRange, upsertFardPrayer } from '../db/prayerRepos';
import {
  deleteExpense,
  getExpense,
  getTask,
  updateExpense,
  updateTask,
  deleteGoal,
  deleteHabit,
  deleteNoteNode,
  deleteSubscription,
  deleteTask,
  getAllNoteNodes,
  getExpenseCategoryTargets,
  getExpensesInRange,
  getGoals,
  getHabitLogs,
  getHabits,
  getSubscriptions,
  getTasks,
  insertExpense,
  insertGoal,
  insertHabit,
  insertNoteNode,
  insertSubscription,
  insertTask,
  setTaskCompleted,
  toggleHabitLog,
  updateNoteNode,
  upsertExpenseCategoryTarget,
} from '../db/repos';
import type { FardPrayerKey, FardPrayerStatus, GoalHorizon, HabitMode, TaskPriority, TaskRecurrence } from '../db/types';
import { computePeriod, insights } from '../services/weeklyReview';
import { formatAed } from '../utils/money';
import { isTaskDoneToday } from '../utils/taskExpiry';
import type { AiPrivacy } from './settings';
import type { AiToolSpec } from './types';
import { describeRepeat, parseRepeat, taskRepeat } from '../utils/taskRepeat';
import { addToProfile, getExpert, updateExpert, type ExpertRow } from '../db/expertRepos';

/**
 * Everything the assistant can do in the app. Read tools run straight away; write tools are
 * shown to you as a confirm card first and can be undone after.
 */

const WEEKDAY_CODES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/** add_task's recurrence plus optional "mon,thu" days, as stored on the task. */
function aiRecurrence(kind: string, days: string | null): TaskRecurrence {
  if (kind === 'weekly' && days) {
    const picked = days
      .toLowerCase()
      .split(/[^a-z]+/)
      .map((d) => WEEKDAY_CODES.indexOf(d.slice(0, 3)))
      .filter((d) => d >= 0);
    if (picked.length) return `weekly:${[...new Set(picked)].sort().join(',')}`;
  }
  return (['daily', 'weekdays', 'weekend', 'weekly', 'monthly', 'yearly'].includes(kind) ? kind : 'none') as TaskRecurrence;
}

export type ToolArea = keyof AiPrivacy | 'general';

export type WriteResult = { message: string; undo?: () => Promise<void> };

/** What the confirm card shows. */
export type ToolPreview = { title: string; lines: string[] };

type Input = Record<string, unknown>;

type ReadTool = { kind: 'read'; spec: AiToolSpec; area: ToolArea; run: (db: SQLiteDatabase, input: Input) => Promise<unknown> };
type WriteTool = {
  kind: 'write';
  spec: AiToolSpec;
  area: ToolArea;
  preview: (input: Input) => ToolPreview;
  run: (db: SQLiteDatabase, input: Input) => Promise<WriteResult>;
  /** Field holding a money amount that must be above zero; otherwise the model is told to ask instead of a card being shown. */
  amountField?: string;
};
export type AiTool = ReadTool | WriteTool;

// ── input helpers (models occasionally send numbers as strings) ─────────

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v.trim() : v == null ? fallback : String(v));
const optStr = (v: unknown): string | null => {
  const s = str(v);
  return s ? s : null;
};
const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : fallback;
};
const optNum = (v: unknown): number | null => {
  const n = v == null || v === '' ? NaN : num(v, NaN);
  return Number.isFinite(n) ? n : null;
};
const today = () => format(new Date(), 'yyyy-MM-dd');
const dayOr = (v: unknown) => {
  const s = str(v);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : today();
};
const optHm = (v: unknown): string | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v ?? '').trim());
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? `${m[1]!.padStart(2, '0')}:${m[2]}` : null;
};
const optDay = (v: unknown) => {
  const s = str(v);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
};
const pretty = (day: string) => format(parseISO(day), 'EEE d MMM yyyy');

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required });
const S = (description: string) => ({ type: 'string', description });
const N = (description: string) => ({ type: 'number', description });
const E = (values: string[], description: string) => ({ type: 'string', enum: values, description });

const CATEGORY_IDS = EXPENSE_CATEGORIES.map((c) => c.id);
const PRAYERS: FardPrayerKey[] = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

function periodRange(period: string): [Date, Date] {
  const n = new Date();
  switch (period) {
    case 'last_week': {
      const s = subWeeks(startOfWeek(n, { weekStartsOn: 1 }), 1);
      return [s, endOfWeek(s, { weekStartsOn: 1 })];
    }
    case 'this_month':
      return [startOfMonth(n), endOfMonth(n)];
    case 'last_month': {
      const m = subMonths(n, 1);
      return [startOfMonth(m), endOfMonth(m)];
    }
    default:
      return [startOfWeek(n, { weekStartsOn: 1 }), endOfWeek(n, { weekStartsOn: 1 })];
  }
}

async function monthSpendByCategory(db: SQLiteDatabase) {
  const n = new Date();
  const rows = await getExpensesInRange(db, startOfMonth(n).getTime(), endOfMonth(n).getTime());
  const by: Record<string, number> = {};
  let total = 0;
  for (const r of rows) {
    const c = normalizeExpenseCategoryId(r.category);
    by[c] = (by[c] ?? 0) + r.amount;
    total += r.amount;
  }
  return { by, total };
}

// ── Read tools ───────────────────────────────────────────────────────────

const READ_TOOLS: ReadTool[] = [
  {
    kind: 'read',
    area: 'general',
    spec: {
      name: 'get_overview',
      description: 'Snapshot of today: date, prayers logged, open tasks, habits done today, this month’s spending vs budget.',
      inputSchema: obj({}),
    },
    run: async (db) => {
      const d = today();
      const [prayers, tasks, habits, spend, targets] = await Promise.all([
        getFardPrayersForDay(db, d),
        getTasks(db),
        getHabits(db),
        monthSpendByCategory(db),
        getExpenseCategoryTargets(db),
      ]);
      const habitLogs = await Promise.all(habits.map((h) => getHabitLogs(db, h.id)));
      return {
        today: d,
        weekday: format(new Date(), 'EEEE'),
        prayers: Object.fromEntries(PRAYERS.map((p) => [p, prayers[p]?.status ?? 'not logged'])),
        openTasks: tasks.filter((t) => !isTaskDoneToday(t)).length,
        habitsDoneToday: habitLogs.filter((logs) => logs.some((l) => l.day === d)).length,
        habitsTotal: habits.length,
        monthSpentAed: Math.round(spend.total),
        monthBudgetAed: targets.reduce((t, r) => t + r.max_amount_aed, 0),
      };
    },
  },
  {
    kind: 'read',
    area: 'money',
    spec: {
      name: 'query_expenses',
      description: 'Expenses in a date range (default: this month), optionally by category or text. Returns totals, per-category sums and up to `limit` rows.',
      inputSchema: obj({
        from: S('Start day yyyy-MM-dd (inclusive)'),
        to: S('End day yyyy-MM-dd (inclusive)'),
        category: E(CATEGORY_IDS, 'Category id'),
        search: S('Text to match in the title or notes'),
        limit: N('Max rows to return (default 30)'),
      }),
    },
    run: async (db, i) => {
      const from = optDay(i.from) ? parseISO(optDay(i.from)!) : startOfMonth(new Date());
      const to = optDay(i.to) ? parseISO(optDay(i.to)!) : new Date();
      let rows = await getExpensesInRange(db, startOfDay(from).getTime(), endOfDay(to).getTime());
      if (i.category) rows = rows.filter((r) => normalizeExpenseCategoryId(r.category) === i.category);
      const q = str(i.search).toLowerCase();
      if (q) rows = rows.filter((r) => `${r.title} ${r.notes ?? ''}`.toLowerCase().includes(q));
      const byCategory: Record<string, number> = {};
      for (const r of rows) {
        const c = labelForCategoryId(r.category);
        byCategory[c] = Math.round(((byCategory[c] ?? 0) + r.amount) * 100) / 100;
      }
      return {
        from: format(from, 'yyyy-MM-dd'),
        to: format(to, 'yyyy-MM-dd'),
        count: rows.length,
        totalAed: Math.round(rows.reduce((t, r) => t + r.amount, 0) * 100) / 100,
        byCategory,
        rows: rows.slice(0, num(i.limit, 30)).map((r) => ({
          id: r.id,
          title: r.title,
          amount: r.amount,
          category: labelForCategoryId(r.category),
          when: format(new Date(r.spent_at ?? r.date), 'yyyy-MM-dd HH:mm'),
        })),
      };
    },
  },
  {
    kind: 'read',
    area: 'money',
    spec: { name: 'get_budgets', description: 'Monthly budget per category with this month’s spending so far.', inputSchema: obj({}) },
    run: async (db) => {
      const [targets, spend] = await Promise.all([getExpenseCategoryTargets(db), monthSpendByCategory(db)]);
      return {
        month: format(new Date(), 'MMMM yyyy'),
        dayOfMonth: new Date().getDate(),
        categories: CATEGORY_IDS.map((c) => ({
          category: c,
          label: labelForCategoryId(c),
          budgetAed: targets.find((t) => t.category === c)?.max_amount_aed ?? null,
          spentAed: Math.round(spend.by[c] ?? 0),
        })).filter((c) => c.budgetAed != null || c.spentAed > 0),
      };
    },
  },
  {
    kind: 'read',
    area: 'money',
    spec: { name: 'list_subscriptions', description: 'Recurring subscriptions with amount and next renewal day.', inputSchema: obj({}) },
    run: async (db) =>
      (await getSubscriptions(db)).map((s) => ({ id: s.id, title: s.title, amount: s.amount, currency: s.currency, renewsOn: s.renews_on })),
  },
  {
    kind: 'read',
    area: 'money',
    spec: {
      name: 'list_purchase_goals',
      description: 'Things the user is saving up to buy (e.g. a phone): price, saved so far, target date.',
      inputSchema: obj({}),
    },
    run: async (db) =>
      (await getPurchaseGoals(db)).map((g) => ({
        id: g.id,
        title: g.title,
        priceAed: g.price,
        savedAed: g.saved,
        targetDate: g.target_date,
        status: g.status,
      })),
  },
  {
    kind: 'read',
    area: 'money',
    spec: {
      name: 'list_debts',
      description: 'Money the user owes people (i_owe), money owed to the user (owed_to_me) and loans, with paid and remaining amounts.',
      inputSchema: obj({}),
    },
    run: async (db) =>
      (await getDebts(db)).map((d) => ({
        id: d.id,
        kind: d.kind,
        person: d.person,
        title: d.title,
        principalAed: d.principal,
        paidAed: d.paid,
        remainingAed: Math.max(0, d.principal - d.paid),
        dueDate: d.due_date,
        monthlyPayment: d.monthly_payment,
        interestRate: d.interest_rate,
        status: d.status,
      })),
  },
  {
    kind: 'read',
    area: 'deen',
    spec: {
      name: 'get_prayer_stats',
      description: 'Fard prayer log counts (on_time / late / missed / not logged) per prayer for a date range (default: last 7 days).',
      inputSchema: obj({ from: S('Start day yyyy-MM-dd'), to: S('End day yyyy-MM-dd') }),
    },
    run: async (db, i) => {
      const to = optDay(i.to) ?? today();
      const from = optDay(i.from) ?? format(new Date(Date.now() - 6 * 86400000), 'yyyy-MM-dd');
      const rows = await getFardPrayersInRange(db, from, to);
      const stats = Object.fromEntries(PRAYERS.map((p) => [p, { on_time: 0, late: 0, missed: 0 }])) as Record<
        FardPrayerKey,
        Record<FardPrayerStatus, number>
      >;
      for (const r of rows) stats[r.prayer as FardPrayerKey][r.status as FardPrayerStatus] += 1;
      return { from, to, perPrayer: stats };
    },
  },
  {
    kind: 'read',
    area: 'plan',
    spec: {
      name: 'list_tasks',
      description: 'The user’s tasks with id, priority, due day and whether done today.',
      inputSchema: obj({ include_done: { type: 'boolean', description: 'Include tasks already done' } }),
    },
    run: async (db, i) =>
      (await getTasks(db))
        .filter((t) => i.include_done === true || !isTaskDoneToday(t))
        .map((t) => ({
          id: t.id,
          title: t.title,
          priority: t.priority,
          repeats: describeRepeat(taskRepeat(t)),
          due: t.due_at ? format(new Date(t.due_at), 'yyyy-MM-dd') : null,
          doneToday: isTaskDoneToday(t),
        })),
  },
  {
    kind: 'read',
    area: 'plan',
    spec: { name: 'list_habits', description: 'Habits with id, type, days done in the last 7 days and whether done today.', inputSchema: obj({}) },
    run: async (db) => {
      const habits = await getHabits(db);
      const d = today();
      const weekAgo = format(new Date(Date.now() - 6 * 86400000), 'yyyy-MM-dd');
      return Promise.all(
        habits.map(async (h) => {
          const logs = await getHabitLogs(db, h.id);
          return {
            id: h.id,
            title: h.title,
            mode: h.mode,
            doneToday: logs.some((l) => l.day === d),
            last7Days: logs.filter((l) => l.day >= weekAgo).length,
          };
        }),
      );
    },
  },
  {
    kind: 'read',
    area: 'plan',
    spec: { name: 'list_goals', description: 'Long-term goals with horizon, progress (0-100) and target date.', inputSchema: obj({}) },
    run: async (db) =>
      (await getGoals(db)).map((g) => ({
        id: g.id,
        title: g.title,
        horizon: g.horizon,
        progress: g.progress,
        target: g.target_date ? format(new Date(g.target_date), 'yyyy-MM-dd') : null,
      })),
  },
  {
    kind: 'read',
    area: 'general',
    spec: {
      name: 'get_period_review',
      description: 'Stats for a week or month: prayers, habits, tasks done, spending (against the monthly budget), plus observations. There is no score.',
      inputSchema: obj({ period: E(['this_week', 'last_week', 'this_month', 'last_month'], 'Which period') }, ['period']),
    },
    run: async (db, i) => {
      const [from, to] = periodRange(str(i.period, 'this_week'));
      const s = await computePeriod(db, from, to);
      return {
        from: format(from, 'yyyy-MM-dd'),
        to: format(to, 'yyyy-MM-dd'),
        prayed: `${s.prayed}/${s.prayersPossible}`,
        markedMissedByPrayer: s.missed,
        habits: `${s.habitsDone}/${s.habitsPossible}`,
        tasksDone: s.tasksDone,
        spentAed: Math.round(s.spent),
        monthlyBudgetAed: s.budget,
        topCategory: s.topCategory,
        observations: insights(s),
        days: s.days.filter((d) => !d.future).map((d) => ({ day: d.day, prayed: d.prayed, mood: d.mood, spent: Math.round(d.spent) })),
      };
    },
  },
  {
    kind: 'read',
    area: 'notes',
    spec: {
      name: 'search_notes',
      description: 'Search the user’s notes pages by text; returns titles and matching snippets.',
      inputSchema: obj({ query: S('Text to search for') }, ['query']),
    },
    run: async (db, i) => {
      const q = str(i.query).toLowerCase();
      const nodes = (await getAllNoteNodes(db)).filter((n) => n.type === 'page');
      return nodes
        .filter((n) => `${n.title} ${n.body_markdown ?? ''}`.toLowerCase().includes(q))
        .slice(0, 10)
        .map((n) => {
          const body = n.body_markdown ?? '';
          const at = body.toLowerCase().indexOf(q);
          return { id: n.id, title: n.title, snippet: at >= 0 ? body.slice(Math.max(0, at - 80), at + 160) : body.slice(0, 200) };
        });
    },
  },
  {
    kind: 'read',
    area: 'library',
    spec: {
      name: 'list_library',
      description: 'Books, articles and PDFs in the user’s library with status and the saved summary, plus courses and their progress.',
      inputSchema: obj({}),
    },
    run: async (db) => {
      const [items, courses] = await Promise.all([getLibraryItems(db), getCourses(db)]);
      return {
        library: items.map((it) => ({
          id: it.id,
          kind: it.kind,
          title: it.title,
          author: it.author,
          status: it.status,
          summary: parseAnalysis(it)?.summary ?? null,
        })),
        courses: courses.map((c) => ({ id: c.id, title: c.title, modules: c.modules, done: c.done, minutes: c.minutes })),
      };
    },
  },
];

// ── Write tools (confirm card first) ─────────────────────────────────────

const WRITE_TOOLS: WriteTool[] = [
  {
    kind: 'write',
    amountField: 'amount',
    area: 'money',
    spec: {
      name: 'add_expense',
      description: 'Log NEW money the user spent (AED unless they say otherwise). To change an expense that already exists, use edit_expense.',
      inputSchema: obj(
        {
          title: S('What it was, e.g. "Lunch at Operation Falafel"'),
          amount: N('Amount'),
          category: E(CATEGORY_IDS, 'Best matching category'),
          day: S('Day spent yyyy-MM-dd (default today)'),
          notes: S('Optional note'),
        },
        ['title', 'amount', 'category'],
      ),
    },
    preview: (i) => ({
      title: 'Add expense',
      lines: [`${str(i.title)} · ${formatAed(num(i.amount))}`, `${labelForCategoryId(str(i.category))} · ${pretty(dayOr(i.day))}`],
    }),
    run: async (db, i) => {
      const d = dayOr(i.day);
      const at = d === today() ? Date.now() : parseISO(d).setHours(12, 0, 0, 0);
      const row = await insertExpense(db, {
        title: str(i.title, 'Expense'),
        amount: num(i.amount),
        category: normalizeExpenseCategoryId(str(i.category)),
        currency: 'AED',
        is_planned: false,
        date: at,
        spent_at: at,
        notes: optStr(i.notes),
      });
      return { message: `Logged ${formatAed(row.amount)} · ${row.title} (expense id ${row.id})`, undo: () => deleteExpense(db, row.id) };
    },
  },
  {
    kind: 'write',
    amountField: 'monthly_max',
    area: 'money',
    spec: {
      name: 'set_budget',
      description: 'Set the monthly spending limit (AED) for a category. 0 removes it.',
      inputSchema: obj({ category: E(CATEGORY_IDS, 'Category'), monthly_max: N('Monthly limit in AED') }, ['category', 'monthly_max']),
    },
    preview: (i) => ({ title: 'Set budget', lines: [`${labelForCategoryId(str(i.category))} · ${formatAed(num(i.monthly_max))} / month`] }),
    run: async (db, i) => {
      const cat = normalizeExpenseCategoryId(str(i.category));
      const prev = (await getExpenseCategoryTargets(db)).find((t) => t.category === cat)?.max_amount_aed ?? 0;
      await upsertExpenseCategoryTarget(db, cat, num(i.monthly_max));
      return {
        message: `${labelForCategoryId(cat)} budget set to ${formatAed(num(i.monthly_max))}`,
        undo: () => upsertExpenseCategoryTarget(db, cat, prev),
      };
    },
  },
  {
    kind: 'write',
    amountField: 'amount',
    area: 'money',
    spec: {
      name: 'add_subscription',
      description: 'Track a recurring subscription.',
      inputSchema: obj(
        { title: S('Service name'), amount: N('Amount per renewal (AED)'), renews_on: S('Next renewal day yyyy-MM-dd') },
        ['title', 'amount', 'renews_on'],
      ),
    },
    preview: (i) => ({ title: 'Add subscription', lines: [`${str(i.title)} · ${formatAed(num(i.amount))}`, `Renews ${pretty(dayOr(i.renews_on))}`] }),
    run: async (db, i) => {
      const row = await insertSubscription(db, { title: str(i.title), amount: num(i.amount), renews_on: dayOr(i.renews_on) });
      return { message: `Tracking ${row.title}`, undo: () => deleteSubscription(db, row.id) };
    },
  },
  {
    kind: 'write',
    amountField: 'price',
    area: 'money',
    spec: {
      name: 'add_purchase_goal',
      description: 'Start saving for something to buy later (e.g. iPhone): price, when they want to buy it, and anything already saved.',
      inputSchema: obj(
        {
          title: S('What to buy'),
          price: N('Price in AED'),
          target_date: S('When they plan to buy, yyyy-MM-dd'),
          saved: N('Already saved towards it (AED)'),
          notes: S('Optional note or link'),
        },
        ['title', 'price'],
      ),
    },
    preview: (i) => ({
      title: 'New savings goal',
      lines: [
        `${str(i.title)} · ${formatAed(num(i.price))}`,
        optDay(i.target_date) ? `Buy by ${pretty(optDay(i.target_date)!)}` : 'No target date',
        ...(num(i.saved) > 0 ? [`Already saved ${formatAed(num(i.saved))}`] : []),
      ],
    }),
    run: async (db, i) => {
      const id = await insertPurchaseGoal(db, {
        title: str(i.title),
        price: num(i.price),
        target_date: optDay(i.target_date),
        saved: num(i.saved),
        notes: optStr(i.notes),
      });
      return { message: `Saving for ${str(i.title)}`, undo: () => deletePurchaseGoal(db, id) };
    },
  },
  {
    kind: 'write',
    amountField: 'amount',
    area: 'money',
    spec: {
      name: 'add_savings_contribution',
      description: 'Put money aside towards a savings goal (use list_purchase_goals for the id).',
      inputSchema: obj({ goal_id: S('Purchase goal id'), amount: N('Amount in AED') }, ['goal_id', 'amount']),
    },
    preview: (i) => ({ title: 'Add to savings', lines: [`${formatAed(num(i.amount))} towards your goal`] }),
    run: async (db, i) => {
      const id = await addContribution(db, str(i.goal_id), num(i.amount));
      return {
        message: `Added ${formatAed(num(i.amount))} to savings`,
        undo: async () => {
          await db.runAsync('DELETE FROM purchase_contributions WHERE id = ?', [id]);
        },
      };
    },
  },
  {
    kind: 'write',
    amountField: 'amount',
    area: 'money',
    spec: {
      name: 'add_debt',
      description:
        'Record money owed. kind: i_owe (user owes a person), owed_to_me (a person owes the user), loan (bank/finance loan the user repays).',
      inputSchema: obj(
        {
          kind: E(['i_owe', 'owed_to_me', 'loan'], 'Direction'),
          person: S('Person or lender name'),
          amount: N('Amount in AED'),
          title: S('What it was for'),
          due_date: S('Due day yyyy-MM-dd'),
          monthly_payment: N('Monthly instalment for loans (AED)'),
          interest_rate: N('Annual interest rate % for loans'),
        },
        ['kind', 'person', 'amount'],
      ),
    },
    preview: (i) => {
      const k = str(i.kind) as DebtKind;
      const head = k === 'owed_to_me' ? `${str(i.person)} owes you` : k === 'loan' ? `Loan from ${str(i.person)}` : `You owe ${str(i.person)}`;
      return {
        title: k === 'loan' ? 'Add loan' : 'Add debt',
        lines: [
          `${head} · ${formatAed(num(i.amount))}`,
          ...(optStr(i.title) ? [str(i.title)] : []),
          ...(optDay(i.due_date) ? [`Due ${pretty(optDay(i.due_date)!)}`] : []),
          ...(optNum(i.monthly_payment) ? [`${formatAed(num(i.monthly_payment))} / month`] : []),
        ],
      };
    },
    run: async (db, i) => {
      const kind = (['i_owe', 'owed_to_me', 'loan'].includes(str(i.kind)) ? str(i.kind) : 'i_owe') as DebtKind;
      const id = await insertDebt(db, {
        kind,
        person: str(i.person),
        principal: num(i.amount),
        title: optStr(i.title),
        due_date: optDay(i.due_date),
        monthly_payment: optNum(i.monthly_payment),
        interest_rate: optNum(i.interest_rate),
      });
      return { message: `Recorded ${formatAed(num(i.amount))} with ${str(i.person)}`, undo: () => deleteDebt(db, id) };
    },
  },
  {
    kind: 'write',
    amountField: 'amount',
    area: 'money',
    spec: {
      name: 'add_debt_payment',
      description: 'Record a repayment on a debt or loan (use list_debts for the id).',
      inputSchema: obj(
        { debt_id: S('Debt id'), amount: N('Amount paid in AED'), person: S('Who the debt is with, for the confirm card'), direction: E(['i_paid', 'they_paid'], 'Who paid whom') },
        ['debt_id', 'amount'],
      ),
    },
    preview: (i) => ({
      title: 'Record repayment',
      lines: [
        optStr(i.person)
          ? str(i.direction) === 'they_paid'
            ? `${str(i.person)} paid you ${formatAed(num(i.amount))}`
            : `You paid ${str(i.person)} ${formatAed(num(i.amount))}`
          : `${formatAed(num(i.amount))} paid`,
      ],
    }),
    run: async (db, i) => {
      const id = await addDebtPayment(db, str(i.debt_id), num(i.amount));
      return {
        message: `Recorded ${formatAed(num(i.amount))} repayment`,
        undo: async () => {
          await db.runAsync('DELETE FROM debt_payments WHERE id = ?', [id]);
          await db.runAsync("UPDATE debts SET status = 'open', updated_at = ? WHERE id = ?", [Date.now(), str(i.debt_id)]);
        },
      };
    },
  },
  {
    kind: 'write',
    area: 'plan',
    spec: {
      name: 'add_task',
      description: 'Add a NEW task or reminder. To change a task that already exists, use edit_task.',
      inputSchema: obj(
        {
          title: S('Task'),
          description: S('Optional details'),
          due_date: S('Due day yyyy-MM-dd'),
          priority: E(['low', 'med', 'high'], 'Priority (default med)'),
          recurrence: E(['none', 'daily', 'weekdays', 'weekend', 'weekly', 'monthly', 'yearly'], "Repeats (default none). Monthly and yearly repeat on the due date's day"),
          repeat_days: S('For weekly: which days, e.g. "mon,thu" (default: the due date\'s weekday)'),
          remind_time: S('Notify at this time on the due day, 24h "HH:mm", e.g. "18:30". Only when the user gives a time'),
        },
        ['title'],
      ),
    },
    preview: (i) => ({
      title: 'Add task',
      lines: [
        str(i.title),
        [
          optDay(i.due_date) ? `Due ${pretty(optDay(i.due_date)!)}` : null,
          i.priority ? `${str(i.priority)} priority` : null,
          i.recurrence && i.recurrence !== 'none' ? describeRepeat(parseRepeat(aiRecurrence(str(i.recurrence), optStr(i.repeat_days)), new Date())) : null,
          optHm(i.remind_time) ? `Remind ${optHm(i.remind_time)}` : null,
        ]
          .filter(Boolean)
          .join(' · ') || 'No due date',
      ],
    }),
    run: async (db, i) => {
      const due = optDay(i.due_date);
      const row = await insertTask(db, {
        title: str(i.title),
        description: optStr(i.description),
        recurrence: aiRecurrence(str(i.recurrence), optStr(i.repeat_days)),
        expiry_kind: due ? 'custom' : null,
        due_at: due ? endOfDay(parseISO(due)).getTime() : null,
        priority: (['low', 'med', 'high'].includes(str(i.priority)) ? str(i.priority) : 'med') as TaskPriority,
        remind_time: optHm(i.remind_time),
      });
      const repeats = describeRepeat(taskRepeat(row));
      return {
        message: `Added task “${row.title}”${repeats ? ` (repeats: ${repeats.toLowerCase()})` : ''} (task id ${row.id})`,
        undo: () => deleteTask(db, row.id),
      };
    },
  },
  {
    kind: 'write',
    area: 'plan',
    spec: {
      name: 'complete_task',
      description: 'Mark a task done (use list_tasks for the id).',
      inputSchema: obj({ task_id: S('Task id'), title: S('Task title, for the confirm card') }, ['task_id']),
    },
    preview: (i) => ({ title: 'Mark task done', lines: [str(i.title, 'Task')] }),
    run: async (db, i) => {
      await setTaskCompleted(db, str(i.task_id), true);
      return { message: 'Task done', undo: () => setTaskCompleted(db, str(i.task_id), false) };
    },
  },
  {
    kind: 'write',
    area: 'plan',
    spec: {
      name: 'add_habit',
      description: 'Create a habit. mode "streak" = build a daily habit; "break_bad" = quit something.',
      inputSchema: obj({ title: S('Habit'), mode: E(['streak', 'break_bad'], 'Type'), why: S('Optional reason') }, ['title', 'mode']),
    },
    preview: (i) => ({ title: 'New habit', lines: [str(i.title), i.mode === 'break_bad' ? 'Break a habit' : 'Daily streak'] }),
    run: async (db, i) => {
      const row = await insertHabit(db, { title: str(i.title), description: optStr(i.why), mode: (str(i.mode) || 'streak') as HabitMode });
      return { message: `Habit “${row.title}” created`, undo: () => deleteHabit(db, row.id) };
    },
  },
  {
    kind: 'write',
    area: 'plan',
    spec: {
      name: 'log_habit',
      description: 'Tick off a habit for a day (use list_habits for the id).',
      inputSchema: obj({ habit_id: S('Habit id'), title: S('Habit title, for the confirm card'), day: S('yyyy-MM-dd (default today)') }, [
        'habit_id',
      ]),
    },
    preview: (i) => ({ title: 'Tick habit', lines: [`${str(i.title, 'Habit')} · ${pretty(dayOr(i.day))}`] }),
    run: async (db, i) => {
      const d = dayOr(i.day);
      const done = (await getHabitLogs(db, str(i.habit_id))).some((l) => l.day === d);
      if (done) return { message: 'Already ticked for that day' };
      await toggleHabitLog(db, str(i.habit_id), d);
      return { message: 'Habit ticked', undo: () => toggleHabitLog(db, str(i.habit_id), d) };
    },
  },
  {
    kind: 'write',
    area: 'plan',
    spec: {
      name: 'add_goal',
      description: 'Create a long-term goal.',
      inputSchema: obj(
        {
          title: S('Goal'),
          horizon: E(['one_month', 'three_month', 'six_month', 'one_year'], 'Time frame (closest fit)'),
          target_date: S('Deadline yyyy-MM-dd when the user gives one, e.g. "by end of year"'),
          description: S('Optional details'),
        },
        ['title', 'horizon'],
      ),
    },
    preview: (i) => ({
      title: 'New goal',
      lines: [str(i.title), optDay(i.target_date) ? `By ${pretty(optDay(i.target_date)!)}` : str(i.horizon).replace('_', ' ')],
    }),
    run: async (db, i) => {
      const target = optDay(i.target_date);
      const row = await insertGoal(db, {
        title: str(i.title),
        horizon: (str(i.horizon) || 'three_month') as GoalHorizon,
        target_date: target ? endOfDay(parseISO(target)).getTime() : null,
        description: optStr(i.description),
      });
      return { message: `Goal “${row.title}” added`, undo: () => deleteGoal(db, row.id) };
    },
  },
  {
    kind: 'write',
    area: 'deen',
    spec: {
      name: 'log_prayer',
      description: 'Log a fard prayer as on_time, late or missed.',
      inputSchema: obj(
        { prayer: E(PRAYERS, 'Prayer'), status: E(['on_time', 'late', 'missed'], 'Status'), day: S('yyyy-MM-dd (default today)') },
        ['prayer', 'status'],
      ),
    },
    preview: (i) => ({
      title: 'Log prayer',
      lines: [`${str(i.prayer).replace(/^./, (c) => c.toUpperCase())} · ${str(i.status).replace('_', ' ')}`, pretty(dayOr(i.day))],
    }),
    run: async (db, i) => {
      const d = dayOr(i.day);
      const p = str(i.prayer) as FardPrayerKey;
      const prev = (await getFardPrayersForDay(db, d))[p]?.status;
      await upsertFardPrayer(db, d, p, str(i.status) as FardPrayerStatus);
      return {
        message: `${p} logged`,
        undo: () => (prev ? upsertFardPrayer(db, d, p, prev as FardPrayerStatus) : clearFardPrayer(db, d, p)),
      };
    },
  },
  {
    kind: 'write',
    area: 'notes',
    spec: {
      name: 'add_note',
      description: 'Save a new note page (markdown body).',
      inputSchema: obj({ title: S('Note title'), body: S('Markdown content') }, ['title', 'body']),
    },
    preview: (i) => ({ title: 'Save note', lines: [str(i.title), str(i.body).slice(0, 140) + (str(i.body).length > 140 ? '…' : '')] }),
    run: async (db, i) => {
      const node = await insertNoteNode(db, { parent_id: null, type: 'page', title: str(i.title, 'Note') });
      await updateNoteNode(db, node.id, { body_markdown: str(i.body) });
      return { message: `Saved note “${node.title}”`, undo: () => deleteNoteNode(db, node.id) };
    },
  },
  {
    kind: 'write',
    area: 'library',
    spec: {
      name: 'add_flashcards',
      description:
        'Save question/answer flashcards. Attach them to a library item (list_library for the id), or give a topic to start a new deck in the library.',
      inputSchema: obj(
        {
          item_id: S('Library item id, when the cards are about something already in the library'),
          topic: S('Deck name when there is no library item, e.g. "Pillars of Islam"'),
          cards: { type: 'array', items: obj({ front: S('Question'), back: S('Answer') }, ['front', 'back']) },
        },
        ['cards'],
      ),
    },
    preview: (i) => ({
      title: optStr(i.item_id) ? 'Save flashcards' : `New flashcard deck${optStr(i.topic) ? `: ${str(i.topic)}` : ''}`,
      lines: (Array.isArray(i.cards) ? (i.cards as { front: string }[]) : []).slice(0, 4).map((c) => `• ${c.front}`),
    }),
    run: async (db, i) => {
      const cards = Array.isArray(i.cards) ? (i.cards as { front: string; back: string }[]) : [];
      const before = Date.now() - 1;
      // No library item: the deck becomes a note in the library so the cards have a home to review from.
      const newDeck = !optStr(i.item_id);
      const itemId = newDeck ? await insertLibraryItem(db, { kind: 'note', title: str(i.topic, 'Flashcards') }) : str(i.item_id);
      await addFlashcards(db, itemId, cards);
      return {
        message: `Saved ${cards.length} flashcards${newDeck ? ` in a new “${str(i.topic, 'Flashcards')}” deck in your library` : ''}`,
        undo: async () => {
          await db.runAsync('DELETE FROM flashcards WHERE item_id = ? AND created_at >= ?', [itemId, before]);
          if (newDeck) await db.runAsync('DELETE FROM library_items WHERE id = ?', [itemId]);
        },
      };
    },
  },
  {
    kind: 'write',
    area: 'money',
    spec: {
      name: 'edit_expense',
      description:
        'Change an existing expense (amount, title, category or day). Use this, not add_expense, when the user corrects or changes one, including one added earlier in this chat. Ids come from add results or query_expenses.',
      inputSchema: obj(
        {
          expense_id: S('Expense id'),
          current: S('What it is now, e.g. "Food · AED 30 · 3 Dec", for the confirm card'),
          title: S('New title'),
          amount: N('New amount in AED'),
          category: E(CATEGORY_IDS, 'New category'),
          day: S('New day yyyy-MM-dd'),
        },
        ['expense_id'],
      ),
    },
    preview: (i) => ({
      title: 'Change expense',
      lines: [
        ...(optStr(i.current) ? [str(i.current)] : []),
        [
          optStr(i.title) ? `title “${str(i.title)}”` : null,
          optNum(i.amount) != null ? formatAed(num(i.amount)) : null,
          optStr(i.category) ? labelForCategoryId(str(i.category)) : null,
          optDay(i.day) ? pretty(optDay(i.day)!) : null,
        ]
          .filter(Boolean)
          .join(' · ')
          .replace(/^/, '→ '),
      ],
    }),
    run: async (db, i) => {
      const day = optDay(i.day);
      const at = day ? (day === today() ? Date.now() : parseISO(day).setHours(12, 0, 0, 0)) : undefined;
      const before = await updateExpense(db, str(i.expense_id), {
        ...(optStr(i.title) ? { title: str(i.title) } : {}),
        ...(optNum(i.amount) != null && num(i.amount) > 0 ? { amount: num(i.amount) } : {}),
        ...(optStr(i.category) ? { category: normalizeExpenseCategoryId(str(i.category)) } : {}),
        ...(at != null ? { date: at, spent_at: at } : {}),
      });
      if (!before) throw new Error('That expense no longer exists.');
      const after = (await getExpense(db, str(i.expense_id)))!;
      return {
        message: `Updated expense: ${formatAed(after.amount)} · ${after.title} · ${format(new Date(after.spent_at ?? after.date), 'd MMM')}`,
        undo: async () => {
          await updateExpense(db, before.id, before);
        },
      };
    },
  },
  {
    kind: 'write',
    area: 'money',
    spec: {
      name: 'delete_expense',
      description: 'Delete an expense (ids from add results or query_expenses).',
      inputSchema: obj({ expense_id: S('Expense id'), current: S('What it is, for the confirm card') }, ['expense_id']),
    },
    preview: (i) => ({ title: 'Delete expense', lines: [str(i.current, 'This expense')] }),
    run: async (db, i) => {
      const row = await getExpense(db, str(i.expense_id));
      if (!row) throw new Error('That expense no longer exists.');
      await deleteExpense(db, row.id);
      return {
        message: `Deleted ${formatAed(row.amount)} · ${row.title}`,
        undo: async () => {
          await db.runAsync(
            'INSERT INTO expenses (id, title, amount, category, currency, is_planned, date, spent_at, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [row.id, row.title, row.amount, row.category, row.currency ?? 'AED', row.is_planned, row.date, row.spent_at, row.notes, row.created_at],
          );
        },
      };
    },
  },
  {
    kind: 'write',
    area: 'plan',
    spec: {
      name: 'edit_task',
      description:
        'Change an existing task (title, due day, priority or repeat). Use this, not add_task, when the user changes one, including one added earlier in this chat. Ids come from add results or list_tasks.',
      inputSchema: obj(
        {
          task_id: S('Task id'),
          current: S('The task as it is now, for the confirm card'),
          title: S('New title'),
          due_date: S('New due day yyyy-MM-dd'),
          priority: E(['low', 'med', 'high'], 'New priority'),
          recurrence: E(['none', 'daily', 'weekdays', 'weekend', 'weekly', 'monthly', 'yearly'], 'New repeat'),
          repeat_days: S('For weekly: days like "mon,thu"'),
          remind_time: S('New reminder time, 24h "HH:mm", or "none" to remove it'),
        },
        ['task_id'],
      ),
    },
    preview: (i) => ({
      title: 'Change task',
      lines: [
        ...(optStr(i.current) ? [str(i.current)] : []),
        [
          optStr(i.title) ? `“${str(i.title)}”` : null,
          optDay(i.due_date) ? `due ${pretty(optDay(i.due_date)!)}` : null,
          optStr(i.priority) ? `${str(i.priority)} priority` : null,
          optStr(i.recurrence) ? describeRepeat(parseRepeat(aiRecurrence(str(i.recurrence), optStr(i.repeat_days)), new Date())) ?? 'no repeat' : null,
          optHm(i.remind_time) ? `remind ${optHm(i.remind_time)}` : str(i.remind_time) === 'none' ? 'no reminder' : null,
        ]
          .filter(Boolean)
          .join(' · ')
          .replace(/^/, '→ '),
      ],
    }),
    run: async (db, i) => {
      const before = await getTask(db, str(i.task_id));
      if (!before) throw new Error('That task no longer exists.');
      const due = optDay(i.due_date);
      await updateTask(db, before.id, {
        ...(optStr(i.title) ? { title: str(i.title) } : {}),
        ...(due ? { due_at: endOfDay(parseISO(due)).getTime(), expiry_kind: 'custom' as const } : {}),
        ...(optStr(i.priority) ? { priority: str(i.priority) as TaskPriority } : {}),
        ...(optStr(i.recurrence) ? { recurrence: aiRecurrence(str(i.recurrence), optStr(i.repeat_days)) } : {}),
        ...(optHm(i.remind_time) ? { remind_time: optHm(i.remind_time) } : str(i.remind_time) === 'none' ? { remind_time: null } : {}),
      });
      const after = (await getTask(db, before.id))!;
      return {
        message: `Updated task “${after.title}”${after.due_at ? `, due ${format(new Date(after.due_at), 'd MMM')}` : ''}`,
        undo: async () => {
          await updateTask(db, before.id, {
            title: before.title,
            due_at: before.due_at,
            expiry_kind: before.expiry_kind,
            priority: before.priority,
            recurrence: before.recurrence,
            remind_time: before.remind_time ?? null,
          });
        },
      };
    },
  },
  {
    kind: 'write',
    area: 'plan',
    spec: {
      name: 'delete_task',
      description: 'Delete a task (ids from add results or list_tasks).',
      inputSchema: obj({ task_id: S('Task id'), current: S('The task title, for the confirm card') }, ['task_id']),
    },
    preview: (i) => ({ title: 'Delete task', lines: [str(i.current, 'This task')] }),
    run: async (db, i) => {
      const row = await getTask(db, str(i.task_id));
      if (!row) throw new Error('That task no longer exists.');
      await deleteTask(db, row.id);
      return {
        message: `Deleted task “${row.title}”`,
        undo: async () => {
          await insertTask(db, {
            title: row.title,
            description: row.description,
            recurrence: row.recurrence,
            expiry_kind: row.expiry_kind,
            due_at: row.due_at,
            priority: row.priority,
          });
        },
      };
    },
  },
];

export const ALL_TOOLS: AiTool[] = [...READ_TOOLS, ...WRITE_TOOLS];

/** Tools the model may use, honouring the privacy toggles. */
export function toolsFor(privacy: AiPrivacy): AiTool[] {
  return ALL_TOOLS.filter((t) => t.area === 'general' || privacy[t.area]);
}

/** Why a proposed write can't be shown yet (a missing amount), or null when it's fine to confirm. */
export function missingInput(tool: AiTool, input: Input): string | null {
  if (tool.kind !== 'write' || !tool.amountField) return null;
  return num(input[tool.amountField]) > 0 ? null : `The ${tool.amountField.replace('_', ' ')} is missing. Ask the user for it instead of guessing.`;
}

/** The tools an expert chat gets: remembering facts in its profile, plus a few ways to act (tasks, habits, notes). */
export function expertTools(expert: ExpertRow): AiTool[] {
  const remember: AiTool = {
    kind: 'write',
    area: 'general',
    spec: {
      name: 'remember',
      description:
        "Save one lasting fact about the user to your profile of them (a product, a routine change, a reaction, a diagnosis, a goal). Not for small talk or advice you gave.",
      inputSchema: obj(
        {
          fact: S('One short fact, e.g. "Switched to ketoconazole shampoo twice a week (Dec 2026)"'),
          section: S('Profile heading it belongs under, e.g. "Current routine", "Products", "What worked", "What didn\'t", "History", "Goals"'),
        },
        ['fact'],
      ),
    },
    preview: (i) => ({ title: 'Remember this?', lines: [str(i.fact), `Under ${str(i.section, 'Notes')}`] }),
    run: async (db, i) => {
      const cur = await getExpert(db, expert.id);
      if (!cur) throw new Error('That expert no longer exists.');
      await updateExpert(db, cur.id, { profile: addToProfile(cur.profile, str(i.fact), str(i.section, 'Notes')) });
      return { message: `Saved to ${cur.name}'s profile`, undo: () => updateExpert(db, cur.id, { profile: cur.profile }) };
    },
  };
  if (expert.kind === 'writer') return [];
  if (expert.kind === 'applications') return [remember];
  const keep = new Set(['add_task', 'add_habit', 'log_habit', 'add_note', 'list_tasks']);
  return [remember, ...ALL_TOOLS.filter((t) => keep.has(t.spec.name))];
}

export function findTool(name: string): AiTool | undefined {
  return ALL_TOOLS.find((t) => t.spec.name === name);
}
