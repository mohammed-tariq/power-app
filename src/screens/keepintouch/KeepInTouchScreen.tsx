import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO } from 'date-fns';

import { showAlert } from '../../components/Dialog';
import { Button, Card, IconButton, Muted, Screen } from '../../components/ui';
import { DateField, Field, Sheet, StackHeader } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { addContact, deleteContact, getKeepInTouch, logContact, removeContactLog, updateContact, type KeepInTouchData } from '../../db/keepInTouchRepos';
import { dayKey } from '../../journey/engine';
import {
  EVERY,
  HOW,
  REMIND,
  contactStates,
  dueText,
  lastText,
  monthSummary,
  titleOf,
  type ContactState,
  type KitEvery,
  type KitHow,
  type KitRemind,
} from '../../services/keepInTouch';
import { ng } from '../../theme/nightGarden';
import { Pill } from '../journey/JourneyToday';

/** Loads everyone you keep in touch with, as of today; reloads after any DB change. */
export function useKeepInTouch() {
  const { db, ready, revision } = useDatabase();
  const [data, setData] = useState<KeepInTouchData | null>(null);
  useEffect(() => {
    if (ready && db) void getKeepInTouch(db).then(setData).catch((e) => console.warn('[keep in touch]', e));
  }, [ready, db, revision]);
  const today = dayKey(new Date());
  return { states: data ? contactStates(data.contacts, data.logs, today) : null, today };
}

/** Keep in touch: who's due, who's coming up, who you've just spoken to. */
export function KeepInTouchScreen() {
  const { states, today } = useKeepInTouch();
  const [editing, setEditing] = useState<ContactState | 'new' | null>(null);
  const summary = states ? monthSummary(states) : null;
  const sections: { key: ContactState['section']; title: string }[] = [
    { key: 'due', title: 'Due now' },
    { key: 'soon', title: 'Coming up' },
    { key: 'done', title: 'Done for now' },
  ];

  return (
    <Screen withNav={false}>
      <StackHeader
        title="Keep in touch"
        subtitle={summary?.of ? `${format(new Date(), 'MMMM')} · ${summary.made} of ${summary.of} contacts made` : 'Calls, messages and visits'}
        right={
          <IconButton accessibilityLabel="Add someone" onPress={() => setEditing('new')}>
            <Ionicons name="add" size={22} color={ng.emerald} />
          </IconButton>
        }
      />
      {states && states.length === 0 ? (
        <Card style={{ gap: 10 }}>
          <Text className="font-inter-semibold text-[15px] text-ng-ink">Stay close to the people who matter</Text>
          <Muted>Add someone, choose how often, and they'll show up here and on Home when it's time.</Muted>
          <Button label="Add someone" onPress={() => setEditing('new')} />
        </Card>
      ) : null}
      {sections.map(({ key, title }) => {
        const rows = (states ?? []).filter((s) => s.section === key);
        if (!rows.length) return null;
        return (
          <View key={key} className="gap-2">
            <Muted className="text-xs uppercase tracking-[1px]">{title}</Muted>
            {rows.map((s) => (
              <ContactRow key={s.contact.id} s={s} today={today} onPress={() => setEditing(s)} />
            ))}
          </View>
        );
      })}
      <ContactSheet editing={editing} today={today} onClose={() => setEditing(null)} />
    </Screen>
  );
}

const TINTS = [
  { bg: ng.emeraldSoft, ink: ng.emerald },
  { bg: ng.amberLine, ink: ng.amberSoft },
  { bg: ng.nightLine, ink: ng.night },
];
export const tintOf = (name: string) => TINTS[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % TINTS.length]!;

function ContactRow({ s, today, onPress }: { s: ContactState; today: string; onPress: () => void }) {
  const tint = tintOf(s.contact.name);
  const last = lastText(s, today);
  const sub =
    s.section === 'done'
      ? `${EVERY[s.contact.every].label} · ${last ?? ''} ✓`
      : `${EVERY[s.contact.every].label} · ${dueText(s)}${s.section === 'due' && last ? ` · ${last}` : ''}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Edit, or log another day"
      onPress={onPress}
      className="flex-row items-center gap-3 rounded-2xl border bg-ng-card px-3.5 py-3 active:opacity-80"
      style={{ borderColor: s.late > 0 ? ng.amberLine : ng.line }}
    >
      <View className="h-10 w-10 items-center justify-center rounded-full" style={{ backgroundColor: tint.bg }}>
        <Text className="font-inter-semibold text-[15px]" style={{ color: tint.ink }}>
          {s.contact.name.trim().charAt(0).toUpperCase()}
        </Text>
      </View>
      <View className="flex-1 gap-0.5">
        <Text className="font-inter-semibold text-[15px] text-ng-ink" numberOfLines={1}>
          {titleOf(s.contact)}
        </Text>
        <Text className="font-inter text-xs" style={{ color: s.late > 0 ? ng.amber : s.section === 'done' ? ng.emerald : ng.muted }} numberOfLines={1}>
          {sub}
        </Text>
        {s.month.length ? <MonthDots slots={s.month} /> : null}
      </View>
      {s.section === 'done' ? (
        <Muted className="text-xs">{`next ${format(parseISO(s.due), 'EEE d')}`}</Muted>
      ) : (
        <DoneButton s={s} today={today} />
      )}
    </Pressable>
  );
}

function MonthDots({ slots }: { slots: ContactState['month'] }) {
  return (
    <View className="flex-row gap-1 pt-1" accessibilityLabel={`This month: ${slots.filter((x) => x === 'kept').length} of ${slots.length}`}>
      {slots.map((x, i) => (
        <View key={i} className="h-[5px] w-4 rounded-full" style={{ backgroundColor: x === 'kept' ? ng.emerald : x === 'missed' ? ng.amber : ng.line }} />
      ))}
    </View>
  );
}

/** "Called" logs today; tapping it again the same day takes it back. */
export function DoneButton({ s, today, quiet }: { s: ContactState; today: string; quiet?: boolean }) {
  const { db, bump } = useDatabase();
  const doneToday = s.logs.find((l) => l.day === today);
  const label = HOW[s.contact.how].done;
  const press = async () => {
    if (!db) return;
    if (doneToday) await removeContactLog(db, doneToday.id);
    else await logContact(db, s.contact.id, today);
    bump();
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={doneToday ? `${label} today. Tap to undo` : `${label} ${s.contact.name} today`}
      onPress={() => void press()}
      hitSlop={6}
      className="h-[34px] justify-center rounded-xl px-3"
      style={{ backgroundColor: doneToday ? ng.raised : quiet ? ng.emeraldSoft : ng.emerald }}
    >
      <Text className="font-inter-semibold text-[12.5px]" style={{ color: doneToday || quiet ? ng.emerald : ng.bg }}>
        {doneToday ? `${label} ✓` : label}
      </Text>
    </Pressable>
  );
}

/** Add someone, or edit them: how and how often, the reminder, and the days you were in touch. */
function ContactSheet({ editing, today, onClose }: { editing: ContactState | 'new' | null; today: string; onClose: () => void }) {
  const { db, bump } = useDatabase();
  const s = editing && editing !== 'new' ? editing : null;
  const [name, setName] = useState('');
  const [how, setHow] = useState<KitHow>('call');
  const [every, setEvery] = useState<KitEvery>('week');
  const [remind, setRemind] = useState<KitRemind>('due');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!editing) return;
    setName(s?.contact.name ?? '');
    setHow(s?.contact.how ?? 'call');
    setEvery(s?.contact.every ?? 'week');
    setRemind(s?.contact.remind ?? 'due');
    setNote(s?.contact.note ?? '');
    setError(null);
  }, [editing, s]);

  const save = async () => {
    if (!db) return;
    if (!name.trim()) return setError('Who do you want to keep in touch with?');
    const input = { name: name.trim(), how, every, remind, note: note.trim() || null };
    if (s) await updateContact(db, s.contact.id, input);
    else await addContact(db, input);
    bump();
    onClose();
  };

  const logDay = useCallback(
    async (day: string | null) => {
      if (!db || !s || !day) return;
      await logContact(db, s.contact.id, day);
      bump();
      onClose();
    },
    [db, s, bump, onClose],
  );

  const remove = () => {
    if (!db || !s) return;
    showAlert(`Remove ${s.contact.name}?`, 'Their history goes with it.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          await deleteContact(db, s.contact.id);
          bump();
          onClose();
        },
      },
    ]);
  };

  return (
    <Sheet visible={!!editing} onClose={onClose}>
      <Text className="font-display text-2xl text-ng-ink">{s ? titleOf(s.contact) : 'Keep in touch with'}</Text>
      <Field label="Who" value={name} onChangeText={(t) => (setName(t), setError(null))} placeholder="Uncle" autoCapitalize="words" />
      <Choice label="How" options={HOW} value={how} onChange={setHow} labelOf={(o) => o.label} />
      <Choice label="How often" options={EVERY} value={every} onChange={setEvery} labelOf={(o) => o.label} />
      <Choice label="Remind me" options={REMIND} value={remind} onChange={setRemind} labelOf={(o) => o} />
      <Field label="Note (optional)" value={note} onChangeText={setNote} placeholder="Ask about his health" />
      {error ? <Text className="font-inter text-[13px] text-ng-danger">{error}</Text> : null}
      <Button label="Save" onPress={() => void save()} />

      {s ? (
        <View className="gap-2.5 pt-2">
          <DateField label={`${HOW[s.contact.how].done} on another day`} value={null} onChange={(d) => void logDay(d)} placeholder="Pick the day" />
          {s.logs.length ? (
            <View className="gap-1">
              <Muted className="text-xs">Last few times</Muted>
              {s.logs.slice(0, 5).map((l) => (
                <View key={l.id} className="flex-row items-center justify-between py-1">
                  <Text className="font-inter text-[13.5px] text-ng-ink">{l.day === today ? 'Today' : format(parseISO(l.day), 'EEE d MMM')}</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${format(parseISO(l.day), 'd MMM')}`}
                    hitSlop={8}
                    onPress={async () => {
                      if (!db) return;
                      await removeContactLog(db, l.id);
                      bump();
                      onClose();
                    }}
                  >
                    <Text className="font-inter text-[12.5px] text-ng-faint">Remove</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          ) : null}
          <Pressable accessibilityRole="button" onPress={remove} hitSlop={6} className="items-center py-2">
            <Text className="font-inter text-[13px] text-ng-danger">{`Remove ${s.contact.name}`}</Text>
          </Pressable>
        </View>
      ) : null}
    </Sheet>
  );
}

function Choice<K extends string, O>({
  label,
  options,
  value,
  onChange,
  labelOf,
}: {
  label: string;
  options: Record<K, O>;
  value: K;
  onChange: (k: K) => void;
  labelOf: (o: O) => string;
}) {
  return (
    <View className="gap-1.5">
      <Text className="font-inter text-[13px] text-ng-muted">{label}</Text>
      <View className="flex-row flex-wrap gap-2">
        {(Object.keys(options) as K[]).map((k) => (
          <Pill key={k} label={labelOf(options[k])} on={value === k} onPress={() => onChange(k)} />
        ))}
      </View>
    </View>
  );
}
