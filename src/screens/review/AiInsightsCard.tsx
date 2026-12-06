import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';

import { aiErrorMessage, callAiJson } from '../../ai/client';
import { getPrompt } from '../../ai/prompts';
import { showToast } from '../../components/Dialog';
import { Button, Card, Eyebrow, Muted } from '../../components/ui';
import { useDatabase } from '../../context/DatabaseContext';
import { insertTask } from '../../db/repos';
import type { PeriodStats } from '../../services/weeklyReview';
import { ng } from '../../theme/nightGarden';

type WeeklyInsight = {
  headline: string;
  wins: string[];
  watch: string[];
  suggestions: { text: string; task: string | null }[];
  focus: string;
};

const CACHE_KEY = '@power_app_ai_weekly';

function compact(s: PeriodStats) {
  return {
    avgScore: s.avgScore,
    prayed: `${s.prayed}/${s.prayersPossible}`,
    missedByPrayer: s.missed,
    habits: `${s.habitsDone}/${s.habitsPossible}`,
    tasksDone: s.tasksDone,
    spentAed: Math.round(s.spent),
    budgetAed: s.budget,
    topCategory: s.topCategory,
    days: s.days.filter((d) => !d.future).map((d) => ({ day: d.day, score: d.score, prayed: d.prayed, fajrOnTime: d.fajrOnTime, mood: d.mood, spent: Math.round(d.spent) })),
  };
}

/** "Ask AI for insights" on the weekly review: wins, watch-outs, suggestions → tasks, next focus. */
export function AiInsightsCard({
  week,
  prev,
  weekKey,
  onUseFocus,
}: {
  week: PeriodStats;
  prev: PeriodStats | null;
  weekKey: string;
  onUseFocus: (text: string) => void;
}) {
  const { db, bump } = useDatabase();
  const [data, setData] = useState<WeeklyInsight | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<Set<number>>(new Set());

  useEffect(() => {
    void AsyncStorage.getItem(CACHE_KEY).then((raw) => {
      try {
        const all = JSON.parse(raw ?? '{}') as Record<string, WeeklyInsight>;
        if (all[weekKey]) setData(all[weekKey]!);
      } catch {
        // ignore
      }
    });
  }, [weekKey]);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const { value } = await callAiJson<WeeklyInsight>({
        feature: 'weekly',
        tier: 'smart',
        system: await getPrompt('weekly'),
        messages: [
          { role: 'user', content: [{ type: 'text', text: JSON.stringify({ thisWeek: compact(week), lastWeek: prev ? compact(prev) : null }) }] },
        ],
        maxTokens: 4000,
      });
      setData(value);
      setAdded(new Set());
      const raw = await AsyncStorage.getItem(CACHE_KEY);
      const all = { ...(JSON.parse(raw ?? '{}') as Record<string, WeeklyInsight>), [weekKey]: value };
      await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(all));
    } catch (e) {
      setError(aiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const addTask = async (k: number, title: string) => {
    if (!db) return;
    await insertTask(db, { title, recurrence: 'none', priority: 'med' });
    bump();
    setAdded((s) => new Set(s).add(k));
    showToast('Added to Plan');
  };

  if (!data) {
    return (
      <Card style={{ gap: 10, padding: 16 }}>
        <View className="flex-row items-center gap-2">
          <Ionicons name="sparkles" size={16} color={ng.emerald} />
          <Text className="font-inter-semibold text-[15px] text-ng-ink">AI insights</Text>
        </View>
        <Muted className="leading-5">A coach’s read of your week: what went well, what’s slipping, and what to try next.</Muted>
        {error ? <Text className="font-inter text-[13px] text-ng-amber">{error}</Text> : null}
        <Button label={busy ? 'Analysing…' : 'Analyse my week'} disabled={busy} onPress={() => void run()} />
      </Card>
    );
  }

  return (
    <Card tone="prayer" accessibilityLabel="AI insights">
      <View className="flex-row items-center gap-2">
        <Ionicons name="sparkles" size={16} color={ng.emerald} />
        <Eyebrow className="flex-1 text-ng-emerald">AI insights</Eyebrow>
        <Pressable accessibilityRole="button" accessibilityLabel="Refresh insights" onPress={() => void run()} disabled={busy} hitSlop={10}>
          {busy ? <ActivityIndicator size="small" color={ng.emerald} /> : <Ionicons name="refresh" size={18} color={ng.muted} />}
        </Pressable>
      </View>
      <Text className="font-display text-lg leading-6 text-ng-ink">{data.headline}</Text>
      {data.wins?.length ? (
        <View className="gap-1.5">
          <Text className="font-inter-semibold text-[13px] text-ng-emerald">Went well</Text>
          {data.wins.map((w, i) => (
            <Text key={i} className="font-inter text-sm leading-5 text-[#C5D0CA]">
              • {w}
            </Text>
          ))}
        </View>
      ) : null}
      {data.watch?.length ? (
        <View className="gap-1.5">
          <Text className="font-inter-semibold text-[13px] text-ng-amber">Watch</Text>
          {data.watch.map((w, i) => (
            <Text key={i} className="font-inter text-sm leading-5 text-[#C5D0CA]">
              • {w}
            </Text>
          ))}
        </View>
      ) : null}
      {data.suggestions?.length ? (
        <View className="gap-2">
          <Text className="font-inter-semibold text-[13px] text-ng-ink">Try next week</Text>
          {data.suggestions.map((s, i) => (
            <View key={i} className="gap-2 rounded-2xl border border-ng-line bg-ng-bg p-3">
              <Text className="font-inter text-sm leading-5 text-ng-ink">{s.text}</Text>
              {s.task ? (
                <Button
                  label={added.has(i) ? 'Added to Plan' : `Add task: ${s.task}`}
                  size="sm"
                  variant="subtle"
                  disabled={added.has(i)}
                  onPress={() => void addTask(i, s.task!)}
                />
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
      {data.focus ? (
        <View className="flex-row items-center gap-2">
          <Text className="flex-1 font-inter text-[13px] text-ng-muted">Focus: {data.focus}</Text>
          <Button label="Use" size="sm" variant="outline" onPress={() => onUseFocus(data.focus)} />
        </View>
      ) : null}
      {error ? <Text className="font-inter text-[13px] text-ng-amber">{error}</Text> : null}
    </Card>
  );
}
