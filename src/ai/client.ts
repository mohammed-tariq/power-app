import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js';

import { supabase } from '../services/supabase';
import { demoRespond } from './demo';
import { getAiPrefs } from './settings';
import { AiError, textOf, type AiRequest, type AiResponse } from './types';

/**
 * One model call through the `ai` edge function (which holds the key and picks the provider).
 * In demo mode a local stand-in answers instead, so every AI flow can be tried without a key.
 */
export async function callAi(req: AiRequest): Promise<AiResponse> {
  if ((await getAiPrefs()).demo) return demoRespond(req);
  try {
    return await callAiOnce(req);
  } catch (e) {
    // The function's connection to the provider dropped before any reply (nothing was billed): try once more.
    if (!(e instanceof AiError) || !e.dropped) throw e;
    await new Promise((r) => setTimeout(r, 1500));
    return callAiOnce(req);
  }
}

/** "error sending request … connection error / reset": the provider never answered. */
const DROPPED = /error sending request|connection (error|reset|closed|refused)|broken pipe/i;

async function callAiOnce(req: AiRequest): Promise<AiResponse> {
  if (!supabase) throw new AiError('not_signed_in', 'Cloud isn’t set up on this build.');
  const { data: session } = await supabase.auth.getSession();
  if (!session.session) throw new AiError('not_signed_in', 'Sign in (More → Account & sync) to use AI.');

  const { data, error } = await supabase.functions.invoke<AiResponse>('ai', { body: req });
  if (error) {
    if (error instanceof FunctionsHttpError) {
      // 546: Supabase stopped the worker (time/compute limit), usually while waiting on a slow provider.
      if ((error.context as Response).status === 546) {
        throw new AiError('provider_error', 'The AI took too long to answer (the provider is busy). Try again in a minute.');
      }
      let body: { error?: string; message?: string } = {};
      try {
        body = (await (error.context as Response).json()) as typeof body;
      } catch {
        // non-JSON error page
      }
      switch (body.error) {
        case 'not_signed_in':
          throw new AiError('not_signed_in', 'Sign in again to use AI.');
        case 'not_configured':
          throw new AiError('not_configured', 'Add an AI provider key in More → AI settings.');
        case 'cap_reached':
          throw new AiError('cap_reached', 'This month’s AI budget is used up. Raise it in AI settings.');
        case 'provider_busy':
          throw new AiError('provider_error', 'The AI provider is busy right now (common on free tiers). Try again in a minute.');
        default:
          if (DROPPED.test(body.message ?? '')) {
            throw Object.assign(new AiError('provider_error', 'Couldn’t reach the AI provider just now. Try again.'), { dropped: true });
          }
          throw new AiError('provider_error', providerMessage(body.message));
      }
    }
    if (error instanceof FunctionsFetchError) throw new AiError('offline', 'Can’t reach the AI service. Check your connection.');
    throw new AiError('provider_error', error.message);
  }
  if (!data || !Array.isArray(data.content)) throw new AiError('bad_response', 'Unexpected reply from the AI service.');
  return data;
}

/** Shortens a raw provider error (often `401 {"error":{"message":…}}`) to its readable message. */
function providerMessage(raw?: string): string {
  if (!raw) return 'The AI provider returned an error.';
  const m = raw.match(/"message"\s*:\s*"([^"]+)"/);
  return (m ? m[1]! : raw).slice(0, 240);
}

/** Pulls the first JSON object/array out of a model reply (tolerates ```json fences and prose). */
export function extractJson<T>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const src = fenced ? fenced[1]! : text;
  const start = src.search(/[[{]/);
  if (start < 0) throw new AiError('bad_response', 'The AI didn’t return the expected format.');
  const open = src[start]!;
  const close = open === '{' ? '}' : ']';
  const end = src.lastIndexOf(close);
  try {
    return JSON.parse(src.slice(start, end + 1)) as T;
  } catch {
    throw new AiError('bad_response', 'The AI reply couldn’t be read. Try again.');
  }
}

/**
 * Single-shot structured call: system prompt describes the JSON shape, reply is parsed.
 * Retries once with the parse error if the first reply isn't valid JSON.
 */
export async function callAiJson<T>(req: Omit<AiRequest, 'tools'>): Promise<{ value: T; response: AiResponse }> {
  const first = await callAi(req);
  try {
    return { value: extractJson<T>(textOf(first.content)), response: first };
  } catch {
    const retry = await callAi({
      ...req,
      messages: [
        ...req.messages,
        { role: 'assistant', content: first.content.filter((b) => b.type === 'text') },
        { role: 'user', content: [{ type: 'text', text: 'That wasn’t valid JSON. Reply with only the JSON object, nothing else.' }] },
      ],
    });
    return { value: extractJson<T>(textOf(retry.content)), response: retry };
  }
}

export function aiErrorMessage(e: unknown): string {
  if (e instanceof AiError) return e.message;
  return e instanceof Error ? e.message : 'Something went wrong.';
}
