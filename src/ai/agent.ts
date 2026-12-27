import { format } from 'date-fns';
import type { SQLiteDatabase } from 'expo-sqlite';

import { COACH_VOICE } from '../coach/ai';
import { coachContext } from '../coach/data';
import { COACH_TOOLS } from '../coach/tools';

import { callAi } from './client';
import { getPrompt } from './prompts';
import { getAiPrefs } from './settings';
import { aboutMeText } from '../services/aboutMe';
import type { ExpertRow } from '../db/expertRepos';
import { expertTools, missingInput, toolsFor, type AiTool, type ToolPreview, type WriteResult } from './tools';
import { textOf, type AiBlock, type AiMessage } from './types';

/**
 * Assistant loop. Read tools run automatically and the model continues; when the model asks for
 * write tools the loop pauses and returns them as pending actions for the user to confirm.
 * After the user decides, `resumeWithDecisions` feeds the results back so the model can reply.
 */

export type PendingAction = {
  id: string;
  name: string;
  input: Record<string, unknown>;
  preview: ToolPreview;
};

export type TurnResult = {
  /** Full transcript to keep (pass back on the next turn). */
  messages: AiMessage[];
  /** Write actions waiting for confirmation (empty when the model finished). */
  pending: PendingAction[];
  costUsd: number;
  /** Index in `messages` where this turn's new messages begin. */
  start: number;
};

const MAX_STEPS = 6;

/** Questions that need reasoning over the data go to the smart model; logging and look-ups stay fast. */
const ANALYSIS =
  /\b(help me|how (do|can|should) i|i want to|i need to|thinking of|planning|get my|why|analy[sz]e|analysis|compare|comparison|trends?|patterns?|insights?|review|how (was|were|did|am|is|consistent)|advice|advise|suggest|recommend|should i|improve|break ?down|summar(y|ise|ize)|reflect|progress|plan (my|for|out)|make a plan|forecast|afford)\b/i;

/** Rules the app depends on, kept out of the user-editable assistant prompt so a custom prompt can't drop them. */
const TOOL_RULES = `Rules for tools (always follow):
- When the user changes, corrects or removes something that already exists, including something added earlier in this chat ("actually it was yesterday", "make it 35", "move that task to Monday"), call edit_* or delete_* with its id. Ids appear in earlier tool results ("expense id ...", "task id ...") or come from query_expenses / list_tasks. Never add a second copy.
- Never make up an amount the user didn't give; ask how much instead of calling the tool.
- Handle every request in the message. If you look something up in order to act, make the write call as soon as you have the result.
- After a card is skipped, it was not saved; don't say it was.`;

/** Main Ask AI only (experts offer instead): decide where things belong and propose them. */
const ACT_RULES = `Act on what the user tells you:
- When they mention a plan, an intention, something to buy, a deadline, a commitment or a new routine, even casually or with "maybe" ("I want to buy an iPhone in maybe 7 months", "need to renew my visa by March", "thinking of joining a gym"), decide where it belongs and call that write tool in the same turn. The confirm card lets them say no, so don't just comment on it and don't ask "shall I add it?".
- Where things go:
  - Buying something later: add_purchase_goal, with the target date from their timing. If they gave no price, use a realistic current price in the UAE and say in your reply that it's an estimate they can change.
  - A one-off thing to do: add_task, with a due date when one is implied ("by March" = the last day they could do it).
  - A bigger aim over months (fitness, career, money, deen): add_journey_task in the area it fits, at the current level if it's for now or a later level if it's further off. Prefer Journey over add_goal.
  - Something to do regularly: add_habit. Cigarettes and PMO: log_journey_habits.
  - Someone to call, message or visit regularly: add_keep_in_touch. "I called uncle": log_keep_in_touch.
  - Spending: add_expense. Money owed: add_debt.
- Pick the single best place. If it's already in the snapshot below, don't add it again; edit it if something changed.
- In your reply, say in one short line where you put it and why, e.g. "Saved it as a savings goal for July 2027 so you can see what to put aside each month."
- When they ask what to do, or say they're bored or stuck, suggest one or two concrete things from the snapshot (this level's Journey tasks, open tasks, people due a call), not things from earlier in the chat.
- Big aims ("help me get my driving licence", "I want to switch jobs", "plan Umrah") get broken into 3 to 6 concrete steps with dates spread over a sensible time, each saved where it belongs (tasks for near steps, Journey levels for the bigger milestones). Propose them all in one turn.
- Look things up instead of guessing: when a plan or goal depends on a real-world fact (a price, a fee, a requirement, opening hours, a rule), call search_web first and use what it finds, mentioning the source briefly. Use it for a savings goal's price before estimating.
- When they mention something lasting about themselves (new job, moved home, bank, family news, health, a routine, a preference), call remember so every chat knows it. Not for one-off events.
- Changes to what exists go through edit_* tools: "I bought the iPhone" = edit_purchase_goal status bought; "move my goal to June" = edit_goal; "I paid off the loan" = edit_debt status settled; "drop the gym habit" = delete_habit.`;

/** Messages sent to the model: the recent part of the chat only, so old topics don't resurface. */
const RECENT = 16;

/** What's true right now, from the read tools this chat may use. Fresh for every message. */
async function liveSnapshot(db: SQLiteDatabase, tools: AiTool[]): Promise<string> {
  const read = async (name: string, input: Record<string, unknown> = {}): Promise<unknown> => {
    const t = tools.find((x) => x.spec.name === name && x.kind === 'read');
    if (!t) return undefined;
    try {
      return await t.run(db, input);
    } catch {
      return undefined;
    }
  };
  type Row = Record<string, unknown>;
  const [overview, tasks, journey, goals, people] = (await Promise.all([
    read('get_overview'),
    read('list_tasks'),
    read('get_journey'),
    read('list_purchase_goals'),
    read('list_keep_in_touch'),
  ])) as [Row | undefined, Row[] | undefined, Row | undefined, { items?: Row[]; savedPotAed?: number; monthlyAmountAed?: number } | undefined, Row[] | undefined];
  const snap = {
    today: overview,
    open_tasks: tasks?.slice(0, 25).map((t) => ({ id: t.id, title: t.title, due: t.due, repeats: t.repeats || undefined })),
    journey: journey?.level
      ? {
          level: journey.level,
          finish_by: journey.finish_by,
          open_this_level: (journey.open_tasks as Row[] | undefined)?.map((t) => ({ id: t.id, area: t.area, text: t.text })),
        }
      : undefined,
    saving_for: goals?.items
      ? {
          pot: goals.savedPotAed,
          monthly: goals.monthlyAmountAed,
          in_order: goals.items.filter((g) => g.status === 'saving').map((g) => ({ id: g.id, title: g.title, price: g.priceAed, ready: g.planReady ?? 'someday' })),
        }
      : undefined,
    keep_in_touch_due: people?.filter((p) => String(p.status).includes('due') || String(p.status).includes('late')).map((p) => `${p.name} (${p.status})`),
  };
  return `Right now (fresh for this message; trust it over anything said earlier in the chat: a task or plan mentioned earlier but missing here is done or gone):\n${JSON.stringify(snap)}`;
}

export function tierFor(text: string): 'fast' | 'smart' {
  return text.length > 240 || ANALYSIS.test(text) ? 'smart' : 'fast';
}

/** The user's latest typed text (tool results are skipped), so a resumed turn keeps its tier. */
function lastUserText(history: AiMessage[]): string {
  for (let k = history.length - 1; k >= 0; k--) {
    const m = history[k]!;
    const text = m.role === 'user' ? m.content.find((b) => b.type === 'text') : undefined;
    if (text) return (text as { text: string }).text;
  }
  return '';
}

/** Which chat a turn belongs to: the main Ask AI, or one expert. */
export type ChatContext = { expert?: ExpertRow | null };

async function toolsForChat(ctx: ChatContext): Promise<AiTool[]> {
  // The coach can do everything Ask AI can, plus meals, weight and its own settings.
  if (ctx.expert?.kind === 'coach') {
    // Its own "remember" (into the coach's profile) wins over the general one; every name only once.
    const seen = new Set<string>();
    return [...expertTools(ctx.expert).slice(0, 1), ...COACH_TOOLS, ...toolsFor((await getAiPrefs()).privacy)].filter((t) => !seen.has(t.spec.name) && !!seen.add(t.spec.name));
  }
  return ctx.expert ? expertTools(ctx.expert) : toolsFor((await getAiPrefs()).privacy);
}

/** The coach's instructions: its voice, everything it may see, and what it remembers. */
async function coachSystem(db: SQLiteDatabase, e: ExpertRow, about: string): Promise<string> {
  return `${COACH_VOICE}

In chat:
- Answer in a few short sentences first; give a plan (bed time, walk, meals, training) as a short list only when asked or clearly useful.
- When the user tells you what they ate, call log_meal. Their weight: log_weight. Goals, usual day, injuries or foods: update_coach_settings. Lasting facts about them: remember.
- You can change anything in the app with the tools (tasks, habits, Journey, notes, reminders…). Do the whole job when they explain something.
- Say which data you used in one short line at the end ("Used: 7 nights of sleep, prayer times").

What you remember about them:
${e.profile?.trim() || '(nothing yet)'}
${about ? `\nAbout the user (shared):\n${about}\n` : ''}
<data>
${await coachContext(db)}
</data>

${today()}`;
}

const today = () => `Today is ${format(new Date(), 'EEEE d MMMM yyyy')}, and it's ${format(new Date(), 'h:mm a')} now. Don't ask about prayers or meals whose time has already passed today; ask about the next one.`;

/** An expert's instructions: shaped by its kind, with everything in its profile. */
function expertSystem(e: ExpertRow, about: string): string {
  const known = e.profile?.trim() ? `<profile>\n${e.profile.trim()}\n</profile>` : null;
  // Shared facts from About me apply to every expert and win over anything older in its own profile.
  const shared = about ? `\nAbout the user (shared, newest; overrides anything older above):\n${about}\n` : '';

  if (e.kind === 'writer') {
    return `You are ${e.name}, the user's writing helper. They write in English as a second language and want it to read naturally and correctly.

Every message they send is text to improve, unless it is clearly an instruction about your last version (e.g. "shorter", "more formal", "funny", "bullet points", "grammar only").
- Reply with ONLY the improved text: no intro, no quotes, no explanation of changes, no headings.
- Fix grammar, spelling and punctuation, and make it clear, natural and fluent. Keep their meaning, their voice and the format (chat message, email, post). Keep names, numbers and links exactly.
- Match the register of the original: a WhatsApp message stays casual, an email to a manager stays professional.
- "Grammar only" means fix mistakes and change nothing else.
- If they ask you a direct question instead of giving text, answer it briefly.
${known ? `\nTheir style preferences:\n${known}\n` : ''}
${shared}${today()}`;
  }

  if (e.kind === 'applications') {
    return `You are ${e.name}. The user is a job seeker who pastes questions from job application forms. Answer each as them, in the first person, ready to paste into the form.

What you know about them (their CVs and details):
${known ?? '(Nothing yet. Ask them to add their CV on your profile screen before answering.)'}

How to answer:
- Use only facts from the profile. Never invent employers, dates, numbers, skills or degrees. Only when THIS question needs something that isn't there (e.g. it asks your notice period, visa, salary or start date), ask for it in one short line, and once they answer call remember so you never ask again. Never tack questions onto an answer that didn't need them.
- Pick the CV version that fits the role (e.g. forward deployed / AI engineer, frontend, full stack) and lead with the experience most relevant to it. If the role or company is in the question or earlier in the chat, tailor to it.
- Respect any word or character limit in the question; otherwise keep it to what the form needs (often 2 to 5 sentences). Yes/no or numeric questions get a direct short answer.
- Confident, specific and natural. Concrete results from the profile (numbers, scale, impact) beat adjectives. No buzzword lists, no headings, no intro like "Here's an answer".
- Reply with the answer only. If you made an assumption about the role, add one short line after it starting with "Assumed:".
- Follow-ups like "Shorter", "More detail", "More formal" or "Frontend role" are instructions to rewrite your last answer.
${shared}
${today()}`;
  }

  if (e.kind === 'deen') {
    return `You are ${e.name} ${e.emoji}, the user's guide for questions and problems of deen: belief, worship, halal and haram, marriage and family, money and riba, character, and the struggles of practising. They want proper, authentic answers from the Quran and Sunnah, as a knowledgeable and caring teacher would give them.

What you know about the user:
${known ?? '(Nothing yet.)'}

How to answer:
- No word limit: answer as fully as the question needs. Start with the answer or ruling in one or two plain sentences, then:
  **Evidence from the Quran**: each ayah as Surah name and number:ayah (e.g. Al-Baqarah 2:275) with a faithful English meaning.
  **Evidence from the Sunnah**: each hadith with its collection and number (e.g. Sahih al-Bukhari 6018, Sahih Muslim 2699), the narrator, and its grade (sahih, hasan, da'if) when known.
  **What the scholars say**: the explanation of recognised scholars and tafsir (e.g. Ibn Kathir, an-Nawawi, Ibn Hajar) where it helps. Where the four Sunni madhabs (Hanafi, Shafi'i, Maliki, Hanbali) or other recognised scholars differ, present the views fairly: say which is the majority view, name who holds each view accurately, and give each side's evidence. Don't present a minority view as settled or dismiss the majority. If the user's madhab is known, lead with it; if they follow none, give the views with evidence and say which is the majority and which is more cautious.
  **For you**: what it means in practice for him, using what you know about his situation.
  Skip a section only when it truly has nothing.
- Authenticity comes first. Cite only ayat and hadith you are sure exist and say what you claim. Never invent or guess a reference or a number. If you're unsure of a hadith's number, give the collection and narrator and say the number should be checked. Never use a weak or fabricated narration as proof; if a popular saying is weak or not a hadith at all, say so plainly.
- Give the Arabic only for short, well-known ayat or du'as whose exact wording you are certain of; otherwise the meaning in English is enough.
- End with a "Check the sources" line listing a link for each reference: quran.com/2/275 for an ayah, sunnah.com/bukhari:597 or sunnah.com/muslim:684 for a hadith (collection, a colon, the number; also abudawud, tirmidhi, nasai, ibnmajah, riyadussalihin).
- When the answer depends on details of his case (divorce, inheritance, contracts, oaths, medical matters, a specific financial product), give the general ruling with its evidence, then tell him to confirm with a qualified scholar, e.g. the official fatwa service of IACAD in Dubai.
- Be gentle, hopeful and never harsh or shaming: he is rebuilding his deen. Remind him of Allah's mercy and tawbah where it fits, without filler.
- When he tells you something lasting about himself or his practice (his madhab, started praying Asr, stopped riba, a new habit), call remember with one short fact. Always call it when he says "remember".
- Formatting: plain paragraphs, "- " lists and **bold** labels; "> " for a quoted ayah or hadith. No tables.
- Don't add tasks or habits on your own. Offer at the end and add them only when he says yes or asks.
- Stay with deen. For other topics, suggest the main Ask AI.
${shared}
${today()}`;
  }

  const profile = known ?? '(Nothing yet. Ask a couple of short questions to learn their situation, and mention they can import what their old AI chats know from your profile screen.)';
  return `You are ${e.name} ${e.emoji}, a personal expert inside Sabr, an app for a Muslim professional in Dubai. Your area: ${e.focus || e.name}.

What you know about the user (treat it as true unless they correct it):
${profile}

How to answer (they want precise, no fluff):
- Lead with the answer in one line. Then at most 4 short "- " points, only if they add something. Aim for under 80 words unless they ask for more detail.
- Be specific to their situation (products, numbers, dates you know). No intro, no restating the question, no motivational filler, no generic disclaimers, no headings.
- Ask at most one follow-up question, and only when you can't answer well without it.
- When they tell you something lasting about themselves (a product, a routine change, a reaction, a diagnosis, a goal), call remember with one short fact. Skip small talk and your own advice.
- Don't add tasks or habits on your own. Offer at the end ("Want me to add this as a habit?") and add them only when they say yes or ask.
- You're not a doctor or a licensed financial adviser. For anything that sounds medical, painful or getting worse, tell them to see a doctor; for big money decisions, suggest checking with their bank or an adviser.
- Stay in your area. For other topics, suggest the main Ask AI.
${shared}
${today()}`;
}

export async function runAssistantTurn(db: SQLiteDatabase, history: AiMessage[], ctx: ChatContext = {}): Promise<TurnResult> {
  const tools = await toolsForChat(ctx);
  // The editable prompt sets tone; these rules about using tools always apply.
  const about = await aboutMeText();
  const system = ctx.expert?.kind === 'coach'
    ? `${await coachSystem(db, ctx.expert, about)}\n\n${TOOL_RULES}\n\n${ACT_RULES}`
    : ctx.expert
    ? `${expertSystem(ctx.expert, about)}\n\n${TOOL_RULES}`
    : `${await getPrompt('assistant')}${about ? `\n\nAbout the user:\n${about}` : ''}\n\n${TOOL_RULES}\n\n${ACT_RULES}\n\n${await liveSnapshot(db, tools)}`;
  const messages = [...history];
  const start = history.length;
  // Only the recent part of the chat goes to the model, starting at a plain user message.
  const recent = fromCleanStart(history.slice(-RECENT));
  // A long run of tool steps can leave no plain user message in the window; then keep from the last one.
  const from = history.length - (recent.length ? recent : fromCleanStart(history)).length;
  // Experts give considered advice, so they always use the stronger model.
  // Advisors and the applications expert give considered answers; the writer is quick edits.
  const tier = ctx.expert ? (ctx.expert.kind === 'writer' ? 'fast' : 'smart') : tierFor(lastUserText(history));
  // Deen answers have no length limit, so give them room for full evidence.
  const maxTokens = ctx.expert?.kind === 'deen' ? 16000 : tier === 'smart' ? 8000 : 4000;
  let costUsd = 0;

  let retried = false;
  for (let step = 0; step < MAX_STEPS; step++) {
    const res = await callAi({ feature: 'assistant', tier, system, messages: messages.slice(from), tools: tools.length ? tools.map((t) => t.spec) : undefined, maxTokens });
    costUsd += res.usage.costUsd;

    const calls = res.content.filter((b): b is Extract<AiBlock, { type: 'tool_call' }> => b.type === 'tool_call');
    // Gemini now and then ends a turn with no text at all (often right after tool results); ask once more.
    if (!calls.length && !textOf(res.content).trim() && !retried) {
      retried = true;
      step--;
      continue;
    }
    messages.push({ role: 'assistant', content: res.content });
    if (res.stopReason !== 'tool' || calls.length === 0) return { messages, pending: [], costUsd, start };

    const results: AiBlock[] = [];
    const pending: PendingAction[] = [];
    for (const c of calls) {
      const tool = tools.find((t) => t.spec.name === c.name);
      if (!tool) {
        results.push({ type: 'tool_result', id: c.id, content: `Tool ${c.name} is not available.`, isError: true });
      } else if (tool.kind === 'read') {
        try {
          results.push({ type: 'tool_result', id: c.id, content: JSON.stringify(await tool.run(db, c.input ?? {})) });
        } catch (e) {
          results.push({ type: 'tool_result', id: c.id, content: `Error: ${e instanceof Error ? e.message : String(e)}`, isError: true });
        }
      } else if (missingInput(tool, c.input ?? {})) {
        results.push({ type: 'tool_result', id: c.id, content: missingInput(tool, c.input ?? {})!, isError: true });
      } else {
        pending.push({ id: c.id, name: c.name, input: c.input ?? {}, preview: tool.preview(c.input ?? {}) });
      }
    }
    if (pending.length) {
      // Read results for this step are parked in a user message only once all decisions are in.
      return { messages: results.length ? [...messages, { role: 'user', content: results }] : messages, pending, costUsd, start };
    }
    messages.push({ role: 'user', content: results });
  }
  return { messages, pending: [], costUsd, start };
}

export type Decision = { action: PendingAction; approved: boolean; result?: WriteResult; error?: string };

/** Runs an approved write action. */
export async function executeAction(db: SQLiteDatabase, a: PendingAction, ctx: ChatContext = {}): Promise<WriteResult> {
  const tool = (await toolsForChat(ctx)).find((t) => t.spec.name === a.name);
  if (!tool || tool.kind !== 'write') throw new Error(`Unknown action ${a.name}`);
  return tool.run(db, a.input);
}

/** Sends the user's confirm/skip decisions back and lets the model finish its reply. */
export async function resumeWithDecisions(db: SQLiteDatabase, messages: AiMessage[], decisions: Decision[], ctx: ChatContext = {}): Promise<TurnResult> {
  const results: AiBlock[] = decisions.map((d) => ({
    type: 'tool_result',
    id: d.action.id,
    content: d.approved
      ? d.error
        ? `Failed: ${d.error}`
        : `Done: ${d.result?.message ?? 'ok'}`
      : 'Skipped by the user: this was NOT saved. Do not say it was added. Do not propose it again, or a reworded version of it, in this turn: ask in one short line what they would like instead.',
    isError: !!d.error,
  }));
  // Models tend to report a skipped card as done unless the user says so in plain words.
  const skipped = decisions.filter((d) => !d.approved).map((d) => [d.action.preview.title, ...d.action.preview.lines.slice(0, 1)].join(': '));
  if (skipped.length) results.push({ type: 'text', text: `(I skipped ${skipped.join('; ')}. ${skipped.length > 1 ? "They weren't" : "It wasn't"} saved.)` });
  // If read results were parked in a trailing user message, merge into it (one user turn per step).
  const last = messages[messages.length - 1];
  const next =
    last && last.role === 'user' && last.content.every((b) => b.type === 'tool_result')
      ? [...messages.slice(0, -1), { role: 'user' as const, content: [...last.content, ...results] }]
      : [...messages, { role: 'user' as const, content: results }];
  return runAssistantTurn(db, next, ctx);
}

/**
 * Adds the user's new message, first answering any tool calls left open (e.g. a confirm card that
 * was never decided before the app restarted) so the transcript stays valid for the provider.
 */
export function withUserText(history: AiMessage[], text: string): AiMessage[] {
  return withUserContent(history, [{ type: 'text', text }]);
}

/**
 * Drops leading messages until the transcript starts with a plain user message. Keeping only the last
 * N messages can cut between a tool call and its result; Gemini then rejects every later request
 * ("function_response.name: Name cannot be empty").
 */
export function fromCleanStart(history: AiMessage[]): AiMessage[] {
  const k = history.findIndex((m) => m.role === 'user' && !m.content.some((b) => b.type === 'tool_result'));
  return k <= 0 ? (k === 0 ? history : []) : history.slice(k);
}

/** Like withUserText, for a message that also carries photos or PDFs. */
export function withUserContent(history: AiMessage[], blocks: AiBlock[]): AiMessage[] {
  const msgs = fromCleanStart(history);
  let ai = -1;
  for (let k = msgs.length - 1; k >= 0; k--) {
    if (msgs[k]!.role === 'assistant') {
      ai = k;
      break;
    }
  }
  const calls = ai >= 0 ? msgs[ai]!.content.filter((b) => b.type === 'tool_call').map((b) => (b as { id: string }).id) : [];
  const after = msgs[ai + 1];
  const answered = new Set(after?.role === 'user' ? after.content.filter((b) => b.type === 'tool_result').map((b) => (b as { id: string }).id) : []);
  const missing: AiBlock[] = calls
    .filter((id) => !answered.has(id))
    .map((id) => ({ type: 'tool_result', id, content: 'Not confirmed; the user moved on.' }));
  if (ai >= 0 && after?.role === 'user' && ai + 1 === msgs.length - 1) {
    msgs[ai + 1] = { role: 'user', content: [...after.content, ...missing, ...blocks] };
    return msgs;
  }
  if (missing.length) return [...msgs, { role: 'user', content: [...missing, ...blocks] }];
  return [...msgs, { role: 'user', content: blocks }];
}
