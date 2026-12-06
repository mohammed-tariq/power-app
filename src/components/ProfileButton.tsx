import React, { useCallback, useState } from 'react';
import { Pressable, Text } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import type { RootStackParamList } from '../navigation/RootNavigator';
import { getDisplayName, initialsOf } from '../services/profile';
import { ng } from '../theme/nightGarden';

/** Round initials button in every tab's header; opens More (settings, money, learning…). */
export function ProfileButton() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [name, setName] = useState('');

  useFocusEffect(
    useCallback(() => {
      void getDisplayName().then(setName);
    }, []),
  );

  const initials = initialsOf(name);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="More: settings and all sections"
      onPress={() => navigation.navigate('Profile')}
      className="h-11 w-11 items-center justify-center rounded-full border border-ng-line bg-ng-card active:opacity-80"
    >
      {initials ? (
        <Text className="font-inter-semibold text-sm text-ng-ink">{initials}</Text>
      ) : (
        <Ionicons name="person-outline" size={20} color={ng.ink} />
      )}
    </Pressable>
  );
}
