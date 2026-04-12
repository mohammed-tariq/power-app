import React, { useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../context/ThemeContext';
import {
  formatMmSs,
  phaseLabel,
  splitMinutesSeconds,
  usePomodoroTimer,
  type PomodoroPresetId,
} from '../hooks/usePomodoroTimer';

/**
 * Home dashboard: compact Pomodoro card; Start opens fullscreen floating timer (minutes + seconds).
 */
export function PomodoroHomeCard() {
  const insets = useSafeAreaInsets();
  const { isDark } = useTheme();
  const timer = usePomodoroTimer();
  const [overlayOpen, setOverlayOpen] = useState(false);

  const { minutes, seconds } = splitMinutesSeconds(timer.secondsLeft);

  const muted = isDark ? 'text-dink-muted' : 'text-ink-muted';
  const card = isDark
    ? 'border-white/10 bg-dsurface-card/95'
    : 'border-ink-faint/12 bg-white/95';

  const openFullscreen = () => {
    if (timer.mode !== 'running') {
      timer.onStart();
    }
    setOverlayOpen(true);
  };

  const openFullscreenOnly = () => {
    if (timer.mode === 'running' || timer.mode === 'paused') {
      setOverlayOpen(true);
    }
  };

  const barFill =
    timer.phase === 'work'
      ? isDark
        ? 'bg-accent'
        : 'bg-accent'
      : isDark
        ? 'bg-sky-400'
        : 'bg-sky-500';

  return (
    <>
      <View
        className={`mt-6 overflow-hidden rounded-2xl border ${card}`}
        style={{ borderLeftWidth: 3, borderLeftColor: '#2D6A4F' }}
      >
        <View className="px-4 pb-4 pt-3">
          <View className="flex-row items-center justify-between gap-2">
            <View className="flex-row items-center gap-2">
              <View className="h-8 w-8 items-center justify-center rounded-xl bg-accent/15 dark:bg-accent/25">
                <Ionicons name="timer-outline" size={18} color={isDark ? '#52B788' : '#1B4332'} />
              </View>
              <View>
                <Text className="text-[10px] font-bold uppercase tracking-[2px] text-accent dark:text-accent-soft">
                  Focus mode
                </Text>
                <Text className="text-xs text-ink-muted dark:text-dink-muted">Pomodoro · tap running session to expand</Text>
              </View>
            </View>
          </View>

          <View className="mt-3 flex-row flex-wrap gap-1.5">
            {(Object.keys(timer.presets) as PomodoroPresetId[]).map((id) => {
              const on = timer.presetId === id;
              return (
                <Pressable
                  key={id}
                  onPress={() => timer.selectPreset(id)}
                  disabled={timer.mode !== 'idle'}
                  className={`rounded-full px-2.5 py-1 ${
                    on ? 'bg-accent' : isDark ? 'bg-dsurface-muted' : 'bg-surface-muted'
                  } ${timer.mode !== 'idle' ? 'opacity-45' : ''}`}
                >
                  <Text className={`text-[11px] font-semibold ${on ? 'text-white' : muted}`}>
                    {timer.presets[id].label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Pressable
            onPress={openFullscreenOnly}
            disabled={timer.mode === 'idle'}
            className={`mt-3 rounded-2xl border border-ink-faint/10 px-3 py-3 dark:border-dink-muted/20 ${
              timer.mode === 'idle' ? '' : 'active:opacity-90'
            }`}
          >
            <Text className={`text-center text-[10px] font-semibold uppercase tracking-wider text-accent dark:text-accent-soft`}>
              {phaseLabel(timer.phase)}
            </Text>
            <Text className="mt-1 text-center text-3xl font-bold tabular-nums text-ink dark:text-dink">
              {formatMmSs(timer.secondsLeft)}
            </Text>
            {timer.mode !== 'idle' ? (
              <Text className="mt-1 text-center text-[10px] text-ink-muted dark:text-dink-muted">
                Tap to open fullscreen
              </Text>
            ) : null}
          </Pressable>

          <Pressable
            onPress={openFullscreen}
            className="mt-3 flex-row items-center justify-center gap-2 rounded-2xl bg-accent py-3.5 active:opacity-90 dark:bg-accent"
          >
            <Ionicons
              name={timer.mode === 'running' ? 'expand-outline' : 'play'}
              size={22}
              color="#FFFFFF"
            />
            <Text className="text-base font-semibold text-white">
              {timer.mode === 'running'
                ? 'Open fullscreen'
                : timer.mode === 'paused'
                  ? 'Resume · fullscreen'
                  : 'Start · fullscreen'}
            </Text>
          </Pressable>
        </View>
      </View>

      <Modal
        visible={overlayOpen}
        animationType="fade"
        presentationStyle="fullScreen"
        statusBarTranslucent
        onRequestClose={() => setOverlayOpen(false)}
      >
        <StatusBar style="light" />
        <LinearGradient
          colors={['#0a1628', '#0d2818', '#0a1628']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{ flex: 1 }}
        >
          <View style={{ paddingTop: insets.top, paddingHorizontal: 20, paddingBottom: 12 }} className="flex-row items-center justify-between">
            <Pressable
              onPress={() => setOverlayOpen(false)}
              accessibilityLabel="Minimize timer"
              hitSlop={12}
              className="h-11 w-11 items-center justify-center rounded-2xl bg-white/10 active:opacity-80"
            >
              <Ionicons name="chevron-down" size={26} color="#F3F2EE" />
            </Pressable>
            <Text className="text-sm font-medium text-white/70">Focus</Text>
            <View className="w-11" />
          </View>

          <View className="flex-1 justify-center px-5" style={{ paddingBottom: Math.max(insets.bottom, 24) }}>
            <View
              className="self-center w-full max-w-md rounded-[36px] border border-white/15 bg-white/8 p-8"
              style={{
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 24 },
                shadowOpacity: 0.45,
                shadowRadius: 32,
                elevation: 20,
              }}
            >
              <Text className="text-center text-xs font-bold uppercase tracking-[3px] text-emerald-300/90">
                {phaseLabel(timer.phase)}
              </Text>
              <Text className="mt-2 text-center text-sm text-white/55">
                {timer.preset.work} min sessions · {timer.completedWorkBlocks} completed this run
              </Text>

              <View className="mt-10 flex-row items-end justify-center gap-1">
                <View className="min-w-[120px] items-center">
                  <Text className="text-7xl font-extrabold tabular-nums text-white">
                    {String(minutes).padStart(2, '0')}
                  </Text>
                  <Text className="mt-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-white/45">
                    minutes
                  </Text>
                </View>
                <Text className="mb-10 text-5xl font-light text-white/35">:</Text>
                <View className="min-w-[120px] items-center">
                  <Text className="text-7xl font-extrabold tabular-nums text-white">
                    {String(seconds).padStart(2, '0')}
                  </Text>
                  <Text className="mt-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-white/45">
                    seconds
                  </Text>
                </View>
              </View>

              <View className="mt-10 h-2 overflow-hidden rounded-full bg-white/10">
                <View
                  className={`h-full rounded-full ${barFill}`}
                  style={{ width: `${timer.progress * 100}%` }}
                />
              </View>

              <View className="mt-10 flex-row flex-wrap items-center justify-center gap-3">
                {timer.mode === 'running' ? (
                  <Pressable
                    onPress={timer.onPause}
                    className="flex-row items-center gap-2 rounded-2xl bg-white px-7 py-4 active:opacity-90"
                  >
                    <Ionicons name="pause" size={24} color="#0d2818" />
                    <Text className="text-base font-bold text-[#0d2818]">Pause</Text>
                  </Pressable>
                ) : (
                  <Pressable
                    onPress={timer.onStart}
                    className="flex-row items-center gap-2 rounded-2xl bg-emerald-500 px-7 py-4 active:opacity-90"
                  >
                    <Ionicons name="play" size={24} color="#fff" />
                    <Text className="text-base font-bold text-white">
                      {timer.mode === 'paused' ? 'Resume' : 'Start'}
                    </Text>
                  </Pressable>
                )}
                <Pressable
                  onPress={timer.onReset}
                  className="rounded-2xl border border-white/25 px-5 py-4 active:opacity-80"
                >
                  <Text className="text-base font-semibold text-white/90">Reset</Text>
                </Pressable>
                <Pressable onPress={timer.onSkipPhase} className="rounded-2xl px-4 py-4 active:opacity-80">
                  <Text className="text-sm font-semibold text-emerald-300">Skip</Text>
                </Pressable>
              </View>

              <Text className="mt-6 text-center text-xs text-white/40">Swipe down or tap ↑ to return home · timer keeps running</Text>
            </View>
          </View>
        </LinearGradient>
      </Modal>
    </>
  );
}
