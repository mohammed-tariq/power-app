import { formatDistanceToNowStrict } from 'date-fns';
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { showAlert } from '../../components/Dialog';
import { Button, Card, Chip, Eyebrow, IconButton, Muted, Screen } from '../../components/ui';
import { Field, Segmented, Sheet, StackHeader } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import {
  deleteAsset,
  getNetWorth,
  insertAsset,
  updateAsset,
  type AssetCurrency,
  type AssetKind,
  type AssetRow,
  type NetWorth,
} from '../../db/moneyRepos';
import { useMoneyDisplay } from '../../hooks/useMoneyDisplay';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { ng } from '../../theme/nightGarden';
import { formatAed, formatMoney, parseAmount } from '../../utils/money';
import type { DisplayCurrency } from '../../utils/moneyDisplay';

const KINDS: { value: AssetKind; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { value: 'bank', label: 'Bank', icon: 'business-outline' },
  { value: 'cash', label: 'Cash', icon: 'cash-outline' },
  { value: 'gold', label: 'Gold', icon: 'diamond-outline' },
  { value: 'investment', label: 'Investments', icon: 'trending-up-outline' },
  { value: 'property', label: 'Property', icon: 'home-outline' },
  { value: 'other', label: 'Other', icon: 'ellipsis-horizontal-circle-outline' },
];
const kindOf = (k: AssetKind) => KINDS.find((x) => x.value === k) ?? KINDS[KINDS.length - 1]!;

/** Owe colour: the muted rust used for low prayer days, readable on the dark card. */
const OWE = '#E0866F';

function useNetWorth() {
  const { db, ready, revision } = useDatabase();
  const { inrPerAed } = useMoneyDisplay();
  const [nw, setNw] = useState<NetWorth | null>(null);
  const load = useCallback(async () => {
    if (db) setNw(await getNetWorth(db, inrPerAed));
  }, [db, inrPerAed]);
  useEffect(() => {
    if (ready) void load();
  }, [ready, revision, load]);
  return nw;
}

/** Own vs owe as one bar: emerald share = what you own. */
function SplitBar({ own, owe }: { own: number; owe: number }) {
  const total = own + owe;
  const ownPct = total > 0 ? Math.max(4, Math.round((own / total) * 100)) : 50;
  return (
    <View className="h-2.5 flex-row overflow-hidden rounded-full bg-ng-line">
      {total > 0 ? (
        <>
          <View style={{ width: `${ownPct}%`, backgroundColor: ng.emerald }} />
          {owe > 0 ? <View style={{ flex: 1, backgroundColor: OWE, marginLeft: 2 }} /> : null}
        </>
      ) : null}
    </View>
  );
}

/** Money tab chip: one slim row with net worth; opens the full breakdown. */
export function NetWorthCard() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const nw = useNetWorth();
  if (!nw) return null;
  const empty = nw.own === 0 && nw.owe === 0;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={empty ? 'Net worth: add your accounts' : `Net worth ${formatMoney(nw.net)}`}
      onPress={() => navigation.navigate('NetWorth')}
      className="flex-row items-center gap-3 rounded-[18px] border border-ng-emerald-line bg-ng-emerald-soft px-4 py-3.5 active:opacity-80"
    >
      <Ionicons name="pie-chart-outline" size={18} color={ng.emerald} />
      <Text className="flex-1 font-inter-semibold text-[15px] text-ng-ink">Net worth</Text>
      {empty ? (
        <Text className="font-inter-medium text-[13px] text-ng-emerald">Add your accounts</Text>
      ) : (
        <Text className="font-inter-semibold text-[15px]" style={{ color: nw.net < 0 ? OWE : ng.emerald }}>
          {formatMoney(nw.net)}
        </Text>
      )}
      <Ionicons name="chevron-forward" size={16} color={ng.emerald} />
    </Pressable>
  );
}

/** Net worth breakdown: your assets (editable) plus debts and loans from Debts & loans. */
export function NetWorthScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { db, bump } = useDatabase();
  const { inrPerAed } = useMoneyDisplay();
  const nw = useNetWorth();
  const [editing, setEditing] = useState<AssetRow | 'new' | null>(null);

  if (!nw) return <Screen withNav={false}><StackHeader title="Net worth" /></Screen>;

  const assetAed = (a: AssetRow) => (a.currency === 'INR' ? a.amount / inrPerAed : a.amount);

  return (
    <Screen withNav={false}>
      <StackHeader
        title="Net worth"
        subtitle="What you own minus what you owe"
        right={
          <IconButton accessibilityLabel="Add something you own" onPress={() => setEditing('new')}>
            <Ionicons name="add" size={22} color={ng.ink} />
          </IconButton>
        }
      />

      <Card tone="prayer" style={{ gap: 12 }}>
        <Text className="font-display-bold text-[36px]" style={{ color: nw.net < 0 ? OWE : ng.ink }}>
          {formatMoney(nw.net)}
        </Text>
        <SplitBar own={nw.own} owe={nw.owe} />
        <View className="flex-row justify-between">
          <Text className="font-inter-semibold text-sm text-ng-emerald">Own {formatMoney(nw.own)}</Text>
          <Text className="font-inter-semibold text-sm" style={{ color: nw.owe > 0 ? OWE : ng.muted }}>
            Owe {formatMoney(nw.owe)}
          </Text>
        </View>
      </Card>

      <Card style={{ gap: 4 }}>
        <View className="flex-row items-center justify-between pb-1">
          <Eyebrow className="text-ng-emerald">What you own</Eyebrow>
          <Text className="font-inter-semibold text-[13px] text-ng-emerald">{formatMoney(nw.own)}</Text>
        </View>
        {nw.assets.map((a) => {
          const k = kindOf(a.kind);
          return (
            <Pressable
              key={a.id}
              accessibilityRole="button"
              accessibilityHint="Edit"
              onPress={() => setEditing(a)}
              className="flex-row items-center gap-3 border-b border-ng-line py-2.5 active:opacity-80"
            >
              <View className="h-9 w-9 items-center justify-center rounded-xl bg-ng-raised">
                <Ionicons name={k.icon} size={17} color={ng.emerald} />
              </View>
              <View className="flex-1">
                <Text className="font-inter-medium text-[15px] text-ng-ink">{a.name}</Text>
                <Muted className="text-xs">
                  {k.label}
                  {a.currency === 'INR' ? ` · ₹${Math.round(a.amount).toLocaleString('en-IN')}` : ''}
                  {a.auto_at ? <Text style={{ color: ng.emerald }}>{` · auto · ${formatDistanceToNowStrict(a.auto_at)} ago`}</Text> : null}
                </Muted>
              </View>
              <Text className="font-inter-semibold text-[15px] text-ng-ink">{formatMoney(assetAed(a))}</Text>
            </Pressable>
          );
        })}
        <Pressable
          accessibilityRole="button"
          onPress={() => navigation.navigate('Debts')}
          className="flex-row items-center gap-3 py-2.5 active:opacity-80"
        >
          <View className="h-9 w-9 items-center justify-center rounded-xl bg-ng-raised">
            <Ionicons name="arrow-down-circle-outline" size={18} color={ng.emerald} />
          </View>
          <View className="flex-1">
            <Text className="font-inter-medium text-[15px] text-ng-ink">Owed to you</Text>
            <Muted className="text-xs">From Debts & loans</Muted>
          </View>
          <Text className="font-inter-semibold text-[15px] text-ng-ink">{formatMoney(nw.owedToMe)}</Text>
        </Pressable>
        <Button label="Add bank, cash, gold…" variant="subtle" onPress={() => setEditing('new')} />
        <Pressable accessibilityRole="button" onPress={() => navigation.navigate('PaymentsImport')} className="items-center pt-2 active:opacity-70">
          <Text className="font-inter-semibold text-[13px] text-ng-emerald">
            {nw.assets.some((a) => a.source) ? 'Bank balances update from your bank alerts' : 'Fill bank balances from your bank SMS'}
          </Text>
        </Pressable>
      </Card>

      <Card style={{ gap: 4 }}>
        <View className="flex-row items-center justify-between pb-1">
          <Eyebrow style={{ color: OWE }}>What you owe</Eyebrow>
          <Text className="font-inter-semibold text-[13px]" style={{ color: OWE }}>
            {formatMoney(nw.owe)}
          </Text>
        </View>
        {[
          { label: 'People you owe', value: nw.iOwe, icon: 'people-outline' as const },
          { label: 'Loans', value: nw.loans, icon: 'card-outline' as const },
        ].map((r, i) => (
          <Pressable
            key={r.label}
            accessibilityRole="button"
            onPress={() => navigation.navigate('Debts')}
            className={`flex-row items-center gap-3 py-2.5 active:opacity-80 ${i === 0 ? 'border-b border-ng-line' : ''}`}
          >
            <View className="h-9 w-9 items-center justify-center rounded-xl bg-ng-raised">
              <Ionicons name={r.icon} size={17} color={OWE} />
            </View>
            <View className="flex-1">
              <Text className="font-inter-medium text-[15px] text-ng-ink">{r.label}</Text>
              <Muted className="text-xs">From Debts & loans</Muted>
            </View>
            <Text className="font-inter-semibold text-[15px] text-ng-ink">{formatMoney(r.value)}</Text>
          </Pressable>
        ))}
      </Card>

      {nw.savingsSetAside > 0 ? (
        <Muted className="text-xs leading-5">
          {formatMoney(nw.savingsSetAside)} is set aside in savings goals. It’s part of your accounts above, so it isn’t added
          twice.
        </Muted>
      ) : null}

      <AssetSheet
        asset={editing}
        onClose={() => setEditing(null)}
        onSave={async (v) => {
          if (!db) return;
          if (editing === 'new') await insertAsset(db, v);
          else if (editing) await updateAsset(db, editing.id, v);
          setEditing(null);
          bump();
        }}
        onDelete={() =>
          editing &&
          editing !== 'new' &&
          showAlert(`Remove ${editing.name}?`, undefined, [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Remove',
              style: 'destructive',
              onPress: async () => {
                if (!db) return;
                await deleteAsset(db, editing.id);
                setEditing(null);
                bump();
              },
            },
          ])
        }
      />
    </Screen>
  );
}

function AssetSheet({
  asset,
  onClose,
  onSave,
  onDelete,
}: {
  asset: AssetRow | 'new' | null;
  onClose: () => void;
  onSave: (v: { name: string; kind: AssetKind; amount: number; currency: AssetCurrency; notes: string | null }) => void;
  onDelete: () => void;
}) {
  const isNew = asset === 'new';
  const [name, setName] = useState('');
  const [kind, setKind] = useState<AssetKind>('bank');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<AssetCurrency>('AED');

  useEffect(() => {
    if (!asset) return;
    setName(isNew ? '' : asset.name);
    setKind(isNew ? 'bank' : asset.kind);
    setAmount(isNew ? '' : String(asset.amount));
    setCurrency(isNew ? 'AED' : asset.currency);
  }, [asset, isNew]);

  const n = parseAmount(amount);
  const ok = name.trim().length > 0 && n >= 0 && amount.trim().length > 0;

  return (
    <Sheet visible={!!asset} onClose={onClose}>
      <Text className="font-display text-xl text-ng-ink">{isNew ? 'Add something you own' : 'Edit'}</Text>
      <View className="flex-row flex-wrap gap-2">
        {KINDS.map((k) => (
          <Chip key={k.value} label={k.label} selected={kind === k.value} onPress={() => setKind(k.value)} />
        ))}
      </View>
      <Field label="Name" value={name} onChangeText={setName} placeholder="e.g. Emirates NBD current, HDFC savings, gold" />
      <Segmented<AssetCurrency>
        options={[
          { value: 'AED', label: 'AED' },
          { value: 'INR', label: 'INR ₹' },
        ]}
        value={currency}
        onChange={setCurrency}
      />
      <Field
        label={`Amount (${currency})`}
        value={amount}
        onChangeText={setAmount}
        keyboardType="decimal-pad"
        placeholder="0"
        hint="Update it every month or so to keep your net worth current."
      />
      <Button label={isNew ? 'Add' : 'Save'} className="h-12" disabled={!ok} onPress={() => onSave({ name: name.trim(), kind, amount: n, currency, notes: null })} />
      {!isNew ? <Button label="Remove" variant="subtle" onPress={onDelete} /> : null}
    </Sheet>
  );
}

/** AED ⇄ INR display switch with the user's own rate. */
export function CurrencySheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { displayCurrency, setDisplayCurrency, inrPerAed, setInrPerAed } = useMoneyDisplay();
  const [rate, setRate] = useState(String(inrPerAed));
  useEffect(() => {
    if (visible) setRate(String(inrPerAed));
  }, [visible, inrPerAed]);
  const r = parseAmount(rate);

  return (
    <Sheet visible={visible} onClose={onClose}>
      <Text className="font-display text-xl text-ng-ink">Show money in</Text>
      <Segmented<DisplayCurrency>
        options={[
          { value: 'AED', label: 'AED' },
          { value: 'INR', label: 'INR ₹' },
        ]}
        value={displayCurrency}
        onChange={(c) => void setDisplayCurrency(c)}
      />
      <Field
        label="Rate: 1 AED = ₹"
        value={rate}
        onChangeText={setRate}
        keyboardType="decimal-pad"
        hint={`So ${formatAed(100)} shows as ₹${Math.round(100 * (r || inrPerAed)).toLocaleString('en-IN')}. You still enter amounts in AED.`}
      />
      <Button
        label="Done"
        className="h-12"
        disabled={!(r > 0)}
        onPress={() => {
          if (r > 0 && r !== inrPerAed) void setInrPerAed(r);
          onClose();
        }}
      />
    </Sheet>
  );
}
