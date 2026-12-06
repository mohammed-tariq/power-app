import { ng } from '../theme/nightGarden';

/** v2 award ladder for "Break a habit" (clean days in one streak). */
export type AwardTier = 'Bronze' | 'Silver' | 'Gold' | 'Emerald';

export type QuitAward = { days: number; name: string; line: string };

export const QUIT_AWARDS: QuitAward[] = [
  { days: 1, name: 'First Step', line: 'You decided. That counts.' },
  { days: 3, name: 'Three Days Clean', line: 'The hardest stretch is behind you' },
  { days: 7, name: 'One Week Strong', line: 'A full week' },
  { days: 14, name: 'Two Weeks Steady', line: 'Urges get quieter' },
  { days: 21, name: 'Habit Breaker', line: 'Three weeks of new wiring' },
  { days: 30, name: 'One Month Free', line: 'It starts to feel normal' },
  { days: 40, name: 'Forty Days', line: 'Forty days of change' },
  { days: 60, name: 'Two Months Free', line: 'Now it’s who you are' },
  { days: 90, name: 'Quarter Champion', line: 'A full season' },
  { days: 180, name: 'Half-Year Hero', line: 'Six months' },
  { days: 365, name: 'One Year Free', line: 'The top award' },
];

export const TIER_STYLE: Record<AwardTier, { color: string; bg: string; xp: number }> = {
  Bronze: { color: '#D08A57', bg: '#2A1C12', xp: 10 },
  Silver: { color: '#C5D0CA', bg: '#1C2622', xp: 25 },
  Gold: { color: ng.amber, bg: '#2A2412', xp: 50 },
  Emerald: { color: ng.emerald, bg: ng.emeraldSoft, xp: 100 },
};

export function tierFor(days: number): AwardTier {
  if (days <= 7) return 'Bronze';
  if (days <= 30) return 'Silver';
  if (days <= 90) return 'Gold';
  return 'Emerald';
}

export const nextAward = (days: number) => QUIT_AWARDS.find((a) => a.days > days) ?? null;
