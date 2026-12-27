import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { showAlert } from '../../components/Dialog';
import { Button, Card, Muted } from '../../components/ui';
import { Field, Sheet } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { addLadderItem, editLadderItem, removeLadderItem, type ItemPatch } from '../../db/ladderRepos';
import { CAMPS, needOf } from '../../journey/engine';
import type { Cadence, ItemNeed, JourneyItemRow, WeekTarget } from '../../journey/types';
import { fonts, ng } from '../../theme/nightGarden';
import { Pill } from './JourneyToday';

const PREFIX = /^(Daily|Night|This week|Weekly|Monthly): /;
const PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const KIND_MARK: Record<JourneyItemRow['kind'], string> = { line: '▬', rhythm: '↻', milestone: '◇' };

/** The whole ladder in edit mode: ✎ on every line and task, and "+ Add a task" under each level. */
export function LadderEditList({
  items,
  camp,
  color,
  onEdit,
  onAdd,
}: {
  items: JourneyItemRow[];
  camp: number;
  color: string;
  onEdit: (item: JourneyItemRow) => void;
  onAdd: (level: number) => void;
}) {
  return (
    <>
      {Array.from({ length: CAMPS }, (_, i) => i + 1).map((lvl) => {
        const at = items.filter((it) => it.level === lvl).sort((a, b) => a.sort_order - b.sort_order);
        return (
          <Card key={lvl} style={{ gap: 0, paddingVertical: 12 }}>
            <Text className="pb-1 font-inter-semibold text-[11px]" style={{ color: lvl === camp ? ng.amber : ng.muted, letterSpacing: 0.6 }}>
              LEVEL {lvl}
              {lvl === camp ? " · YOU'RE HERE" : ''}
            </Text>
            {at.map((it, k) => (
              <Pressable
                key={it.id}
                accessibilityRole="button"
                accessibilityLabel={`Edit: ${it.text}`}
                onPress={() => onEdit(it)}
                className="flex-row items-start gap-2 py-2"
                style={{ borderTopWidth: k === 0 ? 0 : 1, borderTopColor: ng.line }}
              >
                <Text style={{ color: it.kind === 'line' ? color : ng.muted, fontSize: 12, width: 14 }}>{KIND_MARK[it.kind]}</Text>
                <View className="flex-1">
                  <Text className={`font-inter text-[13.5px] ${it.done_at ? 'text-ng-faint line-through' : 'text-ng-ink'}`}>{it.text.replace(PREFIX, '')}</Text>
                  {it.hard ? <Muted className="text-[11.5px]">Hard: {it.hard}</Muted> : null}
                </View>
                <Text className="font-inter text-[13px] text-ng-faint">✎</Text>
              </Pressable>
            ))}
            <Pressable accessibilityRole="button" onPress={() => onAdd(lvl)} hitSlop={6} className="pt-2">
              <Text className="font-inter-semibold text-[12.5px] text-ng-emerald">+ Add a task to Level {lvl}</Text>
            </Pressable>
          </Card>
        );
      })}
      <Muted className="text-center text-xs">▬ the line that counts · ↻ a rhythm · ◇ a task to do once</Muted>
    </>
  );
}

function Stepper({ value, onChange, min = 0, label }: { value: number; onChange: (n: number) => void; min?: number; label: string }) {
  const box = 'h-[32px] w-[32px] items-center justify-center rounded-[10px] border border-ng-line-strong';
  return (
    <View className="flex-row items-center gap-2.5">
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: one fewer`} onPress={() => onChange(Math.max(min, value - 1))} className={box}>
        <Text className="font-inter-semibold text-[16px] text-ng-ink">−</Text>
      </Pressable>
      <Text className="w-6 text-center font-display text-lg text-ng-ink">{value}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: one more`} onPress={() => onChange(value + 1)} className={box}>
        <Text className="font-inter-semibold text-[16px] text-ng-ink">+</Text>
      </Pressable>
    </View>
  );
}

/** Words, the numbers that count, and the camp: one sheet for any line or task. */
export function ItemEditSheet({ item, cadence, onClose }: { item: JourneyItemRow | null; cadence: Cadence; onClose: () => void }) {
  const { db, bump } = useDatabase();
  const [text, setText] = useState('');
  const [hard, setHard] = useState('');
  const [need, setNeed] = useState<ItemNeed>({});
  const [level, setLevel] = useState(1);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;
    setText(item.text.replace(PREFIX, ''));
    setHard(item.hard ?? '');
    setNeed(needOf(item));
    setLevel(item.level);
    setError(null);
  }, [item]);

  if (!item) return null;
  const prefix = item.text.match(PREFIX)?.[0] ?? '';
  const original = needOf(item);
  const isLine = item.kind === 'line';
  const setTarget = (i: number, t: Partial<WeekTarget>) => setNeed((n) => ({ ...n, targets: n.targets!.map((x, k) => (k === i ? { ...x, ...t } : x)) }));

  const save = async () => {
    if (!db) return;
    if (!text.trim()) return setError('Write what it is');
    const patch: ItemPatch = { text: prefix + text.trim(), level };
    const changes: string[] = [];
    if (patch.text !== item.text) changes.push('wording');
    if (isLine) {
      patch.hard = hard.trim() || null;
      if (patch.hard !== item.hard) changes.push(`hard-${cadence === 'night' ? 'day' : 'week'} version`);
      if (JSON.stringify(need) !== JSON.stringify(original)) {
        patch.need_json = JSON.stringify(need);
        if (need.maxCigs !== original.maxCigs) changes.push(`cigarette limit ${original.maxCigs} → ${need.maxCigs}`);
        if (JSON.stringify(need.prayers) !== JSON.stringify(original.prayers) || need.onTime !== original.onTime) changes.push('prayers');
        if (JSON.stringify(need.targets) !== JSON.stringify(original.targets) || need.count !== original.count || need.hardCount !== original.hardCount)
          changes.push('weekly counts');
      }
    }
    if (level !== item.level) changes.push(`level ${item.level} → ${level}`);
    const what = isLine ? 'line' : item.kind === 'rhythm' ? 'rhythm' : 'task';
    await editLadderItem(db, item, patch, `Level ${item.level} ${what}: ${changes.join(', ') || 'edited'}`);
    bump();
    onClose();
  };

  const remove = () => {
    if (!db) return;
    showAlert('Remove from the ladder?', 'You can undo it from Ladder history.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          await removeLadderItem(db, item);
          bump();
          onClose();
        },
      },
    ]);
  };

  return (
    <Sheet visible={!!item} onClose={onClose}>
      <Text className="font-display text-xl text-ng-ink">
        Level {item.level} · {isLine ? (cadence === 'night' ? 'nightly line' : 'weekly line') : item.kind === 'rhythm' ? 'rhythm' : 'task'}
      </Text>
      <Field label={isLine ? (cadence === 'night' ? 'What counts each night' : 'What counts each week') : 'What it is'} value={text} onChangeText={(t) => (setText(t), setError(null))} multiline />
      {isLine ? (
        <Field label={cadence === 'night' ? 'Hard-day version' : 'Hard-week version'} value={hard} onChangeText={setHard} placeholder="Optional" />
      ) : null}

      {isLine && need.maxCigs !== undefined ? (
        <View className="flex-row items-center justify-between">
          <Text className="font-inter text-[13px] text-ng-muted">Cigarette limit a night</Text>
          <Stepper label="Cigarette limit" value={need.maxCigs} onChange={(n) => setNeed((x) => ({ ...x, maxCigs: n }))} />
        </View>
      ) : null}

      {isLine && need.prayers ? (
        <View className="gap-2">
          <Text className="font-inter text-[13px] text-ng-muted">Prayers that count tonight</Text>
          <View className="flex-row flex-wrap gap-1.5">
            {PRAYERS.map((p) => (
              <Pill
                key={p}
                label={cap(p)}
                on={need.prayers!.includes(p)}
                onPress={() =>
                  setNeed((x) => {
                    const on = x.prayers!.includes(p);
                    return { ...x, prayers: on ? x.prayers!.filter((q) => q !== p) : PRAYERS.filter((q) => q === p || x.prayers!.includes(q)) };
                  })
                }
              />
            ))}
          </View>
          <Pill label={need.onTime ? 'On time ✓' : 'On time not needed'} on={!!need.onTime} onPress={() => setNeed((x) => ({ ...x, onTime: !x.onTime }))} />
        </View>
      ) : null}

      {isLine && need.targets?.length ? (
        <View className="gap-2.5">
          <Text className="font-inter text-[13px] text-ng-muted">Each week</Text>
          {need.targets.map((t, i) => (
            <View key={t.key} className="gap-1.5 rounded-2xl border border-ng-line p-3">
              <Text className="font-inter-semibold text-[13.5px] text-ng-ink">{t.label}</Text>
              <View className="flex-row items-center justify-between">
                <Muted className="text-xs">Times a week</Muted>
                <Stepper label={`${t.label} a week`} value={t.count} min={1} onChange={(n) => setTarget(i, { count: n, hard: Math.min(t.hard, n) })} />
              </View>
              <View className="flex-row items-center justify-between">
                <Muted className="text-xs">In a hard week</Muted>
                <Stepper label={`${t.label} in a hard week`} value={t.hard} onChange={(n) => setTarget(i, { hard: Math.min(n, t.count) })} />
              </View>
            </View>
          ))}
        </View>
      ) : isLine && need.count !== undefined ? (
        <View className="gap-2">
          <View className="flex-row items-center justify-between">
            <Text className="font-inter text-[13px] text-ng-muted">Times a week</Text>
            <Stepper label="Times a week" value={need.count} min={1} onChange={(n) => setNeed((x) => ({ ...x, count: n, hardCount: Math.min(x.hardCount ?? n, n) }))} />
          </View>
          <View className="flex-row items-center justify-between">
            <Text className="font-inter text-[13px] text-ng-muted">In a hard week</Text>
            <Stepper label="In a hard week" value={need.hardCount ?? 0} onChange={(n) => setNeed((x) => ({ ...x, hardCount: Math.min(n, x.count ?? n) }))} />
          </View>
        </View>
      ) : null}

      <Text className="font-inter text-[13px] text-ng-muted">Level</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {Array.from({ length: CAMPS }, (_, i) => i + 1).map((n) => (
          <Pressable
            key={n}
            accessibilityRole="radio"
            accessibilityState={{ selected: level === n }}
            onPress={() => setLevel(n)}
            className="h-9 w-9 items-center justify-center rounded-[10px]"
            style={{ borderWidth: 1, borderColor: level === n ? ng.ink : ng.lineStrong, backgroundColor: level === n ? ng.ink : 'transparent' }}
          >
            <Text style={{ fontFamily: fonts.interSemibold, fontSize: 13, color: level === n ? ng.bg : ng.muted }}>{n}</Text>
          </Pressable>
        ))}
      </ScrollView>

      {error ? <Text className="font-inter text-[13px] text-ng-danger">{error}</Text> : null}
      <Button label="Save change" onPress={() => void save()} />
      <Pressable accessibilityRole="button" onPress={remove} hitSlop={6} className="items-center py-1">
        <Text className="font-inter text-[13px] text-ng-faint">Remove from the ladder</Text>
      </Pressable>
    </Sheet>
  );
}

/** A new task to do once at a camp. */
export function AddItemSheet({ area, level, onClose }: { area: JourneyItemRow['area']; level: number | null; onClose: () => void }) {
  const { db, bump } = useDatabase();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (level != null) {
      setText('');
      setError(null);
    }
  }, [level]);
  const add = async () => {
    if (!db || level == null) return;
    if (!text.trim()) return setError('Write the task');
    await addLadderItem(db, area, level, 'milestone', text.trim());
    bump();
    onClose();
  };
  return (
    <Sheet visible={level != null} onClose={onClose}>
      <Text className="font-display text-xl text-ng-ink">New task · Level {level}</Text>
      <Field label="Task" value={text} onChangeText={(t) => (setText(t), setError(null))} placeholder="Book the physio follow-up" autoFocus />
      <Muted className="text-xs">A task is done once. It shows in Journey's to-dos when you reach its level.</Muted>
      {error ? <Text className="font-inter text-[13px] text-ng-danger">{error}</Text> : null}
      <Button label="Add task" onPress={() => void add()} />
    </Sheet>
  );
}
