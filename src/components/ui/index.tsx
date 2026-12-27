/**
 * Night Garden (v2 design) building blocks. Screens compose these instead of restyling
 * cards, chips and buttons by hand so the look stays consistent.
 */
import React, { useEffect, useState } from 'react';
import {
  Pressable,
  type PressableProps,
  ScrollView,
  type ScrollViewProps,
  Text,
  type TextProps,
  View,
  type ViewProps,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';

import { ng } from '../../theme/nightGarden';

type Children = { children?: React.ReactNode };

/** Full-height screen: dark ground, safe-area top. The tab bar sits below, so tabs need no extra inset. */
export function Screen({
  children,
  scroll = true,
  refreshControl,
  withNav = true,
  contentClassName = '',
}: Children & {
  scroll?: boolean;
  refreshControl?: ScrollViewProps['refreshControl'];
  /** False for stack screens pushed above the tabs (they pad for the home indicator). */
  withNav?: boolean;
  contentClassName?: string;
}) {
  const insets = useSafeAreaInsets();
  const bottom = (withNav ? 0 : insets.bottom) + 28;
  const refreshing = !!refreshControl?.props.refreshing;
  // Native pull gesture, custom look: hide Android's spinner and show the turning-rays sun instead.
  const control = refreshControl
    ? React.cloneElement(refreshControl, {
        colors: ['transparent'],
        tintColor: 'transparent',
        progressBackgroundColor: 'transparent',
        progressViewOffset: -200,
      })
    : undefined;
  if (!scroll) {
    return (
      <View className="flex-1 bg-ng-bg" style={{ paddingTop: insets.top }}>
        {children}
      </View>
    );
  }
  return (
    <View className="flex-1 bg-ng-bg" style={{ paddingTop: insets.top }}>
      {/* Edge-to-edge Android no longer resizes for the keyboard: this pads for it and scrolls the
          focused field into view above it. */}
      <KeyboardAwareScrollView
        className="flex-1"
        contentContainerClassName={`gap-4 px-5 pt-6 ${contentClassName}`}
        contentContainerStyle={{ paddingBottom: bottom }}
        refreshControl={control}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        bottomOffset={24}
      >
        {refreshControl ? <SunRefresh refreshing={refreshing} /> : null}
        {children}
      </KeyboardAwareScrollView>
    </View>
  );
}

const RAY_SIZE = 44;

/** Pull-to-refresh indicator: a half sun on the horizon with slowly turning rays. */
function SunRefresh({ refreshing }: { refreshing: boolean }) {
  // Stay up briefly after a quick refresh so it never just flickers.
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (refreshing) {
      setShown(true);
      return;
    }
    const t = setTimeout(() => setShown(false), 650);
    return () => clearTimeout(t);
  }, [refreshing]);

  const open = useSharedValue(0);
  const spin = useSharedValue(0);
  useEffect(() => {
    open.value = withTiming(shown ? 1 : 0, { duration: 260, easing: Easing.out(Easing.cubic) });
    if (shown) spin.value = withRepeat(withTiming(spin.value + 360, { duration: 3000, easing: Easing.linear }), -1, false);
    else cancelAnimation(spin);
  }, [shown, open, spin]);

  const box = useAnimatedStyle(() => ({ height: open.value * 52, opacity: open.value, marginBottom: (open.value - 1) * 16 }));
  const rays = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value}deg` }] }));

  return (
    <Animated.View style={[{ alignItems: 'center', justifyContent: 'flex-end', overflow: 'hidden' }, box]} accessibilityLabel={shown ? 'Refreshing' : undefined}>
      <View style={{ width: RAY_SIZE + 16, height: RAY_SIZE / 2 + 6, overflow: 'hidden', alignItems: 'center' }}>
        <Animated.View style={[{ position: 'absolute', top: 2, width: RAY_SIZE, height: RAY_SIZE }, rays]}>
          <Svg width={RAY_SIZE} height={RAY_SIZE} viewBox="0 0 44 44">
            <Path
              d="M22 1v5M22 38v5M1 22h5M38 22h5M7 7l3.5 3.5M33.5 33.5L37 37M7 37l3.5-3.5M33.5 10.5L37 7"
              stroke={ng.amber}
              strokeWidth={2.4}
              strokeLinecap="round"
            />
          </Svg>
        </Animated.View>
        <View style={{ position: 'absolute', top: RAY_SIZE / 2 - 9 + 2, width: 18, height: 18, borderRadius: 9, backgroundColor: ng.amber }} />
      </View>
      <View style={{ width: RAY_SIZE + 16, height: 3, borderRadius: 2, backgroundColor: ng.emerald }} />
    </Animated.View>
  );
}

type CardTone = 'default' | 'prayer' | 'deen';

const GRADIENTS: Record<Exclude<CardTone, 'default'>, { colors: [string, string]; border: string }> = {
  prayer: { colors: ['#1B2A22', ng.card], border: ng.line },
  deen: { colors: ['#2A2412', ng.card], border: ng.amberLine },
};

/** Rounded surface. `prayer` / `deen` tones add the design's soft diagonal wash. */
export function Card({
  children,
  tone = 'default',
  className = '',
  style,
  ...rest
}: Children & ViewProps & { tone?: CardTone; className?: string }) {
  if (tone === 'default') {
    return (
      <View
        className={`gap-3 rounded-3xl border border-ng-line bg-ng-card p-[18px] ${className}`}
        style={style}
        {...rest}
      >
        {children}
      </View>
    );
  }
  const g = GRADIENTS[tone];
  return (
    <LinearGradient
      colors={g.colors}
      start={{ x: 0, y: 0 }}
      end={{ x: 0.75, y: 1 }}
      style={[
        { borderRadius: 24, borderWidth: 1, borderColor: g.border, padding: 18, gap: 12 },
        style,
      ]}
      {...rest}
    >
      {children}
    </LinearGradient>
  );
}

/** Small uppercase label, amber by default (deen highlights). */
export function Eyebrow({
  children,
  className = '',
  ...rest
}: Children & TextProps & { className?: string }) {
  return (
    <Text
      className={`font-inter-semibold text-xs uppercase tracking-[1px] text-ng-amber ${className}`}
      {...rest}
    >
      {children}
    </Text>
  );
}

export function ScreenTitle({ children, className = '' }: Children & { className?: string }) {
  return (
    <Text accessibilityRole="header" className={`font-display text-[28px] text-ng-ink ${className}`}>
      {children}
    </Text>
  );
}

export function SectionTitle({
  children,
  action,
  onAction,
}: Children & { action?: string; onAction?: () => void }) {
  return (
    <View className="flex-row items-center justify-between">
      <Text accessibilityRole="header" className="font-display text-lg text-ng-ink">
        {children}
      </Text>
      {action ? (
        <Pressable onPress={onAction} hitSlop={10} accessibilityRole="link">
          <Text className="font-inter-medium text-[13px] text-ng-emerald">{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function Muted({ children, className = '', ...rest }: Children & TextProps & { className?: string }) {
  return (
    <Text className={`font-inter text-[13px] text-ng-muted ${className}`} {...rest}>
      {children}
    </Text>
  );
}

type ButtonVariant = 'primary' | 'amber' | 'outline' | 'subtle';

const BUTTON: Record<ButtonVariant, { box: string; text: string }> = {
  primary: { box: 'bg-ng-emerald', text: 'text-ng-bg' },
  amber: { box: 'bg-ng-amber', text: 'text-ng-amber-ink' },
  outline: { box: 'border border-ng-amber-line', text: 'text-ng-amber-soft' },
  subtle: { box: 'bg-ng-line', text: 'text-ng-ink' },
};

export function Button({
  label,
  variant = 'primary',
  size = 'md',
  className = '',
  disabled,
  ...rest
}: PressableProps & { label: string; variant?: ButtonVariant; size?: 'sm' | 'md'; className?: string }) {
  const v = BUTTON[variant];
  const sz = size === 'sm' ? 'h-[38px] px-3 rounded-xl' : 'h-11 px-4 rounded-[14px]';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      className={`items-center justify-center active:opacity-80 ${disabled ? 'opacity-50' : ''} ${sz} ${v.box} ${className}`}
      {...rest}
    >
      <Text className={`font-inter-semibold ${size === 'sm' ? 'text-[13px]' : 'text-sm'} ${v.text}`}>
        {label}
      </Text>
    </Pressable>
  );
}

/** 44×44 square button for icon-only actions (always pass `accessibilityLabel`). */
export function IconButton({
  children,
  round = false,
  className = '',
  ...rest
}: Children & PressableProps & { round?: boolean; className?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      className={`h-11 w-11 items-center justify-center border border-ng-line bg-ng-card active:opacity-80 ${
        round ? 'rounded-full' : 'rounded-[14px]'
      } ${className}`}
      {...rest}
    >
      {children}
    </Pressable>
  );
}

/** Pill filter. `tone="amber"` for deen contexts (moods, collections). */
export function Chip({
  label,
  selected = false,
  tone = 'emerald',
  ...rest
}: PressableProps & { label: string; selected?: boolean; tone?: 'emerald' | 'amber' }) {
  const on = tone === 'amber' ? 'bg-ng-amber' : 'bg-ng-emerald';
  const onText = tone === 'amber' ? 'text-ng-amber-ink' : 'text-ng-bg';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      className={`h-9 justify-center rounded-full px-3 active:opacity-80 ${
        selected ? on : 'border border-ng-line bg-ng-card'
      }`}
      {...rest}
    >
      <Text className={`font-inter-semibold text-[13px] ${selected ? onText : 'text-ng-ink'}`}>{label}</Text>
    </Pressable>
  );
}

/** Small rounded tag (priority, grade, category). */
export function Tag({ label, color = ng.muted, bg = ng.raised }: { label: string; color?: string; bg?: string }) {
  return (
    <View className="rounded-lg px-2 py-1" style={{ backgroundColor: bg }}>
      <Text className="font-inter-semibold text-[11px]" style={{ color }}>
        {label}
      </Text>
    </View>
  );
}

export function ProgressBar({
  value,
  color = ng.emerald,
  height = 5,
}: {
  /** 0–1 */
  value: number;
  color?: string;
  height?: number;
}) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <View className="overflow-hidden bg-ng-line" style={{ height, borderRadius: height / 2 }}>
      <View style={{ height: '100%', width: `${pct}%`, backgroundColor: color, borderRadius: height / 2 }} />
    </View>
  );
}

/** Circular progress with centred content. */
export function ProgressRing({
  size = 84,
  stroke = 8,
  value,
  color = ng.emerald,
  children,
}: Children & { size?: number; stroke?: number; value: number; color?: string }) {
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, value));
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={ng.line} strokeWidth={stroke} />
        {pct > 0 ? (
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${circ * pct} ${circ}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
        ) : null}
      </Svg>
      <View className="absolute inset-0 items-center justify-center">{children}</View>
    </View>
  );
}
