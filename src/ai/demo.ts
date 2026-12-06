import { addMonths, format } from 'date-fns';

import { formatAed } from '../utils/money';
import type { AiBlock, AiRequest, AiResponse } from './types';

/**
 * Demo mode: a tiny rule-based stand-in for the model so every AI screen (tool calls, confirm
 * cards, JSON analyses) can be tried before a provider key is added. Turn it off in AI settings.
 */

let seq = 0;
const id = () => `demo_${Date.now()}_${seq++}`;
const today = () => format(new Date(), 'yyyy-MM-dd');

const reply = (content: AiBlock[], stop: AiResponse['stopReason'] = 'end'): Promise<AiResponse> =>
  new Promise((resolve) =>
    setTimeout(() => resolve({ content, stopReason: stop, model: 'demo', usage: { input: 0, output: 0, costUsd: 0 } }), 600),
  );
const text = (t: string) => reply([{ type: 'text', text: t }]);
const forWhat = (s: string, fallback: string) => s.match(/\bfor\s+(?:the\s+)?([^,.]+)/i)?.[1]?.trim().replace(/^./, (c) => c.toUpperCase()) ?? fallback;
const call = (name: string, input: Record<string, unknown>, lead?: string) =>
  reply([...(lead ? [{ type: 'text' as const, text: lead }] : []), { type: 'tool_call', id: id(), name, input }], 'tool');

function amountIn(s: string): number | null {
  const num = (v: string, k?: string) => parseFloat(v.replace(/,/g, '')) * (k ? 1000 : 1);
  const after = s.match(/(\d[\d,]*(?:\.\d+)?)\s*(k)?\s*(?:aed|dhs?|dirhams?)\b/i);
  if (after) return num(after[1]!, after[2]);
  const before = s.match(/\b(?:aed|dhs?)\s*(\d[\d,]*(?:\.\d+)?)\s*(k)?/i);
  if (before) return num(before[1]!, before[2]);
  const all = [...s.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(k)?/g)].map((m) => num(m[1]!, m[2]));
  return all.length ? Math.max(...all) : null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "by March" → last day of the next March. */
function byMonth(s: string): string | null {
  const m = s.toLowerCase().match(/\bby\s+([a-z]{3})[a-z]*/);
  const idx = m ? MONTHS.indexOf(m[1]!) : -1;
  if (idx < 0) return null;
  const now = new Date();
  const year = idx < now.getMonth() || idx === now.getMonth() ? now.getFullYear() + 1 : now.getFullYear();
  return format(new Date(year, idx + 1, 0), 'yyyy-MM-dd');
}

function purchaseTitle(s: string): string {
  const m = s.match(/(?:saving for|save for|buy)\s+(?:an?\s+|the\s+)?(.+?)(?:,|\s+for\s+\d|\s+\d[\d,]*\s*(?:aed|dhs)|$)/i);
  return m?.[1]?.trim() || 'Something nice';
}

function categoryFor(s: string): string {
  const t = s.toLowerCase();
  if (/lunch|dinner|breakfast|coffee|falafel|shawarma|restaurant|food|karak/.test(t)) return 'food';
  if (/carrefour|lulu|grocer|supermarket/.test(t)) return 'groceries';
  if (/taxi|uber|careem|metro|petrol|fuel|salik|parking/.test(t)) return 'transport';
  if (/du |etisalat|bill|dewa|internet/.test(t)) return 'internet_bills';
  if (/cinema|movie|netflix/.test(t)) return 'entertainment';
  if (/pharmacy|doctor|clinic|gym/.test(t)) return 'health';
  if (/amazon|noon|mall|shirt|shoes/.test(t)) return 'shopping';
  return 'other';
}

function titleFrom(s: string): string {
  const cleaned = s
    .replace(/\b(?:spent|paid|log|add|for|on|at|aed|dhs?|dirhams?)\b/gi, ' ')
    .replace(/\d[\d,.]*k?/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned ? cleaned.replace(/^./, (c) => c.toUpperCase()) : 'Expense';
}

function personFrom(s: string): string {
  const m = s.match(/(?:owe|lent|to|from)\s+([A-Z][a-z]+)/) ?? s.match(/([A-Z][a-z]+)\s+owes/);
  return m?.[1] ?? 'Ahmed';
}

function lastUserText(req: AiRequest): string | null {
  const last = req.messages[req.messages.length - 1];
  if (!last || last.role !== 'user') return null;
  const t = last.content.find((b) => b.type === 'text');
  return t && t.type === 'text' ? t.text : null;
}

function summariseToolResults(req: AiRequest): string {
  const last = req.messages[req.messages.length - 1]!;
  const results = last.content.filter((b): b is Extract<AiBlock, { type: 'tool_result' }> => b.type === 'tool_result');
  const done = results.filter((r) => r.content.startsWith('Done:')).map((r) => r.content.slice(6));
  const declined = results.filter((r) => r.content.startsWith('The user declined')).length;
  if (done.length) return `${done.join('. ')}. Anything else?`;
  if (declined && !done.length) return 'No problem, I’ve left it as it was.';
  for (const r of results) {
    try {
      const v = JSON.parse(r.content) as Record<string, unknown>;
      if ('totalAed' in v) {
        const by = Object.entries((v.byCategory as Record<string, number>) ?? {})
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([k, n]) => `${k} ${formatAed(n)}`)
          .join(', ');
        return `You spent ${formatAed(Number(v.totalAed))} across ${v.count} expenses${by ? ` — mostly ${by}` : ''}.`;
      }
      if ('avgScore' in v) return `Your average score is ${v.avgScore}, prayers ${v.prayed}, habits ${v.habits}, and you spent ${formatAed(Number(v.spentAed))}.`;
      if ('openTasks' in v)
        return `Today: ${v.openTasks} open tasks, ${v.habitsDoneToday}/${v.habitsTotal} habits done, ${formatAed(Number(v.monthSpentAed))} spent this month.`;
      if ('perPrayer' in v) {
        const per = v.perPrayer as Record<string, { on_time: number; late: number; missed: number }>;
        const onTime = Object.values(per).reduce((t, p) => t + p.on_time, 0);
        return `In the last week you prayed ${onTime} prayers on time.`;
      }
      if (Array.isArray(v)) return `I found ${v.length} items.`;
    } catch {
      // not JSON
    }
  }
  return 'Here’s what I found (demo mode).';
}

function assistant(req: AiRequest): Promise<AiResponse> {
  const t = lastUserText(req);
  if (t == null) return text(summariseToolResults(req));
  const s = t.toLowerCase();
  const amount = amountIn(t);

  if (/owes me|lent/.test(s) && amount)
    return call('add_debt', { kind: 'owed_to_me', person: personFrom(t), amount, title: forWhat(t, 'Lent money') });
  if (/\bloan\b/.test(s) && amount)
    return call('add_debt', { kind: 'loan', person: /car/.test(s) ? 'Emirates NBD' : 'Bank', amount, title: /car/.test(s) ? 'Car loan' : 'Loan', monthly_payment: Math.round(amount / 36) });
  if (/\bowe\b/.test(s) && amount) return call('add_debt', { kind: 'i_owe', person: personFrom(t), amount, title: forWhat(t, 'Borrowed') });
  if (/save for|saving for|buy|iphone|macbook|ps5/.test(s) && amount)
    return call('add_purchase_goal', {
      title: purchaseTitle(t),
      price: amount,
      target_date: byMonth(t) ?? format(addMonths(new Date(), 4), 'yyyy-MM-dd'),
    });
  if (/how much|spend|spent on|spending/.test(s) && /\?|how much|this month|week/.test(s))
    return call('query_expenses', { from: format(new Date(), 'yyyy-MM-01'), to: today() });
  if (/(spent|paid|lunch|dinner|coffee|taxi|aed|dhs)/.test(s) && amount)
    return call('add_expense', { title: titleFrom(t), amount, category: categoryFor(t), day: today() });
  if (/remind|task|todo|to do/.test(s))
    return call('add_task', { title: t.replace(/remind me to|add (a )?task( to)?|todo:?/gi, '').trim() || t, priority: 'med' });
  if (/prayed|pray(ed)? (fajr|dhuhr|asr|maghrib|isha)/.test(s)) {
    const p = (['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const).find((x) => s.includes(x)) ?? 'fajr';
    return call('log_prayer', { prayer: p, status: /late/.test(s) ? 'late' : 'on_time', day: today() });
  }
  if (/prayer|salah/.test(s)) return call('get_prayer_stats', {});
  if (/week|review|score/.test(s)) return call('get_period_review', { period: 'this_week' });
  if (/note/.test(s)) return call('add_note', { title: 'Quick note', body: t });
  return call('get_overview', {});
}

const json = (v: unknown) => text(JSON.stringify(v));

function sourceTitle(req: AiRequest): string {
  const t = lastUserText(req) ?? '';
  return t.match(/Title:\s*(.+)/)?.[1]?.trim() ?? 'this source';
}

export function demoRespond(req: AiRequest): Promise<AiResponse> {
  switch (req.feature) {
    case 'assistant':
      return assistant(req);
    case 'weekly':
      return json({
        headline: 'Steady week — Fajr is the lever',
        wins: ['Prayers mostly on time on weekdays', 'You logged spending every day'],
        watch: ['Fajr slipped on 2 days', 'Food spending is the biggest category'],
        suggestions: [
          { text: 'Sleep by 11pm on work nights to protect Fajr', task: 'Set 10:45pm wind-down alarm' },
          { text: 'Cook twice this week to bring food spend down', task: 'Plan two home-cooked dinners' },
        ],
        focus: 'Fajr on time, five days out of seven',
      });
    case 'library':
      return json({
        summary: `Demo analysis of ${sourceTitle(req)}. Small, repeated actions compound; systems beat goals; identity drives lasting change. Add a key in AI settings for a real analysis.`,
        keyIdeas: [
          { title: 'Systems over goals', idea: 'Goals set direction; systems make progress.', action: 'Write the daily system for one goal.' },
          { title: 'Make it obvious', idea: 'Cues in the environment trigger habits.', action: 'Put your Quran on your pillow tonight.' },
          { title: 'Make it easy', idea: 'Reduce friction for good habits.', action: 'Lay out gym clothes the night before.' },
          { title: 'Identity first', idea: 'Every action is a vote for who you become.', action: 'Write one sentence: “I am someone who…”' },
          { title: 'Never miss twice', idea: 'One slip is an accident; two is a new habit.', action: 'Add a “never miss twice” note to Habits.' },
        ],
        quotes: [],
        flashcards: [
          { front: 'Why do systems beat goals?', back: 'Goals are outcomes; systems are the daily process that produces them.' },
          { front: 'What are the four laws of behaviour change?', back: 'Make it obvious, attractive, easy and satisfying.' },
          { front: 'What does “never miss twice” mean?', back: 'Recover immediately after a slip so it doesn’t become a pattern.' },
          { front: 'How does identity relate to habits?', back: 'Each repetition is evidence for the identity you want.' },
        ],
      });
    case 'libraryChat':
      return text('Demo mode: in a real chat I’d answer from the source you’re reading. Add a provider key in AI settings.');
    case 'course': {
      const goal = sourceTitle(req);
      return json({
        title: goal === 'this source' ? 'Study plan' : goal,
        overview: 'A demo plan in four modules. Add a key in AI settings to plan from your real syllabus or PDF.',
        weeklyHours: 4,
        modules: [
          { title: 'Foundations', summary: 'Core vocabulary and the big picture.', checklist: ['Skim the outline', 'List 10 key terms', 'Watch one intro lecture'] },
          { title: 'Core concepts', summary: 'The main ideas, one at a time.', checklist: ['Read chapter 1–2', 'Make 5 flashcards', 'Explain it out loud'] },
          { title: 'Practice', summary: 'Apply concepts on small problems.', checklist: ['Do 10 exercises', 'Review mistakes', 'Ask one question'] },
          { title: 'Project & review', summary: 'Pull it together.', checklist: ['Build a mini project', 'Write a one-page summary', 'Self-test'] },
        ],
      });
    }
    default:
      return text('Demo response.');
  }
}
