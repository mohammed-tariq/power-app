import React, { useEffect, useState } from 'react';
import { Modal, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { useAutoFocus } from '../../hooks/useAutoFocus';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import DateTimePicker from '@react-native-community/datetimepicker';
import { format } from 'date-fns';

import { useDatabase } from '../../context/DatabaseContext';
import { insertTask } from '../../db/repos';
import type { TaskExpiryKind, TaskPriority, TaskRecurrence } from '../../db/types';
import { ng } from '../../theme/nightGarden';
import { computeDueAt } from '../../utils/taskExpiry';
import { RepeatPicker } from '../../components/RepeatPicker';
import { TimeField } from '../../components/ui/kit';

const WHEN: { kind: Exclude<TaskExpiryKind, 'custom'>; label: string }[] = [
  { kind: null, label: 'Someday' },
  { kind: 'today', label: 'Today' },
  { kind: 'tomorrow', label: 'Tomorrow' },
  { kind: 'weekend', label: 'This weekend' },
];

const PRIORITY: { id: TaskPriority; label: string }[] = [
  { id: 'low', label: 'Low' },
  { id: 'med', label: 'Medium' },
  { id: 'high', label: 'High' },
];

/** v2 "New task" sheet: title, when, priority, repeat. Photos/sketches stay in the full editor. */
export function AddTaskSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const focusRef = useAutoFocus(visible);
  const insets = useSafeAreaInsets();
  const { db, bump } = useDatabase();
  const [title, setTitle] = useState('');
  const [when, setWhen] = useState<TaskExpiryKind>('today');
  const [customDay, setCustomDay] = useState<Date | null>(null);
  const [picking, setPicking] = useState(false);
  const [priority, setPriority] = useState<TaskPriority>('med');
  const [repeat, setRepeat] = useState<TaskRecurrence>('none');
  const [remind, setRemind] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setTitle('');
    setWhen('today');
    setCustomDay(null);
    setPriority('med');
    setRepeat('none');
    setRemind(null);
  }, [visible]);

  const ok = title.trim().length > 0;

  const save = async () => {
    if (!db || !ok) return;
    await insertTask(db, {
      title: title.trim(),
      recurrence: repeat,
      expiry_kind: when,
      due_at: computeDueAt(when, customDay?.getTime()),
      priority,
      remind_time: remind,
    });
    bump();
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" className="flex-1 justify-end">
        <Pressable className="flex-1 bg-black/55" onPress={onClose} accessibilityLabel="Dismiss" />
        <View
          accessibilityViewIsModal
          accessibilityLabel="New task"
          className="gap-4 rounded-t-[28px] border-t border-ng-line bg-ng-card px-5 pt-3"
          style={{ paddingBottom: Math.max(insets.bottom, 16) + 12 }}
        >
          <View className="h-[5px] w-10 self-center rounded-full bg-ng-line-strong" />
          <View className="flex-row items-center justify-between">
            <Text accessibilityRole="header" className="font-display text-xl text-ng-ink">
              New task
            </Text>
            <Pressable onPress={onClose} accessibilityRole="button" className="h-9 justify-center px-2.5">
              <Text className="font-inter-medium text-sm text-ng-muted">Cancel</Text>
            </Pressable>
          </View>

          <View className="gap-1.5">
            <Text nativeID="task-title" className="font-inter text-[13px] text-ng-muted">
              Task
            </Text>
            <TextInput
              ref={focusRef}
              accessibilityLabelledBy="task-title"
              value={title}
              onChangeText={setTitle}
              placeholder="e.g. Renew gym membership"
              placeholderTextColor={ng.faint}
              returnKeyType="done"
              onSubmitEditing={() => void save()}
              className="h-[52px] rounded-[14px] bg-ng-bg px-3.5 font-inter-medium text-base text-ng-ink"
              style={{ borderWidth: 1.5, borderColor: ng.emerald }}
            />
          </View>

          <View className="gap-2">
            <Text className="font-inter text-[13px] text-ng-muted">When</Text>
            <View className="flex-row flex-wrap gap-2">
              {WHEN.map((w) => (
                <Pill key={w.label} label={w.label} on={when === w.kind} onPress={() => setWhen(w.kind)} />
              ))}
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: when === 'custom' }}
                onPress={() => setPicking(true)}
                className={`h-[38px] justify-center rounded-xl px-3.5 ${
                  when === 'custom' ? 'bg-ng-emerald' : 'border border-dashed border-ng-line-strong'
                }`}
              >
                <Text className={`font-inter-medium text-[13px] ${when === 'custom' ? 'text-ng-bg' : 'text-ng-muted'}`}>
                  {when === 'custom' && customDay ? format(customDay, 'EEE d MMM') : 'Pick date'}
                </Text>
              </Pressable>
            </View>
          </View>

          <View className="gap-2">
            <Text className="font-inter text-[13px] text-ng-muted">Priority</Text>
            <View className="flex-row gap-2">
              {PRIORITY.map((p) => {
                const on = priority === p.id;
                const onBg = p.id === 'high' ? 'bg-ng-amber' : 'bg-ng-emerald';
                return (
                  <Pressable
                    key={p.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    onPress={() => setPriority(p.id)}
                    className={`h-[42px] flex-1 items-center justify-center rounded-xl ${on ? onBg : 'border border-ng-line bg-ng-bg'}`}
                  >
                    <Text
                      className={`text-[13px] ${on ? 'font-inter-semibold' : 'font-inter-medium'} ${
                        on ? (p.id === 'high' ? 'text-ng-amber-ink' : 'text-ng-bg') : 'text-ng-ink'
                      }`}
                    >
                      {p.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View className="gap-2">
            <Text className="font-inter text-[13px] text-ng-muted">Repeat</Text>
            <RepeatPicker value={repeat} onChange={(v) => setRepeat(v as TaskRecurrence)} start={new Date(computeDueAt(when, customDay?.getTime()) ?? Date.now())} />
          </View>

          <TimeField label="Remind me" value={remind} onChange={setRemind} />

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !ok }}
            disabled={!ok}
            onPress={() => void save()}
            className={`h-14 items-center justify-center rounded-2xl ${ok ? 'bg-ng-emerald' : 'bg-ng-line'}`}
          >
            <Text className={`font-inter-semibold text-base ${ok ? "text-ng-bg" : "text-ng-muted"}`}>Add task</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      {picking ? (
        <DateTimePicker
          value={customDay ?? new Date()}
          mode="date"
          minimumDate={new Date()}
          onChange={(e, d) => {
            setPicking(false);
            if (e.type === 'set' && d) {
              setCustomDay(d);
              setWhen('custom');
            }
          }}
        />
      ) : null}
    </Modal>
  );
}

function Pill({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      className={`h-[38px] justify-center rounded-xl px-3.5 ${on ? 'bg-ng-emerald' : 'border border-ng-line bg-ng-bg'}`}
    >
      <Text className={`text-[13px] ${on ? 'font-inter-semibold text-ng-bg' : 'font-inter-medium text-ng-ink'}`}>{label}</Text>
    </Pressable>
  );
}
