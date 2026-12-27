import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';

import { showToast } from '../../components/Dialog';
import { Button, Card, Chip, Eyebrow, Muted, ProgressBar, Screen } from '../../components/ui';
import { Field, Segmented, Sheet, StackHeader, ToggleRow } from '../../components/ui/kit';
import { useSync } from '../../context/SyncContext';
import { DEFAULT_PROMPTS, getPromptOverrides, PROMPT_LABELS, setPromptOverride, type PromptId } from '../../ai/prompts';
import {
  DEFAULT_CLOUD_SETTINGS,
  getAiPrefs,
  loadCloudSettings,
  MODEL_PRESETS,
  monthSpendUsd,
  recentUsage,
  saveCloudSettings,
  setAiPrefs,
  type AiCloudSettings,
  type AiPrefs,
  type AiPrivacy,
  type AiUsageRow,
} from '../../ai/settings';
import { ng } from '../../theme/nightGarden';

type ProviderChoice = 'claude' | 'gemini' | 'openrouter' | 'custom';

const OPENROUTER_URL = 'https://openrouter.ai/api/v1';
/** Google's OpenAI-compatible endpoint; keys from aistudio.google.com work on the free tier. */
const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai';
const GEMINI_PRESETS = {
  fast: ['gemini-3.8-flash', 'gemini-3-flash-preview', 'gemini-3.1-flash-lite'],
  smart: ['gemini-3.1-pro-preview', 'gemini-4-neon', 'gemini-4-carbon', 'gemini-3.8-flash'],
};
const PROVIDER_LABEL: Record<ProviderChoice, string> = { claude: 'Claude', gemini: 'Gemini', openrouter: 'OpenRouter', custom: 'Custom' };

/** Friendly names for the `feature` logged with each AI call. */
const USAGE_LABEL: Record<string, string> = {
  assistant: 'Ask AI',
  weekly: 'Weekly insights',
  weekly_review: 'Weekly insights',
  library: 'Book analysis',
  libraryChat: 'Library chat',
  course: 'Course plan',
  explore: 'Explore wrap-up',
  expert: 'Expert profile',
};

const PRIVACY: { key: keyof AiPrivacy; label: string; hint: string }[] = [
  { key: 'money', label: 'Money', hint: 'Expenses, budgets, savings, debts' },
  { key: 'deen', label: 'Deen', hint: 'Prayer logs' },
  { key: 'plan', label: 'Plan', hint: 'Tasks, habits, goals' },
  { key: 'notes', label: 'Notes', hint: 'Your notes pages' },
  { key: 'library', label: 'Library & learning', hint: 'Books and courses' },
];

function choiceOf(s: AiCloudSettings): ProviderChoice {
  if (s.provider === 'anthropic') return 'claude';
  if (s.base_url?.startsWith(GEMINI_URL)) return 'gemini';
  return !s.base_url || s.base_url.startsWith(OPENROUTER_URL) ? 'openrouter' : 'custom';
}

/** Admin for AI: provider, models, write-only key, budget, demo mode, privacy and instructions. */
export function AiSettingsScreen() {
  const { session } = useSync();
  const [prefs, setPrefs] = useState<AiPrefs | null>(null);
  const [cloud, setCloud] = useState<AiCloudSettings>(DEFAULT_CLOUD_SETTINGS);
  const [loaded, setLoaded] = useState<'loading' | 'ok' | 'missing' | 'error'>('loading');
  const [choice, setChoice] = useState<ProviderChoice>('claude');
  const [advanced, setAdvanced] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [cap, setCap] = useState('5');
  const [spent, setSpent] = useState(0);
  const [usage, setUsage] = useState<AiUsageRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [overrides, setOverrides] = useState<Partial<Record<PromptId, string>>>({});
  const [editing, setEditing] = useState<PromptId | null>(null);
  const [draft, setDraft] = useState('');

  const load = useCallback(async () => {
    setPrefs(await getAiPrefs());
    setOverrides(await getPromptOverrides());
    if (!session) {
      setLoaded('missing');
      return;
    }
    try {
      const s = await loadCloudSettings();
      const next = s ?? DEFAULT_CLOUD_SETTINGS;
      setCloud(next);
      setChoice(choiceOf(next));
      setCap(String(next.monthly_cap_usd));
      setLoaded('ok');
      const [m, u] = await Promise.all([monthSpendUsd(), recentUsage(10)]);
      setSpent(m);
      setUsage(u);
    } catch {
      setLoaded('error');
    }
  }, [session]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const updatePrefs = (p: AiPrefs) => {
    setPrefs(p);
    void setAiPrefs(p);
  };

  const pickProvider = (c: ProviderChoice) => {
    setChoice(c);
    if (c === 'claude') setCloud((s) => ({ ...s, provider: 'anthropic', base_url: null, model_fast: 'claude-haiku-5-5', model_smart: 'claude-sonnet-5-5' }));
    else if (c === 'gemini')
      setCloud((s) => ({ ...s, provider: 'openai_compatible', base_url: GEMINI_URL, model_fast: GEMINI_PRESETS.fast[0]!, model_smart: GEMINI_PRESETS.smart[0]! }));
    else if (c === 'openrouter')
      setCloud((s) => ({
        ...s,
        provider: 'openai_compatible',
        base_url: OPENROUTER_URL,
        model_fast: s.provider === 'anthropic' ? 'anthropic/claude-haiku-5.5' : s.model_fast,
        model_smart: s.provider === 'anthropic' ? 'anthropic/claude-sonnet-5.5' : s.model_smart,
      }));
    else setCloud((s) => ({ ...s, provider: 'openai_compatible', base_url: s.base_url && !s.base_url.startsWith(OPENROUTER_URL) && !s.base_url.startsWith(GEMINI_URL) ? s.base_url : '' }));
  };

  const save = async () => {
    setSaving(true);
    try {
      const capN = parseFloat(cap);
      await saveCloudSettings({ ...cloud, monthly_cap_usd: Number.isFinite(capN) && capN > 0 ? capN : 5 }, apiKey || undefined);
      setApiKey('');
      showToast('AI settings saved');
      await load();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      showToast(/ai_settings.*does not exist|relation .*ai_settings/.test(msg) ? 'AI tables missing: run 0002_ai.sql in Supabase' : msg);
    } finally {
      setSaving(false);
    }
  };

  const presets = choice === 'gemini' ? GEMINI_PRESETS : MODEL_PRESETS[cloud.provider];
  const live = !prefs?.demo;
  const capN = parseFloat(cap) || cloud.monthly_cap_usd;

  return (
    <Screen withNav={false}>
      <StackHeader title="AI settings" subtitle="Provider, budget and what the AI can see" />

      <Card tone="prayer">
        <Eyebrow className="text-ng-emerald">Status</Eyebrow>
        <View className="flex-row items-center gap-2">
          <Ionicons name={live ? (cloud.key_hint ? 'sparkles' : 'key-outline') : 'flask-outline'} size={18} color={live && cloud.key_hint ? ng.emerald : ng.amber} />
          <Text className="flex-1 font-inter-semibold text-[15px] text-ng-ink">
            {!live
              ? 'Demo mode: answers are simulated, nothing is sent anywhere'
              : loaded === 'loading'
                ? 'Live · loading your AI settings…'
                : cloud.key_hint
                  ? `Live · ${PROVIDER_LABEL[choice]} · key ${cloud.key_hint}`
                  : 'Live, but no API key saved yet'}
          </Text>
        </View>
        {live && loaded === 'ok' ? (
          <View className="gap-1.5">
            <ProgressBar value={spent / Math.max(0.01, capN)} color={spent >= capN ? ng.danger : ng.emerald} />
            <Muted className="text-xs">
              ${spent.toFixed(3)} of ${capN.toFixed(2)} used in {format(new Date(), 'MMMM')}
            </Muted>
          </View>
        ) : null}
      </Card>

      {prefs ? (
        <Card>
          <ToggleRow
            label="Demo mode"
            hint="Try every AI feature with sample answers, without a key or internet"
            value={prefs.demo}
            onChange={(v) => updatePrefs({ ...prefs, demo: v })}
          />
        </Card>
      ) : null}

      <Card>
        <Eyebrow className="text-ng-emerald">Provider</Eyebrow>
        {!session ? (
          <Muted className="leading-5">Sign in under More → Account & sync first. The key is stored in your Supabase account, not on this phone.</Muted>
        ) : loaded === 'loading' ? (
          <ActivityIndicator color={ng.emerald} />
        ) : loaded === 'error' ? (
          <Muted className="leading-5 text-ng-amber">
            Couldn’t load AI settings. Run supabase/migrations/0002_ai.sql in the Supabase SQL editor and deploy the “ai” edge function, then come back.
          </Muted>
        ) : (
          <>
            <Segmented<ProviderChoice>
              options={[
                { value: 'claude', label: 'Claude' },
                { value: 'gemini', label: 'Gemini' },
                { value: 'openrouter', label: 'OpenRouter' },
                { value: 'custom', label: 'Other' },
              ]}
              value={choice}
              onChange={pickProvider}
            />
            {choice === 'gemini' ? (
              <Muted className="leading-5">
                Free key from aistudio.google.com (no card). The free tier has daily limits, Google may use free-tier prompts to
                improve its models, and PDFs need Claude.
              </Muted>
            ) : null}
            {choice === 'custom' ? (
              <Field
                label="Base URL (OpenAI-compatible)"
                value={cloud.base_url ?? ''}
                onChangeText={(t) => setCloud((s) => ({ ...s, base_url: t.trim() }))}
                autoCapitalize="none"
                keyboardType="url"
                placeholder="https://api.example.com/v1"
              />
            ) : null}
            {/* Model names are for tinkering; the provider choice picks sensible ones. */}
            <Pressable accessibilityRole="button" onPress={() => setAdvanced((v) => !v)} hitSlop={6}>
              <Text className="font-inter-semibold text-[13px] text-ng-muted">{advanced ? 'Hide advanced ▴' : 'Advanced: choose models ▾'}</Text>
            </Pressable>
            {advanced ? (
              <>
                <ModelPicker
                  label="Fast model · chat and quick actions"
                  value={cloud.model_fast}
                  presets={presets.fast}
                  onChange={(m) => setCloud((s) => ({ ...s, model_fast: m }))}
                />
                <ModelPicker
                  label="Smart model · analysis, books, courses"
                  value={cloud.model_smart}
                  presets={presets.smart}
                  onChange={(m) => setCloud((s) => ({ ...s, model_smart: m }))}
                />
              </>
            ) : null}
            <Field
              label="API key"
              value={apiKey}
              onChangeText={setApiKey}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              placeholder={cloud.key_hint ? `Saved (${cloud.key_hint}) · type to replace` : choice === 'claude' ? 'sk-ant-…' : choice === 'gemini' ? 'AIza…' : 'sk-or-…'}
              hint="Write-only: it is stored in Supabase and used by the server. The app can never read it back."
            />
            <Field label="Monthly budget (USD)" value={cap} onChangeText={setCap} keyboardType="decimal-pad" hint="AI stops for the month once this is reached." />
            <Button label={saving ? 'Saving…' : 'Save'} disabled={saving} onPress={() => void save()} className="h-12" />
          </>
        )}
      </Card>

      {prefs ? (
        <Card>
          <Eyebrow className="text-ng-emerald">What AI can see</Eyebrow>
          <Muted className="-mt-1 text-xs">Turned off areas are never sent to the model, and their actions are hidden.</Muted>
          {PRIVACY.map((p) => (
            <ToggleRow
              key={p.key}
              label={p.label}
              hint={p.hint}
              value={prefs.privacy[p.key]}
              onChange={(v) => updatePrefs({ ...prefs, privacy: { ...prefs.privacy, [p.key]: v } })}
            />
          ))}
        </Card>
      ) : null}

      <Card>
        <Eyebrow className="text-ng-emerald">Instructions</Eyebrow>
        <Muted className="-mt-1 text-xs">Change how each AI feature behaves. Tap to edit.</Muted>
        {(Object.keys(PROMPT_LABELS) as PromptId[]).map((id) => (
          <Pressable
            key={id}
            accessibilityRole="button"
            onPress={() => {
              setDraft(overrides[id] ?? DEFAULT_PROMPTS[id]);
              setEditing(id);
            }}
            className="flex-row items-center gap-3 rounded-2xl border border-ng-line bg-ng-bg px-3.5 py-3 active:opacity-80"
          >
            <View className="flex-1">
              <Text className="font-inter-semibold text-[14px] text-ng-ink">{PROMPT_LABELS[id].title}</Text>
              <Muted className="text-xs">{overrides[id] ? 'Customised' : PROMPT_LABELS[id].hint}</Muted>
            </View>
            <Ionicons name="chevron-forward" size={16} color={ng.faint} />
          </Pressable>
        ))}
      </Card>

      {usage.length ? (
        <Card>
          <Eyebrow className="text-ng-emerald">Recent usage</Eyebrow>
          {usage.map((u, i) => (
            <View key={i} className={`flex-row items-center gap-3 py-1.5 ${i < usage.length - 1 ? 'border-b border-ng-line' : ''}`}>
              <View className="flex-1 gap-0.5">
                <Text numberOfLines={1} className="font-inter-medium text-[13px] text-ng-ink">
                  {USAGE_LABEL[u.feature] ?? u.feature}
                </Text>
                <Muted numberOfLines={1} className="text-[11px]">
                  {u.model}
                </Muted>
              </View>
              <View className="shrink-0 items-end gap-0.5">
                <Text className="font-inter-medium text-[13px] text-ng-ink">
                  {Number(u.cost_usd) > 0 ? `$${Number(u.cost_usd).toFixed(4)}` : 'Free'}
                </Text>
                <Muted className="text-[11px]">{format(new Date(u.created_at), 'd MMM, HH:mm')}</Muted>
              </View>
            </View>
          ))}
        </Card>
      ) : null}

      <Sheet visible={editing != null} onClose={() => setEditing(null)}>
        {editing ? (
          <>
            <Text className="font-display text-xl text-ng-ink">{PROMPT_LABELS[editing].title}</Text>
            <Field label="Instructions" value={draft} onChangeText={setDraft} multiline style={{ maxHeight: 320 }} />
            <View className="flex-row gap-2">
              <Button
                label="Reset to default"
                variant="subtle"
                className="flex-1"
                onPress={async () => {
                  await setPromptOverride(editing, null);
                  setOverrides(await getPromptOverrides());
                  setEditing(null);
                }}
              />
              <Button
                label="Save"
                className="flex-1"
                onPress={async () => {
                  await setPromptOverride(editing, draft);
                  setOverrides(await getPromptOverrides());
                  setEditing(null);
                  showToast('Instructions saved');
                }}
              />
            </View>
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}

function ModelPicker({ label, value, presets, onChange }: { label: string; value: string; presets: string[]; onChange: (m: string) => void }) {
  return (
    <View className="gap-2">
      <Field label={label} value={value} onChangeText={(t) => onChange(t.trim())} autoCapitalize="none" autoCorrect={false} placeholder="model id" />
      {presets.length ? (
        <View className="flex-row flex-wrap gap-2">
          {presets.map((p) => (
            <Chip key={p} label={p.replace('claude-', '')} selected={p === value} onPress={() => onChange(p)} />
          ))}
        </View>
      ) : null}
    </View>
  );
}
