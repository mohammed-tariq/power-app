import React, { useEffect, useMemo, useState } from 'react';
import { PanResponder, Pressable, Text, View } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardState } from 'react-native-keyboard-controller';
import Svg, { Path, Rect } from 'react-native-svg';

import { useDatabase } from '../context/DatabaseContext';
import { onReadingChange } from '../services/mail';
import { countUnreadReading } from '../services/readFeed';
import { NAV_HEIGHT, fonts, ng } from '../theme/nightGarden';
import { MoreSheet } from './MoreSheet';

type IconProps = { color: string };

const HomeIcon = ({ color }: IconProps) => (
  <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinejoin="round">
    <Path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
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

const PulseIcon = ({ color }: IconProps) => (
  <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M12 20s-7.5-4.6-9-9.6C2 7 4.2 4.5 7 4.5c2 0 3.3 1.2 5 3 1.7-1.8 3-3 5-3 2.8 0 5 2.5 4 5.9-.3 1-.8 2-1.5 2.9" />
    <Path d="M3.5 13h4l1.5-2.5 2.5 5 1.8-3.5H21" />
  </Svg>
);

const BookIcon = ({ color }: IconProps) => (
  <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M12 6.5C10.3 5.2 7.8 4.5 4 4.5v13c3.8 0 6.3.7 8 2 1.7-1.3 4.2-2 8-2v-13c-3.8 0-6.3.7-8 2z" />
    <Path d="M12 6.5v13" />
  </Svg>
);

const SparkleIcon = ({ color }: IconProps) => (
  <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinejoin="round">
    <Path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />
    <Path d="M18.5 16.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" />
  </Svg>
);

/** Per-route look; Deen lights up amber. */
const ITEMS: Record<string, { label: string; Icon: React.ComponentType<IconProps>; active: string }> = {
  Home: { label: 'Home', Icon: HomeIcon, active: ng.emerald },
  Spiritual: { label: 'Deen', Icon: MoonIcon, active: ng.amber },
  Coach: { label: 'Coach', Icon: PulseIcon, active: ng.emerald },
  Read: { label: 'Read', Icon: BookIcon, active: ng.emerald },
  Journey: { label: 'Journey', Icon: MountainIcon, active: ng.emerald },
  Money: { label: 'Money', Icon: WalletIcon, active: ng.emerald },
  Ask: { label: 'AI', Icon: SparkleIcon, active: ng.emerald },
};

/**
 * Bottom navigation: seven even tabs, Home · Deen · Coach · AI · Journey · Money · Read. Routes without an item (Plan) stay off the bar.
 * Read carries a badge with the number of posts not seen yet.
 * Swipe up on the bar (or long-press a tab) for the More sheet.
 */
export function BottomNav({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const [more, setMore] = useState(false);
  const unread = useUnreadReading();

  // Claims only a clear upward drag, so taps on the tabs still go through.
  const swipeUp = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, g) => g.dy < -10 && Math.abs(g.dy) > Math.abs(g.dx) * 1.5,
        onPanResponderRelease: (_, g) => {
          if (g.dy < -24 || g.vy < -0.3) setMore(true);
        },
      }),
    [],
  );

  // Hidden while typing so inputs (e.g. Ask AI) sit right above the keyboard. Only for a real
  // on-screen keyboard: with a hardware keyboard Android reports ~0 height and toggling the bar
  // mid-tap swallowed taps.
  const keyboard = useKeyboardState((s) => s.isVisible && s.height > 120);

  if (keyboard) return null;

  return (
    <View
      {...swipeUp.panHandlers}
      accessibilityRole="tablist"
      style={{
        height: NAV_HEIGHT + insets.bottom,
        paddingBottom: insets.bottom,
        paddingTop: 8,
        paddingHorizontal: 0,
        backgroundColor: ng.nav,
        borderTopWidth: 1,
        borderTopColor: ng.navLine,
        flexDirection: 'row',
        alignItems: 'flex-start',
      }}
    >
      {state.routes.map((route, index) => {
        const focused = state.index === index;
        const onPress = () => {
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
        };

        const item = ITEMS[route.name];
        if (!item) return null;
        const color = focused ? item.active : ng.muted;
        return (
          <Pressable
            key={route.key}
            onPress={onPress}
            onLongPress={() => setMore(true)}
            accessibilityRole="tab"
            accessibilityLabel={route.name === 'Ask' ? 'Ask AI' : route.name === 'Read' && unread ? `Read, ${unread} new` : undefined}
            accessibilityState={{ selected: focused }}
            accessibilityHint="Long-press for everything else"
            style={{ flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: 4 }}
          >
            <View>
              <item.Icon color={color} />
              {route.name === 'Read' && unread > 0 ? <Badge n={unread} /> : null}
            </View>
            <Text
              style={{
                color,
                fontSize: 10,
                fontFamily: focused ? fonts.interSemibold : fonts.inter,
              }}
              numberOfLines={1}
            >
              {item.label}
            </Text>
          </Pressable>
        );
      })}
      <MoreSheet visible={more} onClose={() => setMore(false)} navigation={navigation} />
    </View>
  );
}

function Badge({ n }: { n: number }) {
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        top: -4,
        right: -10,
        minWidth: 16,
        height: 16,
        paddingHorizontal: 4,
        borderRadius: 8,
        backgroundColor: ng.emerald,
        borderWidth: 1.5,
        borderColor: ng.nav,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ color: ng.bg, fontSize: 9, fontFamily: fonts.interSemibold, lineHeight: 11 }}>{n > 99 ? '99+' : n}</Text>
    </View>
  );
}

/** Posts in the Read tab not seen yet; follows the mail service's change signal and app-wide data changes. */
function useUnreadReading(): number {
  const { db, ready, revision } = useDatabase();
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!ready || !db) return;
    let alive = true;
    const run = () => void countUnreadReading(db).then((c) => alive && setN(c)).catch(() => {});
    run();
    const off = onReadingChange(run);
    return () => {
      alive = false;
      off();
    };
  }, [ready, db, revision]);
  return n;
}
