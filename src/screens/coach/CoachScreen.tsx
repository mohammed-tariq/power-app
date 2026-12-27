import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO, subDays } from 'date-fns';

import { showToast } from '../../components/Dialog';
import { BodyTab } from './BodyTab';
import { Button, Card, Chip, Eyebrow, Muted, ProgressBar, Screen, ScreenTitle } from '../../components/ui';
import { Field, Segmented, Sheet, StackHeader } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { aiErrorMessage } from '../../ai/client';
import { COACH_ID, ensureCoachExpert } from '../../db/expertRepos';
import { currentWeek, guessMeal, todayPlan, weekReview, type MealGuess, type TodayPlan, type WeekReview } from '../../coach/ai';
import { addMeal, deleteMeal, getCoachProfile, goalWeight, mealsOn, mealTotals, setNoteState, targets, weights, type Meal, type Targets } from '../../coach/data';
import { healthDays, syncHealth, type HealthDay } from '../../services/health';
import { loadPrayerDays } from '../../services/prayerTimes';
import { attachmentBlocks, pickAttachments, type Attachment } from '../assistant/Composer';
import type { MainTabParamList, RootStackParamList } from '../../navigation/RootNavigator';
import { ng } from '../../theme/nightGarden';

export type CoachSection = 'today' | 'food' | 'body' | 'week';
type Tab = CoachSection;
type Nav = NativeStackNavigationProp<RootStackParamList>;

const today = () => format(new Date(), 'yyyy-MM-dd');
const hours = (m: number | null | undefined) => (m ? `${Math.floor(m / 60)} h ${m % 60} m` : '—');
const clock = (iso: string | null | undefined) => (iso ? format(parseISO(iso), 'h:mm a') : '—');

/** The health and routine coach: Today (one thing), Food (calories and meals) and Week (the review). */
export function CoachScreen() {
  const { params } = useRoute<RouteProp<MainTabParamList, 'Coach'>>();
  const navigation = useNavigation<Nav>();
  const { db } = useDatabase();
  const [tab, setTab] = useState<Tab>(params?.tab ?? 'today');
  // Opened again with a section (e.g. from Home's coach card): jump to it.
  useEffect(() => {
    if (params?.tab) setTab(params.tab);
  }, [params?.tab, params?.at]);

  useEffect(() => {
    if (db) void ensureCoachExpert(db);
  }, [db]);

  const ask = (text?: string) => navigation.navigate('ExpertChat', { id: COACH_ID, ...(text ? { ask: { text, at: Date.now() } } : {}) });

  return (
    <Screen>
      <View className="flex-row items-end justify-between">
        <View>
          <Eyebrow className="text-ng-emerald">{format(new Date(), 'EEEE, d MMM')}</Eyebrow>
          <ScreenTitle>Coach</ScreenTitle>
        </View>
        <View className="mb-1 flex-row items-center gap-3">
          <Pressable accessibilityRole="button" accessibilityLabel="Coach settings" onPress={() => navigation.navigate('CoachSetup')} hitSlop={8} className="p-1">
            <Ionicons name="settings-outline" size={22} color={ng.muted} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Ask your coach"
            onPress={() => ask()}
            hitSlop={6}
            className="flex-row items-center gap-1.5 rounded-full bg-ng-emerald px-3.5 py-2"
          >
            <Ionicons name="chatbubble-ellipses-outline" size={17} color={ng.bg} />
            <Text className="font-inter-semibold text-[14px]" style={{ color: ng.bg }}>
              Ask coach
            </Text>
          </Pressable>
        </View>
      </View>
      <Segmented<Tab>
        options={[
          { value: 'today', label: 'Today' },
          { value: 'food', label: 'Food' },
          { value: 'body', label: 'Body' },
          { value: 'week', label: 'Week' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'today' ? <TodayTab ask={ask} onFood={() => setTab('food')} /> : tab === 'food' ? <FoodTab /> : tab === 'body' ? <BodyTab /> : <WeekTab ask={ask} />}
    </Screen>
  );
}

// ── Today ──────────────────────────────────────────────

function TodayTab({ ask, onFood }: { ask: (t?: string) => void; onFood: () => void }) {
  const { db, revision } = useDatabase();
  const navigation = useNavigation<Nav>();
  const [plan, setPlan] = useState<TodayPlan | null>(null);
  const [state, setState] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [night, setNight] = useState<HealthDay | null>(null);
  const [fajr, setFajr] = useState<string | null>(null);
  const [food, setFood] = useState<{ eaten: number; t: Targets } | null>(null);
  const [goal, setGoal] = useState<{ now: number | null; change: number | null; goal: number | null; date: string | null } | null>(null);

  const make = useCallback(
    async (force = false) => {
      if (!db) return;
      setBusy(true);
      setError(null);
      try {
        await syncHealth(db).catch(() => 0);
        const days = await loadPrayerDays(db).catch(() => null);
        const prayers = days ? Object.entries(days.today.times).map(([k, v]) => `${k} ${format(v, 'HH:mm')}`).join(', ') + `; Fajr tomorrow ${format(days.tomorrow.times.fajr, 'HH:mm')}` : undefined;
        const r = await todayPlan(db, { force, prayers });
        setPlan(r.plan);
        setState(r.state);
      } catch (e) {
        setError(aiErrorMessage(e));
      } finally {
        setBusy(false);
      }
    },
    [db],
  );

  useEffect(() => {
    void make(false);
  }, [make]);

  useEffect(() => {
    if (!db) return;
    void (async () => {
      const rows = await healthDays(db, format(subDays(new Date(), 1), 'yyyy-MM-dd'), today());
      setNight(rows.find((r) => r.day === today()) ?? null);
      const f = await db.getFirstAsync<{ status: string }>("SELECT status FROM fard_prayer_log WHERE day = ? AND prayer = 'fajr'", [today()]);
      setFajr(f?.status ?? null);
      const p = await getCoachProfile();
      setFood({ eaten: mealTotals(await mealsOn(db, today())).kcal, t: await targets(db, p) });
      const w = await weights(db, 60);
      const last = w[w.length - 1];
      const month = w.find((x) => x.day >= format(subDays(new Date(), 28), 'yyyy-MM-dd'));
      setGoal({ now: last?.kg ?? null, change: last && month && month !== last ? Math.round((last.kg - month.kg) * 10) / 10 : null, goal: await goalWeight(db, p), date: p.goalDate });
    })();
  }, [db, revision]);

  const choose = async (s: 'yes' | 'easier') => {
    if (!db) return;
    await setNoteState(db, 'today', today(), s);
    setState(s);
  };

  return (
    <>
      <Card style={{ gap: 10 }}>
        <View className="flex-row items-center">
          <Muted className="text-xs uppercase tracking-[1px]">One thing today</Muted>
          {plan && !busy ? (
            <Text onPress={() => void make(true)} className="ml-auto font-inter-semibold text-[12px] text-ng-muted">
              Another idea
            </Text>
          ) : null}
        </View>
        {busy && !plan ? (
          <View className="flex-row items-center gap-2 py-2">
            <ActivityIndicator color={ng.emerald} />
            <Muted>Looking at your sleep, prayers and day…</Muted>
          </View>
        ) : error && !plan ? (
          <>
            <Muted>{error}</Muted>
            <Button label="Try again" size="sm" variant="outline" onPress={() => void make(true)} />
          </>
        ) : plan ? (
          <>
            <Text className="font-display text-[22px] text-ng-ink">{state === 'easier' ? plan.easier : plan.title}</Text>
            <Muted>{plan.why}</Muted>
            {state ? (
              <View className="flex-row items-center gap-2">
                <Ionicons name="checkmark-circle" size={16} color={ng.emerald} />
                <Text className="font-inter text-[13px] text-ng-emerald">{state === 'easier' ? 'Fine, the easier version today.' : 'Set. You’ve got this.'}</Text>
                <Text onPress={() => void choose(state === 'yes' ? 'easier' : 'yes')} className="ml-auto font-inter-semibold text-[12px] text-ng-muted">
                  {state === 'yes' ? 'Too hard?' : 'Do the full one'}
                </Text>
              </View>
            ) : (
              <View className="flex-row gap-2">
                <Button label="I’ll do it" className="flex-1" onPress={() => void choose('yes')} />
                <Button label="Too hard today" variant="outline" className="flex-1" onPress={() => void choose('easier')} />
              </View>
            )}
          </>
        ) : null}
      </Card>

      {night?.sleep_min || fajr ? (
      <Card style={{ gap: 6 }}>
        <Muted className="text-xs uppercase tracking-[1px]">Last night</Muted>
        <View className="flex-row items-end gap-3">
          <Text className="font-display text-[26px] text-ng-ink">{hours(night?.sleep_min)}</Text>
          <Muted className="pb-1">{night?.sleep_start ? `asleep ${clock(night.sleep_start)}, up ${clock(night.sleep_end)}` : 'No sleep from the Fitbit yet'}</Muted>
        </View>
        {fajr ? (
          <Text className="font-inter text-[13px]" style={{ color: fajr === 'missed' ? ng.danger : ng.emerald }}>
            Fajr: {fajr.replace('_', ' ')}
          </Text>
        ) : null}
      </Card>
      ) : null}


      {plan?.check?.answers?.length ? (
        <Card style={{ gap: 8 }}>
          <Text className="font-inter-semibold text-[14px] text-ng-ink">{plan.check.question}</Text>
          <View className="flex-row flex-wrap gap-2">
            {plan.check.answers.map((a) => (
              <Chip key={a} label={a} onPress={() => ask(`${plan.check!.question} ${a}.`)} />
            ))}
          </View>
        </Card>
      ) : null}

      <Card style={{ gap: 8 }}>
        <View className="flex-row items-center">
          <Muted className="text-xs uppercase tracking-[1px]">Food</Muted>
          <Text onPress={onFood} className="ml-auto font-inter-semibold text-[13px] text-ng-emerald">
            Add a meal ›
          </Text>
        </View>
        <Text className="font-inter text-[14px] text-ng-ink">
          {Math.round(food?.eaten ?? 0).toLocaleString()} {food?.t.kcal ? `of ${food.t.kcal.toLocaleString()} kcal` : 'kcal'} eaten today
        </Text>
        {food?.t.kcal ? <ProgressBar value={Math.min(1, (food.eaten ?? 0) / food.t.kcal)} /> : null}
      </Card>

      {plan?.day?.length ? (
        <Card style={{ gap: 8 }}>
          <Muted className="text-xs uppercase tracking-[1px]">Your day</Muted>
          {plan.day.map((d, i) => (
            <View key={i} className="flex-row items-start gap-3">
              <Text className="w-12 font-inter-semibold text-[13px] text-ng-muted">{d.time}</Text>
              <Text className="flex-1 font-inter text-[14px] text-ng-ink">{d.text}</Text>
              {d.changed ? <Text className="font-inter-semibold text-[11px] text-ng-amber">Changed</Text> : null}
            </View>
          ))}
        </Card>
      ) : null}

      <Pressable accessibilityRole="button" onPress={() => navigation.navigate('CoachSetup')}>
        <Card style={{ gap: 4 }}>
          <Text className="font-inter-semibold text-[14px] text-ng-ink">
            {goal?.goal ? `Your goal: ${goal.goal} kg${goal.date ? ` by ${format(parseISO(goal.date), 'MMMM')}` : ''}` : 'Set your goal'}
          </Text>
          <Muted className="text-xs">
            {goal?.now ? `${goal.now} kg now${goal.change != null ? `, ${Math.abs(goal.change)} kg ${goal.change <= 0 ? 'down' : 'up'} in four weeks` : ''}` : 'Height, weight, goal and your usual day, so the coach can plan around them.'}
          </Muted>
        </Card>
      </Pressable>
    </>
  );
}

// ── Food ───────────────────────────────────────────────

const PORTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];

function FoodTab() {
  const { db, revision, bump } = useDatabase();
  const [meals, setMeals] = useState<Meal[]>([]);
  const [t, setT] = useState<Targets | null>(null);
  const [burned, setBurned] = useState<number | null>(null);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<Attachment[]>([]);
  const [guess, setGuess] = useState<MealGuess | null>(null);
  const [portion, setPortion] = useState(1);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!db) return;
    void (async () => {
      setMeals(await mealsOn(db, today()));
      setT(await targets(db, await getCoachProfile()));
      const h = await healthDays(db, today(), today());
      setBurned(h[0]?.kcal ?? null);
    })();
  }, [db, revision]);

  const tot = mealTotals(meals);
  const left = t?.kcal ? t.kcal - tot.kcal : null;

  const read = async (images: Attachment[], words: string) => {
    if (!db) return;
    setBusy(true);
    setGuess(null);
    setPortion(1);
    try {
      setGuess(await guessMeal(db, { text: words, images: attachmentBlocks(images) }));
    } catch (e) {
      showToast(aiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const photo = async (from: 'camera' | 'gallery') => {
    const got = await pickAttachments(from);
    if (!got.length) return;
    setPhotos(got);
    setText('');
    setTyping(true);
    void read(got, '');
  };

  const save = async () => {
    if (!db || !guess) return;
    const k = portion;
    await addMeal(db, {
      title: guess.title,
      kcal: guess.kcal * k,
      protein: Math.round(guess.protein * k),
      carbs: Math.round(guess.carbs * k),
      fat: Math.round(guess.fat * k),
      items: guess.items.map((i) => ({ ...i, kcal: Math.round(i.kcal * k) })),
    });
    bump();
    close();
    showToast(`Added ${guess.title}`);
  };

  const close = () => {
    setTyping(false);
    setGuess(null);
    setPhotos([]);
    setText('');
  };

  const repeat = async (m: Meal) => {
    if (!db) return;
    await addMeal(db, { title: m.title, kcal: m.kcal, protein: m.protein, carbs: m.carbs, fat: m.fat });
    bump();
    showToast(`Added ${m.title} again`);
  };

  const remove = async (m: Meal) => {
    if (!db) return;
    await deleteMeal(db, m.id);
    bump();
    showToast(`Removed ${m.title}`);
  };

  return (
    <>
      <Card style={{ gap: 8 }}>
        <Text className="font-display text-[24px] text-ng-ink">
          {left == null ? `${Math.round(tot.kcal).toLocaleString()} kcal eaten` : left >= 0 ? `${Math.round(left).toLocaleString()} kcal left today` : `${Math.round(-left).toLocaleString()} kcal over today`}
        </Text>
        <Muted className="text-xs">
          {t?.kcal ? `Your target is ${t.kcal.toLocaleString()}${t.burn ? `: about ${(t.burn - t.kcal).toLocaleString()} less than you burn on a usual day (${t.burn.toLocaleString()})` : ''}.` : 'Add your height, weight and birth year in coach settings (or connect the Fitbit) to get a target.'}
        </Muted>
        <View className="flex-row gap-2">
          <Mini label="Eaten" value={Math.round(tot.kcal).toLocaleString()} />
          <Mini label="Burned so far" value={burned ? burned.toLocaleString() : '—'} />
        </View>
        {t?.protein ? (
          <View className="gap-2">
            <Macro label="Protein" got={tot.protein} of={t.protein} />
            {t.carbs ? <Macro label="Carbs" got={tot.carbs} of={t.carbs} /> : null}
            {t.fat ? <Macro label="Fat" got={tot.fat} of={t.fat} /> : null}
          </View>
        ) : null}
      </Card>

      <Card style={{ gap: 8 }}>
        <Text className="font-inter-semibold text-[15px] text-ng-ink">Add a meal</Text>
        <View className="flex-row gap-2">
          <Button label="Photo" className="flex-1" onPress={() => void photo('camera')} />
          <Button label="Gallery" variant="outline" className="flex-1" onPress={() => void photo('gallery')} />
          <Button label="Type it" variant="outline" className="flex-1" onPress={() => setTyping(true)} />
        </View>
      </Card>

      <Card style={{ gap: 8 }}>
        <Muted className="text-xs uppercase tracking-[1px]">Eaten today</Muted>
        {meals.length ? (
          meals.map((m) => (
            <Pressable key={m.id} onLongPress={() => void remove(m)} accessibilityHint="Long press to remove" className="flex-row items-center gap-3 py-1">
              <View className="flex-1">
                <Muted className="text-[11px]">
                  {m.slot ?? ''} · {format(m.at, 'h:mm a')}
                </Muted>
                <Text className="font-inter text-[14px] text-ng-ink">{m.title}</Text>
              </View>
              <Text className="font-inter-semibold text-[14px] text-ng-ink">{Math.round(m.kcal)}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={`Add ${m.title} again`} onPress={() => void repeat(m)} hitSlop={8}>
                <Ionicons name="repeat-outline" size={18} color={ng.muted} />
              </Pressable>
            </Pressable>
          ))
        ) : (
          <Muted>Nothing yet. Send a photo of your next meal, or type what you ate.</Muted>
        )}
        {meals.length ? <Muted className="text-[11px]">Long-press a meal to remove it.</Muted> : null}
      </Card>
      <Muted className="px-1 text-[11px]">Calories from food and from the watch are both estimates. Your coach checks them against your weight every week.</Muted>

      <Sheet visible={typing} onClose={close}>
        <View className="gap-3">
          <Text className="font-inter-semibold text-[16px] text-ng-ink">{guess ? 'Check it, then add it' : photos.length ? 'Reading your photo…' : 'What did you eat?'}</Text>
          {!guess && !photos.length ? (
            <>
              <Field label="Meal" placeholder="e.g. 2 eggs, a paratha and karak chai" value={text} onChangeText={setText} multiline />
              <Button label={busy ? 'Reading…' : 'Work it out'} disabled={busy || !text.trim()} onPress={() => void read([], text)} />
            </>
          ) : null}
          {busy ? <ActivityIndicator color={ng.emerald} /> : null}
          {guess ? (
            <>
              <Text className="font-display text-[20px] text-ng-ink">
                {guess.title} · about {Math.round(guess.kcal * portion)} kcal
              </Text>
              <Muted className="text-xs">
                {Math.round(guess.low * portion)} to {Math.round(guess.high * portion)} · {Math.round(guess.protein * portion)} g protein · {Math.round(guess.carbs * portion)} g carbs · {Math.round(guess.fat * portion)} g fat
              </Muted>
              {guess.items.map((i, k) => (
                <View key={k} className="flex-row items-center gap-2">
                  <Text className="flex-1 font-inter text-[13px] text-ng-ink">
                    {i.name} <Text className="text-ng-muted">· {i.amount}</Text>
                  </Text>
                  <Text className="font-inter text-[13px] text-ng-muted">{Math.round(i.kcal * portion)}</Text>
                </View>
              ))}
              <Text className="font-inter-medium text-[13px] text-ng-ink">How much did you have?</Text>
              <View className="flex-row flex-wrap gap-2">
                {PORTIONS.map((x) => (
                  <Chip key={x} label={x === 1 ? 'As shown' : `${x}×`} selected={portion === x} onPress={() => setPortion(x)} />
                ))}
              </View>
              {guess.tip ? <Muted className="text-xs">Your coach says: {guess.tip}</Muted> : null}
              <Button label="Add to today" onPress={() => void save()} />
              <Button
                label="Fix by typing"
                variant="outline"
                onPress={() => {
                  setText(guess.title);
                  setGuess(null);
                  setPhotos([]);
                }}
              />
            </>
          ) : null}
        </View>
      </Sheet>
    </>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-1 rounded-xl px-3 py-2" style={{ backgroundColor: ng.raised }}>
      <Muted className="text-[11px]">{label}</Muted>
      <Text className="font-inter-semibold text-[16px] text-ng-ink">{value}</Text>
    </View>
  );
}

function Macro({ label, got, of }: { label: string; got: number; of: number }) {
  return (
    <View className="gap-1">
      <View className="flex-row">
        <Text className="font-inter text-[13px] text-ng-ink">{label}</Text>
        <Muted className="ml-auto text-[12px]">
          {Math.round(got)} g of {of} g
        </Muted>
      </View>
      <ProgressBar value={Math.min(1, got / Math.max(1, of))} color={got >= of ? ng.emerald : ng.amber} />
    </View>
  );
}

// ── Week ───────────────────────────────────────────────

function WeekTab({ ask }: { ask: (t?: string) => void }) {
  const { db, revision } = useDatabase();
  const [nights, setNights] = useState<{ day: string; min: number | null; fajr: string | null }[]>([]);
  const [review, setReview] = useState<WeekReview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const week = currentWeek();

  useFocusEffect(
    useCallback(() => {
      if (!db) return;
      void (async () => {
        const days = [...Array(7)].map((_, i) => format(subDays(new Date(), 6 - i), 'yyyy-MM-dd'));
        const h = await healthDays(db, days[0]!, days[6]!);
        const f = await db.getAllAsync<{ day: string; status: string }>("SELECT day, status FROM fard_prayer_log WHERE prayer = 'fajr' AND day >= ?", [days[0]!]);
        setNights(days.map((d) => ({ day: d, min: h.find((x) => x.day === d)?.sleep_min ?? null, fajr: f.find((x) => x.day === d)?.status ?? null })));
        const saved = await db.getFirstAsync<{ data_json: string }>('SELECT data_json FROM coach_notes WHERE id = ?', [`week:${week}`]);
        if (saved) setReview(JSON.parse(saved.data_json) as WeekReview);
      })();
    }, [db, revision, week]),
  );

  const write = async () => {
    if (!db) return;
    setBusy(true);
    setError(null);
    try {
      setReview(await weekReview(db, week, true));
    } catch (e) {
      setError(aiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const slept = nights.filter((n) => n.min);
  const avg = slept.length ? Math.round(slept.reduce((t, n) => t + n.min!, 0) / slept.length) : null;
  const max = Math.max(480, ...nights.map((n) => n.min ?? 0));

  return (
    <>
      <Card style={{ gap: 10 }}>
        <View className="flex-row items-center">
          <Text className="font-inter-semibold text-[14px] text-ng-ink">Hours slept each night</Text>
          <Muted className="ml-auto text-xs">{avg ? `average ${hours(avg)}` : ''}</Muted>
        </View>
        <View className="h-32 flex-row items-end gap-2">
          {nights.map((n) => (
            <View key={n.day} className="flex-1 items-center gap-1">
              <Text className="font-inter text-[10px] text-ng-muted">{n.min ? `${Math.floor(n.min / 60)}h${String(n.min % 60).padStart(2, '0')}` : ''}</Text>
              <View
                style={{
                  height: Math.max(4, ((n.min ?? 0) / max) * 80),
                  backgroundColor: !n.min ? ng.line : n.min < 360 ? ng.amber : ng.emerald,
                  borderRadius: 6,
                  width: '100%',
                }}
              />
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: n.fajr == null ? 'transparent' : n.fajr === 'missed' ? ng.danger : ng.emerald, borderWidth: n.fajr == null ? 1 : 0, borderColor: ng.line }} />
              <Text className="font-inter text-[11px] text-ng-muted">{format(parseISO(n.day), 'EEE')}</Text>
            </View>
          ))}
        </View>
        <Muted className="text-[11px]">Amber = under 6 hours. The dots show Fajr that morning (green prayed, red missed).</Muted>
      </Card>

      {review ? (
        <>
          <Card style={{ gap: 6 }}>
            <Muted className="text-xs uppercase tracking-[1px]">This week</Muted>
            <Text className="font-display text-[22px] text-ng-ink">{review.headline}</Text>
            <Muted>{review.detail}</Muted>
          </Card>
          <Card style={{ gap: 8 }}>
            <Text className="font-inter-semibold text-[14px] text-ng-emerald">What went well</Text>
            {(review.wentWell ?? []).map((w, i) => (
              <Line key={i} title={w.title} sub={w.sub} />
            ))}
            <Text className="mt-2 font-inter-semibold text-[14px] text-ng-amber">What slipped</Text>
            {(review.slipped ?? []).map((w, i) => (
              <Line key={i} title={w.title} sub={w.sub} />
            ))}
          </Card>
          <Card style={{ gap: 8 }}>
            <Muted className="text-xs uppercase tracking-[1px]">One change for this week</Muted>
            <Text className="font-display text-[20px] text-ng-ink">{review.change?.title}</Text>
            <Muted>{review.change?.detail}</Muted>
            <View className="flex-row gap-2">
              <Button label="Set it" className="flex-1" onPress={() => ask(`Set this up for me this week: ${review.change?.title}. Add what's needed (a reminder, a habit or a Journey change).`)} />
              <Button label="Talk it over" variant="outline" className="flex-1" onPress={() => ask(`About this week's change, "${review.change?.title}":`)} />
            </View>
          </Card>
          <Text onPress={() => void write()} className="text-center font-inter-semibold text-[13px] text-ng-muted">
            {busy ? 'Writing…' : 'Write it again with the latest data'}
          </Text>
        </>
      ) : (
        <Card style={{ gap: 8 }}>
          <Text className="font-inter-semibold text-[15px] text-ng-ink">Your weekly review</Text>
          <Muted>The coach looks at your sleep, Fajr, steps, workouts and meals, finds the one pattern that mattered, and suggests one change.</Muted>
          {error ? <Muted className="text-ng-danger">{error}</Muted> : null}
          <Button label={busy ? 'Writing…' : 'Write this week’s review'} disabled={busy} onPress={() => void write()} />
        </Card>
      )}
    </>
  );
}

function Line({ title, sub }: { title: string; sub: string }) {
  return (
    <View>
      <Text className="font-inter text-[14px] text-ng-ink">{title}</Text>
      {sub ? <Muted className="text-xs">{sub}</Muted> : null}
    </View>
  );
}

