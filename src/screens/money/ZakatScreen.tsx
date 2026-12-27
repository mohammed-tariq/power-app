import React, { useEffect, useState } from 'react';
import { Platform, Text, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useNavigation } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';

import { Button, Card, Eyebrow, IconButton, Muted, Screen } from '../../components/ui';
import { useExpenseQuickAdd } from '../../context/ExpenseQuickAddContext';
import { ng } from '../../theme/nightGarden';
import { formatAed, parseAmount } from '../../utils/money';

const KEY = '@power_app_zakat_inputs';
const NISAB_GOLD_GRAMS = 85;
const RATE = 0.025;

type Field = 'cash' | 'goldGrams' | 'goldPrice' | 'investments' | 'owed' | 'debts';

const ROWS: { key: Field; label: string; placeholder: string }[] = [
  { key: 'cash', label: 'Cash and bank savings', placeholder: 'AED 0' },
  { key: 'goldGrams', label: 'Gold and silver', placeholder: 'grams' },
  { key: 'goldPrice', label: 'Gold price per gram', placeholder: 'AED' },
  { key: 'investments', label: 'Investments, stocks', placeholder: 'AED 0' },
  { key: 'owed', label: 'Money owed to you', placeholder: 'AED 0' },
  { key: 'debts', label: 'Debts due now (minus)', placeholder: 'AED 0' },
];

/** Planning aid: net zakatable wealth vs the gold nisab (85 g), 2.5% due above it. */
export function ZakatScreen() {
  const navigation = useNavigation();
  const { openQuickAdd } = useExpenseQuickAdd();
  const [v, setV] = useState<Record<Field, string>>({
    cash: '',
    goldGrams: '',
    goldPrice: '',
    investments: '',
    owed: '',
    debts: '',
  });

  useEffect(() => {
    void AsyncStorage.getItem(KEY).then((raw) => {
      if (raw) setV((cur) => ({ ...cur, ...(JSON.parse(raw) as Partial<Record<Field, string>>) }));
    });
  }, []);

  const set = (k: Field, text: string) => {
    const next = { ...v, [k]: text };
    setV(next);
    void AsyncStorage.setItem(KEY, JSON.stringify(next));
  };

  const n = (k: Field) => parseAmount(v[k]);
  const goldPrice = n('goldPrice');
  const net = n('cash') + n('goldGrams') * goldPrice + n('investments') + n('owed') - n('debts');
  const nisab = goldPrice * NISAB_GOLD_GRAMS;
  const above = goldPrice > 0 && net >= nisab;
  const due = above ? net * RATE : 0;

  return (
    <KeyboardAvoidingView behavior="padding" className="flex-1">
      <Screen withNav={false} contentClassName="gap-3.5">
        <View className="flex-row items-center gap-3">
          <IconButton accessibilityLabel="Back to Money" onPress={() => navigation.goBack()}>
            <Ionicons name="chevron-back" size={20} color={ng.ink} />
          </IconButton>
          <View>
            <Text accessibilityRole="header" className="font-display text-2xl text-ng-ink">
              Zakat
            </Text>
            <Muted className="text-xs">Due once wealth above nisab has been held a lunar year</Muted>
          </View>
        </View>

        <Card tone="deen" style={{ gap: 6 }}>
          <Eyebrow>Zakat due (2.5%)</Eyebrow>
          <Text className="font-display-bold text-[38px] text-ng-ink">{formatAed(Math.round(due))}</Text>
          <Text className="font-inter text-[13px]" style={{ color: ng.amberMuted }}>
            {goldPrice <= 0
              ? 'Enter today’s gold price to check against nisab'
              : above
                ? `Above nisab (${formatAed(Math.round(nisab))}) · net ${formatAed(Math.round(net))}`
                : `Below nisab (${formatAed(Math.round(nisab))}) · nothing due`}
          </Text>
        </Card>

        <View className="rounded-[22px] border border-ng-line bg-ng-card px-4 py-1.5">
          {ROWS.map((r, i) => (
            <View
              key={r.key}
              className="flex-row items-center justify-between py-3"
              style={i < ROWS.length - 1 ? { borderBottomWidth: 1, borderBottomColor: ng.navLine } : undefined}
            >
              <Text className="flex-1 font-inter text-sm text-ng-ink">{r.label}</Text>
              <TextInput
                accessibilityLabel={r.label}
                value={v[r.key]}
                onChangeText={(t) => set(r.key, t)}
                keyboardType="decimal-pad"
                placeholder={r.placeholder}
                placeholderTextColor={ng.faint}
                className="h-10 w-[120px] rounded-[10px] border border-ng-line bg-ng-bg px-2.5 text-right font-inter text-sm text-ng-ink"
              />
            </View>
          ))}
        </View>

        <Muted className="text-xs leading-[18px]">
          A planning aid, not a fatwa. Nisab here uses 85 g of gold. Check unusual assets with a scholar.
        </Muted>

        <Button
          label="Log a payment"
          variant="amber"
          className="mt-2 h-[52px] rounded-2xl"
          onPress={() => openQuickAdd({ initialTitle: 'Zakat', initialAmount: due > 0 ? String(Math.round(due)) : '' })}
        />
      </Screen>
    </KeyboardAvoidingView>
  );
}
