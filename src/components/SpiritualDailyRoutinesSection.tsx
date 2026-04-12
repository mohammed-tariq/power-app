import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Modal, Pressable, Text, TextInput, View } from 'react-native';
import { format } from 'date-fns';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { useDatabase } from '../context/DatabaseContext';
import {
  adjustSpiritualCount,
  deleteSpiritualRoutine,
  getSpiritualRoutinesWithToday,
  insertSpiritualRoutine,
  type SpiritualRoutineWithToday,
  toggleSpiritualOnce,
  updateSpiritualRoutine,
} from '../db/spiritualRoutineRepos';
import type { SpiritualRoutineMode } from '../db/types';
import { useTheme } from '../context/ThemeContext';

type Props = { focusTick: number };

/**
 * Repeating daily spiritual habits (no end date): once per day or count toward a daily target.
 */
export function SpiritualDailyRoutinesSection({ focusTick }: Props) {
  const insets = useSafeAreaInsets();
  const { db, ready, revision, bump } = useDatabase();
  const { isDark } = useTheme();

  const [rows, setRows] = useState<SpiritualRoutineWithToday[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formMode, setFormMode] = useState<SpiritualRoutineMode>('once');
  const [formTarget, setFormTarget] = useState('3');

  /** Tracks last loaded calendar day so we can detect midnight / resume and reload. */
  const calendarDayRef = useRef(format(new Date(), 'yyyy-MM-dd'));

  const card = `${isDark ? 'border-dink-muted/30 bg-dsurface-card' : 'border-ink-faint/15 bg-white'} rounded-3xl border p-5 shadow-sm`;
  const muted = isDark ? 'text-dink-muted' : 'text-ink-muted';
  const main = isDark ? 'text-dink' : 'text-ink';
  const accentLabel = isDark ? 'text-accent-soft' : 'text-accent';

  const load = useCallback(async () => {
    if (!db) return;
    const today = format(new Date(), 'yyyy-MM-dd');
    calendarDayRef.current = today;
    setRows(await getSpiritualRoutinesWithToday(db, today));
  }, [db]);

  useEffect(() => {
    const onMaybeNewDay = () => {
      const now = format(new Date(), 'yyyy-MM-dd');
      if (now !== calendarDayRef.current) {
        calendarDayRef.current = now;
        void load();
      }
    };
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') onMaybeNewDay();
    });
    const interval = setInterval(onMaybeNewDay, 60_000);
    return () => {
      sub.remove();
      clearInterval(interval);
    };
  }, [load]);

  useEffect(() => {
    if (ready && db) void load();
  }, [ready, db, revision, load, focusTick]);

  const openNew = () => {
    setEditingId(null);
    setFormTitle('');
    setFormMode('once');
    setFormTarget('3');
    setModalOpen(true);
  };

  const openEdit = (r: SpiritualRoutineWithToday) => {
    setEditingId(r.id);
    setFormTitle(r.title);
    setFormMode(r.mode);
    setFormTarget(String(r.mode === 'count' ? r.target_per_day : 3));
    setModalOpen(true);
  };

  const saveForm = async () => {
    if (!db || !formTitle.trim()) {
      Alert.alert('Title', 'Please enter a name for this habit.');
      return;
    }
    const targetNum = parseInt(formTarget, 10);
    if (formMode === 'count' && (Number.isNaN(targetNum) || targetNum < 2)) {
      Alert.alert('Count', 'Enter a daily target of at least 2.');
      return;
    }
    if (editingId) {
      await updateSpiritualRoutine(db, editingId, {
        title: formTitle.trim(),
        mode: formMode,
        target_per_day: formMode === 'once' ? 1 : targetNum,
      });
    } else {
      await insertSpiritualRoutine(db, {
        title: formTitle.trim(),
        mode: formMode,
        target_per_day: formMode === 'once' ? 1 : targetNum,
      });
    }
    bump();
    setModalOpen(false);
  };

  const confirmDelete = (r: SpiritualRoutineWithToday) => {
    Alert.alert('Remove habit?', `"${r.title}" will be removed from your list.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          if (!db) return;
          await deleteSpiritualRoutine(db, r.id);
          bump();
        },
      },
    ]);
  };

  const onToggleOnce = async (r: SpiritualRoutineWithToday) => {
    if (!db) return;
    const todayKey = format(new Date(), 'yyyy-MM-dd');
    await toggleSpiritualOnce(db, r.id, todayKey);
    bump();
  };

  const onDelta = async (r: SpiritualRoutineWithToday, delta: number) => {
    if (!db) return;
    const todayKey = format(new Date(), 'yyyy-MM-dd');
    await adjustSpiritualCount(db, r.id, todayKey, delta, r.target_per_day);
    bump();
  };

  const done = (r: SpiritualRoutineWithToday) =>
    r.mode === 'once' ? r.today_done >= 1 : r.today_done >= r.target_per_day;

  return (
    <>
      <View className={card}>
        <View className="flex-row items-start justify-between gap-3">
          <View className="min-w-0 flex-1">
            <Text className={`text-xs font-semibold uppercase tracking-wider ${accentLabel}`}>
              Daily spiritual habits
            </Text>
            <Text className={`mt-2 text-base font-medium leading-6 ${main}`}>
              Qur’an, dhikr, adhkar — no end date. Each day is fresh: done or not, or build up to a count.
            </Text>
            <Text className={`mt-2 text-sm leading-5 ${muted}`}>
              Today · {format(new Date(), 'EEE, MMM d')}
            </Text>
          </View>
        </View>

        {rows.length === 0 ? (
          <Text className={`mt-4 text-sm ${muted}`}>No habits yet — add one you want to track every day.</Text>
        ) : (
          <View className="mt-4 gap-3">
            {rows.map((r) => (
              <View
                key={r.id}
                className={`rounded-2xl border p-3 ${
                  isDark ? 'border-dink-muted/25 bg-dsurface' : 'border-ink-faint/15 bg-surface-muted'
                }`}
              >
                <View className="flex-row items-start justify-between gap-2">
                  <View className="min-w-0 flex-1">
                    <Text className={`text-base font-semibold ${main}`}>{r.title}</Text>
                    <Text className={`mt-0.5 text-xs ${muted}`}>
                      {r.mode === 'once' ? 'Once today' : `Up to ${r.target_per_day}× today`}
                    </Text>
                  </View>
                  <View className="flex-row gap-1">
                    <Pressable onPress={() => openEdit(r)} hitSlop={8} className="p-1.5">
                      <Ionicons name="pencil-outline" size={18} color={isDark ? '#A39E97' : '#6B6560'} />
                    </Pressable>
                    <Pressable onPress={() => confirmDelete(r)} hitSlop={8} className="p-1.5">
                      <Ionicons name="trash-outline" size={18} color="#C1121F" />
                    </Pressable>
                  </View>
                </View>

                {r.mode === 'once' ? (
                  <Pressable
                    onPress={() => void onToggleOnce(r)}
                    className={`mt-3 flex-row items-center justify-center gap-2 rounded-xl py-3 ${
                      done(r)
                        ? 'bg-accent'
                        : isDark
                          ? 'border border-dink-muted/30 bg-dsurface-muted'
                          : 'border border-ink-faint/20 bg-white'
                    }`}
                  >
                    <Ionicons
                      name={done(r) ? 'checkmark-circle' : 'ellipse-outline'}
                      size={22}
                      color={done(r) ? '#fff' : '#2D6A4F'}
                    />
                    <Text
                      className={`text-sm font-semibold ${done(r) ? 'text-white' : isDark ? 'text-dink' : 'text-ink'}`}
                    >
                      {done(r) ? 'Done today' : 'Mark done'}
                    </Text>
                  </Pressable>
                ) : (
                  <View className="mt-3 flex-row items-center justify-between gap-3">
                    <Pressable
                      onPress={() => void onDelta(r, -1)}
                      disabled={r.today_done <= 0}
                      className={`h-11 w-11 items-center justify-center rounded-xl ${
                        r.today_done <= 0 ? 'opacity-40' : ''
                      } ${isDark ? 'bg-dsurface-muted' : 'bg-white'}`}
                    >
                      <Ionicons name="remove" size={22} color="#1B4332" />
                    </Pressable>
                    <View className="flex-1 items-center">
                      <Text className={`text-2xl font-bold tabular-nums ${main}`}>
                        {r.today_done} / {r.target_per_day}
                      </Text>
                      <Text className={`text-xs ${muted}`}>progress today</Text>
                    </View>
                    <Pressable
                      onPress={() => void onDelta(r, 1)}
                      disabled={r.today_done >= r.target_per_day}
                      className={`h-11 w-11 items-center justify-center rounded-xl ${
                        r.today_done >= r.target_per_day ? 'opacity-40' : ''
                      } ${isDark ? 'bg-dsurface-muted' : 'bg-white'}`}
                    >
                      <Ionicons name="add" size={22} color="#1B4332" />
                    </Pressable>
                  </View>
                )}
              </View>
            ))}
          </View>
        )}

        <Pressable
          onPress={openNew}
          className={`mt-4 flex-row items-center justify-center gap-2 rounded-2xl border border-dashed py-3 active:opacity-80 ${
            isDark ? 'border-dink-muted/40 bg-dsurface-muted/50' : 'border-ink-faint/30 bg-surface-muted/80'
          }`}
        >
          <Ionicons name="add-circle-outline" size={22} color="#2D6A4F" />
          <Text className="text-sm font-semibold text-accent-dark dark:text-accent-soft">Add spiritual habit</Text>
        </Pressable>
      </View>

      <Modal visible={modalOpen} animationType="slide" transparent onRequestClose={() => setModalOpen(false)}>
        <View className="flex-1 justify-end">
          <Pressable className="absolute inset-0 bg-black/50" onPress={() => setModalOpen(false)} />
          <View
            className={`rounded-t-3xl border-t border-ink-faint/15 px-5 pt-4 ${
              isDark ? 'bg-dsurface-card' : 'bg-white'
            }`}
            style={{ paddingBottom: Math.max(insets.bottom, 16) }}
          >
            <Text className={`text-lg font-semibold ${main}`}>{editingId ? 'Edit habit' : 'New spiritual habit'}</Text>
            <Text className={`mt-1 text-sm ${muted}`}>
              Repeats every day — no finish line. Track if you did it once, or how many times toward a daily number.
            </Text>

            <Text className={`mb-1 mt-4 text-xs font-semibold uppercase ${muted}`}>Name</Text>
            <TextInput
              value={formTitle}
              onChangeText={setFormTitle}
              placeholder="e.g. Read Qur’an, Morning adhkar"
              placeholderTextColor="#A39E97"
              className={`rounded-2xl border px-4 py-3 text-base ${main} ${
                isDark ? 'border-dink-muted/30 bg-dsurface' : 'border-ink-faint/25 bg-white'
              }`}
            />

            <Text className={`mb-2 mt-4 text-xs font-semibold uppercase ${muted}`}>How to track today</Text>
            <View className="flex-row gap-2">
              <Pressable
                onPress={() => setFormMode('once')}
                className={`flex-1 items-center rounded-2xl py-3 ${
                  formMode === 'once' ? 'bg-accent' : isDark ? 'bg-dsurface-muted' : 'bg-surface-muted'
                }`}
              >
                <Text className={`text-sm font-semibold ${formMode === 'once' ? 'text-white' : muted}`}>
                  Once today
                </Text>
                <Text className={`mt-0.5 text-center text-xs ${formMode === 'once' ? 'text-white/90' : muted}`}>
                  Done or not
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setFormMode('count')}
                className={`flex-1 items-center rounded-2xl py-3 ${
                  formMode === 'count' ? 'bg-accent' : isDark ? 'bg-dsurface-muted' : 'bg-surface-muted'
                }`}
              >
                <Text className={`text-sm font-semibold ${formMode === 'count' ? 'text-white' : muted}`}>
                  Count
                </Text>
                <Text className={`mt-0.5 text-center text-xs ${formMode === 'count' ? 'text-white/90' : muted}`}>
                  N times / day
                </Text>
              </Pressable>
            </View>

            {formMode === 'count' ? (
              <>
                <Text className={`mb-1 mt-4 text-xs font-semibold uppercase ${muted}`}>Times per day (goal)</Text>
                <TextInput
                  value={formTarget}
                  onChangeText={setFormTarget}
                  keyboardType="number-pad"
                  placeholder="3"
                  placeholderTextColor="#A39E97"
                  className={`rounded-2xl border px-4 py-3 text-base ${main} ${
                    isDark ? 'border-dink-muted/30 bg-dsurface' : 'border-ink-faint/25 bg-white'
                  }`}
                />
              </>
            ) : null}

            <View className="mt-6 flex-row justify-end gap-3">
              <Pressable onPress={() => setModalOpen(false)} className="rounded-xl px-4 py-3">
                <Text className={`text-base ${muted}`}>Cancel</Text>
              </Pressable>
              <Pressable onPress={() => void saveForm()} className="rounded-xl bg-accent px-5 py-3 active:opacity-90">
                <Text className="text-base font-semibold text-white">Save</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}
