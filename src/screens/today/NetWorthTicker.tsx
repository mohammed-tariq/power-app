import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { format, parseISO, subDays } from 'date-fns';
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';

import { Card, Muted } from '../../components/ui';
import { useDatabase } from '../../context/DatabaseContext';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { getNetWorthHistory, recordNetWorth, type NetWorthPoint } from '../../services/netWorthHistory';
import { ng } from '../../theme/nightGarden';
import { formatMoney } from '../../utils/money';
import { useMoneyDisplay } from '../../hooks/useMoneyDisplay';

const PERIODS = [
  { key: '1W', days: 7 },
  { key: '1M', days: 30 },
  { key: '3M', days: 91 },
  { key: '1Y', days: 365 },
  { key: 'All', days: Infinity },
] as const;

const W = 300;
const H = 64;

/** Net worth the way a stock app shows a holding: the number, how it moved, and its line. */
export function NetWorthTicker() {
  useMoneyDisplay();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { db, ready, revision } = useDatabase();
  const [history, setHistory] = useState<NetWorthPoint[]>([]);
  const [period, setPeriod] = useState<(typeof PERIODS)[number]['key']>('1M');

  const load = useCallback(async () => {
    if (!db) return;
    await recordNetWorth(db);
    setHistory(await getNetWorthHistory());
  }, [db]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, revision, load]);

  const points = useMemo(() => {
    const days = PERIODS.find((p) => p.key === period)!.days;
    const from = Number.isFinite(days) ? format(subDays(new Date(), days), 'yyyy-MM-dd') : '';
    return history.filter((p) => p.day >= from);
  }, [history, period]);

  if (!history.length) return null;
  const now = history[history.length - 1]!.aed;
  const first = points[0]?.aed ?? now;
  const change = now - first;
  const pct = first !== 0 ? (change / Math.abs(first)) * 100 : 0;
  const up = change >= 0;
  const color = points.length < 2 ? ng.muted : up ? ng.emerald : ng.danger;

  // The line: x by position, y scaled to the period's own range.
  const vals = points.length > 1 ? points.map((p) => p.aed) : [now, now];
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const xy = vals.map((v, k) => [(k / (vals.length - 1)) * W, hi === lo ? H / 2 : 6 + (1 - (v - lo) / (hi - lo)) * (H - 12)] as const);
  const line = xy.map(([x, y], k) => `${k ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const last = xy[xy.length - 1]!;

  return (
    <Pressable accessibilityRole="button" accessibilityHint="Opens Net worth" onPress={() => navigation.navigate('NetWorth')} className="active:opacity-90">
      <Card style={{ gap: 2 }}>
        <Muted className="text-xs">Net worth</Muted>
        <Text className="font-display-bold text-[28px] text-ng-ink" style={{ color: now < 0 ? ng.danger : ng.ink }}>
          {formatMoney(now)}
        </Text>
        <Text className="font-inter-semibold text-[12.5px]" style={{ color }}>
          {points.length < 2
            ? `Tracking since ${format(parseISO(history[0]!.day), 'd MMM')}`
            : `${up ? '▲' : '▼'} ${formatMoney(Math.abs(change))} (${Math.abs(pct).toFixed(1)}%) · ${period}`}
        </Text>
        <Svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ marginTop: 8 }}>
          <Defs>
            <LinearGradient id="nwFill" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={color} stopOpacity={0.25} />
              <Stop offset="1" stopColor={color} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Path d={`${line} L${W} ${H} L0 ${H} Z`} fill="url(#nwFill)" />
          <Path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
          <Circle cx={last[0]} cy={last[1]} r={3.5} fill={color} />
        </Svg>
        <View className="mt-2 flex-row justify-between">
          {PERIODS.map((p) => (
            <Pressable key={p.key} accessibilityRole="button" accessibilityState={{ selected: period === p.key }} onPress={() => setPeriod(p.key)} hitSlop={6}>
              <Text
                className="rounded-lg px-2 py-0.5 font-inter-semibold text-[11.5px]"
                style={{ color: period === p.key ? ng.ink : ng.muted, backgroundColor: period === p.key ? ng.raised : 'transparent' }}
              >
                {p.key}
              </Text>
            </Pressable>
          ))}
        </View>
      </Card>
    </Pressable>
  );
}
