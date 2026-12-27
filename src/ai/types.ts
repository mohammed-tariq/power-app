/**
 * Provider-neutral AI message format, shared with the `ai` edge function
 * (supabase/functions/ai/index.ts). The function translates to Claude / OpenAI-style APIs.
 */

export type AiBlock =
  | { type: 'text'; text: string }
  /** `meta`: provider data that must round-trip with the call (Gemini's thought signature). */
  | { type: 'tool_call'; id: string; name: string; input: Record<string, unknown>; meta?: unknown }
  | { type: 'tool_result'; id: string; content: string; isError?: boolean }
  | { type: 'document'; mediaType: string; data: string; title?: string }
  /** A photo (base64 JPEG/PNG), e.g. a receipt sent to Ask AI. */
  | { type: 'image'; mediaType: string; data: string }
  /** Provider-specific block (e.g. Claude thinking) passed back verbatim on the next turn. */
  | { type: 'raw'; provider: string; block: unknown };

export type AiMessage = { role: 'user' | 'assistant'; content: AiBlock[] };

export type AiToolSpec = { name: string; description: string; inputSchema: Record<string, unknown> };

/** fast = cheap model for chat and quick actions; smart = better model for analysis. */
export type AiTier = 'fast' | 'smart';

export type AiRequest = {
  feature: string;
  tier: AiTier;
  system: string;
  messages: AiMessage[];
  tools?: AiToolSpec[];
  maxTokens?: number;
  /** Look something up with Google Search instead of a normal reply (Gemini only). */
  webSearch?: boolean;
};

export type AiResponse = {
  content: AiBlock[];
  stopReason: 'end' | 'tool' | 'max_tokens' | 'refusal';
  model: string;
  usage: { input: number; output: number; costUsd: number };
  spentUsd?: number;
  capUsd?: number;
};

export class AiError extends Error {
  constructor(
    public code: 'not_signed_in' | 'not_configured' | 'cap_reached' | 'provider_error' | 'offline' | 'bad_response',
    message: string,
  ) {
    super(message);
  }
  /** Set when the provider connection dropped before any reply; safe to retry. */
  dropped?: boolean;
}

export const textOf = (blocks: AiBlock[]) =>
  blocks
    .filter((b): b is Extract<AiBlock, { type: 'text' }> => b.type === 'text')
    .map((b) => b.text)
    .join('\n')
    .trim();
