import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';

import { Card } from '../../components/ui';
import { DAILY_QUOTES, anotherQuoteIndex, quoteIndexOfTheDay } from '../../data/dailyQuotes';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { ng } from '../../theme/nightGarden';

const PICK_KEY = '@power_app_quote_pick';

/** A new quote every day, kept in the app so it shows offline too. Refresh for another; it stays for the day. */
export function DailyQuoteCard() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const now = new Date();
  const day = format(now, 'yyyy-MM-dd');
  const [index, setIndex] = useState(() => quoteIndexOfTheDay(now));

  useEffect(() => {
    void AsyncStorage.getItem(PICK_KEY)
      .then((raw) => {
        const pick = raw ? (JSON.parse(raw) as { day: string; index: number }) : null;
        if (pick?.day === day && DAILY_QUOTES[pick.index]) setIndex(pick.index);
      })
      .catch(() => {});
  }, [day]);

  const refresh = () => {
    const next = anotherQuoteIndex(index);
    setIndex(next);
    void AsyncStorage.setItem(PICK_KEY, JSON.stringify({ day, index: next })).catch(() => {});
  };

  const q = DAILY_QUOTES[index]!;
  return (
    <Card accessibilityLabel={`Today's words: ${q.text}, ${q.author}`} style={{ gap: 8 }}>
      <View className="flex-row items-center justify-between">
        <Text className="font-inter text-[11.5px] text-ng-faint">Today's words · {format(now, 'd MMM')}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Another quote" onPress={refresh} hitSlop={10}>
          <Ionicons name="refresh" size={17} color={ng.faint} />
        </Pressable>
      </View>
      <Text className="font-display-medium text-[17px] leading-[25px] text-ng-ink">“{q.text}”</Text>
      <View className="flex-row items-center justify-between">
        <Text className="flex-1 font-inter-semibold text-xs text-ng-emerald">— {q.author}</Text>
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={() =>
            navigation.navigate('Main', {
              screen: 'Ask',
              params: {
                ask: {
                  text: `Explain this quote: "${q.text}" (${q.author})`,
                  at: Date.now(),
                },
              },
            })
          }
        >
          <Text className="font-inter-semibold text-xs text-ng-muted">Explain with AI ›</Text>
        </Pressable>
      </View>
    </Card>
  );
}
