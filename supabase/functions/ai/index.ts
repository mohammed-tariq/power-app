// Power App AI proxy (Supabase Edge Function, Deno).
//
// The app sends a provider-neutral request; this function loads the user's AI settings
// (provider, models, write-only API key), enforces the monthly spend cap, calls the provider,
// logs usage, and returns a provider-neutral response. Switching providers is a settings change.
//
// Deploy: Dashboard -> Edge Functions -> Deploy a new function -> name "ai" -> paste this file.
// (or CLI: supabase functions deploy ai)

import Anthropic from 'npm:@anthropic-ai/sdk@1.8.0';
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';

type Block =
  | { type: 'text'; text: string }
  /** `meta`: provider data that must round-trip with the call (Gemini's thought signature). */
  | { type: 'tool_call'; id: string; name: string; input: Record<string, unknown>; meta?: unknown }
  | { type: 'tool_result'; id: string; content: string; isError?: boolean }
  | { type: 'document'; mediaType: string; data: string; title?: string }
  | { type: 'image'; mediaType: string; data: string }
  /** Provider-specific block kept verbatim (e.g. Claude thinking) so multi-turn replay stays valid. */
  | { type: 'raw'; provider: string; block: unknown };

type Message = { role: 'user' | 'assistant'; content: Block[] };
type Tool = { name: string; description: string; inputSchema: Record<string, unknown> };

type AiRequest = {
  feature: string;
  tier: 'fast' | 'smart';
  system: string;
  messages: Message[];
  tools?: Tool[];
  maxTokens?: number;
  /** Look something up with Google Search instead of a normal reply (Gemini only). */
  webSearch?: boolean;
};

type AiResponse = {
  content: Block[];
  stopReason: 'end' | 'tool' | 'max_tokens' | 'refusal';
  model: string;
  usage: { input: number; output: number; costUsd: number };
};

type Settings = {
  provider: 'anthropic' | 'openai_compatible';
  base_url: string | null;
  model_fast: string;
  model_smart: string;
  monthly_cap_usd: number;
  api_key: string | null;
};

/** USD per million tokens (input, output). Unknown models are logged at 0. */
const PRICES: Record<string, [number, number]> = {
  'claude-haiku-5-5': [0.1, 0.5],
  'claude-sonnet-5-5': [2, 10],
  'claude-opus-5-5': [4, 20],
  // Gemini (paid tier; free-tier keys are billed $0 by Google but this still estimates spend for the cap).
  'gemini-3.1-flash-lite': [0.25, 1.5],
  'gemini-3-flash-preview': [0.5, 3],
  'gemini-3.8-flash': [0.75, 3.75],
  'gemini-3.6-flash': [0.75, 3.75],
  'gemini-3.1-pro-preview': [2, 12],
  'gemini-4-neon': [3, 15],
  'gemini-4-carbon': [4, 20],
};

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// ── Anthropic (official SDK) ─────────────────────────────────────────────

async function callAnthropic(s: Settings, model: string, req: AiRequest, timeoutMs: number): Promise<AiResponse> {
  // Retries are ours (withRetry), so they fit the request's time budget.
  const client = new Anthropic({ apiKey: s.api_key!, maxRetries: 0, timeout: timeoutMs });
  const messages: Anthropic.MessageParam[] = req.messages.map((m) => ({
    role: m.role,
    content: m.content.flatMap((b): Anthropic.ContentBlockParam[] => {
      switch (b.type) {
        case 'text':
          return b.text ? [{ type: 'text', text: b.text }] : [];
        case 'tool_call':
          return [{ type: 'tool_use', id: b.id, name: b.name, input: b.input }];
        case 'tool_result':
          return [{ type: 'tool_result', tool_use_id: b.id, content: b.content, is_error: b.isError ?? false }];
        case 'document':
          return [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b.data }, title: b.title }];
        case 'image':
          return [{ type: 'image', source: { type: 'base64', media_type: b.mediaType as 'image/jpeg', data: b.data } }];
        case 'raw':
          return b.provider === 'anthropic' ? [b.block as Anthropic.ContentBlockParam] : [];
      }
    }),
  }));

  const response = await client.messages.create({
    model,
    max_tokens: req.maxTokens ?? 16000,
    system: req.system,
    messages,
    tools: req.tools?.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema as Anthropic.Tool.InputSchema })),
    // Tools and the long system prompt stay identical between turns, so cache them.
    cache_control: { type: 'ephemeral' },
    output_config: { effort: req.tier === 'smart' ? 'medium' : 'low' },
  } as Anthropic.MessageCreateParamsNonStreaming);

  const content: Block[] = response.content.map((b) => {
    if (b.type === 'text') return { type: 'text', text: b.text };
    if (b.type === 'tool_use') return { type: 'tool_call', id: b.id, name: b.name, input: b.input as Record<string, unknown> };
    return { type: 'raw', provider: 'anthropic', block: b };
  });
  const [pin, pout] = PRICES[model] ?? [0, 0];
  const input = response.usage.input_tokens + (response.usage.cache_read_input_tokens ?? 0) + (response.usage.cache_creation_input_tokens ?? 0);
  return {
    content,
    stopReason:
      response.stop_reason === 'tool_use'
        ? 'tool'
        : response.stop_reason === 'max_tokens'
          ? 'max_tokens'
          : response.stop_reason === 'refusal'
            ? 'refusal'
            : 'end',
    model,
    usage: {
      input,
      output: response.usage.output_tokens,
      costUsd:
        (response.usage.input_tokens * pin +
          (response.usage.cache_read_input_tokens ?? 0) * pin * 0.1 +
          (response.usage.cache_creation_input_tokens ?? 0) * pin * 1.25 +
          response.usage.output_tokens * pout) /
        1e6,
    },
  };
}

// ── OpenAI-compatible (OpenRouter, Gemini, OpenAI, DeepSeek, local servers, ...) ─

async function callOpenAICompatible(s: Settings, model: string, req: AiRequest, timeoutMs: number): Promise<AiResponse> {
  const base = (s.base_url ?? 'https://openrouter.ai/api/v1').replace(/\/$/, '');
  const messages: unknown[] = [{ role: 'system', content: req.system }];
  for (const m of req.messages) {
    // Gemini reads PDFs passed inline like images; other OpenAI-style providers generally don't.
    if (m.content.some((b) => b.type === 'document') && !base.includes('generativelanguage')) {
      throw new Error('PDF analysis needs Claude or Gemini as the provider. Paste the text instead.');
    }
    const text = m.content.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('\n');
    const calls = m.content.filter((b) => b.type === 'tool_call') as Extract<Block, { type: 'tool_call' }>[];
    const results = m.content.filter((b) => b.type === 'tool_result') as Extract<Block, { type: 'tool_result' }>[];
    if (m.role === 'assistant') {
      messages.push({
        role: 'assistant',
        content: text || null,
        ...(calls.length
          ? {
              tool_calls: calls.map((c) => ({
                id: c.id,
                type: 'function',
                function: { name: c.name, arguments: JSON.stringify(c.input) },
                ...(c.meta ? { extra_content: c.meta } : {}),
              })),
            }
          : {}),
      });
    } else {
      for (const r of results) messages.push({ role: 'tool', tool_call_id: r.id, content: r.content });
      const media = m.content.filter((b) => b.type === 'image' || b.type === 'document') as Extract<Block, { type: 'image' | 'document' }>[];
      if (media.length) {
        messages.push({
          role: 'user',
          content: [
            ...media.map((b) => ({ type: 'image_url', image_url: { url: `data:${b.type === 'document' ? 'application/pdf' : b.mediaType};base64,${b.data}` } })),
            ...(text ? [{ type: 'text', text }] : []),
          ],
        });
      } else if (text) messages.push({ role: 'user', content: text });
    }
  }

  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${s.api_key}`, 'Content-Type': 'application/json', 'X-Title': 'Power App' },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      model,
      max_tokens: req.maxTokens ?? 8000,
      messages,
      tools: req.tools?.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } })),
      // Quick replies think less; planning keeps Gemini's default (high).
      ...(req.tier === 'fast' && base.includes('generativelanguage') && model.includes('flash') ? { reasoning_effort: 'low' } : {}),
      ...(base.includes('openrouter.ai') ? { usage: { include: true } } : {}), // OpenRouter: returns the real cost
    }),
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  const data = await res.json();
  const choice = data.choices?.[0];
  const msg = choice?.message ?? {};
  const content: Block[] = [];
  if (msg.content) content.push({ type: 'text', text: msg.content });
  for (const c of msg.tool_calls ?? []) {
    let input: Record<string, unknown> = {};
    try {
      input = JSON.parse(c.function.arguments || '{}');
    } catch {
      /* keep empty; the app validates */
    }
    content.push({ type: 'tool_call', id: c.id, name: c.function.name, input, ...(c.extra_content ? { meta: c.extra_content } : {}) });
  }
  return {
    content,
    stopReason: choice?.finish_reason === 'tool_calls' ? 'tool' : choice?.finish_reason === 'length' ? 'max_tokens' : 'end',
    model,
    usage: (() => {
      const input = data.usage?.prompt_tokens ?? 0;
      // Thinking tokens are billed as output; total minus prompt covers them whether or not completion_tokens includes them.
      const output = Math.max(data.usage?.completion_tokens ?? 0, (data.usage?.total_tokens ?? 0) - input);
      const [pin, pout] = PRICES[model] ?? [0, 0];
      // OpenRouter reports the real cost; elsewhere estimate it from the price table.
      const costUsd = data.usage?.cost != null ? Number(data.usage.cost) : (input * pin + output * pout) / 1e6;
      return { input, output, costUsd };
    })(),
  };
}

// ── Web search (Gemini's Google Search grounding) ─────────────────────────

/** One grounded Gemini call through the native API (search can't be mixed with the app's tools); answer plus sources. */
async function searchGemini(s: Settings, req: AiRequest, timeoutMs: number): Promise<AiResponse> {
  const base = (s.base_url ?? '').replace(/\/$/, '').replace(/\/openai$/, '');
  const model = s.model_fast;
  const query = req.messages
    .flatMap((m) => m.content)
    .filter((b) => b.type === 'text')
    .map((b) => (b as { text: string }).text)
    .join('\n');
  const res = await fetch(`${base}/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': s.api_key!, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: req.system }] },
      contents: [{ role: 'user', parts: [{ text: query }] }],
      tools: [{ google_search: {} }],
    }),
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  const data = await res.json();
  const cand = data.candidates?.[0];
  type Part = { text?: string; thought?: boolean };
  const answer = ((cand?.content?.parts ?? []) as Part[])
    .filter((p) => p.text && !p.thought)
    .map((p) => p.text)
    .join('');
  const seen = new Set<string>();
  const sources: string[] = [];
  for (const c of (cand?.groundingMetadata?.groundingChunks ?? []) as { web?: { uri?: string; title?: string } }[]) {
    if (!c.web?.uri || seen.has(c.web.uri) || sources.length >= 6) continue;
    seen.add(c.web.uri);
    sources.push(`- ${c.web.title ?? 'Source'}: ${c.web.uri}`);
  }
  const input = data.usageMetadata?.promptTokenCount ?? 0;
  const output = (data.usageMetadata?.candidatesTokenCount ?? 0) + (data.usageMetadata?.thoughtsTokenCount ?? 0);
  const [pin, pout] = PRICES[model] ?? [0, 0];
  return {
    content: [{ type: 'text', text: `${answer.trim() || 'Nothing useful came up.'}${sources.length ? `\n\nSources:\n${sources.join('\n')}` : ''}` }],
    stopReason: 'end',
    model,
    usage: { input, output, costUsd: (input * pin + output * pout) / 1e6 },
  };
}

// ── Busy providers (free tiers often return 503 / 429) ─────────────────────────

const BUSY = [408, 429, 500, 502, 503, 529];
/** Supabase stops a worker 150 s after it boots (a worker can serve several requests); answer "busy" well before. */
const BUDGET_MS = 75_000;
/** Per-attempt cap: quick chat replies vs long analyses (books, courses). */
const ATTEMPT_MS = { fast: 25_000, smart: 60_000 };

function statusOf(e: unknown): number {
  const name = (e as { name?: string }).name;
  if (name === 'TimeoutError' || name === 'AbortError' || name === 'APIConnectionTimeoutError') return 408;
  // fetch failed before any response ("error sending request … connection error"): retry like a busy provider.
  if (e instanceof TypeError || name === 'APIConnectionError') return 503;
  const status = (e as { status?: number }).status;
  return typeof status === 'number' ? status : Number(String(e instanceof Error ? e.message : e).slice(0, 3)) || 0;
}

/**
 * Retries busy/overloaded responses twice with backoff (1.5 s, 3 s). Each attempt gets at most
 * `attemptMs`, and no attempt starts once fewer than 10 s of the request's budget remain.
 */
async function withRetry<T>(deadline: number, attemptMs: number, fn: (timeoutMs: number) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn(Math.min(attemptMs, deadline - Date.now()));
    } catch (e) {
      const wait = 1500 * 2 ** attempt;
      if (attempt >= 2 || !BUSY.includes(statusOf(e)) || deadline - Date.now() - wait < 10_000) throw e;
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

// ── Handler ──────────────────────────────────────────────────────────────

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const jwt = request.headers.get('Authorization')?.replace('Bearer ', '');
  const { data: auth } = await admin.auth.getUser(jwt ?? '');
  const user = auth.user;
  if (!user) return json({ error: 'not_signed_in' }, 401);

  let req: AiRequest;
  try {
    req = await request.json();
  } catch {
    return json({ error: 'bad_request' }, 400);
  }

  const { data: s } = await admin.from('ai_settings').select('*').eq('user_id', user.id).maybeSingle<Settings>();
  if (!s?.api_key) return json({ error: 'not_configured' }, 400);

  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const { data: spent } = await admin
    .from('ai_usage')
    .select('cost_usd')
    .eq('user_id', user.id)
    .gte('created_at', monthStart.toISOString());
  const total = (spent ?? []).reduce((t, r) => t + Number(r.cost_usd), 0);
  if (total >= Number(s.monthly_cap_usd)) return json({ error: 'cap_reached', spentUsd: total }, 402);

  const primary = req.tier === 'smart' ? s.model_smart : s.model_fast;
  const backup = req.tier === 'smart' ? s.model_fast : s.model_smart;
  const deadline = Date.now() + BUDGET_MS;
  if (req.webSearch) {
    if (s.provider !== 'openai_compatible' || !s.base_url?.includes('generativelanguage')) {
      return json({ error: 'provider_error', message: 'Web search needs Gemini as the AI provider.' }, 502);
    }
    try {
      const out = await withRetry(deadline, ATTEMPT_MS.fast, (ms) => searchGemini(s, req, ms));
      await admin.from('ai_usage').insert({
        user_id: user.id,
        feature: req.feature,
        model: out.model,
        input_tokens: out.usage.input,
        output_tokens: out.usage.output,
        cost_usd: out.usage.costUsd,
      });
      return json({ ...out, spentUsd: total + out.usage.costUsd, capUsd: Number(s.monthly_cap_usd) });
    } catch (e) {
      return json({ error: BUSY.includes(statusOf(e)) ? 'provider_busy' : 'provider_error', message: e instanceof Error ? e.message : String(e) }, 502);
    }
  }
  const call = (m: string) =>
    withRetry(deadline, ATTEMPT_MS[req.tier] ?? ATTEMPT_MS.fast, (ms) => (s.provider === 'openai_compatible' ? callOpenAICompatible(s, m, req, ms) : callAnthropic(s, m, req, ms)));
  let model = primary;
  try {
    let out: AiResponse;
    try {
      out = await call(primary);
    } catch (e) {
      // Still busy after retries: the other configured model usually has its own capacity / quota.
      // A model name the provider doesn't know (404) also falls back, so a bad preset never breaks Ask AI.
      if (backup === primary || ![...BUSY, 404].includes(statusOf(e)) || deadline - Date.now() < 10_000) throw e;
      model = backup;
      out = await call(backup);
    }
    await admin.from('ai_usage').insert({
      user_id: user.id,
      feature: req.feature,
      model,
      input_tokens: out.usage.input,
      output_tokens: out.usage.output,
      cost_usd: out.usage.costUsd,
    });
    return json({ ...out, spentUsd: total + out.usage.costUsd, capUsd: Number(s.monthly_cap_usd) });
  } catch (e) {
    const busy = BUSY.includes(statusOf(e));
    return json({ error: busy ? 'provider_busy' : 'provider_error', message: e instanceof Error ? e.message : String(e) }, 502);
  }
});
