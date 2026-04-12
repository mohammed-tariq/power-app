import React, { useEffect, useState } from 'react';
import { Platform, StatusBar, StyleSheet, Text, View } from 'react-native';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

const LINE_MS = 260;
const HOLD_MS = 500;
const FADE_MS = 480;

const BOOT_LINES = [
  '> boot sequence v1 · power-app',
  '> mounting sqlite…',
  '> navigation graph ready',
  '> theme provider ✓',
  '> userland OK',
];

type Props = { onDone: () => void };

/**
 * Android-only “terminal boot” overlay — short, playful dev aesthetic.
 */
export function DeveloperBootOverlay({ onDone }: Props) {
  const [visibleCount, setVisibleCount] = useState(1);
  const opacity = useSharedValue(1);

  const containerStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  useEffect(() => {
    if (Platform.OS !== 'android') {
      onDone();
      return;
    }

    setVisibleCount(1);
    let line = 1;
    const id = setInterval(() => {
      line += 1;
      if (line <= BOOT_LINES.length) {
        setVisibleCount(line);
      }
      if (line >= BOOT_LINES.length) {
        clearInterval(id);
        setTimeout(() => {
          opacity.value = withTiming(0, { duration: FADE_MS }, (finished) => {
            if (finished) runOnJS(onDone)();
          });
        }, HOLD_MS);
      }
    }, LINE_MS);

    return () => clearInterval(id);
  }, [onDone, opacity]);

  if (Platform.OS !== 'android') return null;

  return (
    <Animated.View pointerEvents="auto" style={[StyleSheet.absoluteFill, styles.wrap, containerStyle]}>
      <StatusBar barStyle="light-content" backgroundColor="#020403" />
      <View style={styles.content}>
        <Text style={styles.prompt}>root@power-app:~$ ./init</Text>
        {BOOT_LINES.slice(0, visibleCount).map((line, idx) => (
          <Text key={idx} style={styles.line}>
            {line}
          </Text>
        ))}
        {visibleCount >= BOOT_LINES.length && <Text style={styles.cursor}>█</Text>}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    zIndex: 99999,
    elevation: 99999,
    backgroundColor: '#020403',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  content: {
    maxWidth: '100%',
  },
  prompt: {
    fontFamily: Platform.select({ android: 'monospace', default: 'monospace' }),
    fontSize: 12,
    color: '#5C8A6E',
    marginBottom: 16,
    letterSpacing: 0.5,
  },
  line: {
    fontFamily: Platform.select({ android: 'monospace', default: 'monospace' }),
    fontSize: 13,
    lineHeight: 22,
    color: '#00FF66',
    letterSpacing: 0.3,
    textShadowColor: 'rgba(0, 255, 102, 0.35)',
    textShadowRadius: 8,
  },
  cursor: {
    fontFamily: Platform.select({ android: 'monospace', default: 'monospace' }),
    fontSize: 13,
    color: '#00FF66',
    marginTop: 4,
    opacity: 0.85,
  },
});
