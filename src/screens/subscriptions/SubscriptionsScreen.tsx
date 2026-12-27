import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { addDays, format, parse } from 'date-fns';

import { useDatabase } from '../../context/DatabaseContext';
import { FoundSubscriptions } from './FoundSubscriptions';
import { useTheme } from '../../context/ThemeContext';
import {
  deleteSubscription,
  getSubscriptions,
  insertSubscription,
  updateSubscription,
} from '../../db/repos';
import type { SubscriptionRow } from '../../db/types';
import { ng } from '../../theme/nightGarden';
import { formatMoney as formatDisplay } from '../../utils/money';
import { useMoneyDisplay } from '../../hooks/useMoneyDisplay';
import {
  daysUntilRenewal,
  getSubscriptionUrgency,
} from '../../utils/subscriptionUrgency';

function formatMoney(amount: number, currency: string): string {
  const c = currency || 'AED';
  try {
    return new Intl.NumberFormat('en-AE', { style: 'currency', currency: c }).format(amount);
  } catch {
    return `${c} ${amount.toFixed(2)}`;
  }
}

function renewalCaption(renewsOn: string): string {
  const d = daysUntilRenewal(renewsOn);
  if (d < 0) {
    const n = Math.abs(d);
    return n === 1 ? 'Ended yesterday' : `Ended ${n} days ago`;
  }
  if (d === 0) return 'Renews today';
  if (d === 1) return 'Renews tomorrow';
  return `Renews in ${d} days`;
}


export function SubscriptionsScreen() {
  const { inrPerAed } = useMoneyDisplay();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const { isDark } = useTheme();
  const { db, ready, revision, bump } = useDatabase();

  const [rows, setRows] = useState<SubscriptionRow[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('AED');
  const [renewsOn, setRenewsOn] = useState(() => format(addDays(new Date(), 30), 'yyyy-MM-dd'));
  const [notes, setNotes] = useState('');
  const [suppress, setSuppress] = useState(false);
  const [datePickerOpen, setDatePickerOpen] = useState(false);

  const muted = isDark ? 'text-dink-muted' : 'text-ink-muted';
  const main = isDark ? 'text-dink' : 'text-ink';

  const refresh = useCallback(async () => {
    if (!db) return;
    setRows(await getSubscriptions(db));
  }, [db]);

  useEffect(() => {
    if (ready && db) void refresh();
  }, [ready, db, revision, refresh]);

  const closeFormModal = () => {
    setDatePickerOpen(false);
    setModalOpen(false);
  };

  const openNew = () => {
    setEditingId(null);
    setTitle('');
    setAmount('');
    setCurrency('AED');
    setRenewsOn(format(addDays(new Date(), 30), 'yyyy-MM-dd'));
    setNotes('');
    setSuppress(false);
    setModalOpen(true);
  };

  const openEdit = (r: SubscriptionRow) => {
    setEditingId(r.id);
    setTitle(r.title);
    setAmount(String(r.amount));
    setCurrency(r.currency ?? 'AED');
    setRenewsOn(r.renews_on);
    setNotes(r.notes ?? '');
    setSuppress(r.suppress_reminder === 1);
    setModalOpen(true);
  };

  const save = async () => {
    if (!db) return;
    const cleaned = amount.replace(/,/g, '.').replace(/[^\d.]/g, '');
    const n = parseFloat(cleaned);
    if (!title.trim() || Number.isNaN(n) || n < 0) return;
    if (editingId) {
      await updateSubscription(db, editingId, {
        title: title.trim(),
        amount: n,
        currency: currency.trim() || 'AED',
        renews_on: renewsOn,
        notes: notes.trim() || null,
        suppress_reminder: suppress ? 1 : 0,
      });
    } else {
      await insertSubscription(db, {
        title: title.trim(),
        amount: n,
        currency: currency.trim() || 'AED',
        renews_on: renewsOn,
        notes: notes.trim() || null,
        suppress_reminder: suppress,
      });
    }
    bump();
    closeFormModal();
  };

  const remove = async () => {
    if (!db || !editingId) return;
    await deleteSubscription(db, editingId);
    bump();
    closeFormModal();
  };

  const parsedDate = useMemo(() => parse(renewsOn, 'yyyy-MM-dd', new Date()), [renewsOn]);

  const canBack = navigation.canGoBack();

  // Assumes monthly billing (rows have no period); non-AED amounts are summed as-is.
  // In AED: INR subscriptions convert at the rate set on the Money screen.
  const monthlyTotal = rows.reduce((t, r) => t + (r.currency === 'INR' ? r.amount / inrPerAed : r.amount), 0);
  const nextAlert = rows
    .filter((r) => r.suppress_reminder !== 1 && daysUntilRenewal(r.renews_on) >= 0 && daysUntilRenewal(r.renews_on) <= 7)
    .sort((a, b) => daysUntilRenewal(a.renews_on) - daysUntilRenewal(b.renews_on))[0];

  const keepLongTerm = async (r: SubscriptionRow) => {
    if (!db) return;
    await updateSubscription(db, r.id, { suppress_reminder: 1 });
    bump();
  };

  return (
    <View className="flex-1 bg-ng-bg" style={{ paddingTop: insets.top + 8 }}>
      <View className="flex-row items-center gap-3 px-5 pb-3 pt-4">
        {canBack ? (
          <Pressable
            onPress={() => navigation.goBack()}
            accessibilityRole="button"
            accessibilityLabel="Back to Money"
            className="h-11 w-11 items-center justify-center rounded-[14px] bg-ng-card"
          >
            <Ionicons name="chevron-back" size={20} color={ng.ink} />
          </Pressable>
        ) : null}
        <Text accessibilityRole="header" className="font-display text-2xl text-ng-ink">
          Subscriptions
        </Text>
      </View>

      <FlatList
        data={rows}
        keyExtractor={(r) => r.id}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 120, gap: 14 }}
        ListHeaderComponent={
          <View className="gap-3.5">
          <FoundSubscriptions />
          {rows.length ? (
            <View className="gap-3.5">
              <View
                className="flex-row items-end justify-between rounded-3xl border border-ng-line p-[18px]"
                style={{ backgroundColor: '#1B2A22' }}
              >
                <View className="gap-1">
                  <Text className="font-inter-semibold text-xs uppercase tracking-[1px] text-ng-emerald">Every month</Text>
                  <Text className="font-display-bold text-[36px] text-ng-ink">{formatDisplay(monthlyTotal)}</Text>
                </View>
                <Text className="flex-shrink pl-3 text-right font-inter text-[13px] leading-5 text-ng-muted">
                  {formatDisplay(monthlyTotal * 12)} a year{'\n'}
                  {rows.length} active
                </Text>
              </View>
              {nextAlert ? (
                <View accessibilityRole="alert" className="gap-2 rounded-[18px] border border-ng-amber-line p-3.5" style={{ backgroundColor: '#2A2412' }}>
                  <Text className="font-inter-semibold text-sm text-ng-amber-soft">
                    {nextAlert.title} {renewalCaption(nextAlert.renews_on).toLowerCase()} · {formatMoney(nextAlert.amount, nextAlert.currency)}
                  </Text>
                  <Text className="font-inter text-[13px]" style={{ color: ng.amberMuted }}>
                    Still worth it? Keep it, or open it to change the date or mark it long-term.
                  </Text>
                  <View className="flex-row gap-2">
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => void keepLongTerm(nextAlert)}
                      className="h-9 justify-center rounded-[10px] bg-ng-amber px-3"
                    >
                      <Text className="font-inter-semibold text-[13px] text-ng-amber-ink">Keep</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => openEdit(nextAlert)}
                      className="h-9 justify-center rounded-[10px] border border-ng-amber-line px-3"
                    >
                      <Text className="font-inter-semibold text-[13px] text-ng-amber-soft">Review</Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}
            </View>
          ) : null}
          </View>
        }
        ListEmptyComponent={
          <Text className="mt-8 text-center font-inter text-ng-muted">
            No subscriptions yet. Add Netflix, YouTube Premium, and anything else you pay for on a schedule.
          </Text>
        }
        renderItem={({ item: r, index }) => {
          const urgency = getSubscriptionUrgency(r.renews_on, r.suppress_reminder === 1);
          const soon = urgency === 'critical' || urgency === 'urgent' || urgency === 'expired';
          const first = index === 0;
          const last = index === rows.length - 1;
          return (
            <Pressable
              onPress={() => openEdit(r)}
              accessibilityRole="button"
              className="flex-row items-center gap-3 border-x border-ng-line bg-ng-card px-4 py-3 active:opacity-90"
              style={{
                marginTop: first ? 0 : -14,
                borderTopWidth: first ? 1 : 0,
                borderBottomWidth: 1,
                borderBottomColor: last ? ng.line : ng.navLine,
                borderTopLeftRadius: first ? 22 : 0,
                borderTopRightRadius: first ? 22 : 0,
                borderBottomLeftRadius: last ? 22 : 0,
                borderBottomRightRadius: last ? 22 : 0,
              }}
            >
              <View className="h-9 w-9 items-center justify-center rounded-[10px] bg-ng-raised">
                <Text className="font-display-bold text-[13px] text-ng-emerald">{r.title[0]?.toUpperCase()}</Text>
              </View>
              <View className="min-w-0 flex-1">
                <Text numberOfLines={1} className="font-inter text-[15px] text-ng-ink">
                  {r.title}
                </Text>
                <Text className={`font-inter text-xs ${soon ? 'text-ng-amber' : 'text-ng-muted'}`}>
                  {r.suppress_reminder === 1 ? 'Long-term · ' : ''}
                  {urgency === 'expired' ? renewalCaption(r.renews_on) : `Renews ${format(parse(r.renews_on, 'yyyy-MM-dd', new Date()), 'd MMM')}`}
                </Text>
              </View>
              <Text className="font-inter-semibold text-sm text-ng-ink">{formatMoney(r.amount, r.currency)}</Text>
            </Pressable>
          );
        }}
      />

      <View className="border-t border-ng-nav-line bg-ng-bg px-5 pt-3" style={{ paddingBottom: Math.max(insets.bottom, 16) }}>
        <Pressable
          onPress={openNew}
          accessibilityRole="button"
          className="h-12 flex-row items-center justify-center gap-2 rounded-2xl bg-ng-emerald active:opacity-90"
        >
          <Ionicons name="add" size={20} color={ng.bg} />
          <Text className="font-inter-semibold text-base text-ng-bg">Add subscription</Text>
        </Pressable>
      </View>

      <Modal visible={modalOpen} animationType="slide" transparent onRequestClose={closeFormModal}>
        <KeyboardAvoidingView behavior="padding" className="flex-1">
        <Pressable className="flex-1 justify-end bg-black/50" onPress={closeFormModal}>
          <Pressable
            className="max-h-[92%] rounded-t-3xl bg-white dark:bg-dsurface-card"
            onPress={(e) => e.stopPropagation()}
          >
            <View className="mx-auto mt-2 h-1 w-10 rounded-full bg-ink-faint/30 dark:bg-dink-muted/40" />
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{
                paddingHorizontal: 20,
                paddingTop: 16,
                paddingBottom: Math.max(insets.bottom, 20) + 24,
              }}
            >
              <Text className={`text-lg font-semibold ${main}`}>
                {editingId ? 'Edit subscription' : 'New subscription'}
              </Text>
              <Text className={`mt-1 text-sm ${muted}`}>Amount is per billing period (e.g. monthly).</Text>

              <Text className={`mb-1 mt-5 text-xs font-semibold uppercase ${muted}`}>Name</Text>
              <TextInput
                value={title}
                onChangeText={setTitle}
                placeholder="Netflix, YouTube Premium…"
                placeholderTextColor="#9AA8A1"
                className={`rounded-2xl border border-ink-faint/25 px-4 py-3 text-base ${main} dark:border-dink-muted/35 dark:bg-dsurface`}
              />

              <Text className={`mb-1 mt-4 text-xs font-semibold uppercase ${muted}`}>Amount</Text>
              <View className="flex-row gap-2">
                <TextInput
                  value={amount}
                  onChangeText={setAmount}
                  keyboardType="decimal-pad"
                  placeholder="0.00"
                  placeholderTextColor="#9AA8A1"
                  className={`flex-1 rounded-2xl border border-ink-faint/25 px-4 py-3 text-base ${main} dark:border-dink-muted/35 dark:bg-dsurface`}
                />
                <View accessibilityRole="radiogroup" accessibilityLabel="Currency" className="flex-row rounded-2xl border border-ink-faint/25 p-1 dark:border-dink-muted/35">
                  {(['AED', 'INR'] as const).map((c) => {
                    const on = (currency || 'AED') === c;
                    return (
                      <Pressable
                        key={c}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: on }}
                        onPress={() => setCurrency(c)}
                        className={`justify-center rounded-xl px-3.5 ${on ? 'bg-ng-emerald' : ''}`}
                      >
                        <Text className={`font-inter-semibold text-sm ${on ? 'text-ng-bg' : 'text-ng-muted'}`}>{c === 'INR' ? '₹ INR' : 'AED'}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <Text className={`mb-1 mt-4 text-xs font-semibold uppercase ${muted}`}>Next renewal date</Text>
              <Pressable
                onPress={() => setDatePickerOpen(true)}
                className="flex-row items-center justify-between rounded-2xl border border-ink-faint/25 px-4 py-3 dark:border-dink-muted/35 dark:bg-dsurface"
              >
                <Text className={`text-base ${main}`}>
                  {format(parse(renewsOn, 'yyyy-MM-dd', new Date()), 'EEEE, MMM d, yyyy')}
                </Text>
                <Ionicons name="calendar-outline" size={22} color={isDark ? '#3DD68C' : '#3DD68C'} />
              </Pressable>

              {datePickerOpen && Platform.OS === 'android' ? (
                <DateTimePicker
                  value={parsedDate}
                  mode="date"
                  display="default"
                  onChange={(event, date) => {
                    setDatePickerOpen(false);
                    if (event.type === 'dismissed') return;
                    if (date) setRenewsOn(format(date, 'yyyy-MM-dd'));
                  }}
                />
              ) : null}

              <View className="mt-5 flex-row items-center justify-between rounded-2xl border border-ink-faint/15 px-4 py-3 dark:border-dink-muted/25">
                <View className="min-w-0 flex-1 pr-3">
                  <Text className={`text-sm font-semibold ${main}`}>Long-term keep</Text>
                  <Text className={`mt-1 text-xs leading-relaxed ${muted}`}>
                    No renewal alerts or urgency colors — for subs you don’t plan to cancel.
                  </Text>
                </View>
                <Switch value={suppress} onValueChange={setSuppress} trackColor={{ false: '#3A4842', true: '#3DD68C' }} />
              </View>

              <Text className={`mb-1 mt-4 text-xs font-semibold uppercase ${muted}`}>Notes (optional)</Text>
              <TextInput
                value={notes}
                onChangeText={setNotes}
                placeholder="Family plan, annual deal…"
                placeholderTextColor="#9AA8A1"
                multiline
                className={`min-h-[72px] rounded-2xl border border-ink-faint/25 px-4 py-3 text-base ${main} dark:border-dink-muted/35 dark:bg-dsurface`}
              />

              {editingId ? (
                <Pressable onPress={() => void remove()} className="mt-4 items-center py-2">
                  <Text className="font-semibold text-red-600">Delete subscription</Text>
                </Pressable>
              ) : null}

              <View className="mt-6 flex-row gap-3">
                <Pressable
                  onPress={closeFormModal}
                  className="flex-1 items-center rounded-2xl border border-ink-faint/25 py-4 dark:border-dink-muted/40"
                >
                  <Text className={`font-semibold ${muted}`}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={() => void save()}
                  className="flex-1 items-center rounded-2xl bg-accent py-4 active:opacity-90"
                >
                  <Text className="font-semibold text-white">Save</Text>
                </Pressable>
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
        </KeyboardAvoidingView>
      </Modal>

      {datePickerOpen && Platform.OS === 'ios' ? (
        <Modal visible transparent animationType="fade" onRequestClose={() => setDatePickerOpen(false)}>
          <Pressable className="flex-1 justify-end bg-black/40" onPress={() => setDatePickerOpen(false)}>
            <Pressable
              className="rounded-t-3xl bg-white p-4 dark:bg-dsurface-card"
              onPress={(e) => e.stopPropagation()}
            >
              <View className="mb-2 flex-row justify-between">
                <Pressable onPress={() => setDatePickerOpen(false)}>
                  <Text className={`text-base ${muted}`}>Cancel</Text>
                </Pressable>
                <Pressable onPress={() => setDatePickerOpen(false)}>
                  <Text className="text-base font-semibold text-accent">Done</Text>
                </Pressable>
              </View>
              <DateTimePicker
                value={parsedDate}
                mode="date"
                display="inline"
                themeVariant={isDark ? 'dark' : 'light'}
                onChange={(_, date) => {
                  if (date) setRenewsOn(format(date, 'yyyy-MM-dd'));
                }}
              />
            </Pressable>
          </Pressable>
        </Modal>
      ) : null}
    </View>
  );
}
