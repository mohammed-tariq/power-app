import React from 'react';
import {
  DarkTheme,
  DefaultTheme,
  NavigatorScreenParams,
  StackActions,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../context/ThemeContext';
import { HomeScreen } from '../screens/HomeScreen';
import { SpiritualScreen } from '../screens/spiritual/SpiritualScreen';
import { FocusScreen } from '../screens/focus/FocusScreen';
import { TaskDetailScreen } from '../screens/tasks/TaskDetailScreen';
import { TaskEditScreen } from '../screens/tasks/TaskEditScreen';
import { GoalDetailScreen } from '../screens/goals/GoalDetailScreen';
import { GoalEditScreen } from '../screens/goals/GoalEditScreen';
import { HabitsScreen } from '../screens/habits/HabitsScreen';
import { ExpensesScreen } from '../screens/expenses/ExpensesScreen';
import { SubscriptionsScreen } from '../screens/subscriptions/SubscriptionsScreen';
import { TrackersScreen } from '../screens/trackers/TrackersScreen';
import { FitnessScreen } from '../screens/fitness/FitnessScreen';
import { PointsNotesHomeScreen } from '../screens/pointsnotes/PointsNotesHomeScreen';
import { NotesBrowseScreen } from '../screens/pointsnotes/NotesBrowseScreen';
import { PageEditorScreen } from '../screens/pointsnotes/PageEditorScreen';

export type GoalsTasksStackParamList = {
  Focus: undefined;
  TaskDetail: { taskId: string };
  TaskEdit: { taskId?: string };
  GoalDetail: { goalId: string };
  GoalEdit: { goalId?: string };
};

export type PointsNotesStackParamList = {
  PointsNotesHome: undefined;
  NotesBrowse: { parentId: string; title: string };
  PageEditor: { pageId: string };
};

export type MainTabParamList = {
  Home: undefined;
  Spiritual: undefined;
  GoalsTasks: NavigatorScreenParams<GoalsTasksStackParamList> | undefined;
  Streaks: undefined;
  PointsNotes: NavigatorScreenParams<PointsNotesStackParamList> | undefined;
};

export type RootStackParamList = {
  Main: NavigatorScreenParams<MainTabParamList> | undefined;
  Money: undefined;
  Subscriptions: undefined;
  Fitness: undefined;
  Trackers: undefined;
};

const RootStack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<MainTabParamList>();
const GoalsTasksStack = createNativeStackNavigator<GoalsTasksStackParamList>();
const PointsNotesStack = createNativeStackNavigator<PointsNotesStackParamList>();

/** Used by App.tsx `NavigationContainer` (must stay above DatabaseProvider so bumps don’t remount navigation). */
export const lightNavTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: '#FAFAF8',
    card: '#FAFAF8',
    primary: '#2D6A4F',
    text: '#1C1B19',
    border: '#E8E6E1',
  },
};

export const darkNavTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: '#121211',
    card: '#121211',
    primary: '#52B788',
    text: '#F3F2EE',
    border: '#2A2926',
  },
};

function GoalsTasksNavigator() {
  return (
    <GoalsTasksStack.Navigator screenOptions={{ headerShown: false }}>
      <GoalsTasksStack.Screen name="Focus" component={FocusScreen} />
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
  const { isDark } = useTheme();
  const tabBarBg = isDark ? '#1E1D1B' : '#FFFFFF';
  const border = isDark ? '#2A2926' : '#E8E6E1';
  const active = isDark ? '#52B788' : '#1B4332';
  const inactive = isDark ? '#6B6560' : '#A39E97';

  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: active,
        tabBarInactiveTintColor: inactive,
        tabBarStyle: {
          backgroundColor: tabBarBg,
          borderTopColor: border,
          paddingTop: 4,
          height: 58,
        },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
      }}
    >
      <Tab.Screen
        name="Home"
        component={HomeScreen}
        options={{
          tabBarLabel: 'Home',
          tabBarIcon: ({ color, size }) => <Ionicons name="home-outline" size={size} color={color} />,
        }}
      />
      <Tab.Screen
        name="Spiritual"
        component={SpiritualScreen}
        options={{
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="sparkles-outline" size={size} color={color} />
          ),
        }}
      />
      <Tab.Screen
        name="GoalsTasks"
        component={GoalsTasksNavigator}
        options={{
          tabBarLabel: 'Goals',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="checkbox-outline" size={size} color={color} />
          ),
        }}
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
      <Tab.Screen
        name="Streaks"
        component={HabitsScreen}
        options={{
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="flame-outline" size={size} color={color} />
          ),
        }}
      />
      <Tab.Screen
        name="PointsNotes"
        component={PointsNotesNavigator}
        options={{
          tabBarLabel: 'Notes',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="layers-outline" size={size} color={color} />
          ),
        }}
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
      <RootStack.Screen name="Money" component={ExpensesScreen} />
      <RootStack.Screen name="Subscriptions" component={SubscriptionsScreen} />
      <RootStack.Screen name="Fitness" component={FitnessScreen} />
      <RootStack.Screen name="Trackers" component={TrackersScreen} />
    </RootStack.Navigator>
  );
}
