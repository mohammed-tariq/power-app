import React, { useCallback, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { IconButton, Muted } from '../../components/ui';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { COLLECTIONS, collectionName, loadSections } from '../../services/hadith';
import { getReadingProgress, type ReadingPosition } from '../../services/hadithProgress';
import { ng } from '../../theme/nightGarden';

type Nav = NativeStackNavigationProp<RootStackParamList>;

/** Books of one collection, or (no param) the list of all collections. */
export function HadithBooksScreen() {
  const navigation = useNavigation<Nav>();
  const { params } = useRoute<RouteProp<RootStackParamList, 'HadithBooks'>>();
  const insets = useSafeAreaInsets();
  const collection = params?.collection;
  const [pos, setPos] = useState<ReadingPosition | undefined>();

  useFocusEffect(
    useCallback(() => {
      if (collection) void getReadingProgress().then((p) => setPos(p[collection]));
    }, [collection]),
  );

  const header = (
    <View className="flex-row items-center gap-3 pb-3">
      <IconButton accessibilityLabel="Back" onPress={() => navigation.goBack()}>
        <Ionicons name="chevron-back" size={20} color={ng.ink} />
      </IconButton>
      <View className="flex-1">
        <Text accessibilityRole="header" numberOfLines={1} className="font-display text-2xl text-ng-ink">
          {collection ? collectionName(collection) : 'Collections'}
        </Text>
        {collection ? <Muted className="text-xs">{loadSections(collection).length} books</Muted> : null}
      </View>
    </View>
  );

  const pad = { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 28, paddingHorizontal: 20, gap: 8 };

  if (!collection) {
    return (
      <FlatList
        className="flex-1 bg-ng-bg"
        contentContainerStyle={pad}
        ListHeaderComponent={header}
        data={COLLECTIONS}
        keyExtractor={(c) => c.id}
        renderItem={({ item }) => (
          <Row
            title={item.name}
            sub={`${loadSections(item.id).length} ${loadSections(item.id).length === 1 ? 'book' : 'books'}`}
            onPress={() => navigation.push('HadithBooks', { collection: item.id })}
          />
        )}
      />
    );
  }

  return (
    <FlatList
      className="flex-1 bg-ng-bg"
      contentContainerStyle={pad}
      ListHeaderComponent={header}
      data={loadSections(collection)}
      keyExtractor={(s) => String(s.number)}
      renderItem={({ item }) => {
        const here = pos?.section === item.number;
        return (
          <Row
            title={`${item.number}. ${item.title}`}
            sub={`${item.last - item.first + 1} hadith${here ? ' · you are here' : ''}`}
            highlight={here}
            onPress={() =>
              navigation.navigate('HadithReader', { collection, section: item.number, focus: here ? pos?.number : undefined })
            }
          />
        );
      }}
    />
  );
}

function Row({ title, sub, highlight, onPress }: { title: string; sub: string; highlight?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="flex-row items-center gap-3 rounded-2xl bg-ng-card px-4 py-3.5 active:opacity-80"
      style={{ borderWidth: highlight ? 1.5 : 1, borderColor: highlight ? ng.amber : ng.line }}
    >
      <View className="flex-1 gap-0.5">
        <Text className="font-inter-semibold text-[15px] text-ng-ink">{title}</Text>
        <Muted className={`text-xs ${highlight ? 'text-ng-amber' : ''}`}>{sub}</Muted>
      </View>
      <Ionicons name="chevron-forward" size={18} color={ng.muted} />
    </Pressable>
  );
}
