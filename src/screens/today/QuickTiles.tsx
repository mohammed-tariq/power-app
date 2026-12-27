import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { BeadsIcon, NoteIcon, TimerIcon, WalletIcon } from '../../components/icons';
import { Muted } from '../../components/ui';
import { Sheet } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { checkSmsWithPopup } from '../../services/smsCheck';
import { ng } from '../../theme/nightGarden';

/** Synced: the four tiles on Home, in order. */
export const QUICK_TILES_KEY = '@power_app_quick_tiles';

/** Only things not already one tap away on Home (its cards, the top icon) or the bottom bar. */
type TileId = 'dhikr' | 'saving' | 'sms' | 'months' | 'called' | 'focus' | 'expense' | 'note';

/** `Icon`: the app's own drawing when there is one (the dhikr beads), else the Ionicons name. */
const TILES: Record<TileId, { label: string; icon: React.ComponentProps<typeof Ionicons>['name']; color?: string; Icon?: typeof BeadsIcon }> = {
  dhikr: { label: 'Dhikr', icon: 'ellipse-outline', color: ng.amber, Icon: BeadsIcon },
  saving: { label: 'Saving for', icon: 'flag-outline' },
  sms: { label: 'Bank SMS', icon: 'chatbox-ellipses-outline' },
  months: { label: 'Months', icon: 'bar-chart-outline' },
  called: { label: 'Keep in touch', icon: 'call-outline' },
  focus: { label: 'Focus', icon: 'timer-outline', Icon: TimerIcon },
  expense: { label: 'Expense', icon: 'wallet-outline', Icon: WalletIcon },
  note: { label: 'Note', icon: 'document-text-outline', Icon: NoteIcon },
};

const DEFAULT: TileId[] = ['dhikr', 'saving', 'sms', 'months'];

/** Four one-tap shortcuts on Home; long-press one to swap it for another. */
export function QuickTiles({ onExpense, onNote }: { onExpense: () => void; onNote: () => void }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { db, bump, revision } = useDatabase();
  const [tiles, setTiles] = useState<TileId[]>(DEFAULT);
  const [swap, setSwap] = useState<number | null>(null);
  const [busy, setBusy] = useState<TileId | null>(null);

  useEffect(() => {
    void AsyncStorage.getItem(QUICK_TILES_KEY).then((raw) => {
      try {
        const v = raw ? (JSON.parse(raw) as TileId[]) : null;
        if (v?.length === 4 && v.every((t) => t in TILES)) setTiles(v);
      } catch {
        /* keep defaults */
      }
    });
  }, [revision]);

  const run = async (id: TileId) => {
    const go = navigation.navigate as (name: string, params?: object) => void;
    switch (id) {
      case 'dhikr':
        return go('Main', { screen: 'Spiritual', params: { tab: 'practice', at: Date.now() } });
      case 'saving':
        return go('SavingsGoals');
      case 'sms':
        if (!db) return;
        setBusy('sms');
        try {
          await checkSmsWithPopup(db, { onChange: bump, onReview: () => go('PaymentsImport') });
        } finally {
          setBusy(null);
        }
        return;
      case 'months':
        return go('Months');
      case 'called':
        return go('KeepInTouch');
      case 'focus':
        return go('Main', { screen: 'GoalsTasks', params: { screen: 'Focus' } });
      case 'expense':
        return onExpense();
      case 'note':
        return onNote();
    }
  };

  const choose = async (id: TileId) => {
    if (swap == null) return;
    const next = tiles.map((t, k) => (k === swap ? id : t));
    setTiles(next);
    setSwap(null);
    await AsyncStorage.setItem(QUICK_TILES_KEY, JSON.stringify(next));
  };

  return (
    <>
      <View className="flex-row gap-2.5" accessibilityLabel="Quick actions">
        {tiles.map((id, k) => {
          const t = TILES[id];
          return (
            <Pressable
              key={`${id}-${k}`}
              accessibilityRole="button"
              accessibilityHint="Long-press to swap for another shortcut"
              onPress={() => void run(id)}
              onLongPress={() => setSwap(k)}
              className="flex-1 items-center gap-1.5 rounded-2xl border border-ng-line bg-ng-card px-1 py-3 active:opacity-80"
            >
              {busy === id ? (
                <ActivityIndicator size="small" color={ng.emerald} />
              ) : t.Icon ? (
                <t.Icon color={t.color ?? ng.emerald} />
              ) : (
                <Ionicons name={t.icon} size={22} color={t.color ?? ng.emerald} />
              )}
              <Text className="font-inter text-xs text-ng-ink" numberOfLines={1}>
                {t.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Sheet visible={swap != null} onClose={() => setSwap(null)}>
        <Text className="font-display text-xl text-ng-ink">Swap {swap != null ? TILES[tiles[swap]!].label : ''} for…</Text>
        <View className="flex-row flex-wrap" style={{ rowGap: 14 }}>
          {(Object.keys(TILES) as TileId[])
            .filter((id) => !tiles.includes(id))
            .map((id) => (
              <Pressable key={id} accessibilityRole="button" onPress={() => void choose(id)} className="w-1/4 items-center gap-1.5 active:opacity-70">
                <View className="h-12 w-12 items-center justify-center rounded-2xl bg-ng-raised">
                  {(() => {
                    const T = TILES[id];
                    return T.Icon ? <T.Icon color={T.color ?? ng.emerald} /> : <Ionicons name={T.icon} size={22} color={T.color ?? ng.emerald} />;
                  })()}
                </View>
                <Text className="text-center font-inter text-[11.5px] text-ng-ink" numberOfLines={2}>
                  {TILES[id].label}
                </Text>
              </Pressable>
            ))}
        </View>
        <Muted className="text-xs">Long-press any tile on Home to change it.</Muted>
      </Sheet>
    </>
  );
}
