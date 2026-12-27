import React, { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { showToast } from '../../components/Dialog';
import { Button, Card, Muted, Screen } from '../../components/ui';
import { Field, Sheet, StackHeader } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { snoozeNeed, type NeedGroup, type NeedItem } from '../../services/needsYou';
import { getMailRow, setMailState, type MailRow } from '../../services/mail';
import { EmailAiSheet } from '../mail/EmailAiSheet';
import { ng } from '../../theme/nightGarden';
import { useNeeds } from './useNeeds';

const GROUPS: { key: NeedGroup; title: string }[] = [
  { key: 'today', title: 'Today' },
  { key: 'money', title: 'Money' },
  { key: 'info', title: 'Missing info' },
];

/** Everything waiting on you across the app, each with the one tap that handles it. */
export function NeedsYouScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { items, reload } = useNeeds();
  const { db, bump } = useDatabase();
  const n = items?.length ?? 0;
  const mail = (items ?? []).filter((i) => i.group === 'email');
  /** An email item handed to AI (remind me, add a task, help me reply...). */
  const [aiFor, setAiFor] = useState<MailRow | null>(null);
  const explainFor = (i: NeedItem) => {
    if (i.group === 'money') return () => setExplain({ about: i });
    if (i.group === 'email' && db) return () => void getMailRow(db, i.key.slice('mail:'.length)).then(setAiFor);
    return undefined;
  };
  /** The explain sheet: open, with the item it's about (if any). */
  const [explain, setExplain] = useState<{ about: NeedItem | null } | null>(null);
  const [text, setText] = useState('');
  const send = () => {
    const about = explain?.about;
    const msg = about ? `About "${about.title}" (${about.sub}): ${text.trim()}` : text.trim();
    setExplain(null);
    setText('');
    navigation.navigate('Main', { screen: 'Ask', params: { ask: { text: msg, at: Date.now() } } });
  };
  return (
    <Screen withNav={false}>
      <StackHeader title="Needs you" subtitle={items == null ? 'Checking…' : n ? `${n} thing${n > 1 ? 's' : ''} waiting on you` : 'Nothing waiting on you'} />
      <Pressable
        accessibilityRole="button"
        onPress={() => setExplain({ about: null })}
        className="flex-row items-center gap-3 rounded-2xl border border-ng-line bg-ng-card px-3.5 py-3 active:opacity-70"
      >
        <View className="h-9 w-9 items-center justify-center rounded-xl" style={{ backgroundColor: ng.emeraldSoft }}>
          <Ionicons name="sparkles-outline" size={17} color={ng.emerald} />
        </View>
        <View className="flex-1 gap-0.5">
          <Text className="font-inter-semibold text-[14.5px] text-ng-ink">Explain to AI</Text>
          <Muted className="text-xs">Say what a payment was for, who shared it, anything. It does the rest.</Muted>
        </View>
        <Ionicons name="chevron-forward" size={18} color={ng.muted} />
      </Pressable>
      {/* Mail, straight after Explain to AI: its own section, only the emails to act on (job replies, people, payments and bills, things due) */}
      {items ? (
        <View className="rounded-[20px] border border-ng-line bg-ng-card px-4 pb-1 pt-3.5">
          <View className="flex-row items-center gap-2.5 pb-1">
            <View className="h-8 w-8 items-center justify-center rounded-xl" style={{ backgroundColor: ng.emeraldSoft }}>
              <Ionicons name="mail-outline" size={16} color={ng.emerald} />
            </View>
            <Text className="flex-1 font-inter-semibold text-[15px] text-ng-ink">
              Mail{mail.length ? ` · ${mail.length}` : ''}
            </Text>
            <Pressable accessibilityRole="button" accessibilityLabel="All mail" onPress={() => navigation.navigate('Mail')} hitSlop={8} className="flex-row items-center gap-1 active:opacity-70">
              <Text className="font-inter-medium text-[12.5px] text-ng-emerald">All mail</Text>
              <Ionicons name="chevron-forward" size={14} color={ng.emerald} />
            </Pressable>
          </View>
          {mail.length ? (
            mail.map((i, k) => <Row key={i.key} item={i} onDone={reload} onOpen={explainFor(i)} last={k === mail.length - 1} />)
          ) : (
            <Muted className="pb-3 pt-1 text-xs">No email needs you. Replies from people, job replies and bills or payments due show up here.</Muted>
          )}
        </View>
      ) : null}
      {items == null ? <ActivityIndicator color={ng.emerald} /> : null}
      {items && !n ? (
        <Card style={{ alignItems: 'center', gap: 6, paddingVertical: 28 }}>
          <Ionicons name="checkmark-circle-outline" size={34} color={ng.emerald} />
          <Text className="font-inter-semibold text-[15px] text-ng-ink">All clear</Text>
          <Muted>Prayers logged, bills handled, nobody waiting on a call.</Muted>
        </Card>
      ) : null}
      {GROUPS.map((g) => {
        const list = (items ?? []).filter((i) => i.group === g.key);
        if (!list.length) return null;
        return (
          <View key={g.key}>
            <Muted className="pb-1 text-xs uppercase tracking-[1px]">{g.title}</Muted>
            {list.map((i) => (
              <Row key={i.key} item={i} onDone={reload} onExplain={explainFor(i)} />
            ))}
          </View>
        );
      })}
      {n ? <Muted className="text-center text-xs">“Later” hides an item until tomorrow.</Muted> : null}
      <Sheet visible={!!explain} onClose={() => setExplain(null)}>
        <Text className="font-display text-xl text-ng-ink">Explain to AI</Text>
        <Muted>{explain?.about ? `${explain.about.title} · ${explain.about.sub}` : 'About a payment, a transfer, or anything else waiting here.'}</Muted>
        <Field
          label="What should it know?"
          value={text}
          onChangeText={setText}
          multiline
          autoFocus
          placeholder={explain?.about ? 'e.g. This was my half of the DEWA bill, my roommate paid me back' : 'e.g. The AED 170 from Ayman was his share of groceries on 22 Dec. Split it.'}
        />
        <Button label="Send to AI" disabled={!text.trim()} onPress={send} />
        <Muted className="text-center text-xs">It shows you each change to confirm before saving.</Muted>
      </Sheet>
      <EmailAiSheet
        row={aiFor}
        onClose={() => setAiFor(null)}
        onDone={async (r) => {
          if (!db) return;
          await setMailState(db, r.id, 'done');
          bump();
          await reload();
        }}
      />
    </Screen>
  );
}

/** onOpen (emails): the row and its button open the email's sheet instead of running the action. */
function Row({ item, onDone, onExplain, onOpen, last }: { item: NeedItem; onDone: () => Promise<void>; onExplain?: () => void; onOpen?: () => void; last?: boolean }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { db, bump } = useDatabase();
  const [busy, setBusy] = useState(false);
  const act = async () => {
    if (onOpen) return onOpen();
    if (item.action.to) {
      (navigation.navigate as (n: string, p?: object) => void)(item.action.to.name, item.action.to.params);
      return;
    }
    if (!db || !item.action.run) return;
    setBusy(true);
    try {
      const msg = await item.action.run(db);
      bump();
      if (msg) showToast(msg);
      await onDone();
    } finally {
      setBusy(false);
    }
  };
  return (
    <View className={`flex-row items-center gap-3 py-3 ${last ? '' : 'border-b border-ng-line'}`}>
      <View className="h-9 w-9 items-center justify-center rounded-xl" style={{ backgroundColor: item.warm ? ng.amberLine : ng.raised }}>
        <Ionicons name={item.icon} size={17} color={item.warm ? ng.amber : ng.emerald} />
      </View>
      <Pressable disabled={!onOpen} onPress={onOpen} accessibilityRole={onOpen ? 'button' : undefined} className="flex-1 gap-0.5 active:opacity-70">
        <Text className="font-inter-medium text-[14.5px] text-ng-ink" numberOfLines={2}>
          {item.title}
        </Text>
        <Muted className="text-xs" numberOfLines={1}>
          {item.sub}
        </Muted>
      </Pressable>
      {onExplain ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Explain to AI: ${item.title}`} onPress={onExplain} hitSlop={6} className="px-1 py-1">
          <Ionicons name={item.group === 'email' ? 'sparkles-outline' : 'chatbubble-ellipses-outline'} size={18} color={item.group === 'email' ? ng.emerald : ng.muted} />
        </Pressable>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Later: ${item.title}`}
        onPress={async () => {
          await snoozeNeed(item.key);
          await onDone();
        }}
        hitSlop={6}
        className="px-1 py-1"
      >
        <Text className="font-inter text-[12px] text-ng-faint">Later</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        onPress={() => void act()}
        disabled={busy}
        className="rounded-xl px-3 py-1.5 active:opacity-70"
        style={{ backgroundColor: item.warm ? ng.amberLine : ng.emeraldSoft }}
      >
        <Text className="font-inter-semibold text-[12.5px]" style={{ color: item.warm ? ng.amber : ng.emerald }}>
          {busy ? '…' : onOpen ? 'View' : item.action.label}
        </Text>
      </Pressable>
    </View>
  );
}
