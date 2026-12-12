import React, { useEffect, useState } from 'react';
import { Keyboard, Pressable, Text, View } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Rect } from 'react-native-svg';

import { NAV_HEIGHT, fonts, ng } from '../theme/nightGarden';

type IconProps = { color: string };

const HomeIcon = ({ color }: IconProps) => (
  <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinejoin="round">
    <Path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
  </Svg>
);

const PlanIcon = ({ color }: IconProps) => (
  <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
    <Rect x={4} y={4} width={16} height={16} rx={4} />
    <Path d="M8.5 12l2.5 2.5 4.5-5" />
  </Svg>
);

const MoonIcon = ({ color }: IconProps) => (
  <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinejoin="round">
    <Path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
  </Svg>
);

const WalletIcon = ({ color }: IconProps) => (
  <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round">
    <Rect x={3} y={6} width={18} height={13} rx={3} />
    <Path d="M16 12.5h2M3 9.5h18" />
  </Svg>
);

const MountainIcon = ({ color }: IconProps) => (
  <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M2.5 20l6.5-11 4 6.5 2.5-4 6 8.5z" />
    <Path d="M15.5 7V3.5l3 1.2-3 1.2" />
  </Svg>
);

const SparkleIcon = ({ color }: IconProps) => (
  <Svg width={26} height={26} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round">
    <Path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />
    <Path d="M18.5 16.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" />
  </Svg>
);

/** Per-route look. `Ask` is the raised centre button; Deen lights up amber. */
const ITEMS: Record<string, { label: string; Icon: React.ComponentType<IconProps>; active: string }> = {
  Home: { label: 'Today', Icon: HomeIcon, active: ng.emerald },
  GoalsTasks: { label: 'Plan', Icon: PlanIcon, active: ng.emerald },
  Journey: { label: 'Journey', Icon: MountainIcon, active: ng.emerald },
  Spiritual: { label: 'Deen', Icon: MoonIcon, active: ng.amber },
  Money: { label: 'Money', Icon: WalletIcon, active: ng.emerald },
};

/** Bottom navigation: Today · Plan · Journey · Ask AI · Deen · Money. */
export function BottomNav({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const [keyboard, setKeyboard] = useState(false);

  // Hidden while typing so inputs (e.g. Ask AI) sit right above the keyboard. Only for a real
  // on-screen keyboard: with a hardware keyboard Android reports ~0 height and toggling the bar
  // mid-tap swallowed taps.
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', (e) => setKeyboard(e.endCoordinates.height > 120));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboard(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  if (keyboard) return null;

  return (
    <View
      accessibilityRole="tablist"
      style={{
        height: NAV_HEIGHT + insets.bottom,
        paddingBottom: insets.bottom,
        paddingTop: 8,
        paddingHorizontal: 6,
        backgroundColor: ng.nav,
        borderTopWidth: 1,
        borderTopColor: ng.navLine,
        flexDirection: 'row',
        justifyContent: 'space-around',
        alignItems: 'flex-start',
      }}
    >
      {state.routes.map((route, index) => {
        const focused = state.index === index;
        const onPress = () => {
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
        };

        if (route.name === 'Ask') {
          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              accessibilityRole="tab"
              accessibilityLabel="Ask AI"
              accessibilityState={{ selected: focused }}
              style={{
                width: 58,
                height: 58,
                marginTop: -26,
                borderRadius: 29,
                backgroundColor: ng.emerald,
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: focused ? 4 : 0,
                borderColor: ng.bg,
                shadowColor: ng.emerald,
                shadowOpacity: 0.35,
                shadowRadius: 12,
                shadowOffset: { width: 0, height: 8 },
                elevation: 10,
              }}
            >
              <SparkleIcon color={ng.bg} />
            </Pressable>
          );
        }

        const item = ITEMS[route.name];
        if (!item) return null;
        const color = focused ? item.active : ng.muted;
        return (
          <Pressable
            key={route.key}
            onPress={onPress}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            style={{ minWidth: 52, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: 4 }}
          >
            <item.Icon color={color} />
            <Text
              style={{
                color,
                fontSize: 11,
                fontFamily: focused ? fonts.interSemibold : fonts.inter,
              }}
            >
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
