import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, View, type ViewToken } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { IconButton, Muted, ProgressBar } from '../../components/ui';
import { useDatabase } from '../../context/DatabaseContext';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { COLLECTIONS, collectionName, loadSection, loadSections, type Hadith, type HadithLang } from '../../services/hadith';
import { setReadingProgress } from '../../services/hadithProgress';
import { ng } from '../../theme/nightGarden';
import { HadithCard, useHadithBookmarks, type ReadMode } from './HadithCard';

type Mode = { id: string; label: string; lang: HadithLang; read: ReadMode };
const MODES: Mode[] = [
  { id: 'both', label: 'Arabic + English', lang: 'eng', read: 'both' },
  { id: 'eng', label: 'English', lang: 'eng', read: 'translation' },
  { id: 'urd', label: 'Urdu', lang: 'urd', read: 'translation' },
];
const SCALES = [1, 1.15, 1.3];

/** One book of a collection, with reading position saved as you scroll. */
export function HadithReaderScreen() {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { params } = useRoute<RouteProp<RootStackParamList, 'HadithReader'>>();
  const { collection, section, focus } = params;
  const { db } = useDatabase();
  const bookmarks = useHadithBookmarks();

  const hasUrdu = COLLECTIONS.find((c) => c.id === collection)?.urdu ?? false;
  const modes = hasUrdu ? MODES : MODES.slice(0, 2);
  const [mode, setMode] = useState(modes[0]!);
  const [scale, setScale] = useState(0);
  const [items, setItems] = useState<Hadith[] | null>(null);
  const [current, setCurrent] = useState(focus ?? 0);
  const listRef = useRef<FlatList<Hadith>>(null);

  const book = loadSections(collection).find((s) => s.number === section);

  useEffect(() => {
    let cancelled = false;
    setItems(null);
    void loadSection(db, collection, section, mode.lang).then((list) => !cancelled && setItems(list));
    return () => {
      cancelled = true;
    };
  }, [db, collection, section, mode.lang]);

  // Jump to the saved position once loaded.
  useEffect(() => {
    if (!items || !focus) return;
    const idx = items.findIndex((h) => h.number === focus);
    if (idx > 0) setTimeout(() => listRef.current?.scrollToIndex({ index: idx, animated: false, viewPosition: 0 }), 50);
  }, [items, focus]);

  const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken<Hadith>[] }) => {
    const first = viewableItems[0]?.item;
    if (!first) return;
    setCurrent(first.number);
    void setReadingProgress(first.collection, { section: first.book ?? section, number: first.number });
  }).current;

  const idx = items ? Math.max(0, items.findIndex((h) => h.number === current)) : 0;

  const onScrollToIndexFailed = useCallback((info: { index: number }) => {
    setTimeout(() => listRef.current?.scrollToIndex({ index: info.index, animated: false }), 200);
  }, []);

  return (
    <View className="flex-1 bg-ng-bg" style={{ paddingTop: insets.top }}>
      <View className="gap-2.5 border-b border-ng-raised px-5 pb-3 pt-5">
        <View className="flex-row items-center gap-3">
          <IconButton accessibilityLabel="Back" onPress={() => navigation.goBack()}>
            <Ionicons name="chevron-back" size={20} color={ng.ink} />
          </IconButton>
          <View className="flex-1">
            <Text numberOfLines={1} className="font-inter text-xs text-ng-amber">
              {collectionName(collection)} · Book {section}
            </Text>
            <Text numberOfLines={1} className="font-inter-semibold text-base text-ng-ink">
              {book?.title ?? ''}
            </Text>
          </View>
          <IconButton accessibilityLabel="Text size" onPress={() => setScale((s) => (s + 1) % SCALES.length)}>
            <Text className="font-inter-semibold text-sm text-ng-ink">Aa</Text>
          </IconButton>
        </View>
        <View accessibilityRole="tablist" className="flex-row gap-1 rounded-xl border border-ng-line bg-ng-card p-[3px]">
          {modes.map((m) => (
            <Pressable
              key={m.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: mode.id === m.id }}
              onPress={() => setMode(m)}
              className={`h-8 flex-1 items-center justify-center rounded-[9px] ${mode.id === m.id ? 'bg-ng-line' : ''}`}
            >
              <Text className={`font-inter-semibold text-xs ${mode.id === m.id ? 'text-ng-ink' : 'text-ng-muted'}`}>{m.label}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      {!items ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={ng.amber} />
        </View>
      ) : items.length === 0 ? (
        <View className="flex-1 items-center justify-center px-8">
          <Muted className="text-center">Couldn&apos;t load this book. Connect once and it will be saved for offline reading.</Muted>
        </View>
      ) : (
        <FlatList
          ref={listRef}
          data={items}
          keyExtractor={(h) => String(h.number)}
          contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 20 }}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
          onScrollToIndexFailed={onScrollToIndexFailed}
          renderItem={({ item }) => (
            <HadithCard
              hadith={item}
              mode={mode.read}
              textScale={SCALES[scale]}
              highlight={item.number === focus}
              label={item.number === focus ? `Hadith ${item.number} · you're here` : undefined}
              bookmarks={bookmarks}
            />
          )}
        />
      )}

      {items?.length ? (
        <View
          className="mx-5 flex-row items-center gap-2.5 rounded-2xl border border-ng-line bg-ng-card px-3.5 py-2.5"
          style={{ marginBottom: insets.bottom + 12 }}
        >
          <View className="flex-1">
            <ProgressBar value={(idx + 1) / items.length} color={ng.amber} height={6} />
          </View>
          <Muted className="text-xs">
            {idx + 1} of {items.length} in this book
          </Muted>
        </View>
      ) : null}
    </View>
  );
}
