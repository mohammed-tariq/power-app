import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, Share, Text, View, type ViewToken } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { formatDistanceToNowStrict } from 'date-fns';

import { useDatabase } from '../../context/DatabaseContext';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { askAboutPost, getMailRow, markSeen, openFull, openInGmail, refreshMail, senderOf, setMailState, summarisePosts, type MailRow } from '../../services/mail';
import { countAll, getAllPage, getForYou, getSavedPosts, PICKS, refreshReading, topicCounts } from '../../services/readFeed';
import { TOPICS } from '../../services/readTopics';
import { ng } from '../../theme/nightGarden';

/** Body copy on the pages: a step softer than headings, brighter than muted. */
const SOFT = '#C9D6D0';
/** Room on the right for the reel buttons. */
const RAIL = 58;
const PAGE = 20;
/** The topic chip row. */
const CHIPS_H = 52;

type Tab = 'forYou' | 'all' | 'saved';
type Page = { type: 'post'; row: MailRow } | { type: 'end' };
const TABS: { id: Tab; label: string }[] = [
  { id: 'forYou', label: 'For you' },
  { id: 'all', label: 'All' },
  { id: 'saved', label: 'Saved' },
];

/**
 * Read: the whole reading list as reels, one post per screen, swipe up for the next.
 *   For you: 20 picks a day. All: everything, newest first, loading more as you go. Saved.
 * Topic chips narrow any of them. A post is summarised just before it comes on screen (until then it
 * shows its own title and subtitle). It counts as seen once on screen, and as read when opened in full.
 */
export function ReadScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const insets = useSafeAreaInsets();
  const { db, ready } = useDatabase();
  const [tab, setTab] = useState<Tab>('forYou');
  const [topic, setTopic] = useState<string | null>(null);
  const [rows, setRows] = useState<MailRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [start, setStart] = useState(0);
  const [index, setIndex] = useState(0);
  const [height, setHeight] = useState(0);
  const [topics, setTopics] = useState<{ id: string; label: string; n: number }[]>([]);
  const [connected, setConnected] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  /** Pulling mail and growing the list in the background. */
  const [fetching, setFetching] = useState(false);
  /** Bumps on every new list, so the reel restarts and stale loads are ignored. */
  const [gen, setGen] = useState(0);
  const genRef = useRef(0);
  const rowsRef = useRef<MailRow[] | null>(null);
  rowsRef.current = rows;

  const loadList = useCallback(
    async (t: Tab, tp: string | null) => {
      if (!ready || !db) return;
      const g = ++genRef.current;
      let list: MailRow[];
      let first = 0;
      let count: number;
      if (t === 'forYou') {
        list = await getForYou(db, tp);
        if (!tp) {
          const i = list.findIndex((r) => r.state === 'new');
          first = i >= 0 ? i : list.length;
        }
        count = list.length;
      } else if (t === 'all') {
        list = await getAllPage(db, tp, 0, PAGE);
        count = await countAll(db, tp);
      } else {
        list = await getSavedPosts(db, tp);
        count = list.length;
      }
      if (g !== genRef.current) return;
      setRows(list);
      setTotal(count);
      setStart(first);
      setIndex(first);
      setGen(g);
    },
    [ready, db],
  );

  const loadMeta = useCallback(async () => {
    if (!ready || !db) return;
    setTopics(await topicCounts(db));
    const any = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM mail_items');
    setConnected(!!any?.n);
  }, [ready, db]);

  const tabRef = useRef({ tab, topic });
  tabRef.current = { tab, topic };

  // On focus: show what's here, then pull mail and grow the reading list in the background.
  useFocusEffect(
    useCallback(() => {
      if (!ready || !db) return;
      void loadMeta();
      if (rowsRef.current == null) void loadList(tabRef.current.tab, tabRef.current.topic);
      setFetching(true);
      void refreshMail(db)
        .catch(() => false)
        .then(() => refreshReading(db))
        .then((changed) => {
          void loadMeta();
          // Only refill an empty list: never move the page you're reading.
          if (!rowsRef.current?.length) void loadList(tabRef.current.tab, tabRef.current.topic);
        })
        .catch((e) => console.warn('[read] refresh', e))
        .finally(() => setFetching(false));
    }, [ready, db, loadMeta, loadList]),
  );

  const choose = (t: Tab, tp: string | null) => {
    setTab(t);
    setTopic(tp);
    setRows(null);
    void loadList(t, tp);
  };

  function patch(r: MailRow) {
    setRows((list) => list?.map((x) => (x.id === r.id ? r : x)) ?? list);
  }

  const list = rows ?? [];
  const current = list[index];

  // The page on screen counts as seen.
  const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken<Page>[] }) => {
    const v = viewableItems[0];
    if (v?.index != null) setIndex(v.index);
  }).current;
  useEffect(() => {
    if (db && current?.state === 'new') {
      void markSeen(db, current.id);
      patch({ ...current, state: 'seen' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, current?.id]);

  // Summaries just in time: this post and the next two.
  useEffect(() => {
    if (!db || !rows) return;
    const next = rows.slice(index, index + 3).filter((r) => r.status === 'pending');
    if (!next.length) return;
    const g = gen;
    void summarisePosts(db, next).then(async (ids) => {
      if (g !== genRef.current) return;
      for (const id of ids) {
        const r = await getMailRow(db, id);
        if (r) patch(r);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, gen, index, rows?.length]);

  // All: the next page as you near the end.
  useEffect(() => {
    if (!db || tab !== 'all' || !rows || loadingMore || rows.length >= total || index < rows.length - 4) return;
    const g = gen;
    setLoadingMore(true);
    void getAllPage(db, topic, rows.length, PAGE)
      .then((more) => {
        if (g !== genRef.current) return;
        setRows((l) => {
          if (!l) return l;
          const have = new Set(l.map((r) => r.id));
          return [...l, ...more.filter((r) => !have.has(r.id))];
        });
      })
      .finally(() => setLoadingMore(false));
  }, [db, tab, topic, gen, index, rows, total, loadingMore]);

  const toggleSave = async (r: MailRow) => {
    if (!db) return;
    const next = r.state === 'saved' ? 'read' : 'saved';
    await setMailState(db, r.id, next);
    patch({ ...r, state: next });
  };

  const readFull = async (r: MailRow) => {
    if (db && r.state !== 'saved') {
      await setMailState(db, r.id, 'read');
      patch({ ...r, state: 'read' });
    }
    await openFull(r);
  };

  const share = (r: MailRow) => void Share.share({ message: [r.title ?? r.subject ?? '', r.post_url].filter(Boolean).join('\n') });
  const askAi = (r: MailRow) => navigation.navigate('Main', { screen: 'Ask', params: { ask: { text: askAboutPost(r), at: Date.now() } } });

  const topicLabel = topics.find((t) => t.id === topic)?.label;
  const pages: Page[] = [...list.map((row) => ({ type: 'post' as const, row })), ...(tab === 'saved' ? [] : [{ type: 'end' as const }])];
  const left = Math.max(0, total - index - 1);

  return (
    <View className="flex-1 bg-ng-bg" style={{ paddingTop: insets.top }}>
      {/* Header: For you / All / Saved, and the way to the Mail screen */}
      <View className="flex-row items-center justify-between px-5 pt-2">
        <View className="w-8" />
        <View className="flex-row items-center gap-5">
          {TABS.map((t) => (
            <Pressable key={t.id} accessibilityRole="tab" accessibilityState={{ selected: tab === t.id }} onPress={() => tab !== t.id && choose(t.id, topic)} hitSlop={8} className="items-center gap-1">
              <Text className={tab === t.id ? 'font-inter-semibold text-[15px] text-ng-ink' : 'font-inter text-[15px] text-ng-faint'}>{t.label}</Text>
              <View className="h-[2px] w-5 rounded-full" style={{ backgroundColor: tab === t.id ? ng.emerald : 'transparent' }} />
            </Pressable>
          ))}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Mail: emails that need you" onPress={() => navigation.navigate('Mail')} hitSlop={10} className="w-8 items-end">
          <Ionicons name="mail-outline" size={21} color={ng.muted} />
        </Pressable>
      </View>

      {/* Topic chips. Their row keeps its height while topics load, so the reel's pages never change size under you. */}
      {topics.length ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8, paddingHorizontal: 20, alignItems: 'center' }}
          style={{ flexGrow: 0, height: CHIPS_H }}
        >
          <Chip label="All topics" on={!topic} onPress={() => topic && choose(tab, null)} />
          {topics.map((t) => (
            <Chip key={t.id} label={t.label} on={topic === t.id} onPress={() => topic !== t.id && choose(tab, t.id)} />
          ))}
        </ScrollView>
      ) : (
        <View style={{ height: CHIPS_H }} />
      )}

      <View className="flex-1" onLayout={(e) => setHeight(Math.round(e.nativeEvent.layout.height))}>
        {rows == null || !height ? (
          <ActivityIndicator color={ng.emerald} style={{ marginTop: 80 }} />
        ) : !connected ? (
          <Empty icon="mail-unread-outline" title="Connect your Gmail" text="Posts from your reading list show up here once the Gmail script is running (docs/mail/SETUP.md)." />
        ) : tab === 'saved' && !list.length ? (
          <Empty icon="bookmark-outline" title="Nothing saved yet" text={topic ? `Nothing saved in ${topicLabel ?? 'this topic'} yet.` : 'Tap Save on a post to keep it here.'} />
        ) : !list.length && fetching ? (
          <View className="flex-1 items-center justify-center gap-3">
            <ActivityIndicator color={ng.emerald} />
            <Text className="font-inter text-[13px] text-ng-muted">Getting your reading list…</Text>
          </View>
        ) : !list.length ? (
          <Empty icon="checkmark-circle-outline" title="You’re all caught up" text="New posts from your writers show up here as they arrive." />
        ) : (
          <FlatList
            key={`${tab}|${topic ?? ''}|${gen}`}
            data={pages}
            keyExtractor={(p) => (p.type === 'post' ? p.row.id : 'end')}
            pagingEnabled
            showsVerticalScrollIndicator={false}
            decelerationRate="fast"
            initialScrollIndex={Math.min(start, Math.max(pages.length - 1, 0))}
            getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
            onViewableItemsChanged={onViewable}
            viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
            windowSize={5}
            renderItem={({ item }) =>
              item.type === 'post' ? (
                <ReelPage
                  row={item.row}
                  height={height}
                  left={item.row.id === current?.id ? left : null}
                  onSave={() => void toggleSave(item.row)}
                  onRead={() => void readFull(item.row)}
                  onAsk={() => askAi(item.row)}
                  onGmail={item.row.thread_id ? () => void openInGmail(item.row) : undefined}
                  onShare={() => share(item.row)}
                />
              ) : (
                <EndPage
                  height={height}
                  loading={tab === 'all' && list.length < total}
                  title={tab === 'forYou' ? (topic ? `That’s the best of ${topicLabel ?? 'this topic'}` : `That’s your ${PICKS} for today`) : 'That’s everything'}
                  text={tab === 'forYou' ? 'There’s plenty more in All, newest first.' : 'New posts from your writers show up here as they arrive.'}
                  action={tab === 'forYou' ? { label: topic ? `All of ${topicLabel ?? 'it'}` : 'Keep reading in All', onPress: () => choose('all', topic) } : undefined}
                />
              )
            }
          />
        )}
      </View>
    </View>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      className="h-8 justify-center rounded-full border px-3.5 active:opacity-70"
      style={{ backgroundColor: on ? ng.emeraldSoft : 'transparent', borderColor: on ? ng.emerald : ng.line }}
    >
      <Text className="font-inter-medium text-[12.5px]" style={{ color: on ? ng.emerald : ng.muted }}>
        {label}
      </Text>
    </Pressable>
  );
}

function ReelPage({
  row,
  height,
  left,
  onSave,
  onRead,
  onAsk,
  onGmail,
  onShare,
}: {
  row: MailRow;
  height: number;
  left: number | null;
  onSave: () => void;
  onRead: () => void;
  onAsk: () => void;
  onGmail?: () => void;
  onShare: () => void;
}) {
  const isSaved = row.state === 'saved';
  const pending = row.status === 'pending';
  const skipped = row.status === 'hidden';
  const meta = [senderOf(row), row.read_mins ? `${row.read_mins} min` : null, formatDistanceToNowStrict(row.sent_at, { addSuffix: true }), row.paid ? 'Paid' : null]
    .filter(Boolean)
    .join(' · ');
  // The topic goes first, in green, so a long writer name can't push it off the line.
  const topicLabel = TOPICS.find((t) => t.id === row.category)?.label ?? null;
  return (
    <View style={{ height }} className="flex-row overflow-hidden pb-4 pl-5 pr-3">
      <View className="flex-1 justify-center overflow-hidden" style={{ paddingRight: 10 }}>
        <View className="mb-4 flex-row items-center gap-2">
          <View className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: ng.emerald }} />
          <Text className="flex-1 font-inter text-[13px] text-ng-muted" numberOfLines={1}>
            {topicLabel ? (
              <Text className="font-inter-semibold" style={{ color: ng.emerald }}>
                {topicLabel}
                {'  ·  '}
              </Text>
            ) : null}
            {meta}
          </Text>
        </View>
        <Text accessibilityRole="header" className="mb-3 font-display text-[24px] leading-[30px] text-ng-ink" numberOfLines={4}>
          {row.title ?? row.subject}
        </Text>
        {skipped ? (
          <Text className="mb-6 font-inter text-[15px] leading-[23px] text-ng-muted">Not a post (a sale or a notice). Swipe on.</Text>
        ) : (
          <Text className="mb-6 font-inter text-[15.5px] leading-[24px]" style={{ color: SOFT }} numberOfLines={11}>
            {row.summary ?? row.subtitle ?? row.snippet ?? ''}
          </Text>
        )}
        {pending ? (
          <View className="-mt-3 mb-5 flex-row items-center gap-2">
            <ActivityIndicator size="small" color={ng.faint} />
            <Text className="font-inter text-[12px] text-ng-faint">Summarising…</Text>
          </View>
        ) : null}
        <Pressable
          accessibilityRole="button"
          onPress={onRead}
          className="h-12 flex-row items-center justify-center gap-2 self-start rounded-full px-7 active:opacity-80"
          style={{ backgroundColor: ng.emerald }}
        >
          <Text className="font-display-medium text-[15px]" style={{ color: ng.bg }}>
            Read full
          </Text>
          <Ionicons name="arrow-forward" size={16} color={ng.bg} />
        </Pressable>
      </View>

      {/* Reel buttons */}
      <View className="items-center justify-end gap-5 pb-2" style={{ width: RAIL }}>
        <RailButton icon={isSaved ? 'bookmark' : 'bookmark-outline'} label={isSaved ? 'Saved' : 'Save'} color={isSaved ? ng.emerald : SOFT} onPress={onSave} />
        <RailButton icon="sparkles-outline" label="Ask AI" color={ng.emerald} onPress={onAsk} />
        {onGmail ? <RailButton icon="mail-outline" label="Gmail" color={SOFT} onPress={onGmail} /> : null}
        <RailButton icon="share-social-outline" label="Share" color={SOFT} onPress={onShare} />
        {left != null && left > 0 ? <Text className="font-inter text-[11px] text-ng-faint">{left} more</Text> : <View className="h-[14px]" />}
      </View>
    </View>
  );
}

function RailButton({ icon, label, color, onPress }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; color: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6} className="items-center gap-1 active:opacity-70">
      <View className="h-12 w-12 items-center justify-center rounded-full border border-ng-line bg-ng-card">
        <Ionicons name={icon} size={21} color={color} />
      </View>
      <Text className="font-inter text-[11px] text-ng-faint">{label}</Text>
    </Pressable>
  );
}

function EndPage({ height, loading, title, text, action }: { height: number; loading: boolean; title: string; text: string; action?: { label: string; onPress: () => void } }) {
  return (
    <View style={{ height }} className="items-center justify-center gap-4 px-8">
      {loading ? (
        <ActivityIndicator color={ng.emerald} />
      ) : (
        <>
          <View className="h-16 w-16 items-center justify-center rounded-full" style={{ backgroundColor: ng.emeraldSoft }}>
            <Ionicons name="checkmark" size={30} color={ng.emerald} />
          </View>
          <Text className="text-center font-display text-[24px] text-ng-ink">{title}</Text>
          <Text className="text-center font-inter text-[14px] leading-[21px] text-ng-muted">{text}</Text>
          {action ? (
            <Pressable accessibilityRole="button" onPress={action.onPress} className="mt-2 h-11 items-center justify-center rounded-full px-6 active:opacity-80" style={{ backgroundColor: ng.emerald }}>
              <Text className="font-display-medium text-[15px]" style={{ color: ng.bg }}>
                {action.label}
              </Text>
            </Pressable>
          ) : null}
        </>
      )}
    </View>
  );
}

function Empty({ icon, title, text }: { icon: React.ComponentProps<typeof Ionicons>['name']; title: string; text: string }) {
  return (
    <View className="flex-1 items-center justify-center px-8">
      <Ionicons name={icon} size={34} color={ng.faint} />
      <Text className="mb-2 mt-4 text-center font-display text-[22px] text-ng-ink">{title}</Text>
      <Text className="text-center font-inter text-[14px] leading-[21px] text-ng-muted">{text}</Text>
    </View>
  );
}
