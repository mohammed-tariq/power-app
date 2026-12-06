import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { FlameIcon } from './icons';
import { ng } from '../theme/nightGarden';

export type TickerStreak = { key: string; label: string; days: number; color: string };

/** Long habit names are cut so one item can't fill the strip. */
const short = (t: string) => (t.length > 28 ? `${t.slice(0, 27).trimEnd()}…` : t);

/** Scroll speed in points per second. */
const SPEED = 28;

/**
 * Streaks as one slim strip that scrolls sideways on a loop, like a news ticker. Hold to pause; tap to open.
 * The items repeat end to end so the strip wraps around without a gap.
 */
export function StreakTicker({ items, onPress }: { items: TickerStreak[]; onPress: () => void }) {
  const x = useRef(new Animated.Value(0)).current;
  /** Width of one copy of the items: the distance of one loop. */
  const [half, setHalf] = useState(0);
  const [width, setWidth] = useState(0);
  // Enough copies to keep the strip full however few streaks there are.
  const copies = half && width ? Math.max(2, Math.ceil(width / half) + 1) : 2;
  const running = useRef<Animated.CompositeAnimation | null>(null);

  /** Runs from `from` (≤ 0) to the end of the first copy, then starts over. */
  const run = useCallback(
    (from: number) => {
      if (!half) return;
      x.setValue(from);
      running.current = Animated.timing(x, {
        toValue: -half,
        duration: ((half + from) / SPEED) * 1000,
        easing: Easing.linear,
        useNativeDriver: true,
      });
      running.current.start(({ finished }) => finished && run(0));
    },
    [half, x],
  );

  useEffect(() => {
    run(0);
    return () => running.current?.stop();
  }, [run]);

  const pause = () => running.current?.stop();
  const resume = () => x.stopAnimation((v) => run(v));

  const strip = (copy: number) => (
    <View
      className="flex-row items-center"
      style={{ flexShrink: 0 }}
      onLayout={copy === 0 ? (e) => setHalf(e.nativeEvent.layout.width) : undefined}
      key={copy}
    >
      {items.map((s) => (
        <View key={`${copy}-${s.key}`} className="flex-row items-center gap-1.5 pr-6" style={{ flexShrink: 0 }}>
          {s.days > 0 ? <FlameIcon color={s.color} size={15} /> : <View className="h-2.5 w-2.5 rounded-full border border-ng-faint" />}
          <Text className="font-inter-semibold text-[13px]" style={{ color: s.days > 0 ? s.color : ng.faint }}>
            {s.days}
          </Text>
          <Text numberOfLines={1} style={{ flexShrink: 0 }} className={`font-inter text-[13px] ${s.days > 0 ? 'text-ng-ink' : 'text-ng-faint'}`}>
            {short(s.label)}
          </Text>
        </View>
      ))}
    </View>
  );

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Streaks: ${items.map((s) => `${s.label} ${s.days} ${s.days === 1 ? 'day' : 'days'}`).join(', ')}`}
      accessibilityHint="Opens habits. Hold to pause"
      onPress={onPress}
      onPressIn={pause}
      onPressOut={resume}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      className="h-12 justify-center overflow-hidden rounded-2xl border border-ng-line bg-ng-card"
    >
      <Animated.View className="flex-row self-start" style={{ flexShrink: 0, transform: [{ translateX: x }] }}>
        {Array.from({ length: copies }, (_, i) => strip(i))}
      </Animated.View>
      {/* Soft fade at both ends so items glide in and out. */}
      <LinearGradient
        pointerEvents="none"
        colors={[ng.card, 'rgba(21,29,26,0)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 28 }}
      />
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(21,29,26,0)', ng.card]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 28 }}
      />
    </Pressable>
  );
}
