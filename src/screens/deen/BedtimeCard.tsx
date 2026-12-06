import React, { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Crypto from 'expo-crypto';
import Svg, { Path } from 'react-native-svg';

import { CheckIcon } from '../../components/icons';
import { Button } from '../../components/ui';
import { Field, Sheet } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { getBedtime, saveBedtime, type BedtimeItem } from '../../services/deenLocal';
import { ng } from '../../theme/nightGarden';
import { showAlert } from '../../components/Dialog';

/** "Before sleep" checklist (indigo). Ticks reset daily; long-press an item to edit or remove it. */
export function BedtimeCard() {
  const { revision, bump } = useDatabase();
  const [items, setItems] = useState<BedtimeItem[]>([]);
  const [done, setDone] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<BedtimeItem | null>(null);

  // Reload on every data revision so a list synced from another phone shows up.
  useEffect(() => {
    void getBedtime().then((b) => {
      setItems(b.items);
      setDone(b.done);
    });
  }, [revision]);

  const persist = (nextItems: BedtimeItem[], nextDone: Set<string>) => {
    setItems(nextItems);
    setDone(nextDone);
    // bump() also kicks off a sync, which uploads the list.
    void saveBedtime(nextItems, nextDone).then(bump);
  };

  const toggle = (id: string) => {
    const next = new Set(done);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    persist(items, next);
  };

  const add = () => {
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    persist([...items, { id: Crypto.randomUUID(), text, note: '' }], done);
  };

  const save = (it: BedtimeItem) => {
    persist(
      items.map((x) => (x.id === it.id ? it : x)),
      done,
    );
    setEditing(null);
  };

  const move = (it: BedtimeItem, by: -1 | 1) => {
    const i = items.findIndex((x) => x.id === it.id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= items.length) return;
    const next = items.slice();
    [next[i], next[j]] = [next[j]!, next[i]!];
    persist(next, done);
  };

  const remove = (it: BedtimeItem) => {
    showAlert('Remove item?', it.text, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          const next = new Set(done);
          next.delete(it.id);
          persist(
            items.filter((x) => x.id !== it.id),
            next,
          );
          setEditing(null);
        },
      },
    ]);
  };

  const doneCount = items.filter((i) => done.has(i.id)).length;

  return (
    <LinearGradient
      accessibilityLabel="Before sleep"
      colors={['#161A2A', ng.card]}
      start={{ x: 0, y: 0 }}
      end={{ x: 0.75, y: 1 }}
      style={{ borderRadius: 24, borderWidth: 1, borderColor: ng.nightLine, padding: 16, gap: 10 }}
    >
      <View className="flex-row items-center justify-between">
        <View className="flex-row items-center gap-2">
          <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={ng.night} strokeWidth={1.8} strokeLinejoin="round">
            <Path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
          </Svg>
          <Text accessibilityRole="header" className="font-inter-semibold text-[15px] text-ng-ink">
            Before sleep
          </Text>
        </View>
        <Text className="font-inter-semibold text-xs text-ng-night">
          {doneCount} of {items.length} · after Isha
        </Text>
      </View>

      {items.map((it) => {
        const on = done.has(it.id);
        return (
          <Pressable
            key={it.id}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on }}
            accessibilityHint="Long press to edit or remove"
            onPress={() => toggle(it.id)}
            onLongPress={() => setEditing(it)}
            className="flex-row items-center gap-3 py-0.5"
          >
            <View
              className="h-6 w-6 items-center justify-center rounded-lg"
              style={on ? { backgroundColor: ng.night } : { borderWidth: 1.5, borderColor: ng.nightBox }}
            >
              {on ? <CheckIcon color={ng.bg} size={13} strokeWidth={3.2} /> : null}
            </View>
            <Text className={`flex-1 font-inter text-sm ${on ? 'text-ng-faint line-through' : 'text-ng-ink'}`}>{it.text}</Text>
            {it.note ? <Text className="font-inter text-[11px] text-ng-faint">{it.note}</Text> : null}
          </Pressable>
        );
      })}

      <View className="mt-0.5 flex-row gap-2">
        <TextInput
          accessibilityLabel="Add a bedtime item"
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={add}
          returnKeyType="done"
          placeholder="Add your own, e.g. Ayat al-Kursi"
          placeholderTextColor={ng.faint}
          className="h-[42px] min-w-0 flex-1 rounded-xl border bg-ng-bg px-3 font-inter text-sm text-ng-ink"
          style={{ borderColor: ng.nightLine }}
        />
        <Pressable
          accessibilityRole="button"
          onPress={add}
          className="h-[42px] justify-center rounded-xl bg-ng-night px-3.5 active:opacity-80"
        >
          <Text className="font-inter-semibold text-[13px] text-ng-bg">Add</Text>
        </Pressable>
      </View>
      <Text className="font-inter text-[11px] text-ng-faint">Tap to tick · long-press an item to edit, reorder or remove it</Text>

      <BedtimeItemSheet
        item={editing}
        isFirst={!!editing && items[0]?.id === editing.id}
        isLast={!!editing && items[items.length - 1]?.id === editing.id}
        onClose={() => setEditing(null)}
        onSave={save}
        onMove={(by) => editing && move(editing, by)}
        onRemove={() => editing && remove(editing)}
      />
    </LinearGradient>
  );
}

function BedtimeItemSheet({
  item,
  isFirst,
  isLast,
  onClose,
  onSave,
  onMove,
  onRemove,
}: {
  item: BedtimeItem | null;
  isFirst: boolean;
  isLast: boolean;
  onClose: () => void;
  onSave: (it: BedtimeItem) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  const [text, setText] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!item) return;
    setText(item.text);
    setNote(item.note);
  }, [item]);

  return (
    <Sheet visible={!!item} onClose={onClose}>
      <Text className="font-display text-xl text-ng-ink">Edit item</Text>
      <Field label="Item" value={text} onChangeText={setText} placeholder="e.g. Ayat al-Kursi" />
      <Field label="Time or note (optional)" value={note} onChangeText={setNote} placeholder="e.g. after Isha, 3 min" />
      <View className="flex-row gap-2">
        <Button label="Move up" variant="subtle" className="flex-1" disabled={isFirst} onPress={() => onMove(-1)} />
        <Button label="Move down" variant="subtle" className="flex-1" disabled={isLast} onPress={() => onMove(1)} />
      </View>
      <Button
        label="Save"
        className="h-12"
        disabled={!text.trim()}
        onPress={() => item && onSave({ ...item, text: text.trim(), note: note.trim() })}
      />
      <Button label="Remove" variant="subtle" onPress={onRemove} />
    </Sheet>
  );
}
