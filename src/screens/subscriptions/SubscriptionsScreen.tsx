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
import DateTimePicker from '@react-native-community/datetimepicker';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { addDays, format, parse } from 'date-fns';

import { useDatabase } from '../../context/DatabaseContext';
import { useTheme } from '../../context/ThemeContext';
import {
  deleteSubscription,
  getSubscriptions,
  insertSubscription,
  updateSubscription,
} from '../../db/repos';
import type { SubscriptionRow } from '../../db/types';
import {
  daysUntilRenewal,
  getSubscriptionUrgency,
  type SubscriptionUrgency,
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

function urgencyAccent(u: SubscriptionUrgency, isDark: boolean): { strip: string; chipBg: string; chipText: string } {
  switch (u) {
    case 'neutral':
      return {
        strip: isDark ? '#4A4845' : '#D4D1CC',
        chipBg: isDark ? 'bg-white/10' : 'bg-ink-faint/15',
        chipText: isDark ? 'text-dink-muted' : 'text-ink-muted',
      };
    case 'ok':
      return {
        strip: isDark ? '#52B788' : '#2D6A4F',
        chipBg: 'bg-accent/12 dark:bg-accent/18',
        chipText: 'text-accent-dark dark:text-accent-soft',
      };
    case 'soon':
      return {
        strip: '#D97706',
        chipBg: 'bg-amber-500/15',
        chipText: 'text-amber-800 dark:text-amber-300',
      };
    case 'urgent':
      return {
        strip: '#EA580C',
        chipBg: 'bg-orange-500/18',
        chipText: 'text-orange-800 dark:text-orange-300',
      };
    case 'critical':
      return {
        strip: '#C1121F',
        chipBg: 'bg-red-500/15',
        chipText: 'text-red-700 dark:text-red-400',
      };
    case 'expired':
      return {
        strip: '#7F1D1D',
        chipBg: 'bg-red-900/25',
        chipText: 'text-red-800 dark:text-red-300',
      };
    default:
      return {
        strip: isDark ? '#4A4845' : '#D4D1CC',
        chipBg: 'bg-ink-faint/15',
        chipText: 'text-ink-muted',
      };
  }
}

export function SubscriptionsScreen() {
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

  return (
    <View className="flex-1 bg-surface dark:bg-dsurface" style={{ paddingTop: insets.top + 8 }}>
      <View className="flex-row items-center justify-between px-5 pb-3">
        {canBack ? (
          <Pressable onPress={() => navigation.goBack()} className="p-2" hitSlop={8}>
            <Ionicons name="chevron-back" size={28} color={isDark ? '#F3F2EE' : '#1C1B19'} />
          </Pressable>
        ) : (
          <View className="w-10" />
        )}
        <View className="min-w-0 flex-1 px-2">
          <Text className="text-2xl font-semibold text-ink dark:text-dink">My subscriptions</Text>
          <Text className={`text-sm ${muted}`}>
            Track renewals, amounts, and what you plan to keep long-term.
          </Text>
        </View>
        <View className="w-10" />
      </View>

      <FlatList
        data={rows}
        keyExtractor={(r) => r.id}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 120, gap: 10 }}
        ListEmptyComponent={
          <Text className={`mt-8 text-center ${muted}`}>
            No subscriptions yet. Add Netflix, YouTube Premium, and anything else you pay for on a schedule.
          </Text>
        }
        renderItem={({ item: r }) => {
          const urgency = getSubscriptionUrgency(r.renews_on, r.suppress_reminder === 1);
          const accent = urgencyAccent(urgency, isDark);
          return (
            <Pressable
              onPress={() => openEdit(r)}
              className="overflow-hidden rounded-2xl border border-ink-faint/12 bg-white active:opacity-95 dark:border-dink-muted/20 dark:bg-dsurface-card"
            >
              <View className="flex-row">
                <View style={{ width: 4, backgroundColor: accent.strip }} />
                <View className="min-w-0 flex-1 px-4 py-3.5">
                  <View className="flex-row items-start justify-between gap-2">
                    <View className="min-w-0 flex-1 flex-row items-center gap-2">
                      <View className="rounded-xl bg-accent/10 p-2 dark:bg-accent/16">
                        <Ionicons name="repeat-outline" size={20} color={isDark ? '#52B788' : '#1B4332'} />
                      </View>
                      <View className="min-w-0 flex-1">
                        <Text className={`text-base font-semibold ${main}`} numberOfLines={2}>
                          {r.title}
                        </Text>
                        <Text className={`mt-0.5 text-lg font-bold tabular-nums ${main}`}>
                          {formatMoney(r.amount, r.currency)}
                          <Text className={`text-xs font-normal ${muted}`}> / period</Text>
                        </Text>
                      </View>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={isDark ? '#6B6560' : '#A39E97'} />
                  </View>
                  <View className="mt-2 flex-row flex-wrap items-center gap-2">
                    <View className={`self-start rounded-full px-2.5 py-1 ${accent.chipBg}`}>
                      <Text className={`text-[11px] font-semibold ${accent.chipText}`}>
                        {format(parse(r.renews_on, 'yyyy-MM-dd', new Date()), 'MMM d, yyyy')}
                      </Text>
                    </View>
                    <Text className={`text-xs font-medium ${muted}`}>{renewalCaption(r.renews_on)}</Text>
                    {r.suppress_reminder === 1 ? (
                      <View className="rounded-full border border-ink-faint/20 px-2 py-0.5 dark:border-dink-muted/30">
                        <Text className={`text-[10px] font-semibold uppercase tracking-wide ${muted}`}>
                          Long-term
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  {r.notes ? (
                    <Text className={`mt-2 text-sm ${muted}`} numberOfLines={2}>
                      {r.notes}
                    </Text>
                  ) : null}
                </View>
              </View>
            </Pressable>
          );
        }}
      />

      <View
        className="border-t border-ink-faint/15 bg-surface pt-3 dark:border-dink-muted/20 dark:bg-dsurface"
        style={{
          paddingBottom: Math.max(insets.bottom, 16),
          paddingHorizontal: 20,
          shadowColor: '#000',
          shadowOffset: { width: 0, height: -4 },
          shadowOpacity: 0.06,
          shadowRadius: 8,
          elevation: 8,
        }}
      >
        <Pressable
          onPress={openNew}
          className="flex-row items-center justify-center gap-2 rounded-2xl bg-accent py-3.5 active:opacity-90"
        >
          <Ionicons name="add-circle-outline" size={22} color="#fff" />
          <Text className="text-base font-semibold text-white">Add subscription</Text>
        </Pressable>
      </View>

      <Modal visible={modalOpen} animationType="slide" transparent onRequestClose={closeFormModal}>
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
                placeholderTextColor="#A39E97"
                className={`rounded-2xl border border-ink-faint/25 px-4 py-3 text-base ${main} dark:border-dink-muted/35 dark:bg-dsurface`}
              />

              <Text className={`mb-1 mt-4 text-xs font-semibold uppercase ${muted}`}>Amount</Text>
              <View className="flex-row gap-2">
                <TextInput
                  value={amount}
                  onChangeText={setAmount}
                  keyboardType="decimal-pad"
                  placeholder="0.00"
                  placeholderTextColor="#A39E97"
                  className={`flex-1 rounded-2xl border border-ink-faint/25 px-4 py-3 text-base ${main} dark:border-dink-muted/35 dark:bg-dsurface`}
                />
                <TextInput
                  value={currency}
                  onChangeText={setCurrency}
                  autoCapitalize="characters"
                  placeholder="AED"
                  placeholderTextColor="#A39E97"
                  className="w-20 rounded-2xl border border-ink-faint/25 px-3 py-3 text-center text-base font-semibold dark:border-dink-muted/35 dark:bg-dsurface"
                />
              </View>

              <Text className={`mb-1 mt-4 text-xs font-semibold uppercase ${muted}`}>Next renewal date</Text>
              <Pressable
                onPress={() => setDatePickerOpen(true)}
                className="flex-row items-center justify-between rounded-2xl border border-ink-faint/25 px-4 py-3 dark:border-dink-muted/35 dark:bg-dsurface"
              >
                <Text className={`text-base ${main}`}>
                  {format(parse(renewsOn, 'yyyy-MM-dd', new Date()), 'EEEE, MMM d, yyyy')}
                </Text>
                <Ionicons name="calendar-outline" size={22} color={isDark ? '#52B788' : '#1B4332'} />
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
                <Switch value={suppress} onValueChange={setSuppress} trackColor={{ false: '#ccc', true: '#2D6A4F' }} />
              </View>

              <Text className={`mb-1 mt-4 text-xs font-semibold uppercase ${muted}`}>Notes (optional)</Text>
              <TextInput
                value={notes}
                onChangeText={setNotes}
                placeholder="Family plan, annual deal…"
                placeholderTextColor="#A39E97"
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
