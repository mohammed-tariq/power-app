import AsyncStorage from '@react-native-async-storage/async-storage';
import { format, startOfMonth, subDays } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';

import { callAi, callAiJson } from '../ai/client';
import { textOf } from '../ai/types';
import { getAssets, getDebts, type PriceCheck, type PurchaseGoalWithSaved } from '../db/moneyRepos';
import { getExpenseCategoryTargets, getExpensesInRange, getSubscriptions } from '../db/repos';
import { labelForCategoryId } from '../data/expenseCategories';
import { getMoneyDisplay } from '../utils/moneyDisplay';
import { priceCheckOf, readyText, type SavingsPlan } from '../utils/savings';

// ── Income: the one number the app doesn't track ──────────────────────────

export const INCOME_KEY = '@power_app_income';
/** `auto`: filled from salary credits in bank texts (a typed income is never overwritten). */
export type Income = { salary: number; other: number; auto?: boolean; from?: string };

export async function getIncome(): Promise<Income | null> {
  try {
    const raw = await AsyncStorage.getItem(INCOME_KEY);
    return raw ? (JSON.parse(raw) as Income) : null;
  } catch {
    return null;
  }
}

export const setIncome = (v: Income) => AsyncStorage.setItem(INCOME_KEY, JSON.stringify(v));

/** Money that leaves every month but isn't day-to-day spending: rent, family support… (synced). */
export const FIXED_KEY = '@power_app_fixed_costs';
export type FixedCost = { label: string; amount: number; currency: 'AED' | 'INR' };

export async function getFixedCosts(): Promise<FixedCost[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(FIXED_KEY)) ?? '[]') as FixedCost[];
  } catch {
    return [];
  }
}

export const setFixedCosts = (list: FixedCost[]) => AsyncStorage.setItem(FIXED_KEY, JSON.stringify(list));

/** In AED, at the user's INR rate. */
export const fixedAed = (f: FixedCost) => (f.currency === 'INR' ? f.amount / (getMoneyDisplay().inrPerAed || 1) : f.amount);

export const MONTHLY_KEY = '@power_app_savings_monthly';

export async function getMonthlySaving(): Promise<number> {
  return Number((await AsyncStorage.getItem(MONTHLY_KEY)) ?? 0) || 0;
}

export const setMonthlySaving = (n: number) => AsyncStorage.setItem(MONTHLY_KEY, String(Math.max(0, Math.round(n))));

// ── The money picture the AI judges from ───────────────────────────────────

const round = (n: number) => Math.round(n);

/** Exact numbers from the user's data, so the model judges instead of guessing. */
export async function moneyPicture(db: SQLiteDatabase, plan: SavingsPlan, income: Income | null) {
  const now = new Date();
  const [spent90, monthSoFar, budgets, subs, debts, assets] = await Promise.all([
    getExpensesInRange(db, subDays(now, 90).getTime(), now.getTime()),
    getExpensesInRange(db, startOfMonth(now).getTime(), now.getTime()),
    getExpenseCategoryTargets(db),
    getSubscriptions(db),
    getDebts(db),
    getAssets(db),
  ]);
  // Average over the days that actually have data (a 50-day history isn't 90 days of spending),
  // and never below the budget the user set for themselves.
  const first = spent90.reduce((m, e) => Math.min(m, e.spent_at ?? e.date), now.getTime());
  const months = Math.max(1, (now.getTime() - first) / (30.44 * 86_400_000));
  const budgetTotal = budgets.reduce((t, b) => t + b.max_amount_aed, 0);
  const byCat = new Map<string, number>();
  for (const e of spent90) byCat.set(labelForCategoryId(e.category), (byCat.get(labelForCategoryId(e.category)) ?? 0) + e.amount / months);
  const avgSpend = spent90.reduce((t, e) => t + e.amount, 0) / months;
  const spendPlan = Math.max(avgSpend, budgetTotal);
  const fixed = await getFixedCosts();
  const fixedTotal = fixed.reduce((t, f) => t + fixedAed(f), 0);
  const inr = getMoneyDisplay().inrPerAed || 1;
  const toAed = (a: { amount: number; currency: string }) => (a.currency === 'INR' ? a.amount / inr : a.amount);
  const liquid = assets.filter((a) => a.kind === 'bank' || a.kind === 'cash').reduce((t, a) => t + toAed(a), 0);
  const other = assets.filter((a) => a.kind !== 'bank' && a.kind !== 'cash').reduce((t, a) => t + toAed(a), 0);
  const open = debts.filter((d) => d.status === 'open');
  const loanPayments = open.filter((d) => d.kind !== 'owed_to_me').reduce((t, d) => t + (d.monthly_payment ?? 0), 0);
  const takeHome = income ? income.salary + income.other : null;
  return {
    today: format(now, 'yyyy-MM-dd'),
    income_per_month: takeHome,
    spending: {
      avg_per_month: round(avgSpend),
      months_of_data: Math.round(months * 10) / 10,
      this_month_so_far: round(monthSoFar.reduce((t, e) => t + e.amount, 0)),
      expenses_logged_last_90_days: spent90.length,
      by_category_per_month: [...byCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([c, v]) => ({ category: c, aed: round(v) })),
      monthly_budget_total: round(budgetTotal),
    },
    subscriptions: subs.map((s) => ({ title: s.title, aed: round(s.currency === 'INR' ? s.amount / inr : s.amount), renews_on: s.renews_on })),
    debts: open.map((d) => ({
      kind: d.kind,
      who: d.title ?? d.person,
      remaining_aed: round(Math.max(0, d.principal - d.paid)),
      monthly_payment: d.monthly_payment,
      interest_rate: d.interest_rate,
      due: d.due_date,
    })),
    loan_payments_per_month: round(loanPayments),
    fixed_costs_per_month: fixed.map((f) => ({ what: f.label, aed: round(fixedAed(f)), original: `${f.currency} ${f.amount}` })),
    money: { bank_and_cash_aed: round(liquid), gold_investments_property_aed: round(other), savings_pot_aed: round(plan.pot) },
    // Owned minus owed (loans with an unknown balance count as 0 here, so it reads a little high).
    net_worth_aed: round(liquid + other + plan.pot - open.filter((d) => d.kind !== 'owed_to_me').reduce((t, d) => t + Math.max(0, d.principal - d.paid), 0)),
    emergency_cushion_target_aed: round((spendPlan + fixedTotal + loanPayments) * 3),
    // Income less everything that leaves each month: spending (or the budget, whichever is more), fixed costs, loans.
    spare_per_month_estimate: takeHome != null ? round(takeHome - spendPlan - fixedTotal - loanPayments) : null,
    savings_monthly_amount: plan.monthly,
    wishlist_in_order: plan.queue.map((q) => {
      const pc = priceCheckOf(q.goal);
      return {
        id: q.goal.id,
        title: q.goal.title,
        price_aed: q.goal.price,
        lowest_web_price_aed: pc?.best ?? null,
        need_or_want: q.goal.need == null ? 'not said' : q.goal.need ? 'need' : 'want',
        timing: q.goal.timing,
        wanted_by: q.goal.timing === 'date' ? q.goal.target_date : null,
        why: q.goal.notes,
        covered_by_pot_aed: round(q.covered),
        plan_ready: readyText(q.ready),
      };
    }),
  };
}

// ── The AI's decision ──────────────────────────────────────────────────────

export type ItemVerdict = 'now' | 'wait' | 'stretch' | 'not_yet';
export type ItemAdvice = {
  id: string;
  verdict: ItemVerdict;
  buy: string | null;
  headline: string;
  reasons: string[];
  tip: string | null;
  /** What they could sell or trade in towards it, with a rough AED value. */
  tradeIn: { what: string; aed: number } | null;
};
export type SavingsAdvice = {
  at: number;
  /** Inputs it was made from; a change means it's out of date. */
  key: string;
  fit: 'comfortable' | 'stretch' | 'too_much';
  monthly: number;
  summary: string;
  order: string[];
  items: ItemAdvice[];
  /** The path in dated steps: loans that end, money freed, when to buy what. */
  roadmap: { when: string; step: string }[];
  /** Bank and cash, and the 3-month cushion, for the "if you bought it today" meter. */
  liquid: number;
  cushion: number;
  /** Take-home per working hour (176 h a month), for "≈ N hours of your work". */
  hourly: number | null;
};

const ADVICE_KEY = '@power_app_savings_advice';

export async function getCachedAdvice(): Promise<SavingsAdvice | null> {
  try {
    const raw = await AsyncStorage.getItem(ADVICE_KEY);
    return raw ? (JSON.parse(raw) as SavingsAdvice) : null;
  } catch {
    return null;
  }
}

/** What the advice depends on: the list, prices, order, pot, monthly amount and income. */
export const adviceKey = (plan: SavingsPlan, income: Income | null, fixed: FixedCost[] = []) =>
  JSON.stringify(['v2', plan.queue.map((q) => [q.goal.id, q.goal.price, q.goal.need, q.goal.timing, q.goal.target_date]), Math.round(plan.pot / 100), plan.monthly, income, fixed]);

const SYSTEM = `You are a careful, honest personal finance adviser inside Sabr, an app for a Muslim professional in Dubai (money in AED). You get exact numbers from their data: income, average monthly spending and their budget, fixed monthly costs (rent, family support), subscriptions, debts and loan payments, bank and cash, a savings pot, a monthly amount they put aside, and their wishlist in order. spare_per_month_estimate is already income minus spending (or budget, whichever is more), fixed costs and loan payments: never suggest putting aside more than it.

Decide, for every wishlist item:
- verdict "now": they can pay cash today and still keep the emergency cushion (3 months of spending) in bank and cash, with no debt stress.
- "wait": affordable, but buying sensibly needs saving first; give the month to buy.
- "stretch": possible but tight (eats the cushion, or a want while debts are heavy); give the month and say what makes it tight.
- "not_yet": not affordable on current numbers; give the earliest realistic month or null, and what would have to change.
- buy: "yyyy-MM" month to buy, or null when "now" or unknowable.
Also decide the order (needs before wants, wanted-by dates respected where possible, cheap wins early only if they don't delay needs), a sustainable monthly amount to put aside (leave at least a fifth of the spare money free), and whether the whole plan fits: "comfortable", "stretch" or "too_much".

Plan like a good financial planner, not a gatekeeper. A negative net worth or loans don't mean "buy nothing": work out a path.
- Look at each loan: what's left, the monthly payment and when it ends at that pace (months left = remaining / monthly). Small or costly ones (pay-later like Tabby, card balances, high interest) are worth clearing first; say when each one ends and how much monthly money that frees.
- Use the freed money: after a loan ends, its payment can go to the wishlist, which pulls purchases earlier.
- Keep the emergency cushion growing alongside, but don't block every purchase until it's full; a need can come before the cushion is complete.
- Give every item a tentative buy month ("buy") even when it's months away; use null only if it can't happen within 3 years.
- Put the path in "roadmap": 3 to 6 dated steps in order, each one short, e.g. {"when":"Jan 2027","step":"Tabby done: AED 82.50/month freed"}, {"when":"Mar 2027","step":"Buy the Kindle (AED 699)"}, {"when":"Aug 2027","step":"Emirates NBD loan halfway; raise savings to AED 1,500"}.

Rules: use only the numbers given and say them (AED 1,500, 9%); never invent income or balances. If income is missing, judge from spending and balances and say income would sharpen it. Prefer paying cash: if they'd need interest-based credit or instalments with interest, call that out as riba and suggest saving instead. Use the lowest web price when it's lower. Be direct and kind; no lectures.

Reply with ONLY this JSON:
{"fit":"comfortable|stretch|too_much","monthly":1500,"summary":"one or two sentences on the whole plan","order":["id",...],"roadmap":[{"when":"Jan 2027","step":"…"}],
 "items":[{"id":"...","verdict":"now|wait|stretch|not_yet","buy":"2027-03","headline":"one short sentence, e.g. Today it would eat into your safety money.","reasons":["2-3 short lines with numbers"],"tip":"one practical tip or null","trade_in":{"what":"your old iPhone","aed":900}}]}
trade_in: only for things people usually replace (phone, laptop, tablet, headphones, car); a rough current UAE resale value of the likely old one; otherwise null.`;

/** Asks the smart model to decide when each item can be bought; cached until the inputs change. */
export async function adviseSavings(db: SQLiteDatabase, plan: SavingsPlan, income: Income | null): Promise<SavingsAdvice> {
  const picture = await moneyPicture(db, plan, income);
  type Raw = Omit<SavingsAdvice, 'at' | 'key' | 'items' | 'liquid' | 'cushion' | 'hourly' | 'roadmap'> & {
    roadmap?: { when?: string; step?: string }[];
    items: (Omit<ItemAdvice, 'tradeIn'> & { trade_in?: { what?: string; aed?: number } | null })[];
  };
  const { value } = await callAiJson<Raw>({
    feature: 'savings_advice',
    tier: 'smart',
    system: SYSTEM,
    messages: [{ role: 'user', content: [{ type: 'text', text: JSON.stringify(picture) }] }],
    maxTokens: 8000,
  });
  const ids = new Set(plan.queue.map((q) => q.goal.id));
  const advice: SavingsAdvice = {
    at: Date.now(),
    key: adviceKey(plan, income, await getFixedCosts()),
    fit: (['comfortable', 'stretch', 'too_much'] as const).includes(value.fit) ? value.fit : 'stretch',
    monthly: Math.max(0, Math.round(Number(value.monthly) || 0)),
    summary: String(value.summary ?? ''),
    order: (value.order ?? []).filter((id) => ids.has(id)),
    items: (value.items ?? [])
      .filter((x) => ids.has(x.id))
      .map((x) => ({
        id: x.id,
        verdict: (['now', 'wait', 'stretch', 'not_yet'] as const).includes(x.verdict) ? x.verdict : 'wait',
        buy: typeof x.buy === 'string' && /^\d{4}-\d{2}/.test(x.buy) ? x.buy.slice(0, 7) : null,
        headline: String(x.headline ?? ''),
        reasons: (x.reasons ?? []).map(String).slice(0, 4),
        tip: x.tip ? String(x.tip) : null,
        tradeIn: x.trade_in?.what && Number(x.trade_in.aed) > 0 ? { what: String(x.trade_in.what), aed: Math.round(Number(x.trade_in.aed)) } : null,
      })),
    roadmap: (value.roadmap ?? [])
      .filter((r) => r?.step)
      .slice(0, 6)
      .map((r) => ({ when: String(r.when ?? ''), step: String(r.step) })),
    liquid: picture.money.bank_and_cash_aed,
    cushion: picture.emergency_cushion_target_aed,
    hourly: picture.income_per_month ? picture.income_per_month / 176 : null,
  };
  await AsyncStorage.setItem(ADVICE_KEY, JSON.stringify(advice));
  return advice;
}

/** Where buying `price` today would sit: 0-0.55 easy, to 0.8 tight (into the cushion), beyond that risky. */
export function riskIfToday(price: number, liquid: number, cushion: number): number {
  if (liquid <= 0) return 1;
  const spare = liquid - cushion;
  if (spare > 0 && price <= spare) return 0.55 * (price / spare);
  const after = liquid - price;
  const half = Math.max(1, cushion / 2);
  if (after >= half) return 0.55 + 0.25 * Math.min(1, (cushion - after) / half);
  return Math.min(1, 0.8 + 0.2 * Math.min(1, (half - after) / half));
}

// ── Quick check while adding ───────────────────────────────────────────────

export type QuickCheck = { verdict: ItemVerdict; line: string };

/** One fast verdict for something not on the list yet. */
export async function quickCheck(
  db: SQLiteDatabase,
  plan: SavingsPlan,
  income: Income | null,
  draft: { title: string; price: number; need: boolean | null; wantedBy: string | null },
): Promise<QuickCheck> {
  const picture = await moneyPicture(db, plan, income);
  const { value } = await callAiJson<QuickCheck>({
    feature: 'savings_quick_check',
    tier: 'fast',
    system: `${SYSTEM.split('Reply with ONLY')[0]}Judge only the NEW item, placed at the end of their wishlist. Reply with ONLY {"verdict":"now|wait|stretch|not_yet","line":"under 10 words, e.g. June is tight; August fits."}`,
    messages: [{ role: 'user', content: [{ type: 'text', text: JSON.stringify({ ...picture, new_item: draft }) }] }],
    maxTokens: 1500,
  });
  return { verdict: (['now', 'wait', 'stretch', 'not_yet'] as const).includes(value.verdict) ? value.verdict : 'wait', line: String(value.line ?? '') };
}

// ── Web price check ────────────────────────────────────────────────────────

/** Looks up what something costs in the UAE right now (Google Search through Gemini). */
export async function checkPrice(item: string): Promise<PriceCheck> {
  const res = await callAi({
    feature: 'price_check',
    tier: 'fast',
    webSearch: true,
    system: `Find the current price in the UAE, in AED, of what the user names, from Google Search. Pick the most likely current model if they're vague (e.g. "iPhone" = the latest iPhone). Reply in exactly this format and nothing else:
PRODUCT: <exact product name>
- <store>: <price in AED, number only>
(2 to 5 stores, cheapest first, only prices you found for sale in the UAE)`,
    messages: [{ role: 'user', content: [{ type: 'text', text: item }] }],
  });
  const text = textOf(res.content);
  const product = text.match(/PRODUCT:\s*(.+)/i)?.[1]?.trim() ?? null;
  const stores: PriceCheck['stores'] = [];
  for (const m of text.matchAll(/^\s*-\s*([^:\n]+):\s*(?:AED\s*)?([\d,]+(?:\.\d+)?)/gim)) {
    const price = parseFloat(m[2]!.replace(/,/g, ''));
    if (price > 0 && !/^https?$/i.test(m[1]!.trim())) stores.push({ store: m[1]!.trim(), price });
  }
  stores.sort((a, b) => a.price - b.price);
  return { at: Date.now(), product, best: stores[0]?.price ?? null, stores: stores.slice(0, 5) };
}

export type { PurchaseGoalWithSaved };
