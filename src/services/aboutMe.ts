import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * "About me": facts every expert and Ask AI should know (marriage, job, health basics…), answered once in a short
 * questionnaire. Synced like other settings, so a change made on one phone reaches every expert everywhere.
 */

export const ABOUT_ME_KEY = '@power_app_about_me';

export type AboutQuestion = { id: string; label: string; hint?: string };
export type AboutSection = { title: string; questions: AboutQuestion[] };

export const ABOUT_SECTIONS: AboutSection[] = [
  {
    title: 'Basics',
    questions: [
      { id: 'name', label: 'Name you go by', hint: 'e.g. Tariq' },
      { id: 'age', label: 'Age or date of birth' },
      { id: 'home', label: 'Where you live', hint: 'City and area, e.g. Dubai, Al Barsha' },
      { id: 'marital', label: 'Marital status, and since when', hint: 'e.g. Married, November 2026' },
      { id: 'family', label: 'Family and who you live with', hint: 'Spouse, children, parents…' },
      { id: 'languages', label: 'Languages you speak' },
    ],
  },
  {
    title: 'Work',
    questions: [
      { id: 'job', label: 'Current job, company and since when' },
      { id: 'hours', label: 'Work hours and commute', hint: 'e.g. 9–6, hybrid, 30 min drive' },
      { id: 'notice', label: 'Notice period' },
      { id: 'visa', label: 'Visa or residency status' },
      { id: 'salary', label: 'Salary expectation for your next role (optional)' },
      { id: 'career', label: 'Career goal for the next year' },
    ],
  },
  {
    title: 'Health',
    questions: [
      { id: 'body', label: 'Height and weight' },
      { id: 'conditions', label: 'Health conditions, allergies or medicines' },
      { id: 'exercise', label: 'Exercise routine' },
      { id: 'diet', label: 'Diet and food habits' },
      { id: 'sleep', label: 'Usual sleep and wake times' },
    ],
  },
  {
    title: 'Faith, money and goals',
    questions: [
      { id: 'faith', label: 'Deen goals', hint: 'e.g. Fajr on time, finish Quran before Ramadan' },
      { id: 'money', label: 'Money situation and goals', hint: 'Loans, savings targets, big purchases' },
      { id: 'goals', label: 'Your top 3 goals for the next 6 months' },
      { id: 'other', label: 'Anything else every expert should know' },
    ],
  },
];

export type AboutMe = { answers: Record<string, string>; updatedAt: number | null };

export async function getAboutMe(): Promise<AboutMe> {
  try {
    const raw = await AsyncStorage.getItem(ABOUT_ME_KEY);
    return raw ? (JSON.parse(raw) as AboutMe) : { answers: {}, updatedAt: null };
  } catch {
    return { answers: {}, updatedAt: null };
  }
}

export const saveAboutMe = (answers: Record<string, string>) =>
  AsyncStorage.setItem(ABOUT_ME_KEY, JSON.stringify({ answers, updatedAt: Date.now() } satisfies AboutMe));

/** The answered questions as "- Label: answer" lines for an AI prompt; empty when nothing is filled in. */
export async function aboutMeText(): Promise<string> {
  const { answers } = await getAboutMe();
  return ABOUT_SECTIONS.flatMap((s) => s.questions)
    .filter((q) => answers[q.id]?.trim())
    .map((q) => `- ${q.label}: ${answers[q.id]!.trim()}`)
    .join('\n');
}
