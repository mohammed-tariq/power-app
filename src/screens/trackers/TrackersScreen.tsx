import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { format } from 'date-fns';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { useDatabase } from '../../context/DatabaseContext';
import { useTheme } from '../../context/ThemeContext';
import {
  deleteTracker,
  getTrackerLog,
  getTrackers,
  insertTracker,
  upsertTrackerLog,
} from '../../db/repos';
import type { TrackerKind, TrackerRow } from '../../db/types';

const kindLabel: Record<TrackerKind, string> = {
  boolean: 'Single tick',
  progress: 'Progress (0–100)',
  count: 'Count / reps',
};

export function TrackersScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const { isDark } = useTheme();
  const { db, ready, revision, bump } = useDatabase();
  const [trackers, setTrackers] = useState<TrackerRow[]>([]);
  const [modal, setModal] = useState(false);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<TrackerKind>('boolean');
  const [target, setTarget] = useState('');

  const today = format(new Date(), 'yyyy-MM-dd');

  const [values, setValues] = useState<Record<string, string>>({});

  const refresh = useCallback(async () => {
    if (!db) return;
    const rows = await getTrackers(db);
    setTrackers(rows);
    const next: Record<string, string> = {};
    for (const t of rows) {
      const log = await getTrackerLog(db, t.id, today);
      if (log) next[t.id] = String(log.value);
      else next[t.id] = t.kind === 'boolean' ? '0' : '';
    }
    setValues(next);
  }, [db, today]);

  useEffect(() => {
    if (ready && db) void refresh();
  }, [ready, db, revision, refresh]);

  const persistValue = async (tracker: TrackerRow, raw: string) => {
    if (!db) return;
    let v = parseFloat(raw);
    if (Number.isNaN(v)) v = 0;
    if (tracker.kind === 'boolean') v = v > 0 ? 1 : 0;
    if (tracker.kind === 'progress') v = Math.min(100, Math.max(0, v));
    await upsertTrackerLog(db, tracker.id, today, v);
    bump();
  };

  const addTracker = async () => {
    if (!db || !title.trim()) {
      Alert.alert('Add a name for this tracker');
      return;
    }
    let targetValue: number | null = null;
    if (kind === 'count' || kind === 'progress') {
      const p = parseFloat(target.replace(',', '.'));
      targetValue = Number.isNaN(p) ? null : p;
    }
    await insertTracker(db, {
      title: title.trim(),
      kind,
      target_value: targetValue,
    });
    setTitle('');
    setTarget('');
    setModal(false);
    bump();
  };

  const canBack = navigation.canGoBack();

  return (
    <View className="flex-1 bg-surface dark:bg-dsurface" style={{ paddingTop: insets.top + 8 }}>
      <View className="flex-row items-center justify-between px-3 pb-3">
        {canBack ? (
          <Pressable onPress={() => navigation.goBack()} className="p-2" hitSlop={8}>
            <Ionicons name="chevron-back" size={28} color={isDark ? '#F3F2EE' : '#1C1B19'} />
          </Pressable>
        ) : (
          <View className="w-10" />
        )}
        <View className="min-w-0 flex-1 px-2">
          <Text className="text-2xl font-semibold text-ink dark:text-dink">Trackers</Text>
          <Text className="text-sm text-ink-muted dark:text-dink-muted">
            Prayer, water, reading — your way
          </Text>
        </View>
        <Pressable
          onPress={() => setModal(true)}
          className="h-11 w-11 items-center justify-center rounded-full bg-accent active:opacity-80"
        >
          <Ionicons name="add" size={26} color="#fff" />
        </Pressable>
      </View>

      <ScrollView
        className="flex-1 px-5"
        contentContainerStyle={{ paddingBottom: insets.bottom + 32, gap: 12 }}
      >
        {trackers.length === 0 ? (
          <Text className="mt-10 text-center text-ink-muted">
            Create a tracker for Namaz, steps, or any daily metric.
          </Text>
        ) : null}
        {trackers.map((t) => (
          <View key={t.id} className="rounded-2xl border border-ink-faint/20 bg-white p-4">
            <View className="flex-row items-start justify-between">
              <View className="min-w-0 flex-1 pr-2">
                <Text className="text-base font-semibold text-ink">{t.title}</Text>
                <Text className="mt-1 text-xs text-ink-muted">{kindLabel[t.kind]}</Text>
              </View>
              <Pressable
                onPress={() => {
                  Alert.alert('Delete tracker?', undefined, [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Delete',
                      style: 'destructive',
                      onPress: async () => {
                        if (!db) return;
                        await deleteTracker(db, t.id);
                        bump();
                      },
                    },
                  ]);
                }}
              >
                <Ionicons name="trash-outline" size={20} color="#C1121F" />
              </Pressable>
            </View>

            <Text className="mt-3 text-xs uppercase text-ink-faint">Today · {today}</Text>

            {t.kind === 'boolean' ? (
              <Pressable
                onPress={async () => {
                  const cur = parseFloat(values[t.id] || '0') > 0 ? 0 : 1;
                  setValues((s) => ({ ...s, [t.id]: String(cur) }));
                  await persistValue(t, String(cur));
                }}
                className={`mt-3 items-center rounded-2xl py-4 ${
                  parseFloat(values[t.id] || '0') > 0 ? 'bg-accent' : 'border border-ink-faint/30 bg-surface-muted'
                }`}
              >
                <Text
                  className={`text-base font-semibold ${
                    parseFloat(values[t.id] || '0') > 0 ? 'text-white' : 'text-ink-muted'
                  }`}
                >
                  {parseFloat(values[t.id] || '0') > 0 ? 'Completed' : 'Mark done'}
                </Text>
              </Pressable>
            ) : null}

            {t.kind === 'progress' ? (
              <View className="mt-3 flex-row items-center gap-3">
                <TextInput
                  value={values[t.id] ?? ''}
                  onChangeText={(x) => setValues((s) => ({ ...s, [t.id]: x }))}
                  onEndEditing={(e) => persistValue(t, e.nativeEvent.text)}
                  keyboardType="decimal-pad"
                  placeholder="0–100"
                  placeholderTextColor="#A39E97"
                  className="flex-1 rounded-2xl border border-ink-faint/25 bg-surface-muted px-4 py-3 text-base text-ink"
                />
                <Text className="text-sm text-ink-muted">%</Text>
              </View>
            ) : null}

            {t.kind === 'count' ? (
              <View className="mt-3 flex-row items-center gap-3">
                <TextInput
                  value={values[t.id] ?? ''}
                  onChangeText={(x) => setValues((s) => ({ ...s, [t.id]: x }))}
                  onEndEditing={(e) => persistValue(t, e.nativeEvent.text)}
                  keyboardType="number-pad"
                  placeholder="Count"
                  placeholderTextColor="#A39E97"
                  className="flex-1 rounded-2xl border border-ink-faint/25 bg-surface-muted px-4 py-3 text-base text-ink"
                />
                {t.target_value != null ? (
                  <Text className="text-sm text-ink-muted">/ {t.target_value} goal</Text>
                ) : null}
              </View>
            ) : null}
          </View>
        ))}
      </ScrollView>

      {modal ? (
        <Pressable
          onPress={() => setModal(false)}
          className="absolute inset-0 justify-end bg-black/40"
        >
          <Pressable
            onPress={(e) => e.stopPropagation()}
            className="rounded-t-3xl bg-white px-5 pt-6"
            style={{ paddingBottom: insets.bottom + 20 }}
          >
            <Text className="text-lg font-semibold text-ink">New tracker</Text>
            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder="e.g. Fajr on time"
              placeholderTextColor="#A39E97"
              className="mt-4 rounded-2xl border border-ink-faint/25 bg-surface px-4 py-3 text-base text-ink"
            />
            <Text className="mb-2 mt-4 text-xs font-semibold uppercase text-ink-muted">Type</Text>
            <View className="gap-2">
              {(['boolean', 'progress', 'count'] as TrackerKind[]).map((k) => (
                <Pressable
                  key={k}
                  onPress={() => setKind(k)}
                  className={`rounded-2xl border py-3 ${
                    kind === k ? 'border-accent bg-accent-soft' : 'border-ink-faint/25 bg-white'
                  }`}
                >
                  <Text
                    className={`text-center text-sm font-medium ${
                      kind === k ? 'text-accent-dark' : 'text-ink-muted'
                    }`}
                  >
                    {kindLabel[k]}
                  </Text>
                </Pressable>
              ))}
            </View>
            {kind !== 'boolean' ? (
              <>
                <Text className="mb-2 mt-4 text-xs font-semibold uppercase text-ink-muted">
                  Target (optional)
                </Text>
                <TextInput
                  value={target}
                  onChangeText={setTarget}
                  keyboardType="decimal-pad"
                  placeholder={kind === 'progress' ? 'e.g. 100' : 'e.g. 8 glasses'}
                  placeholderTextColor="#A39E97"
                  className="rounded-2xl border border-ink-faint/25 bg-surface px-4 py-3 text-base text-ink"
                />
              </>
            ) : null}
            <View className="mt-6 flex-row gap-3">
              <Pressable
                onPress={() => setModal(false)}
                className="flex-1 items-center rounded-2xl border border-ink-faint/25 py-4"
              >
                <Text className="font-semibold text-ink-muted">Cancel</Text>
              </Pressable>
              <Pressable
                onPress={addTracker}
                className="flex-1 items-center rounded-2xl bg-accent py-4 active:opacity-90"
              >
                <Text className="font-semibold text-white">Create</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      ) : null}
    </View>
  );
}
