import { endOfMonth, format, parseISO } from 'date-fns';

/**
 * A challenge a month, on top of the camps. Daily ones are ticked each night and count when about
 * three in four days are kept; a one-off is a thing to finish before the month ends.
 */
export type ChallengeKind = 'daily' | 'once';
export type ChallengeLevel = 'easy' | 'medium' | 'hard';

export type ChallengeRow = {
  id: string;
  /** yyyy-MM */
  month: string;
  title: string;
  detail: string | null;
  kind: ChallengeKind;
  start_day: string;
  end_day: string;
  done_at: number | null;
  created_at: number;
  updated_at: number;
};

export type ChallengeIdea = {
  title: string;
  detail: string;
  kind: ChallengeKind;
  level: ChallengeLevel;
  /** The month (yyyy-MM) it's planned for. */
  plan?: string;
  /** Only makes sense in its planned month (Ramadan). */
  seasonal?: boolean;
};

/** Planned around 2027: physio until spring, Ramadan Feb–Mar, quit day in May, Upskill due in August. */
export const CHALLENGE_IDEAS: ChallengeIdea[] = [
  { plan: '2027-01', level: 'easy', kind: 'daily', title: 'Phone out of the bedroom', detail: 'Screens off by 11 pm and the phone charges outside. Helps Fajr.' },
  { plan: '2027-02', seasonal: true, level: 'medium', kind: 'daily', title: 'Ramadan: fast, all 5, 1 juz', detail: 'No smoking while fasting, all five prayers, one juz of Quran a day.' },
  { plan: '2027-03', level: 'easy', kind: 'daily', title: 'No sugary drinks or sweets', detail: 'Water, tea or coffee without sugar. Dates are fine.' },
  { plan: '2027-04', level: 'easy', kind: 'daily', title: 'Cook at home', detail: 'Eat home food; a tick for every day with no takeaway.' },
  { plan: '2027-05', level: 'hard', kind: 'daily', title: '30 days smoke-free', detail: 'Your quit month. One day at a time; a slip is a miss, not the end.' },
  { plan: '2027-06', level: 'medium', kind: 'daily', title: 'Fajr at the masjid', detail: 'A tick for each Fajr prayed at the masjid.' },
  { plan: '2027-07', level: 'medium', kind: 'daily', title: '20 pages a day', detail: 'Any good book. Aim to finish two this month.' },
  { plan: '2027-08', level: 'medium', kind: 'daily', title: 'Finish Upskill', detail: 'Work on the course every day you can; a module every two days.' },
  { plan: '2027-09', level: 'medium', kind: 'once', title: 'Run 5 km under 30 minutes', detail: 'Only after the doctor clears you. Build up with run-walks.' },
  { plan: '2027-10', level: 'hard', kind: 'daily', title: 'Tahajjud', detail: 'A tick for each night you pray Tahajjud. Aim for three a week.' },
  { plan: '2027-11', level: 'hard', kind: 'once', title: 'Ship one public thing', detail: 'A post a week and one small open-source release.' },
  { plan: '2027-12', level: 'hard', kind: 'once', title: 'Run 10 km', detail: 'One steady 10 km to close the year.' },
  { level: 'easy', kind: 'daily', title: '2 litres of water', detail: 'Eight glasses through the day.' },
  { level: 'easy', kind: 'daily', title: 'No social media before Dhuhr', detail: 'Mornings for work, Quran and real things.' },
  { level: 'easy', kind: 'daily', title: 'Morning and evening adhkar', detail: 'After Fajr and after Asr.' },
  { level: 'easy', kind: 'daily', title: 'Call your mother', detail: 'Even five minutes counts.' },
  { level: 'easy', kind: 'daily', title: '10 minutes of Arabic', detail: 'Vocabulary, a lesson or reading.' },
  { level: 'easy', kind: 'daily', title: 'No-spend on wants', detail: 'Needs only: food, bills, transport. A tick for every no-spend day.' },
  { level: 'medium', kind: 'daily', title: '8,000 steps', detail: 'Walking is gentle on the back; check with your physio first.' },
  { level: 'medium', kind: 'daily', title: 'In bed by 11', detail: 'Lights out by 11 pm, up for Fajr.' },
];

export const levelLabel: Record<ChallengeLevel, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

export const monthKey = (day: string) => day.slice(0, 7);
export const monthEnd = (month: string) => format(endOfMonth(parseISO(`${month}-01`)), 'yyyy-MM-dd');
export const monthName = (month: string, long = true) => format(parseISO(`${month}-01`), long ? 'MMMM' : 'MMM yyyy');

export const challengeLength = (c: Pick<ChallengeRow, 'start_day' | 'end_day'>) =>
  Math.round((parseISO(c.end_day).getTime() - parseISO(c.start_day).getTime()) / 86_400_000) + 1;

/** Days a daily challenge needs: about three in four, like the camps' 10 of 14. */
export const challengeNeed = (c: Pick<ChallengeRow, 'start_day' | 'end_day'>) => Math.ceil(challengeLength(c) * 0.75);

export function challengeKept(c: ChallengeRow, days: string[]): boolean {
  return c.kind === 'once' ? c.done_at != null : days.length >= challengeNeed(c);
}

/** The idea planned for a month, if any. */
export const ideaFor = (month: string) => CHALLENGE_IDEAS.find((i) => i.plan === month);
