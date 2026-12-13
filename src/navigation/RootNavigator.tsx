import React from 'react';
import { DarkTheme, NavigatorScreenParams, StackActions } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';

import { BottomNav } from '../components/BottomNav';
import { ng } from '../theme/nightGarden';
import { AssistantScreen, ExpertChatScreen } from '../screens/assistant/AssistantScreen';
import { ExpertProfileScreen } from '../screens/assistant/ExpertProfileScreen';
import { NotificationsScreen } from '../screens/profile/NotificationsScreen';
import { AboutMeScreen } from '../screens/profile/AboutMeScreen';
import { ProfileScreen } from '../screens/profile/ProfileScreen';
import { HadithScreen } from '../screens/hadith/HadithScreen';
import { HadithBooksScreen } from '../screens/hadith/HadithBooksScreen';
import { HadithReaderScreen } from '../screens/hadith/HadithReaderScreen';
import { HadithDetailScreen } from '../screens/hadith/HadithDetailScreen';
import { HadithSearchScreen } from '../screens/hadith/HadithSearchScreen';
import { HadithSavedScreen } from '../screens/hadith/HadithSavedScreen';
import { ReviewScreen } from '../screens/review/ReviewScreen';
import { AccountScreen } from '../screens/account/AccountScreen';
import type { CollectionId } from '../services/hadith';
import { TodayScreen } from '../screens/today/TodayScreen';
import { DeenScreen } from '../screens/deen/DeenScreen';
import { QiblaScreen } from '../screens/deen/QiblaScreen';
import { PlanScreen } from '../screens/plan/PlanScreen';
import { TaskDetailScreen } from '../screens/tasks/TaskDetailScreen';
import { TaskEditScreen } from '../screens/tasks/TaskEditScreen';
import { GoalDetailScreen } from '../screens/goals/GoalDetailScreen';
import { GoalEditScreen } from '../screens/goals/GoalEditScreen';
import { HabitsScreen } from '../screens/habits/HabitsScreen';
import { MoneyScreen } from '../screens/money/MoneyScreen';
import { WalletSetupScreen } from '../screens/money/WalletSetupScreen';
import { ZakatScreen } from '../screens/money/ZakatScreen';
import { SubscriptionsScreen } from '../screens/subscriptions/SubscriptionsScreen';
import { PointsNotesHomeScreen } from '../screens/pointsnotes/PointsNotesHomeScreen';
import { NotesBrowseScreen } from '../screens/pointsnotes/NotesBrowseScreen';
import { PageEditorScreen } from '../screens/pointsnotes/PageEditorScreen';
import { AiSettingsScreen } from '../screens/ai/AiSettingsScreen';
import { SavingsGoalsScreen } from '../screens/money/SavingsGoalsScreen';
import { SavingsGoalScreen } from '../screens/money/SavingsGoalScreen';
import { DebtsScreen } from '../screens/money/DebtsScreen';
import { DebtScreen } from '../screens/money/DebtScreen';
import { LibraryScreen } from '../screens/learn/LibraryScreen';
import { LibraryItemScreen } from '../screens/learn/LibraryItemScreen';
import { CoursesScreen } from '../screens/learn/CoursesScreen';
import { CourseScreen } from '../screens/learn/CourseScreen';
import { NetWorthScreen } from '../screens/money/NetWorthScreen';
import { HistoryScreen } from '../screens/money/HistoryScreen';
import { JourneyScreen } from '../screens/journey/JourneyScreen';
import { JourneyAreaScreen } from '../screens/journey/JourneyAreaScreen';
import { JourneyNextScreen } from '../screens/journey/JourneyNextScreen';
import { JourneyReviewScreen } from '../screens/journey/JourneyReviewScreen';
import { LadderHistoryScreen } from '../screens/journey/LadderHistoryScreen';
import type { AreaKey } from '../journey/types';

export type GoalsTasksStackParamList = {
  /** `tab` opens Plan on Tasks, Habits or Goals. */
  Focus: { tab?: 'Tasks' | 'Habits' | 'Goals' } | undefined;
  TaskDetail: { taskId: string };
  TaskEdit: { taskId?: string };
  GoalDetail: { goalId: string };
  GoalEdit: { goalId?: string };
};

export type PointsNotesStackParamList = {
  PointsNotesHome: undefined;
  NotesBrowse: { parentId: string; title: string };
  /** `quick`: a new note from Today, opened ready to type and dropped if left empty. */
  PageEditor: { pageId: string; quick?: boolean };
};

/** Tabs: Today (Home) · Deen (Spiritual) · Ask AI · Journey · Money. Plan (GoalsTasks) is a tab route kept off the bar, opened from Today and More. */
export type MainTabParamList = {
  Home: undefined;
  GoalsTasks: NavigatorScreenParams<GoalsTasksStackParamList> | undefined;
  Journey: undefined;
  /** `ask` opens a new chat and sends it (e.g. "Explain this verse"); `at` makes each tap a new ask. */
  Ask: { ask?: { text: string; at: number }; /** From the widget's mic: open a new chat and start listening. */ voice?: string } | undefined;
  Spiritual: undefined;
  Money: undefined;
};

export type RootStackParamList = {
  Main: NavigatorScreenParams<MainTabParamList> | undefined;
  Profile: undefined;
  Qibla: undefined;
  /** Pre-v2 expenses screen: full history, periods, category breakdown, INR display. */
  MoneyMore: undefined;
  WalletSetup: undefined;
  Zakat: undefined;
  Hadith: undefined;
  /** No collection: list all collections. */
  HadithBooks: { collection?: CollectionId };
  HadithReader: { collection: CollectionId; section: number; focus?: number };
  HadithDetail: { collection: CollectionId; number: number };
  HadithSearch: undefined;
  HadithSaved: undefined;
  Review: undefined;
  Account: undefined;
  Streaks: undefined;
  PointsNotes: NavigatorScreenParams<PointsNotesStackParamList> | undefined;
  Subscriptions: undefined;
  AiSettings: undefined;
  SavingsGoals: undefined;
  SavingsGoal: { id: string };
  Debts: undefined;
  Debt: { id: string };
  Library: undefined;
  LibraryItem: { id: string };
  Courses: undefined;
  ExpertChat: { id: string };
  AboutMe: undefined;
  Notifications: undefined;
  ExpertProfile: { id?: string } | undefined;
  Course: { id: string };
  NetWorth: undefined;
  JourneyArea: { area: AreaKey };
  LadderHistory: undefined;
  JourneyNext: undefined;
  /** `week` (a Monday) to review; otherwise the week due for review. */
  JourneyReview: { week?: string } | undefined;
};

const RootStack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<MainTabParamList>();
const GoalsTasksStack = createNativeStackNavigator<GoalsTasksStackParamList>();
const PointsNotesStack = createNativeStackNavigator<PointsNotesStackParamList>();

/** Used by App.tsx `NavigationContainer` (must stay above DatabaseProvider so bumps don’t remount navigation). */
export const navTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: ng.bg,
    card: ng.nav,
    primary: ng.emerald,
    text: ng.ink,
    border: ng.navLine,
  },
};

function GoalsTasksNavigator() {
  return (
    <GoalsTasksStack.Navigator screenOptions={{ headerShown: false }}>
      <GoalsTasksStack.Screen name="Focus" component={PlanScreen} />
      <GoalsTasksStack.Screen name="TaskDetail" component={TaskDetailScreen} />
      <GoalsTasksStack.Screen name="TaskEdit" component={TaskEditScreen} />
      <GoalsTasksStack.Screen name="GoalDetail" component={GoalDetailScreen} />
      <GoalsTasksStack.Screen name="GoalEdit" component={GoalEditScreen} />
    </GoalsTasksStack.Navigator>
  );
}

function PointsNotesNavigator() {
  return (
    <PointsNotesStack.Navigator screenOptions={{ headerShown: false }}>
      <PointsNotesStack.Screen name="PointsNotesHome" component={PointsNotesHomeScreen} />
      <PointsNotesStack.Screen name="NotesBrowse" component={NotesBrowseScreen} />
      <PointsNotesStack.Screen name="PageEditor" component={PageEditorScreen} />
    </PointsNotesStack.Navigator>
  );
}

function MainTabs() {
  return (
    <Tab.Navigator tabBar={(props) => <BottomNav {...props} />} screenOptions={{ headerShown: false }}>
      <Tab.Screen name="Home" component={TodayScreen} />
      <Tab.Screen name="Spiritual" component={DeenScreen} />
      <Tab.Screen name="Ask" component={AssistantScreen} />
      <Tab.Screen name="Journey" component={JourneyScreen} />
      <Tab.Screen name="Money" component={MoneyScreen} />
      {/* Not on the bar: opened from Today (All tasks, Focus, a task) and More. */}
      <Tab.Screen
        name="GoalsTasks"
        component={GoalsTasksNavigator}
        listeners={({ navigation }) => ({
          tabPress: () => {
            // Stack can sit on TaskEdit (e.g. new task from Home). Pop to Focus so the list shows.
            navigation.navigate('GoalsTasks');
            const st = navigation.getState();
            const goals = st.routes.find((r) => r.name === 'GoalsTasks');
            const stackKey = goals?.state?.key;
            if (stackKey) {
              navigation.dispatch({
                ...StackActions.popToTop(),
                target: stackKey,
              });
            }
          },
        })}
      />
    </Tab.Navigator>
  );
}

/**
 * Root stack only — wrap with `NavigationContainer` in App above `DatabaseProvider`
 * so DB `revision` bumps don’t remount navigation (fixes NavigationStateContext errors).
 */
export function RootNavigation() {
  return (
    <RootStack.Navigator screenOptions={{ headerShown: false }}>
      <RootStack.Screen name="Main" component={MainTabs} />
      <RootStack.Screen name="JourneyArea" component={JourneyAreaScreen} />
      <RootStack.Screen name="JourneyNext" component={JourneyNextScreen} />
      <RootStack.Screen name="JourneyReview" component={JourneyReviewScreen} />
      <RootStack.Screen name="LadderHistory" component={LadderHistoryScreen} />
      <RootStack.Screen name="Profile" component={ProfileScreen} />
      <RootStack.Screen name="Qibla" component={QiblaScreen} />
      <RootStack.Screen name="MoneyMore" component={HistoryScreen} />
      <RootStack.Screen name="WalletSetup" component={WalletSetupScreen} />
      <RootStack.Screen name="Zakat" component={ZakatScreen} />
      <RootStack.Screen name="Hadith" component={HadithScreen} />
      <RootStack.Screen name="HadithBooks" component={HadithBooksScreen} />
      <RootStack.Screen name="HadithReader" component={HadithReaderScreen} />
      <RootStack.Screen name="HadithDetail" component={HadithDetailScreen} />
      <RootStack.Screen name="HadithSearch" component={HadithSearchScreen} />
      <RootStack.Screen name="HadithSaved" component={HadithSavedScreen} />
      <RootStack.Screen name="Review" component={ReviewScreen} />
      <RootStack.Screen name="Account" component={AccountScreen} />
      <RootStack.Screen name="Streaks" component={HabitsScreen} />
      <RootStack.Screen name="PointsNotes" component={PointsNotesNavigator} />
      <RootStack.Screen name="Subscriptions" component={SubscriptionsScreen} />
      <RootStack.Screen name="AiSettings" component={AiSettingsScreen} />
      <RootStack.Screen name="SavingsGoals" component={SavingsGoalsScreen} />
      <RootStack.Screen name="SavingsGoal" component={SavingsGoalScreen} />
      <RootStack.Screen name="Debts" component={DebtsScreen} />
      <RootStack.Screen name="Debt" component={DebtScreen} />
      <RootStack.Screen name="Library" component={LibraryScreen} />
      <RootStack.Screen name="LibraryItem" component={LibraryItemScreen} />
      <RootStack.Screen name="Courses" component={CoursesScreen} />
      <RootStack.Screen name="ExpertChat" component={ExpertChatScreen} />
      <RootStack.Screen name="AboutMe" component={AboutMeScreen} />
      <RootStack.Screen name="Notifications" component={NotificationsScreen} />
      <RootStack.Screen name="ExpertProfile" component={ExpertProfileScreen} />
      <RootStack.Screen name="Course" component={CourseScreen} />
      <RootStack.Screen name="NetWorth" component={NetWorthScreen} />
    </RootStack.Navigator>
  );
}
