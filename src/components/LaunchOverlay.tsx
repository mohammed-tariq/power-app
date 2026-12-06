import React, { useEffect } from 'react';
import { StatusBar, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';

import { fonts, ng } from '../theme/nightGarden';

type Props = { onDone: () => void };

const ART_W = 220;
const HORIZON = 96; // y of the horizon line inside the art box
const SUN_R = 30;
const MOON = '#A9B4FF';

/**
 * Opening: the Isha crescent sets as the Fajr sun rises over a green horizon,
 * then "Ihsan · إحسان" fades in. About 1.8 s, then it fades away into the app.
 */
export function LaunchOverlay({ onDone }: Props) {
  const moon = useSharedValue(0); // 0 = up, 1 = set
  const sun = useSharedValue(0); // 0 = below horizon, 1 = risen
  const word = useSharedValue(0);
  const fade = useSharedValue(1);

  useEffect(() => {
    const ease = Easing.out(Easing.cubic);
    moon.value = withDelay(150, withTiming(1, { duration: 750, easing: Easing.in(Easing.quad) }));
    sun.value = withDelay(350, withTiming(1, { duration: 800, easing: ease }));
    word.value = withDelay(950, withTiming(1, { duration: 450, easing: ease }));
    fade.value = withDelay(1750, withTiming(0, { duration: 350 }, (done) => done && runOnJS(onDone)()));
  }, [moon, sun, word, fade, onDone]);

  const moonStyle = useAnimatedStyle(() => ({
    opacity: 1 - moon.value,
    transform: [{ translateX: -16 * moon.value }, { translateY: 34 * moon.value }],
  }));
  const sunStyle = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - sun.value) * (SUN_R * 2 + 4) }] }));
  const wordStyle = useAnimatedStyle(() => ({ opacity: word.value, transform: [{ translateY: (1 - word.value) * 8 }] }));
  const rootStyle = useAnimatedStyle(() => ({ opacity: fade.value }));

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.root, rootStyle]} pointerEvents="auto">
      <StatusBar barStyle="light-content" backgroundColor={ng.bg} />
      <View style={{ width: ART_W, height: HORIZON + 4 }}>
        <Animated.View style={[styles.moon, moonStyle]}>
          <Svg width={34} height={34} viewBox="0 0 34 34">
            <Path d="M20 2a15 15 0 1 0 11 22A12 12 0 1 1 20 2z" fill={MOON} />
          </Svg>
        </Animated.View>
        {/* The sun is clipped by the horizon, so it rises out of the ground. */}
        <View style={styles.sunClip}>
          <Animated.View style={[{ position: 'absolute', left: ART_W / 2 + 18 - SUN_R, top: HORIZON - SUN_R }, sunStyle]}>
            <Svg width={SUN_R * 2} height={SUN_R * 2}>
              <Circle cx={SUN_R} cy={SUN_R} r={SUN_R} fill={ng.amber} />
            </Svg>
          </Animated.View>
        </View>
        <View style={styles.horizon} />
      </View>
      <Animated.View style={[{ alignItems: 'center', gap: 2, marginTop: 22 }, wordStyle]}>
        <Text style={styles.word}>Ihsan</Text>
        <Text style={styles.arabic}>إحسان</Text>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { backgroundColor: ng.bg, alignItems: 'center', justifyContent: 'center', zIndex: 100 },
  moon: { position: 'absolute', left: 42, top: 8 },
  sunClip: { position: 'absolute', left: 0, top: 0, width: ART_W, height: HORIZON, overflow: 'hidden' },
  horizon: { position: 'absolute', left: 12, right: 12, top: HORIZON - 2, height: 4, borderRadius: 2, backgroundColor: ng.emerald },
  word: { fontFamily: fonts.displayBold, fontSize: 34, color: ng.ink, letterSpacing: 0.5 },
  arabic: { fontFamily: fonts.arabic, fontSize: 20, color: ng.amber },
});
