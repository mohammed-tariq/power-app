import React, { useEffect } from 'react';
import { Dimensions, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

const { width: W } = Dimensions.get('window');

type Props = { isDark: boolean };

/**
 * Subtle animated mesh / orbs behind Home content (no extra deps).
 */
export function HomeAmbientBackground({ isDark }: Props) {
  const t = useSharedValue(0);

  useEffect(() => {
    t.value = withRepeat(withTiming(1, { duration: 14000, easing: Easing.inOut(Easing.sin) }), -1, true);
  }, [t]);

  const orb1 = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(t.value, [0, 1], [0, 28]) },
      { translateY: interpolate(t.value, [0, 1], [0, -18]) },
      { scale: interpolate(t.value, [0, 1], [1, 1.08]) },
    ],
    opacity: interpolate(t.value, [0, 1], isDark ? [0.12, 0.2] : [0.06, 0.12]),
  }));

  const orb2 = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(t.value, [0, 1], [0, -36]) },
      { translateY: interpolate(t.value, [0, 1], [0, 24]) },
      { scale: interpolate(t.value, [0, 1], [1.05, 1]) },
    ],
    opacity: interpolate(t.value, [0, 1], isDark ? [0.08, 0.16] : [0.05, 0.1]),
  }));

  const accent = isDark ? '#1B4332' : '#2D6A4F';
  const accent2 = isDark ? '#0D2818' : '#D8F3DC';

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Animated.View
        style={[
          styles.orb,
          {
            width: W * 0.85,
            height: W * 0.85,
            top: -W * 0.25,
            right: -W * 0.2,
            backgroundColor: accent,
          },
          orb1,
        ]}
      />
      <Animated.View
        style={[
          styles.orb,
          {
            width: W * 0.65,
            height: W * 0.65,
            bottom: -W * 0.15,
            left: -W * 0.18,
            backgroundColor: accent2,
          },
          orb2,
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  orb: {
    position: 'absolute',
    borderRadius: 9999,
  },
});
