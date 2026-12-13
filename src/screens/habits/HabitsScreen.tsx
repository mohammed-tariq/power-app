import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { format } from 'date-fns';

import { showAlert } from '../../components/Dialog';
import { Button, Card, Muted, Screen } from '../../components/ui';
import { Field, Sheet, StackHeader } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { deleteHabit, getHabits, insertHabit, recordHabitRelapse } from '../../db/repos';
import type { HabitMode, HabitRow } from '../../db/types';
import { ng } from '../../theme/nightGarden';
import { Pill } from '../journey/JourneyToday';

/**
 * Manage habits: the list, add one, remove one. Ticking happens on Plan › Habits; a habit you're
 * quitting can be started again from today after a slip.
 */
export function HabitsScreen() {
  const { db, ready, revision, bump } = useDatabase();
  const [rows, setRows] = useState<HabitRow[]>([]);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [why, setWhy] = useState('');
  const [mode, setMode] = useState<HabitMode>('streak');
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (db) setRows(await getHabits(db));
  }, [db]);

  useEffect(() => {
    if (ready && db) void refresh();
  }, [ready, db, revision, refresh]);

  const add = async () => {
    if (!db) return;
    if (!title.trim()) return setError('Name your habit');
    await insertHabit(db, { title: title.trim(), mode, description: why.trim() || null });
    setTitle('');
    setWhy('');
    setMode('streak');
    setAdding(false);
    bump();
  };

  const remove = (h: HabitRow) => {
    if (!db) return;
    showAlert(`Remove "${h.title}"?`, 'Its history goes with it.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          await deleteHabit(db, h.id);
          bump();
        },
      },
    ]);
  };

  const startAgain = (h: HabitRow) => {
    if (!db) return;
    showAlert('Start again from today?', 'The count restarts today. Nothing else changes.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Start again',
        onPress: async () => {
          await recordHabitRelapse(db, h.id);
          bump();
        },
      },
    ]);
  };

  return (
    <Screen withNav={false}>
      <StackHeader title="Manage habits" subtitle="Tick them on Plan › Habits" />
      <Card style={{ gap: 0, paddingVertical: 6 }}>
        {rows.length === 0 ? <Muted className="py-3">No habits yet.</Muted> : null}
        {rows.map((h, i) => {
          const quit = h.mode === 'break_bad';
          const since = h.current_streak_started_at ?? h.created_at;
          return (
            <View key={h.id} className="gap-1 py-3" style={{ borderTopWidth: i === 0 ? 0 : 1, borderTopColor: ng.line }}>
              <View className="flex-row items-center gap-2">
                <Text className="flex-1 font-inter-semibold text-[15px] text-ng-ink">{h.title}</Text>
                <Text className="font-inter text-[11.5px] text-ng-faint">{quit ? `Quitting · since ${format(new Date(since), 'd MMM')}` : 'Daily'}</Text>
              </View>
              {h.description ? <Muted className="text-[12.5px]">{h.description}</Muted> : null}
              <View className="flex-row gap-4 pt-1">
                {quit ? (
                  <Pressable accessibilityRole="button" onPress={() => startAgain(h)} hitSlop={6}>
                    <Text className="font-inter text-[12.5px] text-ng-muted">Start again from today</Text>
                  </Pressable>
                ) : null}
                <Pressable accessibilityRole="button" onPress={() => remove(h)} hitSlop={6}>
                  <Text className="font-inter text-[12.5px] text-ng-faint">Remove</Text>
                </Pressable>
              </View>
            </View>
          );
        })}
      </Card>
      <Button label="Add a habit" variant="subtle" onPress={() => (setAdding(true), setError(null))} />

      <Sheet visible={adding} onClose={() => setAdding(false)}>
        <Text className="font-display text-2xl text-ng-ink">New habit</Text>
        <Field label="Habit" value={title} onChangeText={(t) => (setTitle(t), setError(null))} placeholder="Read 20 minutes" />
        <Field label="Why (optional)" value={why} onChangeText={setWhy} placeholder="12 books this year" />
        <View className="flex-row gap-2">
          <Pill label="Do it daily" on={mode === 'streak'} onPress={() => setMode('streak')} />
          <Pill label="Quit it" on={mode === 'break_bad'} onPress={() => setMode('break_bad')} />
        </View>
        {error ? <Text className="font-inter text-[13px] text-ng-danger">{error}</Text> : null}
        <Button label="Add" onPress={() => void add()} />
      </Sheet>
    </Screen>
  );
}
