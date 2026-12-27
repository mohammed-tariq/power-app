import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import type { RootStackParamList } from '../navigation/RootNavigator';
import { useNeeds } from '../screens/needs/useNeeds';
import { ng } from '../theme/nightGarden';

/**
 * Top-right of every tab: "Needs you", with a count of things waiting on the user.
 * (More moved to the swipe-up sheet on the bottom bar.)
 */
export function ProfileButton() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { items } = useNeeds();
  const n = items?.length ?? 0;
  const urgent = !!items?.some((i) => i.warm);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={n ? `Needs you: ${n} things` : 'Needs you: all clear'}
      onPress={() => navigation.navigate('NeedsYou')}
      className="h-11 w-11 items-center justify-center rounded-full border border-ng-line bg-ng-card active:opacity-80"
    >
      <Ionicons name={n ? 'flash' : 'flash-outline'} size={19} color={n ? (urgent ? ng.amber : ng.emerald) : ng.muted} />
      {n ? (
        <View
          className="absolute -right-1 -top-1 h-5 min-w-5 items-center justify-center rounded-full px-1"
          style={{ backgroundColor: urgent ? ng.amber : ng.emerald, borderWidth: 2, borderColor: ng.bg }}
        >
          <Text className="font-inter-semibold text-[10.5px]" style={{ color: ng.bg }}>
            {n > 9 ? '9+' : n}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}
