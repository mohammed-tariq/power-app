import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { formatDistanceToNow } from 'date-fns';

import { executeAction, fromCleanStart, resumeWithDecisions, runAssistantTurn, tierFor, withUserContent, type Decision, type PendingAction } from '../../ai/agent';
import { chatStore, chatTitle, type StoredChat } from '../../ai/chats';
import * as Clipboard from 'expo-clipboard';
import { getExpert, getExperts, profileFacts, QUICK_REPLIES, seedStarterExperts, type ExpertRow } from '../../db/expertRepos';
import { aiErrorMessage } from '../../ai/client';
import { getAiPrefs } from '../../ai/settings';
import { AiError, textOf, type AiMessage } from '../../ai/types';
import type { WriteResult } from '../../ai/tools';
import { showAlert, showToast } from '../../components/Dialog';
import { Button, Card, Eyebrow, IconButton, Muted } from '../../components/ui';
import { Sheet } from '../../components/ui/kit';
import { AiText } from '../../components/ui/AiText';
import { ProfileButton } from '../../components/ProfileButton';
import { useDatabase } from '../../context/DatabaseContext';
import type { MainTabParamList, RootStackParamList } from '../../navigation/RootNavigator';
import { useKeyboardInset } from '../../hooks/useKeyboardInset';
import { ng } from '../../theme/nightGarden';
import { attachmentBlocks, Composer, type Attachment, type SentAttachment } from './Composer';

const EXAMPLES = [
  'Spent 45 AED on lunch at Operation Falafel',
  'How much did I spend on food this month?',
  'Remind me to call Mum on Friday after Jumuah',
  'Saving for an iPhone 17 Pro, 5,000 AED by March',
  'Bilal owes me 300 AED for the concert tickets',
  'How was my week?',
];

type ActionState = 'proposed' | 'done' | 'skipped' | 'failed' | 'undone';

type Item =
  | { kind: 'user'; id: string; text: string; attachments?: SentAttachment[] }
  | { kind: 'assistant'; id: string; text: string }
  | { kind: 'error'; id: string; text: string; code?: AiError['code'] }
  | {
      kind: 'actions';
      id: string;
      actions: PendingAction[];
      selected: boolean[];
      states: ActionState[];
      messages: string[];
      decided: boolean;
    };

let seq = 0;
/** A chat left this long starts fresh next time (it stays in Chat history). */
const IDLE_MS = 6 * 60 * 60 * 1000;

const nid = () => `${Date.now()}_${seq++}`;

type Chat = StoredChat<Item, AiMessage>;

/** Ask AI: chat that can look things up and propose changes, each confirmed on a card and undoable. */
/** The Ask AI tab. */
export function AssistantScreen() {
  const { params } = useRoute<RouteProp<MainTabParamList, 'Ask'>>();
  return <ChatScreen ask={params?.ask} voice={params?.voice} />;
}

/** A chat with one expert, opened from the chips on Ask AI. */
export function ExpertChatScreen() {
  const { params } = useRoute<RouteProp<RootStackParamList, 'ExpertChat'>>();
  return <ChatScreen expertId={params.id} ask={params.ask} />;
}

const EXPERT_EXAMPLES: Record<ExpertRow['kind'], string[]> = {
  advisor: ['What should I change first?', 'Build me a simple daily routine', 'Here is a photo of how things look now'],
  writer: ['hi team, i will be late today because of traffic, will join meeting by 10', 'can you please send me the documents what we discussed yesterday'],
  applications: ['Why do you want to work at an AI startup? (max 150 words)', 'Describe a time you shipped something under a tight deadline.', 'What is your notice period?'],
  deen: ['How do I make up the prayers I missed?', 'Is a bank personal loan riba? What should I do about mine?', 'How do I stay consistent with salah?'],
  coach: ['Why am I so tired this week?', 'Make me a training plan: 3 days, 40 minutes, my back is weak', 'I had chicken biryani for lunch'],
};

function ChatScreen({ expertId, ask, voice }: { expertId?: string; ask?: { text: string; at: number }; voice?: string }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardInset();
  const { db, bump, revision } = useDatabase();
  /** Each expert keeps its own chat history, apart from the main chat's. */
  const store = useMemo(() => chatStore(expertId ? `@power_app_expert_${expertId}` : undefined), [expertId]);
  const [expert, setExpert] = useState<ExpertRow | null>(null);
  const [experts, setExperts] = useState<ExpertRow[]>([]);

  useEffect(() => {
    if (!db) return;
    if (expertId) void getExpert(db, expertId).then(setExpert);
    else void seedStarterExperts(db).then(() => getExperts(db).then(setExperts));
  }, [db, expertId, revision]);
  const ctx = { expert };
  const [items, setItems] = useState<Item[]>([]);
  const [transcript, setTranscript] = useState<AiMessage[]>([]);
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [busy, setBusy] = useState(false);
  /** The current question went to the smart model (shown as "Thinking deeper"). */
  const [deep, setDeep] = useState(false);
  const [demo, setDemo] = useState(false);
  const undos = useRef(new Map<string, () => Promise<void>>());
  const list = useRef<FlatList<Item>>(null);
  /** The open chat's id; null until its first message is saved. A ref so saves never see a stale id. */
  const chatId = useRef<string | null>(null);
  /** When this chat last had a message; after IDLE_MS away, coming back starts a fresh chat. */
  const lastActive = useRef(Date.now());
  const [history, setHistory] = useState<Chat[] | null>(null);
  const [menu, setMenu] = useState(false);

  /** Shows a stored chat. Undo handlers don't survive leaving a chat, so old cards just show their outcome. */
  const openChat = (c: Chat | null) => {
    chatId.current = c?.id ?? null;
    lastActive.current = c?.updatedAt ?? Date.now();
    setItems(c ? c.items.map((it) => (it.kind === 'actions' ? { ...it, decided: true } : it)) : []);
    setTranscript(fromCleanStart(c?.transcript ?? []));
    undos.current.clear();
  };

  /** The ask this screen last opened with, so each "Explain" tap starts one new chat. */
  const askedAt = useRef<number | null>(null);
  const [pendingAsk, setPendingAsk] = useState<string | null>(null);

  useEffect(() => {
    // Opened with a question: that becomes a fresh chat instead of reopening the last one.
    void store.current<Item, AiMessage>().then((c) => {
      // After a long break the last chat stays in history and a fresh one starts.
      if (askedAt.current == null) openChat(c && Date.now() - c.updatedAt < IDLE_MS ? c : null);
    });
  }, [store]);

  // The widget's mic: a fresh chat, listening straight away. The param is cleared so the next tap works again.
  const [listenKey, setListenKey] = useState(0);
  useEffect(() => {
    if (!voice) return;
    askedAt.current ??= Date.now();
    openChat(null);
    setListenKey(Date.now());
    (navigation as unknown as { setParams: (p: object) => void }).setParams({ voice: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice]);

  useEffect(() => {
    if (!ask || askedAt.current === ask.at) return;
    askedAt.current = ask.at;
    openChat(null);
    setPendingAsk(ask.text);
  }, [ask]);

  useFocusEffect(
    useCallback(() => {
      void getAiPrefs().then((p) => setDemo(p.demo));
      if (chatId.current && Date.now() - lastActive.current >= IDLE_MS) openChat(null);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  const persist = (nextItems: Item[], nextTranscript: AiMessage[]) => {
    chatId.current ??= `chat_${Date.now()}`;
    lastActive.current = Date.now();
    const first = nextItems.find((i) => i.kind === 'user');
    void store.save<Item, AiMessage>({
      id: chatId.current,
      title: chatTitle(first?.kind === 'user' ? first.text : ''),
      updatedAt: Date.now(),
      items: nextItems.slice(-60),
      // Photos and PDFs stay out of storage; the chat keeps a note that they were there.
      transcript: fromCleanStart(nextTranscript.slice(-40)).map((m) => ({
        ...m,
        content: m.content.map((b) => (b.type === 'image' || b.type === 'document' ? { type: 'text' as const, text: `[Attached ${b.type === 'image' ? 'photo' : 'PDF'}]` } : b)),
      })),
    });
  };

  const scrollEnd = () => setTimeout(() => list.current?.scrollToEnd({ animated: true }), 80);

  /** Applies a turn result: assistant text bubble and/or a confirm card. */
  const applyTurn = (base: Item[], res: Awaited<ReturnType<typeof runAssistantTurn>>) => {
    const next = [...base];
    const fresh = res.messages.slice(res.start).filter((m) => m.role === 'assistant');
    const said = fresh.map((m) => textOf(m.content)).filter(Boolean).join('\n\n');
    if (said) next.push({ kind: 'assistant', id: nid(), text: said });
    // Never leave a turn silent: after a confirm card the model occasionally says nothing.
    else if (!res.pending.length && base.some((i) => i.kind === 'actions')) next.push({ kind: 'assistant', id: nid(), text: 'Done.' });
    if (res.pending.length) {
      next.push({
        kind: 'actions',
        id: nid(),
        actions: res.pending,
        selected: res.pending.map(() => true),
        states: res.pending.map(() => 'proposed'),
        messages: res.pending.map(() => ''),
        decided: false,
      });
    }
    setItems(next);
    setTranscript(res.messages);
    persist(next, res.messages);
    scrollEnd();
  };

  const fail = (base: Item[], e: unknown) => {
    const next: Item[] = [...base, { kind: 'error', id: nid(), text: aiErrorMessage(e), code: e instanceof AiError ? e.code : undefined }];
    setItems(next);
    persist(next, transcript);
    scrollEnd();
  };

  const send = async (raw?: string) => {
    const text = (raw ?? input).trim();
    const files = raw ? [] : attachments;
    if ((!text && !files.length) || busy || !db) return;
    if (items.some((i) => i.kind === 'actions' && !i.decided)) return;
    setInput('');
    setAttachments([]);
    const base: Item[] = [
      ...items,
      { kind: 'user', id: nid(), text, attachments: files.length ? files.map(({ kind, uri, name }) => ({ kind, uri, name })) : undefined },
    ];
    setItems(base);
    scrollEnd();
    setDeep(expert ? expert.kind !== 'writer' : tierFor(text) === 'smart');
    setBusy(true);
    const prompt = text || (files.length > 1 ? 'Here are some files.' : 'Here is a file.');
    const history: AiMessage[] = withUserContent(transcript, [...attachmentBlocks(files), { type: 'text', text: prompt }]);
    try {
      const res = await runAssistantTurn(db, history, ctx);
      applyTurn(base, res);
    } catch (e) {
      fail(base, e);
    } finally {
      setBusy(false);
    }
  };

  const decide = async (cardId: string, approve: boolean) => {
    if (!db) return;
    const card = items.find((i): i is Extract<Item, { kind: 'actions' }> => i.kind === 'actions' && i.id === cardId);
    if (!card || card.decided) return;
    setBusy(true);
    const decisions: Decision[] = [];
    const states = [...card.states];
    const messages = [...card.messages];
    for (let k = 0; k < card.actions.length; k++) {
      const a = card.actions[k]!;
      if (!approve || !card.selected[k]) {
        decisions.push({ action: a, approved: false });
        states[k] = 'skipped';
        continue;
      }
      try {
        const result: WriteResult = await executeAction(db, a, ctx);
        if (result.undo) undos.current.set(`${cardId}:${k}`, result.undo);
        decisions.push({ action: a, approved: true, result });
        states[k] = 'done';
        messages[k] = result.message;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        decisions.push({ action: a, approved: true, error: msg });
        states[k] = 'failed';
        messages[k] = msg;
      }
    }
    if (approve) bump();
    const base = items.map((i) => (i.id === cardId ? { ...card, states, messages, decided: true } : i));
    setItems(base);
    try {
      const res = await resumeWithDecisions(db, transcript, decisions, ctx);
      applyTurn(base, res);
    } catch (e) {
      fail(base, e);
    } finally {
      setBusy(false);
    }
  };

  const undo = async (cardId: string, k: number) => {
    const fn = undos.current.get(`${cardId}:${k}`);
    if (!fn) return;
    await fn();
    undos.current.delete(`${cardId}:${k}`);
    bump();
    const next = items.map((i) =>
      i.kind === 'actions' && i.id === cardId ? { ...i, states: i.states.map((s, j) => (j === k ? ('undone' as const) : s)) } : i,
    );
    setItems(next);
    persist(next, transcript);
  };

  const toggle = (cardId: string, k: number) =>
    setItems((cur) =>
      cur.map((i) => (i.kind === 'actions' && i.id === cardId ? { ...i, selected: i.selected.map((s, j) => (j === k ? !s : s)) } : i)),
    );

  /** Starts a fresh chat; the current one stays in history. */
  // Send the opening question once the fresh chat is showing (send reads the current items).
  useEffect(() => {
    if (!pendingAsk || !db || busy || items.length) return;
    setPendingAsk(null);
    void send(pendingAsk);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAsk, db, busy, items.length]);

  const newChat = () => {
    openChat(null);
    void store.setCurrent(null);
  };

  const showHistory = () => void store.list<Item, AiMessage>().then(setHistory);

  const removeChat = (c: Chat) =>
    showAlert('Delete this chat?', c.title, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await store.remove(c.id);
          if (c.id === chatId.current) openChat(null);
          showHistory();
        },
      },
    ]);

  const removeAll = () =>
    showAlert('Clear all chats?', 'Every saved conversation is deleted from this phone. Things you added through chat stay.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear all',
        style: 'destructive',
        onPress: async () => {
          await store.clear();
          openChat(null);
          setHistory(null);
        },
      },
    ]);

  const waiting = items.some((i) => i.kind === 'actions' && !i.decided);

  const quick = expert ? QUICK_REPLIES[expert.kind] ?? [] : [];

  const renderItem = ({ item, index }: { item: Item; index: number }) => {
    switch (item.kind) {
      case 'user':
        return (
          <View className="max-w-[85%] gap-2 self-end rounded-[20px] rounded-br-md bg-ng-emerald-soft px-4 py-2.5" style={{ borderWidth: 1, borderColor: ng.emeraldLine }}>
            {item.attachments?.length ? (
              <View className="flex-row flex-wrap gap-1.5">
                {item.attachments.map((a, k) =>
                  a.kind === 'image' ? (
                    <Image key={k} source={{ uri: a.uri }} style={{ width: 72, height: 72, borderRadius: 10 }} />
                  ) : (
                    <View key={k} className="flex-row items-center gap-1 rounded-lg bg-ng-card px-2 py-1">
                      <Ionicons name="document-text-outline" size={14} color={ng.amber} />
                      <Text numberOfLines={1} className="max-w-[160px] font-inter text-xs text-ng-ink">
                        {a.name}
                      </Text>
                    </View>
                  ),
                )}
              </View>
            ) : null}
            {item.text ? <Text className="font-inter text-[15px] leading-[21px] text-ng-ink">{item.text}</Text> : null}
          </View>
        );
      case 'assistant':
        return (
          <View className="max-w-[88%] flex-row gap-2 self-start">
            <View className="mt-0.5 h-7 w-7 items-center justify-center rounded-full bg-ng-raised">
              <Ionicons name="sparkles" size={14} color={ng.emerald} />
            </View>
            <View className="flex-1 gap-2.5">
              <AiText text={item.text} className="font-inter text-[15px] leading-[22px] text-ng-ink" />
              {quick.length && index === items.length - 1 && !busy ? (
                <View className="flex-row flex-wrap gap-1.5">
                  {quick.map((q) => (
                    <Pressable
                      key={q}
                      accessibilityRole="button"
                      onPress={async () => {
                        if (q === 'Copy') {
                          await Clipboard.setStringAsync(item.text.replace(/\n*Assumed:.*$/s, '').trim());
                          showToast('Copied');
                        } else void send(q);
                      }}
                      className={`rounded-full border px-3 py-1.5 active:opacity-80 ${q === 'Copy' ? 'border-ng-emerald-line bg-ng-emerald-soft' : 'border-ng-line'}`}
                    >
                      <Text className={`font-inter-medium text-xs ${q === 'Copy' ? 'text-ng-emerald' : 'text-ng-muted'}`}>{q}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>
          </View>
        );
      case 'error':
        return (
          <Card className="border-ng-amber-line">
            <Text className="font-inter text-[14px] leading-5 text-ng-amber-soft">{item.text}</Text>
            {item.code === 'not_configured' || item.code === 'not_signed_in' || item.code === 'cap_reached' ? (
              <View className="flex-row gap-2">
                <Button
                  label={item.code === 'not_signed_in' ? 'Account & sync' : 'AI settings'}
                  size="sm"
                  variant="outline"
                  onPress={() => navigation.navigate(item.code === 'not_signed_in' ? 'Account' : 'AiSettings')}
                />
              </View>
            ) : null}
          </Card>
        );
      case 'actions':
        return <ActionCard item={item} busy={busy} onToggle={toggle} onDecide={decide} onUndo={undo} canUndo={(k) => undos.current.has(`${item.id}:${k}`)} />;
    }
  };

  return (
    <View className="flex-1 bg-ng-bg" style={{ paddingTop: insets.top }}>
      <View className="flex-1" style={{ paddingBottom: keyboard }}>
        <View className="flex-row items-center gap-3 px-5 pb-2 pt-4">
          {expertId ? (
            <IconButton accessibilityLabel="Back" onPress={() => navigation.goBack()}>
              <Ionicons name="chevron-back" size={20} color={ng.ink} />
            </IconButton>
          ) : null}
          <View className="flex-1">
            <Text accessibilityRole="header" numberOfLines={1} className={`font-display text-ng-ink ${expertId ? 'text-[24px]' : 'text-[28px]'}`}>
              {expertId ? `${expert?.emoji ?? ''} ${expert?.name ?? ''}` : 'Ask AI'}
            </Text>
            <Muted numberOfLines={1} className="text-xs">
              {expertId
                ? expert?.kind === 'writer'
                  ? 'Paste anything to improve it'
                  : expert?.kind === 'applications'
                    ? 'Paste an application question'
                    : expert?.kind === 'deen'
                      ? 'Answers from the Quran and Sunnah'
                      : expert?.kind === 'coach'
                        ? 'Knows your Fitbit, prayers and plan'
                      : `Knows ${profileFacts(expert?.profile ?? null)} things about you`
                : demo
                  ? 'Demo mode · simulated answers'
                  : 'Log, look up and plan in plain words'}
            </Muted>
          </View>
          <IconButton accessibilityLabel="Chat options" onPress={() => setMenu(true)}>
            <Ionicons name="ellipsis-horizontal" size={20} color={ng.ink} />
          </IconButton>
          {expertId ? null : <ProfileButton />}
        </View>

        {!expertId ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0, flexShrink: 0 }}
            className="border-b border-ng-line"
            contentContainerClassName="items-center gap-2 px-5 pb-2.5 pt-0.5"
          >
            {experts.map((e) => (
              <Pressable
                key={e.id}
                accessibilityRole="button"
                accessibilityLabel={`Chat with ${e.name} expert`}
                onPress={() => navigation.navigate('ExpertChat', { id: e.id })}
                className="flex-row items-center gap-1.5 rounded-full border border-ng-line bg-ng-card px-3.5 py-2 active:opacity-80"
              >
                <Text className="text-[15px]">{e.emoji}</Text>
                <Text className="font-inter-medium text-[13px] text-ng-ink">{e.name}</Text>
              </Pressable>
            ))}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="New expert"
              onPress={() => navigation.navigate('ExpertProfile', {})}
              className="flex-row items-center gap-1 rounded-full border border-dashed border-ng-line-strong px-3 py-2 active:opacity-80"
            >
              <Ionicons name="add" size={15} color={ng.muted} />
              <Text className="font-inter-medium text-[13px] text-ng-muted">Expert</Text>
            </Pressable>
          </ScrollView>
        ) : null}

        <FlatList
          ref={list}
          data={items}
          keyExtractor={(i) => i.id}
          renderItem={renderItem}
          contentContainerClassName="gap-3.5 px-5 pb-4 pt-2"
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}
          ListEmptyComponent={
            <View className="gap-3 pt-4">
              {expertId && expert && expert.kind !== 'writer' && !profileFacts(expert.profile) ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => navigation.navigate('ExpertProfile', { id: expertId })}
                  className="gap-1 rounded-2xl border border-ng-emerald-line bg-ng-emerald-soft px-4 py-3 active:opacity-80"
                >
                  <Text className="font-inter-semibold text-[15px] text-ng-ink">{expert.kind === 'applications' ? 'Add your CVs first' : `Teach ${expert.name} about you`}</Text>
                  <Muted className="text-xs leading-[18px]">Bring in what your old ChatGPT or Claude chats know, so advice starts from your situation.</Muted>
                </Pressable>
              ) : null}
              <Eyebrow className="text-ng-emerald">Try saying</Eyebrow>
              {(expert ? EXPERT_EXAMPLES[expert.kind] ?? EXPERT_EXAMPLES.advisor : EXAMPLES).map((e) => (
                <Pressable
                  key={e}
                  accessibilityRole="button"
                  onPress={() => void send(e)}
                  className="rounded-2xl border border-ng-line bg-ng-card px-4 py-3 active:opacity-80"
                >
                  <Text className="font-inter text-[15px] text-ng-ink">{e}</Text>
                </Pressable>
              ))}
              <Muted className="mt-1 text-xs leading-[18px]">
                Anything that changes your data shows up as a card to confirm first, and can be undone.
              </Muted>
            </View>
          }
        />

        {/* Pinned above the message box so it never scrolls out of sight behind it. */}
        {busy ? (
          <View className="flex-row items-center gap-2 px-5 pb-2 pt-1">
            <ActivityIndicator size="small" color={ng.emerald} />
            <Muted>{deep ? 'Thinking deeper…' : 'Thinking…'}</Muted>
          </View>
        ) : null}

        <Composer
          value={input}
          onChange={setInput}
          attachments={attachments}
          onAttachments={setAttachments}
          onSend={() => void send()}
          canSend={!busy}
          locked={waiting}
          listenKey={listenKey}
        />
      </View>

      <Sheet visible={menu} onClose={() => setMenu(false)}>
        <Text className="font-display text-xl text-ng-ink">{expertId ? `${expert?.emoji ?? ''} ${expert?.name ?? ''}` : 'Ask AI'}</Text>
        <View className="gap-1">
          {[
            ...(items.length ? [{ icon: 'create-outline' as const, label: 'New chat', run: newChat }] : []),
            { icon: 'time-outline' as const, label: 'Chat history', run: showHistory },
            ...(expertId
              ? [{ icon: 'person-circle-outline' as const, label: 'What it knows about you', run: () => navigation.navigate('ExpertProfile', { id: expertId }) }]
              : [{ icon: 'options-outline' as const, label: 'AI settings', run: () => navigation.navigate('AiSettings') }]),
          ].map((o) => (
            <Pressable
              key={o.label}
              accessibilityRole="button"
              disabled={busy && o.label === 'New chat'}
              onPress={() => {
                setMenu(false);
                // Let the menu finish closing first: Android can drop a sheet opened during another's exit.
                setTimeout(o.run, 250);
              }}
              className="flex-row items-center gap-3 rounded-2xl px-2 py-3 active:bg-ng-raised"
            >
              <Ionicons name={o.icon} size={20} color={ng.ink} />
              <Text className="font-inter-medium text-[15px] text-ng-ink">{o.label}</Text>
            </Pressable>
          ))}
        </View>
      </Sheet>

      <Sheet visible={history !== null} onClose={() => setHistory(null)}>
        <View className="flex-row items-center justify-between">
          <Text className="font-display text-xl text-ng-ink">Chats</Text>
          <Button
            label="New chat"
            size="sm"
            variant="outline"
            onPress={() => {
              newChat();
              setHistory(null);
            }}
          />
        </View>
        {history?.length ? (
          <View className="gap-2">
            {history.map((c) => {
              const open = c.id === chatId.current;
              return (
                <View
                  key={c.id}
                  className="flex-row items-center gap-3 rounded-2xl border bg-ng-bg px-3.5 py-3"
                  style={{ borderColor: open ? ng.emeraldLine : ng.line }}
                >
                  <Pressable
                    accessibilityRole="button"
                    className="flex-1 gap-0.5"
                    disabled={busy}
                    onPress={() => {
                      openChat(c);
                      void store.setCurrent(c.id);
                      setHistory(null);
                    }}
                  >
                    <Text numberOfLines={1} className="font-inter-medium text-[15px] text-ng-ink">
                      {c.title}
                    </Text>
                    <Muted className="text-xs">
                      {open ? 'Open now · ' : ''}
                      {formatDistanceToNow(c.updatedAt, { addSuffix: true })} · {c.items.filter((i) => i.kind === 'user').length} messages
                    </Muted>
                  </Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Delete ${c.title}`} hitSlop={10} onPress={() => removeChat(c)}>
                    <Ionicons name="trash-outline" size={18} color={ng.muted} />
                  </Pressable>
                </View>
              );
            })}
          </View>
        ) : (
          <Muted className="py-4 text-center">No saved chats yet.</Muted>
        )}
        {history?.length ? <Button label="Clear all chats" variant="subtle" onPress={removeAll} /> : null}
      </Sheet>
    </View>
  );
}

function ActionCard({
  item,
  busy,
  onToggle,
  onDecide,
  onUndo,
  canUndo,
}: {
  item: Extract<Item, { kind: 'actions' }>;
  busy: boolean;
  onToggle: (id: string, k: number) => void;
  onDecide: (id: string, approve: boolean) => void;
  onUndo: (id: string, k: number) => void;
  canUndo: (k: number) => boolean;
}) {
  const many = item.actions.length > 1;
  const chosen = item.selected.filter(Boolean).length;
  return (
    <Card tone="prayer">
      <Eyebrow className="text-ng-emerald">{item.decided ? 'Actions' : many ? `Confirm ${item.actions.length} changes` : 'Confirm'}</Eyebrow>
      {item.actions.map((a, k) => {
        const st = item.states[k]!;
        const icon =
          st === 'done' ? 'checkmark-circle' : st === 'failed' ? 'alert-circle' : st === 'skipped' || st === 'undone' ? 'remove-circle-outline' : item.selected[k] ? 'checkbox' : 'square-outline';
        const color = st === 'done' ? ng.emerald : st === 'failed' ? ng.danger : st === 'proposed' && item.selected[k] ? ng.emerald : ng.faint;
        return (
          <Pressable
            key={a.id}
            disabled={item.decided || !many}
            onPress={() => onToggle(item.id, k)}
            accessibilityRole={many && !item.decided ? 'checkbox' : undefined}
            accessibilityState={many && !item.decided ? { checked: item.selected[k] } : undefined}
            className="flex-row gap-3 rounded-2xl border border-ng-line bg-ng-bg p-3"
          >
            <Ionicons name={icon} size={20} color={color} style={{ marginTop: 1 }} />
            <View className="flex-1 gap-0.5">
              <Text className="font-inter-semibold text-[14px] text-ng-ink">{a.preview.title}</Text>
              {a.preview.lines.map((l, j) => (
                <Text key={j} className="font-inter text-[13px] leading-[18px] text-ng-muted">
                  {l}
                </Text>
              ))}
              {st === 'failed' ? <Text className="font-inter text-xs text-ng-danger">{item.messages[k]}</Text> : null}
              {st === 'undone' ? <Muted className="text-xs">Undone</Muted> : null}
              {st === 'skipped' ? <Muted className="text-xs">Skipped</Muted> : null}
            </View>
            {st === 'done' && canUndo(k) ? (
              <Pressable accessibilityRole="button" accessibilityLabel={`Undo ${a.preview.title}`} hitSlop={8} onPress={() => onUndo(item.id, k)}>
                <Text className="font-inter-semibold text-[13px] text-ng-amber">Undo</Text>
              </Pressable>
            ) : null}
          </Pressable>
        );
      })}
      {!item.decided ? (
        <View className="flex-row gap-2">
          <Button label="Skip" variant="subtle" className="flex-1" disabled={busy} onPress={() => onDecide(item.id, false)} />
          <Button
            label={many ? `Confirm ${chosen}` : 'Confirm'}
            className="flex-1"
            disabled={busy || chosen === 0}
            onPress={() => onDecide(item.id, true)}
          />
        </View>
      ) : null}
    </Card>
  );
}
