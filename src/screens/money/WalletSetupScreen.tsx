import React, { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { getExpoPaymentNotification } from 'expo-payment-notification';
import Svg, { Path } from 'react-native-svg';

import { Button, IconButton, Muted, Screen } from '../../components/ui';
import { ng } from '../../theme/nightGarden';

const STEPS = [
  'After you pay, a sheet asks only the amount and category.',
  'It appears only after the payment finishes. It never touches the payment.',
  'It reads only Google Wallet payment notifications, to prefill the amount. Nothing leaves your phone.',
];

/** Explains and turns on the Wallet notification listener (expo-payment-notification). */
export function WalletSetupScreen() {
  const navigation = useNavigation();
  const mod = getExpoPaymentNotification();
  const [enabled, setEnabled] = useState<boolean | null>(null);

  // Re-check when coming back from Android settings.
  useFocusEffect(
    useCallback(() => {
      if (!mod) return;
      void mod.isListenerEnabled().then(setEnabled).catch(() => setEnabled(null));
    }, [mod]),
  );

  return (
    <Screen withNav={false} contentClassName="gap-5">
      <IconButton accessibilityLabel="Close" className="self-end" onPress={() => navigation.goBack()}>
        <Ionicons name="close" size={18} color={ng.muted} />
      </IconButton>

      <View className="flex-row items-center justify-center gap-3.5 py-2">
        <View className="h-16 w-16 items-center justify-center rounded-[20px] border border-ng-line bg-ng-card">
          <Ionicons name="card-outline" size={30} color={ng.ink} />
        </View>
        <Svg width={40} height={12} viewBox="0 0 40 12">
          <Path d="M2 6h32M28 1l6 5-6 5" fill="none" stroke={ng.emerald} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
        <View className="h-16 w-16 items-center justify-center rounded-[20px] bg-ng-emerald">
          <Text className="font-display-bold text-[22px] text-ng-bg">P</Text>
        </View>
      </View>

      <Text accessibilityRole="header" className="text-center font-display text-[28px] leading-[34px] text-ng-ink">
        Log every Wallet payment in 2 taps
      </Text>

      <View className="gap-3">
        {STEPS.map((s, i) => (
          <View key={s} className="flex-row items-start gap-3">
            <View className="h-7 w-7 items-center justify-center rounded-full bg-ng-emerald-soft">
              <Text className="font-inter-semibold text-[13px] text-ng-emerald">{i + 1}</Text>
            </View>
            <Text className="flex-1 font-inter text-[15px] leading-[22px] text-ng-ink">{s}</Text>
          </View>
        ))}
      </View>

      <View className="gap-1.5 rounded-2xl border border-ng-line bg-ng-card p-3.5">
        <Text className="font-inter-semibold text-[13px] text-ng-ink">In Android settings</Text>
        <Muted className="leading-5">Notification access › Ihsan › allow</Muted>
      </View>

      {!mod ? (
        <Muted className="text-center">Payment detection is available on Android only.</Muted>
      ) : enabled ? (
        <View className="items-center gap-3">
          <View className="flex-row items-center gap-2 rounded-xl border border-ng-emerald-line bg-ng-emerald-soft px-3.5 py-2">
            <Ionicons name="checkmark-circle" size={18} color={ng.emerald} />
            <Text className="font-inter-semibold text-sm text-ng-emerald">Payment detection is on</Text>
          </View>
          <Button label="Done" className="h-14 self-stretch rounded-2xl" onPress={() => navigation.goBack()} />
        </View>
      ) : (
        <Button
          label="Open Android settings"
          className="h-14 rounded-2xl"
          onPress={() => mod.openNotificationListenerSettings()}
        />
      )}
      {mod && !enabled ? (
        <Pressable accessibilityRole="button" onPress={() => navigation.goBack()} className="h-11 items-center justify-center">
          <Text className="font-inter-medium text-sm text-ng-muted">Not now</Text>
        </Pressable>
      ) : null}
    </Screen>
  );
}
