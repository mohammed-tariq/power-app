import React, { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { IconButton, Muted, Screen, ScreenTitle } from '../../components/ui';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { getDisplayName, setDisplayName } from '../../services/profile';
import { ng } from '../../theme/nightGarden';

type Nav = NativeStackNavigationProp<RootStackParamList>;

type Item = {
  key: keyof RootStackParamList;
  params?: RootStackParamList[keyof RootStackParamList];
  label: string;
  hint: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
};

const ITEMS: Item[] = [
  { key: 'Main', params: { screen: 'GoalsTasks' }, label: 'Plan', hint: 'Tasks, goals and focus', icon: 'checkbox-outline' },
  { key: 'AboutMe', label: 'About me', hint: 'Facts every expert and Ask AI should know', icon: 'person-outline' },
  { key: 'Notifications', label: 'Notifications', hint: 'Salah, tasks, bills, reminders, quiet hours', icon: 'notifications-outline' },
  { key: 'Account', label: 'Account & sync', hint: 'Back up to the cloud, use on more phones', icon: 'cloud-outline' },
  { key: 'AiSettings', label: 'AI settings', hint: 'Provider, key, budget, privacy, instructions', icon: 'sparkles-outline' },
  { key: 'Courses', label: 'Courses', hint: 'Ongoing, upcoming and completed, with progress', icon: 'school-outline' },
  { key: 'Library', label: 'Library', hint: 'Books, articles and videos with AI summaries', icon: 'library-outline' },
  { key: 'PointsNotes', label: 'Notes', hint: 'Folders and pages', icon: 'layers-outline' },
  { key: 'Review', label: 'Weekly review', hint: 'Scores, numbers, trophies, monthly recap', icon: 'stats-chart-outline' },
];

/** Opened from the profile button: everything that isn't on the bottom bar. */
export function ProfileScreen() {
  const navigation = useNavigation<Nav>();
  const [name, setName] = useState('');

  useEffect(() => {
    void getDisplayName().then(setName);
  }, []);

  return (
    <Screen withNav={false}>
      <View className="flex-row items-center gap-3">
        <IconButton accessibilityLabel="Back" onPress={() => navigation.goBack()}>
          <Ionicons name="chevron-back" size={20} color={ng.ink} />
        </IconButton>
        <ScreenTitle>More</ScreenTitle>
      </View>
      <View className="gap-2">
        <Text nativeID="nameLabel" className="font-inter-medium text-[13px] text-ng-muted">
          Your name (used in the greeting)
        </Text>
        <TextInput
          accessibilityLabelledBy="nameLabel"
          value={name}
          onChangeText={setName}
          onEndEditing={() => void setDisplayName(name)}
          placeholder="e.g. Mohammed Tariq"
          placeholderTextColor={ng.faint}
          autoCapitalize="words"
          className="h-12 rounded-2xl border border-ng-line bg-ng-card px-4 font-inter text-[15px] text-ng-ink"
        />
      </View>
      <View className="gap-2.5">
        {ITEMS.map((it) => (
          <Pressable
            key={it.label}
            accessibilityRole="button"
            onPress={() => (navigation.navigate as (name: string, params?: object) => void)(it.key, it.params)}
            className="flex-row items-center gap-3 rounded-2xl border border-ng-line bg-ng-card px-4 py-3.5 active:opacity-80"
          >
            <View className="h-10 w-10 items-center justify-center rounded-xl bg-ng-raised">
              <Ionicons name={it.icon} size={20} color={ng.emerald} />
            </View>
            <View className="flex-1 gap-0.5">
              <Text className="font-inter-semibold text-[15px] text-ng-ink">{it.label}</Text>
              <Muted className="text-xs">{it.hint}</Muted>
            </View>
            <Ionicons name="chevron-forward" size={18} color={ng.muted} />
          </Pressable>
        ))}
      </View>
    </Screen>
  );
}
