import type { Ionicons } from '@expo/vector-icons';
import type React from 'react';

import type { RootStackParamList } from './RootNavigator';

export type MoreItem = {
  key: keyof RootStackParamList;
  params?: RootStackParamList[keyof RootStackParamList];
  label: string;
  /** Shorter name for the swipe-up grid. */
  short?: string;
  hint: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
};

/** What you use, apart from how the app is set up. Listed on More and in the swipe-up sheet. */
export const MORE_YOURS: MoreItem[] = [
  { key: 'Main', params: { screen: 'GoalsTasks', params: { screen: 'Focus', params: { tab: 'Tasks' } } }, label: 'Plan', hint: 'Tasks, goals and focus', icon: 'checkbox-outline' },
  { key: 'Main', params: { screen: 'GoalsTasks', params: { screen: 'Focus', params: { tab: 'Habits' } } }, label: 'Habits', hint: 'Tick today, see your streaks', icon: 'flame-outline' },
  { key: 'Months', label: 'Months', hint: 'How each month went: spending, budget, top places', icon: 'bar-chart-outline' },
  { key: 'SavingsGoals', label: 'Saving for', hint: 'What you want to buy, and when you can afford it', icon: 'flag-outline' },
  { key: 'KeepInTouch', label: 'Keep in touch', short: 'Keep in touch', hint: 'Family and friends: call, message or visit', icon: 'call-outline' },
  { key: 'Courses', label: 'Courses', hint: 'Ongoing, upcoming and completed', icon: 'school-outline' },
  { key: 'Library', label: 'Library', hint: 'Books, articles and videos with AI summaries', icon: 'library-outline' },
  { key: 'PointsNotes', label: 'Notes', hint: 'Folders and pages', icon: 'layers-outline' },
  { key: 'Review', label: 'Weekly review', short: 'Review', hint: 'Your week and month in plain numbers', icon: 'stats-chart-outline' },
];

export const MORE_SETTINGS: MoreItem[] = [
  { key: 'AboutMe', label: 'About me', hint: 'Facts every expert and Ask AI should know', icon: 'person-outline' },
  { key: 'Notifications', label: 'Notifications', hint: 'Salah, Fajr alarm, tasks, bills, quiet hours', icon: 'notifications-outline' },
  { key: 'Account', label: 'Account & sync', hint: 'Back up to the cloud, use on more phones', icon: 'cloud-outline' },
  { key: 'AiSettings', label: 'AI settings', hint: 'Budget, privacy, instructions', icon: 'sparkles-outline' },
];

/** Opens a More item from any navigator (tab screens bubble up to the root stack). */
export function openMoreItem(navigation: { navigate: unknown }, it: MoreItem) {
  (navigation.navigate as (name: string, params?: object) => void)(it.key, it.params as object | undefined);
}
