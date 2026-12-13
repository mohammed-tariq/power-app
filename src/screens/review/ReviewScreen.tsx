import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, Share, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { addDays, endOfMonth, endOfWeek, format, parseISO, startOfMonth, startOfWeek, subMonths, subWeeks } from 'date-fns';
import { getExpoPaymentNotification } from 'expo-payment-notification';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Card, IconButton, Muted, Screen } from '../../components/ui';
import { useDatabase } from '../../context/DatabaseContext';
import { getKhatmJuz } from '../../services/deenLocal';
import { formatHijri, loadPrayerDays } from '../../services/prayerTimes';
import { computePeriod, daysSince, insights, missedLine, type DayStat, type PeriodStats } from '../../services/weeklyReview';
import { fonts, ng } from '../../theme/nightGarden';
import { AiInsightsCard } from './AiInsightsCard';
import { formatMoney } from '../../utils/money';
import { useMoneyDisplay } from '../../hooks/useMoneyDisplay';
import { consecutiveDays } from '../../utils/streaks';

const FOCUS_KEY = '@power_app_week_focus';
const MOOD_SHADE: Record<number, string> = { 1: '#4A3A3A', 2: '#5C5135', 3: '#4E5A3C', 4: '#2F8A5C', 5: ng.emerald };
const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

type Mode = 'week' | 'month';

/** Weekly review (and monthly recap): plain counts, observations, mood, next-week focus. No scores. */
export function ReviewScreen() {
  useMoneyDisplay();
  const navigation = useNavigation();
  const { db, ready, revision } = useDatabase();
  const [mode, setMode] = useState<Mode>('week');
  const [week, setWeek] = useState<PeriodStats | null>(null);
  const [prevWeek, setPrevWeek] = useState<PeriodStats | null>(null);
  const [month, setMonth] = useState<PeriodStats | null>(null);
  const [prevMonth, setPrevMonth] = useState<PeriodStats | null>(null);
  const [juz, setJuz] = useState(0);
  const [walletOn, setWalletOn] = useState<boolean | null>(null);
  const [hijriRange, setHijriRange] = useState<string | null>(null);
  const [focus, setFocus] = useState('');
  const [lastFocus, setLastFocus] = useState<string | null>(null);
  const [focusSaved, setFocusSaved] = useState(false);
  const [sharing, setSharing] = useState(false);

  const now = new Date();
  const wStart = startOfWeek(now, { weekStartsOn: 1 });
  const wEnd = endOfWeek(now, { weekStartsOn: 1 });
  const weekKey = format(wStart, 'yyyy-MM-dd');

  const load = useCallback(async () => {
    if (!db) return;
    const n = new Date();
    const ws = startOfWeek(n, { weekStartsOn: 1 });
    const [w, pw] = await Promise.all([
      computePeriod(db, ws, endOfWeek(n, { weekStartsOn: 1 })),
      computePeriod(db, subWeeks(ws, 1), addDays(ws, -1)),
    ]);
    setWeek(w);
    setPrevWeek(pw);
  }, [db]);

  const loadMonth = useCallback(async () => {
    if (!db) return;
    const n = new Date();
    const [m, pm, j, pd] = await Promise.all([
      computePeriod(db, startOfMonth(n), endOfMonth(n)),
      computePeriod(db, startOfMonth(subMonths(n, 1)), endOfMonth(subMonths(n, 1))),
      getKhatmJuz(),
      loadPrayerDays(db),
    ]);
    setMonth(m);
    setPrevMonth(pm);
    setJuz(j);
    setHijriRange(pd ? formatHijri(pd.today.hijri) : null);
  }, [db]);

  useEffect(() => {
    if (ready && db) void load();
  }, [ready, db, revision, load]);

  useEffect(() => {
    if (mode === 'month' && ready && db) void loadMonth();
  }, [mode, ready, db, revision, loadMonth]);

  useFocusEffect(
    useCallback(() => {
      void getExpoPaymentNotification()?.isListenerEnabled().then(setWalletOn).catch(() => setWalletOn(null));
      void AsyncStorage.getItem(FOCUS_KEY).then((raw) => {
        const all = raw ? (JSON.parse(raw) as Record<string, string>) : {};
        setFocus(all[weekKey] ?? '');
        setLastFocus(all[format(subWeeks(parseISO(weekKey), 1), 'yyyy-MM-dd')] ?? null);
      });
    }, [weekKey]),
  );

  const saveFocus = async () => {
    const raw = await AsyncStorage.getItem(FOCUS_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    all[weekKey] = focus.trim();
    await AsyncStorage.setItem(FOCUS_KEY, JSON.stringify(all));
    setFocusSaved(true);
  };

  return (
    <>
      <Screen withNav={false} contentClassName="gap-3.5">
        <View className="flex-row items-center gap-3">
          <IconButton accessibilityLabel="Back to Today" onPress={() => navigation.goBack()}>
            <Ionicons name="chevron-back" size={20} color={ng.ink} />
          </IconButton>
          <View className="flex-1">
            <Text accessibilityRole="header" className="font-display text-2xl text-ng-ink">
              {mode === 'week' ? 'Weekly review' : `${format(now, 'MMMM')} recap`}
            </Text>
            <Muted>
              {mode === 'week' ? `${format(wStart, 'd')} to ${format(wEnd, 'd MMM')} · 2 minutes` : hijriRange ?? format(now, 'yyyy')}
            </Muted>
          </View>
          {mode === 'week' && week ? (
            <IconButton accessibilityLabel="Share your week" onPress={() => setSharing(true)}>
              <Ionicons name="share-outline" size={20} color={ng.ink} />
            </IconButton>
          ) : null}
        </View>

        <View accessibilityRole="tablist" className="flex-row gap-1 rounded-[14px] border border-ng-line bg-ng-card p-1">
          {(['week', 'month'] as Mode[]).map((m) => (
            <Pressable
              key={m}
              accessibilityRole="tab"
              accessibilityState={{ selected: mode === m }}
              onPress={() => setMode(m)}
              className={`h-[38px] flex-1 items-center justify-center rounded-[10px] ${mode === m ? 'bg-ng-line' : ''}`}
            >
              <Text className={`font-inter-semibold text-sm ${mode === m ? 'text-ng-ink' : 'text-ng-muted'}`}>{m === 'week' ? 'Week' : 'Month'}</Text>
            </Pressable>
          ))}
        </View>

        {mode === 'week' ? (
          !week ? (
            <ActivityIndicator color={ng.emerald} />
          ) : daysSince(week.firstActivity) < 7 ? (
            <FirstWeek week={week} walletOn={walletOn} />
          ) : (
            <>
              <View className="flex-row flex-wrap" style={{ gap: 10 }}>
                <Numbers label="Prayers" value={`${week.prayed} of ${week.prayersPossible}`} sub={missedLine(week.missed) || 'prayed this week'} color={ng.amber} />
                <Numbers label="Habit check-ins" value={String(week.habitsDone)} sub="ticked this week" />
                <Numbers label="Tasks done" value={String(week.tasksDone)} sub="ticked off this week" />
                <Numbers label="Spent" value={formatMoney(Math.round(week.spent))} sub={week.topCategory ? `Most on ${week.topCategory.label.toLowerCase()}` : 'Nothing logged'} />
              </View>

              {insights(week).length ? (
                <Card style={{ gap: 10, padding: 16 }} accessibilityLabel="What I noticed">
                  <Text className="font-inter-semibold text-[15px] text-ng-ink">What I noticed</Text>
                  {insights(week).map((t, i) => (
                    <View key={i} className="flex-row gap-2.5">
                      <Text className="font-inter-semibold text-sm text-ng-emerald">{i + 1}</Text>
                      <Text className="flex-1 font-inter text-sm leading-5 text-[#C5D0CA]">{t}</Text>
                    </View>
                  ))}
                </Card>
              ) : null}

              <MoodRow days={week.days} />

            </>
          )
        ) : !month ? (
          <ActivityIndicator color={ng.emerald} />
        ) : (
          <MonthView month={month} prev={prevMonth} juz={juz} />
        )}

        {mode === 'week' ? (
          <>
            {week ? (
              <AiInsightsCard
                week={week}
                prev={prevWeek}
                weekKey={weekKey}
                onUseFocus={(t) => {
                  setFocus(t);
                  setFocusSaved(false);
                }}
              />
            ) : null}
            <Card style={{ gap: 10, padding: 16 }}>
              {lastFocus ? <Muted className="text-xs">Last week&apos;s focus: {lastFocus}</Muted> : null}
              <Text nativeID="focus-label" className="font-inter-semibold text-[15px] text-ng-ink">
                What&apos;s your one focus next week?
              </Text>
              <TextInput
                accessibilityLabelledBy="focus-label"
                value={focus}
                onChangeText={(t) => {
                  setFocus(t);
                  setFocusSaved(false);
                }}
                multiline
                placeholder="e.g. Fajr on time every day"
                placeholderTextColor={ng.faint}
                className="min-h-[64px] rounded-[14px] border border-ng-line bg-ng-bg px-3.5 py-3 font-inter text-[15px] text-ng-ink"
                style={{ textAlignVertical: 'top' }}
              />
              <Button
                label={focusSaved ? 'Saved for next week' : 'Save focus'}
                variant={focus.trim() ? 'primary' : 'subtle'}
                disabled={!focus.trim()}
                className="h-12"
                onPress={() => void saveFocus()}
              />
            </Card>

          </>
        ) : null}
      </Screen>

      {week ? <ShareSheet visible={sharing} week={week} prev={prevWeek} onClose={() => setSharing(false)} /> : null}
    </>
  );
}

function FirstWeek({ week, walletOn }: { week: PeriodStats; walletOn: boolean | null }) {
  const logged = week.days.filter((d) => !d.future && (d.prayed > 0 || d.habitsDone > 0 || d.tasksDone > 0 || d.mood != null));
  const today = week.days.find((d) => d.day === format(new Date(), 'yyyy-MM-dd'));
  const checks = [
    { label: 'Log prayers daily', done: (today?.prayed ?? 0) > 0 },
    { label: 'Tap your mood once a day', done: today?.mood != null },
    { label: 'Turn on Wallet expense logging', done: walletOn === true },
  ];
  return (
    <>
      <Card style={{ alignItems: 'center', gap: 14, padding: 20 }}>
        <View className="flex-row gap-1.5">
          {week.days.map((d) => {
            const on = logged.some((x) => x.day === d.day);
            return (
              <View
                key={d.day}
                className="h-8 w-8 rounded-[10px]"
                style={on ? { backgroundColor: ng.emerald } : { borderWidth: 1.5, borderStyle: 'dashed', borderColor: ng.lineStrong }}
              />
            );
          })}
        </View>
        <Text className="font-display text-[22px] text-ng-ink">{logged.length} of 7 days logged</Text>
        <Muted className="max-w-[280px] text-center text-sm leading-5">
          Observations unlock after your first full week. Keep checking in and the review gets smarter.
        </Muted>
      </Card>
      <View className="flex-row gap-2.5">
        <Numbers label="Prayers so far" value={`${week.prayed}/${week.prayersPossible}`} color={ng.amber} />
        <Numbers label="Tasks done" value={String(week.tasksDone)} />
      </View>
      <View className="gap-2.5 rounded-[22px] border border-ng-emerald-line bg-ng-emerald-soft p-4">
        <Text className="font-inter-semibold text-sm text-ng-emerald">To get better insights</Text>
        {checks.map((c) => (
          <View key={c.label} className="flex-row items-center gap-3">
            <Ionicons name={c.done ? 'checkbox' : 'square-outline'} size={20} color={ng.emerald} />
            <Text className="font-inter text-sm text-ng-ink">{c.label}</Text>
          </View>
        ))}
      </View>
    </>
  );
}

function Numbers({ label, value, sub, color = ng.ink }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <View className="flex-1 gap-1 rounded-[18px] border border-ng-line bg-ng-card p-3.5" style={{ minWidth: '47%' }}>
      <Muted className="text-xs">{label}</Muted>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: fonts.displayBold, fontSize: 24, color }}>
        {value}
      </Text>
      {sub ? (
        <Muted numberOfLines={2} className="text-[11px]">
          {sub}
        </Muted>
      ) : null}
    </View>
  );
}

function MoodRow({ days }: { days: DayStat[] }) {
  if (!days.some((d) => d.mood != null)) return null;
  return (
    <Card style={{ gap: 10, padding: 16 }} accessibilityLabel="Mood this week">
      <Text className="font-inter-semibold text-sm text-ng-ink">Mood this week</Text>
      <View className="flex-row justify-between">
        {days.map((d, i) => (
          <View key={d.day} className="items-center gap-1">
            <View
              className="h-[30px] w-[30px] rounded-full"
              style={d.mood != null ? { backgroundColor: MOOD_SHADE[d.mood] } : { borderWidth: 1, borderColor: ng.line }}
            />
            <Text className="font-inter text-[11px] text-ng-muted">{LETTERS[i]}</Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

function MonthView({ month, prev, juz }: { month: PeriodStats; prev: PeriodStats | null; juz: number }) {
  const fajrThis = month.days.filter((d) => d.fajrOnTime).length;
  const fajrPrev = prev?.days.filter((d) => d.fajrOnTime).length ?? 0;
  const set = new Set(month.days.filter((d) => d.fajrOnTime).map((d) => d.day));
  const longest = (() => {
    let best = 0;
    let run = 0;
    for (const d of month.days) {
      run = set.has(d.day) ? run + 1 : 0;
      best = Math.max(best, run);
    }
    return best;
  })();
  const left = month.budget ? Math.round(month.budget - month.spent) : null;

  return (
    <>
      <View className="rounded-[22px] border border-ng-line bg-ng-card px-4 py-1.5">
        <Row label="Prayers" value={`${month.prayed} of ${month.prayersPossible}`} color={ng.amber} />
        <Row label="Quran" value={`Juz ${juz} of 30`} />
        <Row label="Spent" value={`${formatMoney(Math.round(month.spent))}${left != null ? ` · ${formatMoney(Math.abs(left))} ${left >= 0 ? 'left in budget' : 'over budget'}` : ''}`} />
        <Row label="Longest Fajr streak" value={`${longest} ${longest === 1 ? 'day' : 'days'}`} last />
      </View>

    </>
  );
}

function Row({ label, value, color = ng.ink, last }: { label: string; value: string; color?: string; last?: boolean }) {
  return (
    <View className="flex-row justify-between py-3" style={last ? undefined : { borderBottomWidth: 1, borderBottomColor: ng.navLine }}>
      <Text className="font-inter text-sm text-ng-ink">{label}</Text>
      <Text className="font-inter-semibold text-sm" style={{ color }}>
        {value}
      </Text>
    </View>
  );
}

function ShareSheet({ visible, week, prev, onClose }: { visible: boolean; week: PeriodStats; prev: PeriodStats | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [prayers, setPrayers] = useState(true);
  const [habits, setHabits] = useState(true);
  const [money, setMoney] = useState(false);
  const fajrStreak = consecutiveDays((d) => week.days.some((x) => x.day === d && x.fajrOnTime));

  const share = () => {
    const lines = ['My week'];
    if (prayers) lines.push(`Prayers ${week.prayed}/${week.prayersPossible}`);
    if (habits) lines.push(`Habit check-ins ${week.habitsDone}`);
    if (money) lines.push(`Spent ${formatMoney(Math.round(week.spent))}`);
    void Share.share({ message: lines.join('\n') });
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View className="flex-1 gap-4 bg-ng-bg px-5" style={{ paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }}>
        <View className="flex-row items-center justify-between">
          <Text accessibilityRole="header" className="font-display text-[22px] text-ng-ink">
            Share your week
          </Text>
          <Pressable accessibilityRole="button" onPress={onClose} className="h-10 justify-center px-2.5">
            <Text className="font-inter-medium text-sm text-ng-muted">Close</Text>
          </Pressable>
        </View>
        <View className="gap-4 rounded-[28px] border p-[22px]" style={{ backgroundColor: '#13221A', borderColor: '#2C4A3A' }}>
          <View className="flex-row items-center justify-between">
            <Text style={{ fontFamily: fonts.displayBold, fontSize: 15, color: ng.ink }}>Ihsan</Text>
            <Muted className="text-xs">{format(parseISO(week.days[0]!.day), 'd')} to {format(parseISO(week.days[6]!.day), 'd MMM')}</Muted>
          </View>
          <View className="flex-row gap-2">
            {prayers ? <Mini value={`${week.prayed}/${week.prayersPossible}`} label="Prayers" color={ng.amber} /> : null}
            {prayers ? <Mini value={`${fajrStreak}d`} label="Fajr streak" /> : null}
            {habits ? <Mini value={String(week.habitsDone)} label="Habit check-ins" /> : null}
            {money ? <Mini value={formatMoney(Math.round(week.spent), false)} label="AED spent" /> : null}
          </View>
        </View>
        <Card style={{ gap: 10, padding: 16 }}>
          <Text className="font-inter-semibold text-sm text-ng-ink">What to include</Text>
          <Toggle label="Prayers and streaks" on={prayers} onChange={setPrayers} />
          <Toggle label="Habits" on={habits} onChange={setHabits} />
          <Toggle label="Spending" on={money} onChange={setMoney} />
          <Muted className="text-xs">Money is never shared unless you tick it.</Muted>
        </Card>
        <View className="flex-1" />
        <Button label="Share" className="h-14 rounded-2xl" onPress={share} />
      </View>
    </Modal>
  );
}

function Mini({ value, label, color = ng.ink }: { value: string; label: string; color?: string }) {
  return (
    <View className="flex-1 gap-0.5 rounded-[14px] p-3" style={{ backgroundColor: 'rgba(13,19,17,0.6)' }}>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: fonts.displayBold, fontSize: 20, color }}>
        {value}
      </Text>
      <Text className="font-inter text-[11px] text-ng-muted">{label}</Text>
    </View>
  );
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} onPress={() => onChange(!on)} className="flex-row items-center justify-between py-1">
      <Text className="font-inter text-sm text-ng-ink">{label}</Text>
      <Ionicons name={on ? 'checkbox' : 'square-outline'} size={22} color={on ? ng.emerald : ng.lineStrong} />
    </Pressable>
  );
}
