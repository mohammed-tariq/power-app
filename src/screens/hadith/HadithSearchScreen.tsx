import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { Chip, IconButton, Muted } from '../../components/ui';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import {
  COLLECTIONS,
  downloadCollection,
  isDownloaded,
  searchHadith,
  type CollectionId,
  type Hadith,
} from '../../services/hadith';
import { ng } from '../../theme/nightGarden';
import { GradeTag, hadithRef } from './HadithCard';

type Nav = NativeStackNavigationProp<RootStackParamList>;

/** Offline keyword search over collections the user has downloaded (~1–5 MB each). */
export function HadithSearchScreen() {
  const navigation = useNavigation<Nav>();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [sahihOnly, setSahihOnly] = useState(false);
  const [short, setShort] = useState(false);
  const [downloaded, setDownloaded] = useState<Set<CollectionId>>(new Set());
  const [downloading, setDownloading] = useState<CollectionId | null>(null);
  const [results, setResults] = useState<Hadith[]>([]);
  const [total, setTotal] = useState(0);
  const [searching, setSearching] = useState(false);

  const refreshDownloaded = useCallback(async () => {
    const flags = await Promise.all(COLLECTIONS.map(async (c) => [c.id, await isDownloaded(c.id)] as const));
    setDownloaded(new Set(flags.filter(([, ok]) => ok).map(([id]) => id)));
  }, []);

  useEffect(() => {
    void refreshDownloaded();
  }, [refreshDownloaded]);

  // Debounced search.
  useEffect(() => {
    if (!query.trim() || downloaded.size === 0) {
      setResults([]);
      setTotal(0);
      return;
    }
    setSearching(true);
    const id = setTimeout(() => {
      void searchHadith(query, [...downloaded], { sahihOnly, short })
        .then((r) => {
          setResults(r.results);
          setTotal(r.total);
        })
        .finally(() => setSearching(false));
    }, 300);
    return () => clearTimeout(id);
  }, [query, sahihOnly, short, downloaded]);

  const download = async (c: CollectionId) => {
    setDownloading(c);
    await downloadCollection(c);
    setDownloading(null);
    await refreshDownloaded();
  };

  const notDownloaded = COLLECTIONS.filter((c) => !downloaded.has(c.id));

  return (
    <View className="flex-1 bg-ng-bg" style={{ paddingTop: insets.top + 24 }}>
      <View className="gap-3.5 px-5 pb-2">
        <View className="flex-row items-center gap-3">
          <IconButton accessibilityLabel="Back" onPress={() => navigation.goBack()}>
            <Ionicons name="chevron-back" size={20} color={ng.ink} />
          </IconButton>
          <View className="h-[54px] flex-1 flex-row items-center gap-2.5 rounded-[18px] bg-ng-card px-4" style={{ borderWidth: 1.5, borderColor: ng.amber }}>
            <Ionicons name="search" size={18} color={ng.amber} />
            <TextInput
              accessibilityLabel="Search hadith"
              value={query}
              onChangeText={setQuery}
              autoFocus
              placeholder="e.g. kindness to parents"
              placeholderTextColor={ng.faint}
              className="flex-1 font-inter text-[15px] text-ng-ink"
              returnKeyType="search"
            />
          </View>
        </View>
        <View className="flex-row flex-wrap gap-2">
          <Chip tone="amber" label="Sahih only" selected={sahihOnly} onPress={() => setSahihOnly((v) => !v)} />
          <Chip tone="amber" label="Short" selected={short} onPress={() => setShort((v) => !v)} />
        </View>
        <Muted>
          {downloaded.size === 0
            ? 'Download a collection below to search it offline.'
            : searching
              ? 'Searching…'
              : query.trim()
                ? `${total} results · ${downloaded.size} ${downloaded.size === 1 ? 'collection' : 'collections'}, offline`
                : `Searching ${[...downloaded].length} downloaded ${downloaded.size === 1 ? 'collection' : 'collections'}`}
        </Muted>
      </View>

      <FlatList
        data={results}
        keyExtractor={(h) => `${h.collection}:${h.number}`}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 28, gap: 10 }}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={searching ? <ActivityIndicator color={ng.amber} /> : null}
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() => navigation.navigate('HadithDetail', { collection: item.collection, number: item.number })}
            className="gap-1.5 rounded-[18px] border border-ng-line bg-ng-card p-3.5 active:opacity-80"
          >
            <View className="flex-row justify-between">
              <Text className="font-inter-semibold text-xs text-ng-amber">{hadithRef(item)}</Text>
              <GradeTag grade={item.grade} />
            </View>
            <Text numberOfLines={5} className="font-inter text-sm leading-5 text-ng-ink">
              {item.text}
            </Text>
          </Pressable>
        )}
        ListFooterComponent={
          notDownloaded.length ? (
            <View className="mt-4 gap-2">
              <Text className="font-inter-semibold text-xs uppercase tracking-[0.7px] text-ng-muted">Download for offline search</Text>
              {notDownloaded.map((c) => (
                <Pressable
                  key={c.id}
                  accessibilityRole="button"
                  disabled={downloading != null}
                  onPress={() => void download(c.id)}
                  className="flex-row items-center justify-between rounded-2xl border border-ng-line bg-ng-card px-4 py-3"
                >
                  <Text className="font-inter text-sm text-ng-ink">{c.name}</Text>
                  {downloading === c.id ? (
                    <ActivityIndicator color={ng.amber} />
                  ) : (
                    <Ionicons name="cloud-download-outline" size={20} color={ng.amber} />
                  )}
                </Pressable>
              ))}
            </View>
          ) : null
        }
      />
    </View>
  );
}
