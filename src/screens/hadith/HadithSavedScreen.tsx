import React, { useEffect, useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { IconButton, Muted } from '../../components/ui';
import { useDatabase } from '../../context/DatabaseContext';
import { getHadithBookmarks, type HadithBookmarkRow } from '../../db/hadithRepos';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import type { CollectionId, Hadith } from '../../services/hadith';
import { ng } from '../../theme/nightGarden';
import { HadithCard, hadithRef, useHadithBookmarks } from './HadithCard';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const toHadith = (r: HadithBookmarkRow): Hadith => ({
  collection: r.collection as CollectionId,
  number: r.number,
  text: r.text_en,
  arabic: r.text_ar,
  grade: r.grade,
  book: null,
});

export function HadithSavedScreen() {
  const navigation = useNavigation<Nav>();
  const insets = useSafeAreaInsets();
  const { db, revision } = useDatabase();
  const bookmarks = useHadithBookmarks();
  const [rows, setRows] = useState<HadithBookmarkRow[]>([]);

  useEffect(() => {
    if (db) void getHadithBookmarks(db).then(setRows);
  }, [db, revision]);

  return (
    <FlatList
      className="flex-1 bg-ng-bg"
      data={rows}
      keyExtractor={(r) => r.key}
      contentContainerStyle={{ paddingTop: insets.top + 24, paddingBottom: insets.bottom + 28, paddingHorizontal: 20, gap: 14 }}
      ListHeaderComponent={
        <View className="flex-row items-center gap-3">
          <IconButton accessibilityLabel="Back" onPress={() => navigation.goBack()}>
            <Ionicons name="chevron-back" size={20} color={ng.ink} />
          </IconButton>
          <Text accessibilityRole="header" className="font-display text-2xl text-ng-ink">
            Saved hadith
          </Text>
        </View>
      }
      ListEmptyComponent={<Muted className="text-center">Tap Save on any hadith to keep it here, with your notes.</Muted>}
      renderItem={({ item }) => {
        const h = toHadith(item);
        return (
          <HadithCard
            hadith={h}
            label={hadithRef(h)}
            bookmarks={bookmarks}
            onOpen={() => navigation.navigate('HadithDetail', { collection: h.collection, number: h.number })}
          />
        );
      }}
    />
  );
}
