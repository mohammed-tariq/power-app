import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GoalsScreen } from '../goals/GoalsScreen';
import { TasksScreen } from '../tasks/TasksScreen';
import { useTheme } from '../../context/ThemeContext';

type Segment = 'tasks' | 'goals';

/**
 * Combined workspace: Tasks and Goals share one tab with a top toggle.
 */
export function FocusScreen() {
  const insets = useSafeAreaInsets();
  const { isDark } = useTheme();
  const [segment, setSegment] = useState<Segment>('tasks');

  const chip = (active: boolean) =>
    `flex-1 items-center rounded-2xl py-3 ${
      active
        ? isDark
          ? 'bg-accent'
          : 'bg-accent'
        : isDark
          ? 'bg-dsurface-muted'
          : 'bg-surface-muted'
    }`;

  const chipText = (active: boolean) =>
    `text-sm font-semibold ${active ? 'text-white' : isDark ? 'text-dink-muted' : 'text-ink-muted'}`;

  return (
    <View
      className={`flex-1 ${isDark ? 'bg-dsurface' : 'bg-surface'}`}
      style={{ paddingTop: insets.top + 8 }}
    >
      <View className="px-5 pb-3">
        <Text className={`text-2xl font-semibold ${isDark ? 'text-dink' : 'text-ink'}`}>
          Goals & tasks
        </Text>
        <Text className={`mt-1 text-sm ${isDark ? 'text-dink-muted' : 'text-ink-muted'}`}>
          Switch between your list and long-term goals.
        </Text>
        <View className={`mt-4 flex-row gap-2 rounded-3xl p-1 ${isDark ? 'bg-dsurface-card' : 'bg-white'}`}>
          <Pressable onPress={() => setSegment('tasks')} className={chip(segment === 'tasks')}>
            <Text className={chipText(segment === 'tasks')}>Tasks</Text>
          </Pressable>
          <Pressable onPress={() => setSegment('goals')} className={chip(segment === 'goals')}>
            <Text className={chipText(segment === 'goals')}>Goals</Text>
          </Pressable>
        </View>
      </View>

      <View className="flex-1">
        {segment === 'tasks' ? <TasksScreen embedded /> : <GoalsScreen embedded />}
      </View>
    </View>
  );
}
