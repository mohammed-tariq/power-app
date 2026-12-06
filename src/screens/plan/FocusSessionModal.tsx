import React from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle, Path } from 'react-native-svg';

import { formatMmSs, phaseLabel, type usePomodoroTimer } from '../../hooks/usePomodoroTimer';
import { formatCountdown, type NextPrayer } from '../../services/prayerTimes';
import { fonts, ng } from '../../theme/nightGarden';

type Timer = ReturnType<typeof usePomodoroTimer>;

const SESSIONS_PER_SET = 4;

/** Full-screen deep focus view: big ring, task, prayer-aware note, pause / done / give up. */
export function FocusSessionModal({
  visible,
  timer,
  taskTitle,
  nextPrayer,
  onClose,
}: {
  visible: boolean;
  timer: Timer;
  taskTitle: string | null;
  nextPrayer: NextPrayer | null;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const size = 280;
  const r = 126;
  const circ = 2 * Math.PI * r;
  const elapsed = 1 - timer.progress;
  const running = timer.mode === 'running';

  const msToPrayer = nextPrayer ? nextPrayer.at - Date.now() : null;
  const endsAt = Date.now() + timer.secondsLeft * 1000;
  const prayerNote =
    nextPrayer && msToPrayer != null && msToPrayer < 2 * 3600_000
      ? `${nextPrayer.name} is in ${formatCountdown(msToPrayer)}. ${
          endsAt <= nextPrayer.at ? 'The session ends before it.' : 'The session runs past it; pause to pray.'
        }`
      : null;

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View
        className="flex-1 items-center gap-5 px-6"
        style={{ backgroundColor: '#08100C', paddingTop: insets.top + 24, paddingBottom: insets.bottom + 32 }}
      >
        <View className="flex-row items-center justify-between self-stretch">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Minimize"
            onPress={onClose}
            className="h-11 w-11 items-center justify-center rounded-[14px] border border-ng-raised"
          >
            <Ionicons name="chevron-down" size={20} color={ng.muted} />
          </Pressable>
          <Text className="rounded-[10px] bg-ng-emerald-soft px-2.5 py-1.5 font-inter-semibold text-xs text-ng-emerald">
            {phaseLabel(timer.phase)} · {timer.preset.work} min
          </Text>
        </View>

        <Text className="mt-6 font-inter-semibold text-[13px] uppercase tracking-[1px] text-ng-muted">
          Session {(timer.completedWorkBlocks % SESSIONS_PER_SET) + 1} of {SESSIONS_PER_SET}
        </Text>

        <View style={{ width: size, height: size }}>
          <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
            <Circle cx={140} cy={140} r={r} fill="none" stroke="#16211C" strokeWidth={12} />
            <Circle
              cx={140}
              cy={140}
              r={r}
              fill="none"
              stroke={ng.emerald}
              strokeWidth={12}
              strokeLinecap="round"
              strokeDasharray={`${circ * elapsed} ${circ}`}
              transform="rotate(-90 140 140)"
            />
          </Svg>
          <View className="absolute inset-0 items-center justify-center gap-1.5">
            <Text style={{ fontFamily: fonts.displayBold, fontSize: 64, color: ng.ink, letterSpacing: -1 }}>
              {formatMmSs(timer.secondsLeft)}
            </Text>
            {taskTitle ? (
              <Text numberOfLines={1} className="max-w-[200px] font-inter text-sm text-ng-muted">
                {taskTitle}
              </Text>
            ) : null}
          </View>
        </View>

        {prayerNote ? (
          <View className="flex-row items-center gap-2 rounded-[14px] border border-ng-amber-line px-3.5 py-2.5" style={{ backgroundColor: '#1A170D' }}>
            <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={ng.amber} strokeWidth={1.8} strokeLinejoin="round">
              <Path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
            </Svg>
            <Text className="flex-shrink font-inter text-[13px] text-ng-amber-soft">{prayerNote}</Text>
          </View>
        ) : null}

        <View className="flex-1" />

        <View className="flex-row gap-3 self-stretch">
          <Pressable
            accessibilityRole="button"
            onPress={running ? timer.onPause : timer.onStart}
            className="h-14 flex-1 items-center justify-center rounded-2xl border border-ng-line active:opacity-80"
          >
            <Text className="font-inter-semibold text-[15px] text-ng-ink">{running ? 'Pause' : 'Resume'}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              timer.onSkipPhase();
              onClose();
            }}
            className="h-14 flex-1 items-center justify-center rounded-2xl bg-ng-emerald active:opacity-80"
          >
            <Text className="font-inter-semibold text-[15px] text-ng-bg">Done early</Text>
          </Pressable>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            timer.onReset();
            onClose();
          }}
          className="h-11 justify-center px-4"
        >
          <Text className="font-inter-medium text-sm text-ng-muted">Give up this session</Text>
        </Pressable>
      </View>
    </Modal>
  );
}
