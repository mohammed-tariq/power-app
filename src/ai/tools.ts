import { endOfDay, endOfMonth, endOfWeek, format, parseISO, startOfDay, startOfMonth, startOfWeek, subMonths, subWeeks } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';

import { EXPENSE_CATEGORIES, labelForCategoryId, normalizeExpenseCategoryId } from '../data/expenseCategories';
import { EXPENSE_SUBCATEGORIES, labelForSubcategory } from '../data/expenseSubcategories';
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
  getAllContributions,
  insertPurchaseGoal,
  reorderPurchaseGoals,
  updateDebt,
  updatePurchaseGoal,
  type DebtKind,
  type PurchaseGoalStatus,
} from '../db/moneyRepos';
import { DATA_TOOLS } from './dataTools';
import { MONEY_TOOLS } from './moneyTools';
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
  getGoal,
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
  updateGoal,
  updateHabit,
  updateNoteNode,
  upsertExpenseCategoryTarget,
} from '../db/repos';
import type { FardPrayerKey, FardPrayerStatus, GoalHorizon, HabitMode, TaskPriority, TaskRecurrence } from '../db/types';
import { computePeriod, insights } from '../services/weeklyReview';
import { addContact, deleteContact, getKeepInTouch, logContact, removeContactLog, updateContact } from '../db/keepInTouchRepos';
import { ABOUT_SECTIONS, getAboutMe, saveAboutMe } from '../services/aboutMe';
import { contactStates, EVERY, HOW, titleOf, type KitEvery, type KitHow } from '../services/keepInTouch';
import { formatAed } from '../utils/money';
import { isTaskDoneToday, isTaskOpen } from '../utils/taskExpiry';
import type { AiPrivacy } from './settings';
import { callAi } from './client';
import { getMonthlySaving } from '../services/savingsAdvisor';
import { readyText, savingsPlan } from '../utils/savings';
import { textOf, type AiToolSpec } from './types';
import { describeRepeat, parseRepeat, taskRepeat } from '../utils/taskRepeat';
import { addToProfile, getExpert, updateExpert, type ExpertRow } from '../db/expertRepos';
import { getJourney, setMilestoneDone } from '../db/journeyRepos';
import { addLadderItem, addLadderRow, editLadderItem, removeLadderItem, type ItemPatch } from '../db/ladderRepos';
import { areaName } from '../journey/areas';
import { prayerGate, prayersText } from '../journey/autoTicks';
import { currentLine, dayKey, levelDeadline, levelTodos, needOf, nightKey, sharedLevel, stageOf } from '../journey/engine';
import { habitsOn, saveHabitsNight } from '../journey/tonight';
import type { AreaKey, JourneyItemRow } from '../journey/types';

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
const SUBCATEGORY_IDS = Object.values(EXPENSE_SUBCATEGORIES).flatMap((l) => (l ?? []).map((x) => x.id));
const SUBCATEGORY_HINT = `Kind inside the category: ${Object.entries(EXPENSE_SUBCATEGORIES)
  .map(([c, l]) => `${c} → ${(l ?? []).map((x) => x.id).join(', ')}`)
  .join('; ')}. Other categories have none. Leave out to let the app pick from the time`;
/** Journey's areas as the tools name them ('work' is shown as Career). */
const JOURNEY_AREAS: AreaKey[] = ['deen', 'habits', 'body', 'money', 'work', 'business'];
const JOURNEY_AREA_HINT = 'Journey area: deen, habits, body, money, work (shown as Career: job switch and growth) or business (freelancing, side income)';

/** The shared level and the current Habits limit, read fresh for each tool call. */
async function journeyNow(db: SQLiteDatabase) {
  const data = await getJourney(db, new Date());
  const level = sharedLevel(data.areas.map((a) => a.camp));
  const maxCigs = needOf(currentLine(data.items.filter((i) => i.area === 'habits'), level)).maxCigs ?? 0;
  return { data, level, maxCigs };
}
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
    area: 'plan',
    spec: {
      name: 'get_journey',
      description:
        "The user's Journey: one shared level (1-15) across all areas, the deadline for this level, the prayers needed to move up, the open and done tasks for this level, and recent nights' cigarettes and PMO answers. Pass an area to also get that area's whole ladder (every level's tasks), or find to search every level of every area for a task by its words (use this before moving or changing a task).",
      inputSchema: obj({
        area: E(JOURNEY_AREAS, `Optional. ${JOURNEY_AREA_HINT}`),
        find: S('Optional words to look for in task text at any level, e.g. "degree"'),
      }),
    },
    run: async (db, i) => {
      const { data, level } = await journeyNow(db);
      if (!data.areas.length) return { journey: 'not set up' };
      const deen = data.areas.find((a) => a.area === 'deen');
      const gate = deen ? await prayerGate(db, level, deen.camp_started, today(), needOf(currentLine(data.items.filter((x) => x.area === 'deen'), level))) : null;
      const todos = levelTodos(data.items, level);
      const task = (x: (typeof data.items)[number]) => {
        const need = x.kind === 'line' ? needOf(x) : null;
        return {
          id: x.id,
          area: areaName(x.area),
          level: x.level,
          kind: x.kind,
          text: x.text,
          done: !!x.done_at,
          // Lines carry what's counted: keep these in step with the wording when changing one.
          ...(x.kind === 'line' ? { hard: x.hard ?? null, targets: need?.targets ?? null, prayers: need?.prayers ?? null } : {}),
        };
      };
      const night = nightKey(new Date());
      const nights = Array.from({ length: 7 }, (_, k) => dayKey(new Date(parseISO(night).getTime() - k * 86_400_000))).map((d) => {
        const h = habitsOn(data.nights, d);
        return { day: d, cigarettes: h.cigs, pmo_free: h.pmo, logged: h.logged };
      });
      const area = optStr(i.area) as AreaKey | null;
      return {
        level,
        stage: stageOf(level),
        finish_by: levelDeadline(level),
        areas: data.areas.map((a) => ({ key: a.area, name: areaName(a.area) })),
        prayers_to_move_up: gate ? { needs: `${prayersText(gate)} on ${gate.need} of ${gate.window} days`, days_kept: gate.kept, met: gate.met } : null,
        open_tasks: todos.open.map(task),
        done_this_level: todos.done.map(task),
        habits_last_7_nights: nights,
        note: 'A night not logged counts as no cigarettes and PMO-free.',
        ladder: area ? data.items.filter((x) => x.area === area && x.kind !== 'rhythm' && !x.skipped_at).sort((a, b) => a.level - b.level).map(task) : undefined,
        found: optStr(i.find)
          ? data.items
              .filter((x) => !x.skipped_at && optStr(i.find)!.toLowerCase().split(/\s+/).every((w) => x.text.toLowerCase().includes(w)))
              .sort((a, b) => a.level - b.level)
              .map(task)
          : undefined,
      };
    },
  },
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
        openTasks: tasks.filter((t) => isTaskOpen(t)).length,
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
        subcategory: E(SUBCATEGORY_IDS, 'Subcategory id (with its category)'),
        search: S('Text to match in the title or notes'),
        limit: N('Max rows to return (default 30)'),
      }),
    },
    run: async (db, i) => {
      const from = optDay(i.from) ? parseISO(optDay(i.from)!) : startOfMonth(new Date());
      const to = optDay(i.to) ? parseISO(optDay(i.to)!) : new Date();
      let rows = await getExpensesInRange(db, startOfDay(from).getTime(), endOfDay(to).getTime());
      if (i.category) rows = rows.filter((r) => normalizeExpenseCategoryId(r.category) === i.category);
      if (i.subcategory) rows = rows.filter((r) => r.subcategory === i.subcategory);
      const q = str(i.search).toLowerCase();
      if (q) rows = rows.filter((r) => `${r.title} ${r.notes ?? ''}`.toLowerCase().includes(q));
      const byCategory: Record<string, number> = {};
      const bySubcategory: Record<string, number> = {};
      for (const r of rows) {
        const c = labelForCategoryId(r.category);
        byCategory[c] = Math.round(((byCategory[c] ?? 0) + r.amount) * 100) / 100;
        if (r.subcategory) {
          const k = `${c} · ${labelForSubcategory(r.subcategory)}`;
          bySubcategory[k] = Math.round(((bySubcategory[k] ?? 0) + r.amount) * 100) / 100;
        }
      }
      return {
        from: format(from, 'yyyy-MM-dd'),
        to: format(to, 'yyyy-MM-dd'),
        count: rows.length,
        totalAed: Math.round(rows.reduce((t, r) => t + r.amount, 0) * 100) / 100,
        byCategory,
        bySubcategory,
        rows: rows.slice(0, num(i.limit, 30)).map((r) => ({
          id: r.id,
          title: r.title,
          amount: r.amount,
          category: labelForCategoryId(r.category),
          subcategory: labelForSubcategory(r.subcategory),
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
      description:
        'Saving for: things the user wants to buy, in the order the shared savings pot fills them. Each has price, need or want, timing, wanted-by date, money already covering it, and when the plan reaches it.',
      inputSchema: obj({}),
    },
    run: async (db) => {
      const goals = await getPurchaseGoals(db);
      const plan = savingsPlan(goals, await getAllContributions(db), await getMonthlySaving());
      const row = (g: (typeof goals)[number]) => {
        const q = plan.queue.find((x) => x.goal.id === g.id);
        return {
          id: g.id,
          title: g.title,
          priceAed: g.price,
          need: g.need == null ? undefined : g.need ? 'need' : 'want',
          timing: g.timing,
          wantedBy: g.timing === 'date' ? g.target_date : undefined,
          place: q?.place,
          coveredAed: q ? Math.round(q.covered) : undefined,
          planReady: q ? readyText(q.ready) : undefined,
          status: g.status,
        };
      };
      return { savedPotAed: Math.round(plan.pot), monthlyAmountAed: plan.monthly, items: goals.map(row) };
    },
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
        // Finished one-offs stay done; repeating tasks are open until ticked today.
        .filter((t) => i.include_done === true || isTaskOpen(t))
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
          subcategory: E(SUBCATEGORY_IDS, SUBCATEGORY_HINT),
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
        ...(optStr(i.subcategory) ? { subcategory: str(i.subcategory) } : {}),
      });
      return { message: `Logged ${formatAed(row.amount)} · ${row.title}${row.subcategory ? ` · ${labelForSubcategory(row.subcategory)}` : ''} (expense id ${row.id})`, undo: () => deleteExpense(db, row.id) };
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
      description:
        'Add something to Saving for (e.g. iPhone): it joins the end of the queue. Look the price up with search_web first when the user gave none. Several items = several calls.',
      inputSchema: obj(
        {
          title: S('What to buy'),
          price: N('Price in AED'),
          timing: E(['asap', 'date', 'someday'], 'asap = soon, date = by target_date, someday = not planned yet'),
          target_date: S('When they want it by, yyyy-MM-dd (timing date)'),
          need: E(['need', 'want'], 'Need or want, when clear'),
          saved: N('Already saved towards it (AED)'),
          notes: S('Why they want it, or a link'),
        },
        ['title', 'price'],
      ),
    },
    preview: (i) => ({
      title: 'New savings goal',
      lines: [
        `${str(i.title)} · ${formatAed(num(i.price))}`,
        [
          i.timing === 'someday' ? 'Someday' : optDay(i.target_date) ? `Want it by ${pretty(optDay(i.target_date)!)}` : 'Soon',
          i.need === 'need' ? 'need' : i.need === 'want' ? 'want' : null,
        ]
          .filter(Boolean)
          .join(' · '),
        ...(num(i.saved) > 0 ? [`Already saved ${formatAed(num(i.saved))}`] : []),
      ],
    }),
    run: async (db, i) => {
      const date = optDay(i.target_date);
      const id = await insertPurchaseGoal(db, {
        title: str(i.title),
        price: num(i.price),
        timing: i.timing === 'someday' ? 'someday' : date ? 'date' : 'asap',
        target_date: date,
        need: i.need === 'need' ? true : i.need === 'want' ? false : null,
        saved: num(i.saved),
        notes: optStr(i.notes),
      });
      return { message: `Saving for ${str(i.title)} (savings goal id ${id})`, undo: () => deletePurchaseGoal(db, id) };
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
      return { message: `Recorded ${formatAed(num(i.amount))} with ${str(i.person)} (debt id ${id})`, undo: () => deleteDebt(db, id) };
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
      return { message: `Habit “${row.title}” created (habit id ${row.id})`, undo: () => deleteHabit(db, row.id) };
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
      return { message: `Goal “${row.title}” added (goal id ${row.id})`, undo: () => deleteGoal(db, row.id) };
    },
  },
  {
    kind: 'write',
    area: 'plan',
    spec: {
      name: 'add_journey_task',
      description:
        'Add a NEW task to the user\'s Journey ladder in one area, at a level (default: their current level). Use this whenever they say "journey" or name a Journey area; never add_goal, add_task or add_habit for that. To move, rename or change a task that already exists, use edit_journey_task instead (find it first with get_journey find); never add a copy.',
      inputSchema: obj(
        {
          area: E(JOURNEY_AREAS, JOURNEY_AREA_HINT),
          text: S('The task, short and plain, e.g. "Get the Dubai driving licence"'),
          level: N('Level 1-15. Leave out for the current level; pick a later level when the user names a month or "later".'),
        },
        ['area', 'text'],
      ),
    },
    preview: (i) => ({
      title: 'Add to Journey',
      lines: [str(i.text), `${areaName(str(i.area) as AreaKey)}${optNum(i.level) ? ` · Level ${optNum(i.level)}` : ' · this level'}`],
    }),
    run: async (db, i) => {
      const { level } = await journeyNow(db);
      const at = Math.min(15, Math.max(1, Math.round(optNum(i.level) ?? level)));
      const area = str(i.area) as AreaKey;
      const row = await addLadderItem(db, area, at, 'milestone', str(i.text));
      return { message: `Added to ${areaName(area)}, Level ${at}`, undo: () => removeLadderItem(db, row) };
    },
  },
  {
    kind: 'write',
    area: 'plan',
    spec: {
      name: 'edit_journey_task',
      description:
        'Move an existing Journey task to another level or area, or reword it, by its id from get_journey (use find to look it up). "Move X to level 4" means this, not add_journey_task. When a line\'s counts change (days, workouts, prayers), send targets/prayers/hard to match the new wording, or the app keeps counting the old ones.',
      inputSchema: obj(
        {
          id: S('Task id'),
          text: S('The task text as it is now, for the card'),
          from_level: N('The level it is at now, for the card'),
          level: N('New level 1-15 (leave out to keep)'),
          area: E(JOURNEY_AREAS, `New area (leave out to keep). ${JOURNEY_AREA_HINT}`),
          new_text: S('New wording (leave out to keep)'),
          hard: S('For a line: the new hard-week/hard-day version (leave out to keep)'),
          targets: {
            type: 'array',
            description:
              'For a weekly line: the FULL new list of counted targets, matching the new wording (leave out to keep). Reuse keys from get_journey (stretch, legs, sleep, steps, gym, run). Dropping a target = leave it out of the list.',
            items: obj({ key: S('Short key'), label: S('What is counted, plain'), count: N('Times a week'), hard: N('Times in a hard week') }, ['key', 'label', 'count']),
          },
          prayers: { type: 'array', description: 'For a Deen line: the prayers it needs (leave out to keep)', items: E(PRAYERS, 'Prayer') },
        },
        ['id'],
      ),
    },
    preview: (i) => ({
      title: 'Change Journey task',
      lines: [
        optStr(i.new_text) ? `${str(i.text)} → ${str(i.new_text)}` : str(i.text) || 'Journey task',
        [
          optNum(i.level) != null ? `${optNum(i.from_level) != null ? `Level ${optNum(i.from_level)} → ` : 'to '}Level ${optNum(i.level)}` : null,
          optStr(i.area) ? `to ${areaName(str(i.area) as AreaKey)}` : null,
          Array.isArray(i.targets) ? `Counts: ${(i.targets as { label?: unknown; count?: unknown }[]).map((t) => `${String(t.label)} ×${String(t.count)}`).join(', ') || 'none'}` : null,
        ]
          .filter(Boolean)
          .join(' · ') || 'New wording',
      ],
    }),
    run: async (db, i) => {
      const before = await db.getFirstAsync<JourneyItemRow>('SELECT * FROM journey_items WHERE id = ?', [str(i.id)]);
      if (!before) return { message: 'That Journey task no longer exists' };
      const patch: ItemPatch = {};
      const lv = optNum(i.level);
      if (lv != null) patch.level = Math.min(15, Math.max(1, Math.round(lv)));
      if (optStr(i.area)) patch.area = str(i.area) as AreaKey;
      if (optStr(i.new_text)) patch.text = str(i.new_text);
      if (before.kind === 'line') {
        if (optStr(i.hard)) patch.hard = str(i.hard);
        const need = { ...needOf(before) };
        const targets = Array.isArray(i.targets)
          ? (i.targets as { key?: unknown; label?: unknown; count?: unknown; hard?: unknown }[])
              .filter((t) => t && typeof t.key === 'string' && typeof t.count === 'number')
              .map((t) => ({ key: String(t.key), label: String(t.label ?? t.key), count: Math.max(0, Math.round(Number(t.count))), hard: Math.max(0, Math.round(Number(t.hard ?? t.count))) }))
          : null;
        if (targets) {
          need.targets = targets;
          need.count = targets[0]?.count;
          need.hardCount = targets[0]?.hard;
        }
        const prayers = Array.isArray(i.prayers) ? (i.prayers as string[]).filter((x): x is FardPrayerKey => PRAYERS.includes(x as FardPrayerKey)) : null;
        if (prayers?.length) need.prayers = prayers;
        if (targets || prayers?.length) patch.need_json = JSON.stringify(need);
      }
      const where = `${areaName(patch.area ?? before.area)}, Level ${patch.level ?? before.level}`;
      await editLadderItem(db, before, patch, `Changed with Ask AI: ${patch.text ?? before.text} (${where})`);
      return {
        message: `Now in ${where}`,
        undo: async () => {
          const now = await db.getFirstAsync<JourneyItemRow>('SELECT * FROM journey_items WHERE id = ?', [before.id]);
          if (now) await editLadderItem(db, now, { area: before.area, level: before.level, text: before.text, hard: before.hard, need_json: before.need_json }, `Undone: ${before.text}`);
        },
      };
    },
  },
  {
    kind: 'write',
    area: 'plan',
    spec: {
      name: 'delete_journey_task',
      description: 'Remove a Journey task by its id from get_journey (e.g. a duplicate, or one the user no longer wants).',
      inputSchema: obj({ id: S('Task id'), text: S('The task text, for the card'), level: N('Its level, for the card') }, ['id']),
    },
    preview: (i) => ({ title: 'Remove from Journey', lines: [str(i.text) || 'Journey task', optNum(i.level) != null ? `Level ${optNum(i.level)}` : ''].filter(Boolean) }),
    run: async (db, i) => {
      const item = await db.getFirstAsync<JourneyItemRow>('SELECT * FROM journey_items WHERE id = ?', [str(i.id)]);
      if (!item) return { message: 'That Journey task no longer exists' };
      await removeLadderItem(db, item);
      return { message: 'Removed from Journey', undo: () => addLadderRow(db, item, `Brought back: ${item.text}`) };
    },
  },
  {
    kind: 'write',
    area: 'plan',
    spec: {
      name: 'complete_journey_task',
      description: 'Tick (or untick) a Journey task by its id from get_journey.',
      inputSchema: obj({ id: S('Task id'), text: S('The task text, for the card'), done: { type: 'boolean', description: 'false to untick (default true)' } }, ['id']),
    },
    preview: (i) => ({ title: i.done === false ? 'Untick Journey task' : 'Tick Journey task', lines: [str(i.text) || 'Journey task'] }),
    run: async (db, i) => {
      const done = i.done !== false;
      await setMilestoneDone(db, str(i.id), done);
      return { message: done ? 'Task ticked' : 'Task unticked', undo: () => setMilestoneDone(db, str(i.id), !done) };
    },
  },
  {
    kind: 'write',
    area: 'plan',
    spec: {
      name: 'log_journey_habits',
      description:
        "Log or fix a night's Journey habits: cigarettes smoked and whether it was PMO-free, for today or an earlier day. Use this for PMO and cigarettes, never add_habit or log_habit.",
      inputSchema: obj({
        day: S('yyyy-MM-dd (default today; "yesterday" is the day before)'),
        cigarettes: N('Cigarettes that day (leave out to keep what is logged)'),
        pmo_free: { type: 'boolean', description: 'true if PMO-free that day (leave out to keep what is logged)' },
      }),
    },
    preview: (i) => ({
      title: 'Log Journey habits',
      lines: [
        pretty(dayOr(i.day)),
        [optNum(i.cigarettes) != null ? `Cigarettes ${optNum(i.cigarettes)}` : null, typeof i.pmo_free === 'boolean' ? (i.pmo_free ? 'PMO-free' : 'PMO slip') : null]
          .filter(Boolean)
          .join(' · ') || 'No change',
      ],
    }),
    run: async (db, i) => {
      const d = dayOr(i.day);
      const { data, maxCigs } = await journeyNow(db);
      const prev = habitsOn(data.nights, d);
      const cigs = optNum(i.cigarettes);
      const next = { cigs: cigs != null ? Math.max(0, Math.round(cigs)) : prev.cigs, pmo: typeof i.pmo_free === 'boolean' ? i.pmo_free : prev.pmo, hard: prev.hard };
      await saveHabitsNight(db, d, next, maxCigs);
      return { message: 'Journey habits logged', undo: () => saveHabitsNight(db, d, { cigs: prev.cigs, pmo: prev.pmo, hard: prev.hard }, maxCigs) };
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
        'Change an existing expense (amount, title, category, subcategory or day). Use this, not add_expense, when the user corrects or changes one, including one added earlier in this chat. Ids come from add results or query_expenses.',
      inputSchema: obj(
        {
          expense_id: S('Expense id'),
          current: S('What it is now, e.g. "Food · AED 30 · 3 Dec", for the confirm card'),
          title: S('New title'),
          amount: N('New amount in AED'),
          category: E(CATEGORY_IDS, 'New category'),
          subcategory: E([...SUBCATEGORY_IDS, 'none'], `New subcategory ("none" clears it). ${SUBCATEGORY_HINT}`),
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
          optStr(i.subcategory) ? (str(i.subcategory) === 'none' ? 'no subcategory' : labelForSubcategory(str(i.subcategory))) : null,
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
        ...(optStr(i.subcategory) ? { subcategory: str(i.subcategory) === 'none' ? null : str(i.subcategory) } : {}),
      });
      if (!before) throw new Error('That expense no longer exists.');
      const after = (await getExpense(db, str(i.expense_id)))!;
      return {
        message: `Updated expense: ${formatAed(after.amount)} · ${after.title}${after.subcategory ? ` · ${labelForSubcategory(after.subcategory)}` : ''} · ${format(new Date(after.spent_at ?? after.date), 'd MMM')}`,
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
            'INSERT INTO expenses (id, title, amount, category, currency, is_planned, date, spent_at, notes, created_at, subcategory) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [row.id, row.title, row.amount, row.category, row.currency ?? 'AED', row.is_planned, row.date, row.spent_at, row.notes, row.created_at, row.subcategory ?? null],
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

// ── Keep in touch ────────────────────────────────────────────────────────

const KIT_EVERY = Object.keys(EVERY) as KitEvery[];

/** Finds a Keep in touch person by id, or by name when the model only has the name. */
async function findContact(db: SQLiteDatabase, i: Input) {
  const { contacts, logs } = await getKeepInTouch(db);
  const id = optStr(i.contact_id);
  const name = str(i.name).toLowerCase();
  const c = contacts.find((x) => x.id === id) ?? contacts.find((x) => x.name.toLowerCase() === name);
  return { contact: c ?? null, logs };
}

const KIT_TOOLS: AiTool[] = [
  {
    kind: 'read',
    area: 'plan',
    spec: {
      name: 'list_keep_in_touch',
      description: 'People the user keeps in touch with (Keep in touch): how and how often, when they were last contacted and when they are next due.',
      inputSchema: obj({}),
    },
    run: async (db) => {
      const { contacts, logs } = await getKeepInTouch(db);
      return contactStates(contacts, logs, today()).map((s) => ({
        id: s.contact.id,
        name: s.contact.name,
        how: s.contact.how,
        every: EVERY[s.contact.every].label,
        last: s.last,
        due: s.due,
        status: s.section === 'due' ? (s.late > 0 ? `${s.late} days late` : 'due today') : s.section === 'done' ? 'done for now' : 'coming up',
      }));
    },
  },
  {
    kind: 'write',
    area: 'plan',
    spec: {
      name: 'add_keep_in_touch',
      description: 'Add someone to Keep in touch: a person the user wants to call, message or visit regularly (family, friends). Not a task.',
      inputSchema: obj(
        {
          name: S('Who, as the user calls them, e.g. "Uncle", "Mama", "Imran"'),
          how: E(['call', 'message', 'visit'], 'How (default call)'),
          every: E(KIT_EVERY, 'How often: week, twice_month, month, two_months or three_months (default week)'),
          note: S('Optional note, e.g. "Ask about his health"'),
        },
        ['name'],
      ),
    },
    preview: (i) => {
      const how = (['call', 'message', 'visit'].includes(str(i.how)) ? str(i.how) : 'call') as KitHow;
      const every = (KIT_EVERY.includes(str(i.every) as KitEvery) ? str(i.every) : 'week') as KitEvery;
      return { title: 'Keep in touch', lines: [titleOf({ how, name: str(i.name) }), EVERY[every].label, ...(optStr(i.note) ? [str(i.note)] : [])] };
    },
    run: async (db, i) => {
      const how = (['call', 'message', 'visit'].includes(str(i.how)) ? str(i.how) : 'call') as KitHow;
      const every = (KIT_EVERY.includes(str(i.every) as KitEvery) ? str(i.every) : 'week') as KitEvery;
      const id = await addContact(db, { name: str(i.name), how, every, remind: 'due', note: optStr(i.note) });
      return { message: `Keeping in touch with ${str(i.name)} (contact id ${id})`, undo: () => deleteContact(db, id) };
    },
  },
  {
    kind: 'write',
    area: 'plan',
    spec: {
      name: 'log_keep_in_touch',
      description: 'The user called, messaged or visited someone in Keep in touch ("I called uncle"). Use list_keep_in_touch for the id, or pass the name.',
      inputSchema: obj(
        {
          contact_id: S('Contact id'),
          name: S('Their name, for the confirm card'),
          day: S('Day it happened yyyy-MM-dd (default today)'),
        },
        ['name'],
      ),
    },
    preview: (i) => ({ title: 'Mark as done', lines: [str(i.name), optDay(i.day) && optDay(i.day) !== today() ? pretty(optDay(i.day)!) : 'Today'] }),
    run: async (db, i) => {
      const { contact } = await findContact(db, i);
      if (!contact) throw new Error(`${str(i.name, 'That person')} isn't in Keep in touch yet.`);
      const logId = await logContact(db, contact.id, optDay(i.day) ?? today());
      return { message: `${HOW[contact.how].done} ${contact.name}`, undo: () => removeContactLog(db, logId) };
    },
  },
];

// ── Editing what already exists ────────────────────────────────────────────

/** Puts a deleted row back exactly as it was (same id), for undo. */
async function reinsert(db: SQLiteDatabase, table: string, row: Record<string, unknown>) {
  const cols = Object.keys(row);
  await db.runAsync(`INSERT OR REPLACE INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, cols.map((c) => row[c] as never));
}

/** Only the fields the model actually sent, so an edit never blanks the rest. */
const has = (i: Input, k: string) => i[k] !== undefined && i[k] !== null && i[k] !== '';

const EDIT_TOOLS: AiTool[] = [
  {
    kind: 'write',
    area: 'plan',
    spec: {
      name: 'edit_habit',
      description: 'Rename a habit or change its reason (ids from list_habits).',
      inputSchema: obj({ habit_id: S('Habit id'), current: S('Current title, for the confirm card'), title: S('New title'), why: S('New reason') }, ['habit_id']),
    },
    preview: (i) => ({ title: 'Change habit', lines: [str(i.current, 'Habit'), ...(has(i, 'title') ? [`→ ${str(i.title)}`] : []), ...(has(i, 'why') ? [str(i.why)] : [])] }),
    run: async (db, i) => {
      const cur = (await getHabits(db)).find((h) => h.id === str(i.habit_id));
      if (!cur) throw new Error('That habit no longer exists.');
      await updateHabit(db, cur.id, { ...(has(i, 'title') ? { title: str(i.title) } : {}), ...(has(i, 'why') ? { description: str(i.why) } : {}) });
      return { message: `Updated habit “${has(i, 'title') ? str(i.title) : cur.title}”`, undo: () => updateHabit(db, cur.id, { title: cur.title, description: cur.description }) };
    },
  },
  {
    kind: 'write',
    area: 'plan',
    spec: {
      name: 'delete_habit',
      description: 'Remove a habit the user no longer wants (ids from list_habits).',
      inputSchema: obj({ habit_id: S('Habit id'), current: S('Habit title, for the confirm card') }, ['habit_id']),
    },
    preview: (i) => ({ title: 'Remove habit', lines: [str(i.current, 'This habit')] }),
    run: async (db, i) => {
      const cur = (await getHabits(db)).find((h) => h.id === str(i.habit_id));
      if (!cur) throw new Error('That habit no longer exists.');
      await deleteHabit(db, cur.id);
      return { message: `Removed habit “${cur.title}”`, undo: () => reinsert(db, 'habits', cur) };
    },
  },
  {
    kind: 'write',
    area: 'plan',
    spec: {
      name: 'edit_goal',
      description: 'Change a long-term goal: title, details, deadline or progress (0-100). Ids from list_goals.',
      inputSchema: obj(
        {
          goal_id: S('Goal id'),
          current: S('Current title, for the confirm card'),
          title: S('New title'),
          description: S('New details'),
          target_date: S('New deadline yyyy-MM-dd'),
          progress: N('Progress 0-100'),
        },
        ['goal_id'],
      ),
    },
    preview: (i) => ({
      title: 'Change goal',
      lines: [
        str(i.current, 'Goal'),
        [has(i, 'title') ? `→ ${str(i.title)}` : null, optDay(i.target_date) ? `by ${pretty(optDay(i.target_date)!)}` : null, has(i, 'progress') ? `${num(i.progress)}% done` : null]
          .filter(Boolean)
          .join(' · ') || 'Details',
      ],
    }),
    run: async (db, i) => {
      const cur = await getGoal(db, str(i.goal_id));
      if (!cur) throw new Error('That goal no longer exists.');
      const target = optDay(i.target_date);
      await updateGoal(db, cur.id, {
        ...(has(i, 'title') ? { title: str(i.title) } : {}),
        ...(has(i, 'description') ? { description: str(i.description) } : {}),
        ...(target ? { target_date: endOfDay(parseISO(target)).getTime() } : {}),
        ...(has(i, 'progress') ? { progress: Math.max(0, Math.min(100, Math.round(num(i.progress)))) } : {}),
      });
      return {
        message: `Updated goal “${has(i, 'title') ? str(i.title) : cur.title}”`,
        undo: () => updateGoal(db, cur.id, { title: cur.title, description: cur.description, target_date: cur.target_date, progress: cur.progress }),
      };
    },
  },
  {
    kind: 'write',
    area: 'plan',
    spec: {
      name: 'delete_goal',
      description: 'Remove a long-term goal (ids from list_goals).',
      inputSchema: obj({ goal_id: S('Goal id'), current: S('Goal title, for the confirm card') }, ['goal_id']),
    },
    preview: (i) => ({ title: 'Remove goal', lines: [str(i.current, 'This goal')] }),
    run: async (db, i) => {
      const cur = await getGoal(db, str(i.goal_id));
      if (!cur) throw new Error('That goal no longer exists.');
      await deleteGoal(db, cur.id);
      return { message: `Removed goal “${cur.title}”`, undo: () => reinsert(db, 'goals', cur) };
    },
  },
  {
    kind: 'write',
    area: 'money',
    spec: {
      name: 'edit_purchase_goal',
      description:
        'Change a savings goal (ids from list_purchase_goals): title, price, target date, notes, or status: "bought" when they bought it, "dropped" when they no longer want it, "saving" to bring it back.',
      inputSchema: obj(
        {
          goal_id: S('Savings goal id'),
          current: S('Current title, for the confirm card'),
          title: S('New title'),
          price: N('New price in AED'),
          target_date: S('New target date yyyy-MM-dd'),
          notes: S('New note or link'),
          status: E(['saving', 'bought', 'dropped'], 'New status'),
          move_to: E(['top', 'bottom'], 'Move it to the top or bottom of the queue'),
        },
        ['goal_id'],
      ),
    },
    preview: (i) => ({
      title: i.status === 'bought' ? 'Mark as bought' : i.status === 'dropped' ? 'Stop saving' : 'Change savings goal',
      lines: [
        str(i.current, 'Savings goal'),
        [has(i, 'title') ? `→ ${str(i.title)}` : null, num(i.price) > 0 ? formatAed(num(i.price)) : null, optDay(i.target_date) ? `by ${pretty(optDay(i.target_date)!)}` : null]
          .filter(Boolean)
          .join(' · ') || (i.status ? '' : 'Details'),
      ].filter(Boolean),
    }),
    run: async (db, i) => {
      const cur = (await getPurchaseGoals(db)).find((g) => g.id === str(i.goal_id));
      if (!cur) throw new Error('That savings goal no longer exists.');
      const status = ['saving', 'bought', 'dropped'].includes(str(i.status)) ? (str(i.status) as PurchaseGoalStatus) : undefined;
      await updatePurchaseGoal(db, cur.id, {
        ...(has(i, 'title') ? { title: str(i.title) } : {}),
        ...(num(i.price) > 0 ? { price: num(i.price) } : {}),
        ...(optDay(i.target_date) ? { target_date: optDay(i.target_date) } : {}),
        ...(has(i, 'notes') ? { notes: str(i.notes) } : {}),
        ...(status ? { status } : {}),
      });
      const before = (await getPurchaseGoals(db)).filter((g) => g.status === 'saving').map((g) => g.id);
      if (i.move_to === 'top' || i.move_to === 'bottom') {
        const rest = before.filter((x) => x !== cur.id);
        await reorderPurchaseGoals(db, i.move_to === 'top' ? [cur.id, ...rest] : [...rest, cur.id]);
      }
      return {
        message: status === 'bought' ? `Marked ${cur.title} as bought` : `Updated savings goal “${has(i, 'title') ? str(i.title) : cur.title}”`,
        undo: async () => {
          await updatePurchaseGoal(db, cur.id, { title: cur.title, price: cur.price, target_date: cur.target_date, notes: cur.notes, status: cur.status });
          if (i.move_to) await reorderPurchaseGoals(db, before);
        },
      };
    },
  },
  {
    kind: 'write',
    area: 'money',
    spec: {
      name: 'edit_debt',
      description:
        'Change a debt or loan (ids from list_debts): amount, due date, monthly payment, interest, notes, or status "settled" when it is fully paid or forgiven ("open" to reopen). Record a payment with add_debt_payment instead.',
      inputSchema: obj(
        {
          debt_id: S('Debt id'),
          current: S('Who / what it is, for the confirm card'),
          principal: N('New total amount in AED'),
          due_date: S('New due date yyyy-MM-dd'),
          monthly_payment: N('New monthly payment in AED'),
          interest_rate: N('New yearly interest rate %'),
          notes: S('New notes'),
          status: E(['open', 'settled'], 'New status'),
        },
        ['debt_id'],
      ),
    },
    preview: (i) => ({
      title: i.status === 'settled' ? 'Mark as settled' : 'Change debt',
      lines: [
        str(i.current, 'Debt'),
        [num(i.principal) > 0 ? formatAed(num(i.principal)) : null, optDay(i.due_date) ? `due ${pretty(optDay(i.due_date)!)}` : null, num(i.monthly_payment) > 0 ? `${formatAed(num(i.monthly_payment))}/month` : null]
          .filter(Boolean)
          .join(' · '),
      ].filter(Boolean),
    }),
    run: async (db, i) => {
      const cur = (await getDebts(db)).find((d) => d.id === str(i.debt_id));
      if (!cur) throw new Error('That debt no longer exists.');
      await updateDebt(db, cur.id, {
        ...(num(i.principal) > 0 ? { principal: num(i.principal) } : {}),
        ...(optDay(i.due_date) ? { due_date: optDay(i.due_date) } : {}),
        ...(num(i.monthly_payment) > 0 ? { monthly_payment: num(i.monthly_payment) } : {}),
        ...(has(i, 'interest_rate') ? { interest_rate: num(i.interest_rate) } : {}),
        ...(has(i, 'notes') ? { notes: str(i.notes) } : {}),
        ...(i.status === 'open' || i.status === 'settled' ? { status: i.status } : {}),
      });
      return {
        message: `Updated ${cur.title ?? cur.person}`,
        undo: () =>
          updateDebt(db, cur.id, {
            principal: cur.principal,
            due_date: cur.due_date,
            monthly_payment: cur.monthly_payment,
            interest_rate: cur.interest_rate,
            notes: cur.notes,
            status: cur.status,
          }),
      };
    },
  },
  {
    kind: 'write',
    area: 'plan',
    spec: {
      name: 'edit_keep_in_touch',
      description: 'Change someone in Keep in touch (ids from list_keep_in_touch): how, how often or the note.',
      inputSchema: obj(
        {
          contact_id: S('Contact id'),
          name: S('Their name, for the confirm card'),
          how: E(['call', 'message', 'visit'], 'New way'),
          every: E(KIT_EVERY, 'New frequency'),
          note: S('New note'),
        },
        ['name'],
      ),
    },
    preview: (i) => ({
      title: 'Change Keep in touch',
      lines: [str(i.name), [has(i, 'how') ? str(i.how) : null, KIT_EVERY.includes(str(i.every) as KitEvery) ? EVERY[str(i.every) as KitEvery].label : null, optStr(i.note)].filter(Boolean).join(' · ')].filter(Boolean),
    }),
    run: async (db, i) => {
      const { contact: c } = await findContact(db, i);
      if (!c) throw new Error(`${str(i.name, 'That person')} isn't in Keep in touch.`);
      const before = { name: c.name, how: c.how, every: c.every, remind: c.remind, note: c.note };
      await updateContact(db, c.id, {
        ...before,
        ...(['call', 'message', 'visit'].includes(str(i.how)) ? { how: str(i.how) as KitHow } : {}),
        ...(KIT_EVERY.includes(str(i.every) as KitEvery) ? { every: str(i.every) as KitEvery } : {}),
        ...(has(i, 'note') ? { note: str(i.note) } : {}),
      });
      return { message: `Updated ${c.name}`, undo: () => updateContact(db, c.id, before) };
    },
  },
  {
    kind: 'write',
    area: 'plan',
    spec: {
      name: 'remove_keep_in_touch',
      description: 'Take someone off Keep in touch (their history goes too).',
      inputSchema: obj({ contact_id: S('Contact id'), name: S('Their name') }, ['name']),
    },
    preview: (i) => ({ title: 'Remove from Keep in touch', lines: [str(i.name)] }),
    run: async (db, i) => {
      const { contact: c, logs } = await findContact(db, i);
      if (!c) throw new Error(`${str(i.name, 'That person')} isn't in Keep in touch.`);
      const theirs = logs.filter((l) => l.contact_id === c.id);
      await deleteContact(db, c.id);
      return {
        message: `Removed ${c.name} from Keep in touch`,
        undo: async () => {
          await reinsert(db, 'keep_in_touch', c);
          for (const l of theirs) await reinsert(db, 'keep_in_touch_logs', l);
        },
      };
    },
  },
  {
    kind: 'write',
    area: 'general',
    spec: {
      name: 'remember',
      description:
        'Save a lasting fact about the user to About me, which every chat and expert reads: a new job, bank, family change, health detail, routine, preference or plan. Not for small talk, one-off events or things already in About me.',
      inputSchema: obj(
        {
          fact: S('One short fact with a month if it matters, e.g. "Moved salary to Emirates NBD (Dec 2026)"'),
          section: E(
            ABOUT_SECTIONS.flatMap((x) => x.questions.map((q) => q.id)),
            `Where it belongs: ${ABOUT_SECTIONS.flatMap((x) => x.questions.map((q) => `${q.id} = ${q.label}`)).join('; ')}`,
          ),
          replace: { type: 'boolean', description: 'true when it replaces what is there (e.g. a new job), false to add to it' },
        },
        ['fact', 'section'],
      ),
    },
    preview: (i) => ({
      title: 'Remember this?',
      lines: [str(i.fact), `About me · ${ABOUT_SECTIONS.flatMap((x) => x.questions).find((q) => q.id === str(i.section))?.label ?? 'Anything else'}`],
    }),
    run: async (_db, i) => {
      const { answers } = await getAboutMe();
      const ids = ABOUT_SECTIONS.flatMap((x) => x.questions.map((q) => q.id));
      const key = ids.includes(str(i.section)) ? str(i.section) : 'other';
      const old = answers[key]?.trim() ?? '';
      const next = i.replace === true || !old ? str(i.fact) : `${old}\n${str(i.fact)}`;
      await saveAboutMe({ ...answers, [key]: next });
      return { message: 'Saved to About me', undo: () => saveAboutMe(answers) };
    },
  },
];

// ── Web search ─────────────────────────────────────────────────────────────

const SEARCH_TOOLS: AiTool[] = [
  {
    kind: 'read',
    area: 'general',
    spec: {
      name: 'search_web',
      description:
        'Look something up on the web with Google Search: current prices in the UAE, fees, opening hours, rules and requirements, news, comparisons. Use it before saving a plan or goal that depends on a real-world fact you are not sure of. Returns a short answer with sources.',
      inputSchema: obj({ query: S('What to look up, specific and with the place, e.g. "iPhone 17 Pro price in UAE"') }, ['query']),
    },
    run: async (_db, i) => {
      const res = await callAi({
        feature: 'web_search',
        tier: 'fast',
        webSearch: true,
        system: `Answer from Google Search results for someone living in Dubai, UAE. Today is ${today()}. Be specific: amounts with currency (AED where you can), dates, names, places. 3 to 6 short lines. If sources disagree or the answer is uncertain, say so.`,
        messages: [{ role: 'user', content: [{ type: 'text', text: str(i.query) }] }],
      });
      return textOf(res.content);
    },
  },
];

export const ALL_TOOLS: AiTool[] = [...READ_TOOLS, ...WRITE_TOOLS, ...MONEY_TOOLS, ...KIT_TOOLS, ...EDIT_TOOLS, ...SEARCH_TOOLS, ...DATA_TOOLS];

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
