import AsyncStorage from '@react-native-async-storage/async-storage';

import { supabase } from '../services/supabase';

/**
 * AI configuration. Provider, models, cap and the (write-only) key live in Supabase
 * `ai_settings`, so they follow the account to any phone. Demo mode and privacy toggles are
 * app settings (synced through the kv channel).
 */

export type AiProvider = 'anthropic' | 'openai_compatible';

export type AiCloudSettings = {
  provider: AiProvider;
  base_url: string | null;
  model_fast: string;
  model_smart: string;
  monthly_cap_usd: number;
  key_hint: string | null;
};

export const DEFAULT_CLOUD_SETTINGS: AiCloudSettings = {
  provider: 'anthropic',
  base_url: null,
  model_fast: 'claude-haiku-5-5',
  model_smart: 'claude-sonnet-5-5',
  monthly_cap_usd: 5,
  key_hint: null,
};

/** Model presets per provider (free text is allowed too). */
export const MODEL_PRESETS: Record<AiProvider, { fast: string[]; smart: string[] }> = {
  anthropic: {
    fast: ['claude-haiku-5-5', 'claude-sonnet-5-5'],
    smart: ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5'],
  },
  // Model IDs differ per OpenAI-compatible service (OpenRouter, OpenAI, local); typed by the user.
  openai_compatible: { fast: [], smart: [] },
};

export async function loadCloudSettings(): Promise<AiCloudSettings | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('ai_settings')
    .select('provider, base_url, model_fast, model_smart, monthly_cap_usd, key_hint')
    .maybeSingle<AiCloudSettings>();
  // e.g. the table doesn't exist yet (0002_ai.sql not run)
  if (error) throw new Error(error.message);
  return data ?? null;
}

/** Saves settings; `apiKey` is only sent when the user typed a new one (it can't be read back). */
export async function saveCloudSettings(s: AiCloudSettings, apiKey?: string): Promise<void> {
  if (!supabase) throw new Error('Sign in to save AI settings');
  const { data: session } = await supabase.auth.getSession();
  const userId = session.session?.user.id;
  if (!userId) throw new Error('Sign in to save AI settings');
  const row: Record<string, unknown> = {
    user_id: userId,
    provider: s.provider,
    base_url: s.base_url,
    model_fast: s.model_fast,
    model_smart: s.model_smart,
    monthly_cap_usd: s.monthly_cap_usd,
    updated_at: new Date().toISOString(),
  };
  if (apiKey) {
    row.api_key = apiKey.trim();
    row.key_hint = `…${apiKey.trim().slice(-4)}`;
  }
  // Not upsert: ON CONFLICT DO UPDATE reads EXCLUDED.api_key, which needs SELECT on a write-only column.
  const { error, count } = await supabase.from('ai_settings').update(row, { count: 'exact' }).eq('user_id', userId);
  if (error) throw new Error(error.message);
  if (!count) {
    const { error: insertError } = await supabase.from('ai_settings').insert(row);
    if (insertError) throw new Error(insertError.message);
  }
}

export async function monthSpendUsd(): Promise<number> {
  if (!supabase) return 0;
  const start = new Date();
  start.setDate(1);
  start.setHours(0, 0, 0, 0);
  const { data } = await supabase.from('ai_usage').select('cost_usd').gte('created_at', start.toISOString());
  return (data ?? []).reduce((t, r: { cost_usd: number | string }) => t + Number(r.cost_usd), 0);
}

export type AiUsageRow = { feature: string; model: string; cost_usd: number; created_at: string };

export async function recentUsage(limit = 30): Promise<AiUsageRow[]> {
  if (!supabase) return [];
  const { data } = await supabase
    .from('ai_usage')
    .select('feature, model, cost_usd, created_at')
    .order('created_at', { ascending: false })
    .limit(limit);
  return (data ?? []) as AiUsageRow[];
}

// ── App-side AI preferences ──────────────────────────────────────────────

export const AI_PREFS_KEY = '@power_app_ai_prefs';

/** What the AI may read. Off = those tools and that context aren't given to the model. */
export type AiPrivacy = { money: boolean; deen: boolean; plan: boolean; notes: boolean; library: boolean };

export type AiPrefs = { demo: boolean; privacy: AiPrivacy };

export const DEFAULT_PREFS: AiPrefs = {
  demo: false,
  privacy: { money: true, deen: true, plan: true, notes: true, library: true },
};

export async function getAiPrefs(): Promise<AiPrefs> {
  try {
    const raw = await AsyncStorage.getItem(AI_PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const p = JSON.parse(raw) as Partial<AiPrefs>;
    return { ...DEFAULT_PREFS, ...p, privacy: { ...DEFAULT_PREFS.privacy, ...(p.privacy ?? {}) } };
  } catch {
    return DEFAULT_PREFS;
  }
}

export async function setAiPrefs(p: AiPrefs): Promise<void> {
  await AsyncStorage.setItem(AI_PREFS_KEY, JSON.stringify(p));
}
