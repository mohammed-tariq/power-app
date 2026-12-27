import type { AiTool } from '../ai/tools';
import { addMeal, deleteMeal, getCoachProfile, logWeight, saveCoachProfile, type CoachProfile } from './data';

/** What the coach can do on top of every app tool: log meals and weight, and change its own settings and goals. */

type Input = Record<string, unknown>;
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : null;
};
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const N = (description: string) => ({ type: 'number', description });
const S = (description: string) => ({ type: 'string', description });

const PROFILE_FIELDS: (keyof CoachProfile)[] = ['heightCm', 'birthYear', 'goalWeight', 'goalDate', 'kcalTarget', 'proteinTarget', 'wake', 'workStart', 'workEnd', 'bed', 'meals', 'exercise', 'notes'];

export const COACH_TOOLS: AiTool[] = [
  {
    kind: 'write',
    area: 'general',
    spec: {
      name: 'log_meal',
      description: 'Log a meal the user ate, with your best estimate of calories and macros (household amounts; include oil).',
      inputSchema: {
        type: 'object',
        properties: {
          title: S('Short name, e.g. "2 eggs, paratha, karak chai"'),
          kcal: N('Total calories'),
          protein: N('grams'),
          carbs: N('grams'),
          fat: N('grams'),
          slot: { type: 'string', enum: ['Breakfast', 'Lunch', 'Snack', 'Dinner'] },
          time: S('HH:mm today, if not now'),
        },
        required: ['title', 'kcal'],
      },
    },
    amountField: 'kcal',
    preview: (i) => ({ title: 'Log this meal?', lines: [str(i.title), `About ${Math.round(num(i.kcal) ?? 0)} kcal${num(i.protein) ? ` · ${Math.round(num(i.protein)!)} g protein` : ''}`] }),
    run: async (db, i: Input) => {
      const m = /^(\d{1,2}):(\d{2})$/.exec(str(i.time));
      const at = m ? new Date().setHours(Number(m[1]), Number(m[2]), 0, 0) : Date.now();
      const id = await addMeal(db, { title: str(i.title), kcal: num(i.kcal) ?? 0, protein: num(i.protein), carbs: num(i.carbs), fat: num(i.fat), slot: str(i.slot) || null, at });
      return { message: `Logged ${str(i.title)}`, undo: () => deleteMeal(db, id) };
    },
  },
  {
    kind: 'write',
    area: 'general',
    spec: { name: 'log_weight', description: "Log the user's weight for today (or a given day).", inputSchema: { type: 'object', properties: { kg: N('Weight in kg'), day: S('yyyy-MM-dd, default today') }, required: ['kg'] } },
    amountField: 'kg',
    preview: (i) => ({ title: 'Log weight?', lines: [`${num(i.kg)} kg${str(i.day) ? ` on ${str(i.day)}` : ' today'}`] }),
    run: async (db, i) => {
      await logWeight(db, num(i.kg)!, /^\d{4}-\d{2}-\d{2}$/.test(str(i.day)) ? str(i.day) : undefined);
      return { message: `Weight logged: ${num(i.kg)} kg` };
    },
  },
  {
    kind: 'write',
    area: 'general',
    spec: {
      name: 'update_coach_settings',
      description:
        "Change what the coach knows: height, birth year, goal weight and date, calorie/protein targets (null = automatic), usual day (wake, workStart, workEnd, bed as HH:mm; meals; exercise), and notes (injuries, foods, what to avoid). Only the fields given change.",
      inputSchema: {
        type: 'object',
        properties: {
          heightCm: N(''),
          birthYear: N(''),
          goalWeight: N('kg'),
          goalDate: S('yyyy-MM-dd'),
          kcalTarget: N('null for automatic'),
          proteinTarget: N('grams, null for automatic'),
          wake: S('HH:mm'),
          workStart: S('HH:mm'),
          workEnd: S('HH:mm'),
          bed: S('HH:mm'),
          meals: S('usual meal times'),
          exercise: S('e.g. "Walk, gym, badminton"'),
          notes: S('replaces the notes; include what was there that still holds'),
        },
      },
    },
    preview: (i) => ({ title: 'Update coach settings?', lines: Object.entries(i).filter(([k]) => PROFILE_FIELDS.includes(k as keyof CoachProfile)).map(([k, v]) => `${k}: ${String(v)}`) }),
    run: async (_db, i) => {
      const before = await getCoachProfile();
      const next = { ...before } as Record<string, unknown>;
      for (const k of PROFILE_FIELDS) if (k in i) next[k] = i[k] === null || i[k] === '' ? null : i[k];
      await saveCoachProfile(next as CoachProfile);
      return { message: 'Coach settings updated', undo: () => saveCoachProfile(before) };
    },
  },
];
