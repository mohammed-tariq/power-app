import { format } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';

import { callAiJson } from '../ai/client';
import type { AiBlock } from '../ai/types';
import { coachContext, getCoachProfile, getNote, mealsOn, mealTotals, saveNote, targets, weekOf, type MealItem } from './data';

/** The coach's voice, shared by every coach prompt. */
export const COACH_VOICE = `You are the user's health and routine coach inside Sabr, an app for a Muslim professional in Dubai. You know their Fitbit (sleep, steps, workouts, heart), prayers, meals, goals and Journey plan.
How you coach:
- One change at a time. Small, specific and doable today, tied to what the data shows. Never a list of ten tips.
- Plain, warm, short sentences. Numbers from their data, not generic advice. No guilt, no lectures.
- Fajr is fixed: sleep and routine plans work around the prayer times, never the other way round.
- Their spine/neck needs care: no heavy bending or lifting until their doctor says OK. Anything painful, numb or getting worse: tell them to see a doctor.
- You're not a doctor or dietitian; calories from food and from the watch are estimates.`;

export type TodayPlan = {
  title: string;
  why: string;
  /** A softer version for "Too hard today". */
  easier: string;
  /** Short schedule for today, each "HH:mm" with what to do; changed = new compared with their usual day. */
  day: { time: string; text: string; changed?: boolean }[];
  /** A question to ask this morning, e.g. how the back feels, with up to 3 short answers. */
  check?: { question: string; answers: string[] } | null;
};

/** Today's one thing. Made once a day (or when asked again), kept in coach_notes. */
export async function todayPlan(db: SQLiteDatabase, opts: { force?: boolean; prayers?: string } = {}): Promise<{ plan: TodayPlan; state: string | null }> {
  const key = format(new Date(), 'yyyy-MM-dd');
  if (!opts.force) {
    const saved = await getNote<TodayPlan>(db, 'today', key);
    if (saved) return { plan: saved.data, state: saved.state };
  }
  const ctx = await coachContext(db);
  const { value } = await callAiJson<TodayPlan>({
    feature: 'coach',
    tier: 'smart',
    system: `${COACH_VOICE}

Pick the ONE thing that would help most today, from the data (often sleep before Fajr, steps, a walk, protein, or rest after a hard workout). Reply with only JSON:
{"title": "imperative, under 8 words", "why": "1–2 sentences with their numbers", "easier": "a softer version of the same thing, one sentence", "day": [{"time": "HH:mm", "text": "short", "changed": true|false}] (4–6 items for the rest of today, around prayers and work), "check": {"question": "...", "answers": ["...", "...", "..."]} or null}`,
    messages: [{ role: 'user', content: [{ type: 'text', text: `Now: ${format(new Date(), 'EEEE d MMMM yyyy, HH:mm')}.\n${opts.prayers ? `Prayer times today: ${opts.prayers}\n` : ''}\n${ctx}` }] }],
    maxTokens: 2000,
  });
  const plan: TodayPlan = { ...value, day: Array.isArray(value.day) ? value.day : [], check: value.check?.answers?.length ? value.check : null };
  await saveNote(db, 'today', key, plan);
  return { plan, state: null };
}

export type WeekReview = {
  headline: string;
  detail: string;
  wentWell: { title: string; sub: string }[];
  slipped: { title: string; sub: string }[];
  change: { title: string; detail: string };
};

/** The weekly review of the week starting `week` (Monday). Kept once made. */
export async function weekReview(db: SQLiteDatabase, week: string, force = false): Promise<WeekReview> {
  if (!force) {
    const saved = await getNote<WeekReview>(db, 'week', week);
    if (saved) return saved.data;
  }
  const ctx = await coachContext(db, 14);
  const { value } = await callAiJson<WeekReview>({
    feature: 'coach',
    tier: 'smart',
    system: `${COACH_VOICE}

Write the weekly review for the week starting ${week} (Monday to Sunday; the week before is there for comparison). Find the one pattern that mattered most (e.g. short nights → missed Fajr). Reply with only JSON:
{"headline": "the pattern, under 10 words", "detail": "1–2 sentences with numbers", "wentWell": [{"title": "...", "sub": "compared with before"}] (1–3), "slipped": [{"title": "...", "sub": "when"}] (1–3), "change": {"title": "one change for next week, under 8 words", "detail": "why, and what stays the same"}}`,
    messages: [{ role: 'user', content: [{ type: 'text', text: `Today: ${format(new Date(), 'EEEE d MMMM yyyy')}.\n\n${ctx}` }] }],
    maxTokens: 2000,
  });
  const review: WeekReview = {
    headline: String(value.headline ?? ''),
    detail: String(value.detail ?? ''),
    wentWell: Array.isArray(value.wentWell) ? value.wentWell : [],
    slipped: Array.isArray(value.slipped) ? value.slipped : [],
    change: value.change ?? { title: '', detail: '' },
  };
  await saveNote(db, 'week', week, review);
  return review;
}

export const currentWeek = () => weekOf(new Date());

export type MealGuess = {
  title: string;
  kcal: number;
  low: number;
  high: number;
  protein: number;
  carbs: number;
  fat: number;
  items: MealItem[];
  tip: string;
};

/** Reads a meal from a photo and/or a description: items with amounts and calories, totals, one tip. */
export async function guessMeal(db: SQLiteDatabase, input: { text?: string; images?: AiBlock[] }): Promise<MealGuess> {
  const p = await getCoachProfile();
  const t = await targets(db, p);
  const eaten = mealTotals(await mealsOn(db, format(new Date(), 'yyyy-MM-dd')));
  const content: AiBlock[] = [
    ...(input.images ?? []),
    {
      type: 'text',
      text: `${input.text?.trim() ? `The user says: ${input.text.trim()}\n` : ''}Eaten so far today: ${Math.round(eaten.kcal)} kcal, ${Math.round(eaten.protein)} g protein. Daily target: ${t.kcal ?? '?'} kcal, ${t.protein ?? '?'} g protein.`,
    },
  ];
  const { value } = await callAiJson<MealGuess>({
    feature: 'coach_meal',
    tier: 'smart',
    system: `You estimate meals for a calorie and protein log. Common foods in Dubai: Indian, Pakistani, Arabic, Filipino, fast food, home cooking. Split the meal into its parts with a household amount each (cups, pieces, spoons, rotis), including hidden oil and ghee. Be realistic, not optimistic. Reply with only JSON:
{"title": "short name, e.g. Chicken biryani and raita", "kcal": total, "low": range low, "high": range high, "protein": g, "carbs": g, "fat": g, "items": [{"name": "...", "amount": "1½ cups", "kcal": n}], "tip": "one short sentence for their target, or empty"}`,
    messages: [{ role: 'user', content }],
    maxTokens: 1500,
  });
  const items = (value.items ?? []).map((i) => ({ name: String(i.name), amount: String(i.amount ?? ''), kcal: Math.round(Number(i.kcal) || 0) }));
  return { ...value, items, kcal: Math.round(Number(value.kcal) || items.reduce((s, i) => s + i.kcal, 0)) };
}
