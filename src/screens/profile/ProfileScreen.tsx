import React, { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { IconButton, Muted, Screen, ScreenTitle } from '../../components/ui';
import { useDatabase } from '../../context/DatabaseContext';
import { getDueFlashcards } from '../../db/learningRepos';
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

/** What you use, apart from how the app is set up. */
const YOURS: Item[] = [
  { key: 'Main', params: { screen: 'GoalsTasks', params: { screen: 'Focus', params: { tab: 'Tasks' } } }, label: 'Plan', hint: 'Tasks, goals and focus', icon: 'checkbox-outline' },
  { key: 'Main', params: { screen: 'GoalsTasks', params: { screen: 'Focus', params: { tab: 'Habits' } } }, label: 'Habits', hint: 'Tick today, see your streaks', icon: 'flame-outline' },
  { key: 'Courses', label: 'Courses', hint: 'Ongoing, upcoming and completed', icon: 'school-outline' },
  { key: 'Library', label: 'Library', hint: 'Books, articles and videos with AI summaries', icon: 'library-outline' },
  { key: 'PointsNotes', label: 'Notes', hint: 'Folders and pages', icon: 'layers-outline' },
  { key: 'Review', label: 'Weekly review', hint: 'Your week and month in plain numbers', icon: 'stats-chart-outline' },
];

const SETTINGS: Item[] = [
  { key: 'AboutMe', label: 'About me', hint: 'Facts every expert and Ask AI should know', icon: 'person-outline' },
  { key: 'Notifications', label: 'Notifications', hint: 'Salah, Fajr alarm, tasks, bills, quiet hours', icon: 'notifications-outline' },
  { key: 'Account', label: 'Account & sync', hint: 'Back up to the cloud, use on more phones', icon: 'cloud-outline' },
  { key: 'AiSettings', label: 'AI settings', hint: 'Budget, privacy, instructions', icon: 'sparkles-outline' },
];

/** Opened from the profile button: everything that isn't on the bottom bar. */
export function ProfileScreen() {
  const navigation = useNavigation<Nav>();
  const { db } = useDatabase();
  const [name, setName] = useState('');
  const [due, setDue] = useState(0);

  useEffect(() => {
    void getDisplayName().then(setName);
  }, []);
  useEffect(() => {
    if (db) void getDueFlashcards(db).then((c) => setDue(c.length)).catch(() => {});
  }, [db]);

  const row = (it: Item) => (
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
        <Muted className="text-xs">{it.key === 'Library' && due ? `${due} flashcard${due === 1 ? '' : 's'} to review` : it.hint}</Muted>
      </View>
      <Ionicons name="chevron-forward" size={18} color={ng.muted} />
    </Pressable>
  );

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
        <Muted className="text-xs uppercase tracking-[1px]">Your stuff</Muted>
        {YOURS.map(row)}
      </View>
      <View className="gap-2.5">
        <Muted className="text-xs uppercase tracking-[1px]">Settings</Muted>
        {SETTINGS.map(row)}
      </View>
    </Screen>
  );
}
