import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Modal, Pressable, ScrollView, Text, Vibration, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as Crypto from 'expo-crypto';
import { useKeepAwake } from 'expo-keep-awake';

import { showAlert } from '../../components/Dialog';
import { Button, Card, Chip, Muted } from '../../components/ui';
import { Field, Sheet } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import { refreshWidgets } from '../../widgets';
import {
  DHIKR_SUGGESTIONS,
  getDhikr,
  getDhikrList,
  saveDhikr,
  saveDhikrList,
  type DhikrItem,
  type DhikrState,
} from '../../services/deenLocal';
import { fonts, ng } from '../../theme/nightGarden';

const TARGETS = [33, 34, 99, 100, 1000];

/**
 * Tasbih counter: tap the circle; a ring fills as you count. At the target it turns emerald with a burst and
 * waits there; the next tap starts the next round.
 * "+" adds a dhikr; long-press a chip to edit or remove it.
 */
export function DhikrCard() {
  const { revision, bump } = useDatabase();
  const [s, setS] = useState<DhikrState | null>(null);
  const [list, setList] = useState<DhikrItem[]>([]);
  /** null: closed; 'new': adding; otherwise the item being edited. */
  const [editing, setEditing] = useState<DhikrItem | 'new' | null>(null);
  const [focus, setFocus] = useState(false);
  /** Rounds finished in a row for the chosen dhikr this session (just for the "Round 2" label). */
  const [round, setRound] = useState(1);

  // Reload with every data revision too: counts made from the home-screen widget show up here.
  useEffect(() => {
    void getDhikr().then(setS);
  }, [revision]);

  // Reload on every data revision so a list synced from another phone shows up.
  useEffect(() => {
    void getDhikrList().then(setList);
  }, [revision]);

  if (!s || !list.length) return null;
  const cur = list.find((d) => d.id === s.selected) ?? list[0]!;

  const update = (next: DhikrState) => {
    setS(next);
    void saveDhikr(next).then(() => refreshWidgets(['Dhikr']));
  };

  const saveList = (next: DhikrItem[]) => {
    setList(next);
    // bump() also kicks off a sync, which uploads the list.
    void saveDhikrList(next).then(bump);
  };

  const tap = () => {
    // A finished round holds until the next tap, which starts a fresh one.
    if (s.count >= cur.target) {
      setRound((r) => r + 1);
      update({ ...s, count: 0 });
      return;
    }
    const count = s.count + 1;
    if (count === cur.target) Vibration.vibrate([0, 60, 80, 60]);
    // Long rounds also buzz every 33, so you can count without looking.
    else if (cur.target >= 99 && count % 33 === 0) Vibration.vibrate(25);
    update({ ...s, count, todayTotal: s.todayTotal + 1 });
  };

  const onSave = (item: DhikrItem) => {
    const exists = list.some((d) => d.id === item.id);
    saveList(exists ? list.map((d) => (d.id === item.id ? item : d)) : [...list, item]);
    if (!exists || item.id === cur.id) update({ ...s, selected: item.id, count: exists ? s.count : 0 });
    setEditing(null);
  };

  const onDelete = (item: DhikrItem) =>
    showAlert(`Remove ${item.label}?`, 'Only removes it from your list. Today’s total stays.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          const next = list.filter((d) => d.id !== item.id);
          saveList(next);
          if (item.id === cur.id) update({ ...s, selected: next[0]!.id, count: 0 });
          setEditing(null);
        },
      },
    ]);

  return (
    <Card tone="deen" accessibilityLabel="Dhikr counter" style={{ alignItems: 'center', gap: 14 }}>
      <View className="flex-row flex-wrap justify-center gap-1.5">
        {list.map((d) => {
          const on = d.id === cur.id;
          return (
            <Pressable
              key={d.id}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityHint="Long-press to edit"
              onPress={() => {
                setRound(1);
                update({ ...s, selected: d.id, count: 0 });
              }}
              onLongPress={() => setEditing(d)}
              className={`h-8 justify-center rounded-2xl px-3 ${on ? 'bg-ng-amber' : 'border border-ng-amber-line'}`}
            >
              <Text className={`font-inter-semibold text-xs ${on ? 'text-ng-amber-ink' : 'text-ng-amber'}`}>{d.label}</Text>
            </Pressable>
          );
        })}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add a dhikr"
          onPress={() => setEditing('new')}
          className="h-8 w-8 items-center justify-center rounded-2xl border border-dashed border-ng-amber-line active:opacity-80"
        >
          <Ionicons name="add" size={16} color={ng.amber} />
        </Pressable>
      </View>

      <CounterCircle count={s.count} target={cur.target} label={cur.label} onTap={tap} />

      <View className="items-center gap-0.5">
        {s.count >= cur.target ? (
          <Text className="font-inter-semibold text-[13px] text-ng-emerald">Round {round} complete · tap for another</Text>
        ) : round > 1 ? (
          <Text className="font-inter-semibold text-[13px] text-ng-amber">Round {round}</Text>
        ) : null}
        <Text className="font-inter text-[13px] text-ng-muted">{s.todayTotal} today</Text>
      </View>

      <View className="flex-row gap-2">
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setRound(1);
            update({ ...s, count: 0 });
          }}
          className="h-9 justify-center rounded-xl border border-ng-amber-line px-3.5 active:opacity-80"
        >
          <Text className="font-inter-semibold text-[13px] text-ng-amber">Reset</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Full-screen counter: tap anywhere, screen stays on"
          onPress={() => setFocus(true)}
          className="h-9 flex-row items-center gap-1.5 rounded-xl border border-ng-amber-line px-3.5 active:opacity-80"
        >
          <Ionicons name="expand-outline" size={14} color={ng.amber} />
          <Text className="font-inter-semibold text-[13px] text-ng-amber">Focus</Text>
        </Pressable>
      </View>

      <Modal visible={focus} animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={() => setFocus(false)}>
        <FocusCounter count={s.count} total={s.todayTotal} item={cur} onTap={tap} onClose={() => setFocus(false)} />
      </Modal>

      <DhikrSheet item={editing} canDelete={list.length > 1} onClose={() => setEditing(null)} onSave={onSave} onDelete={onDelete} />
    </Card>
  );
}

/** Full-screen, dimmed counter: the whole screen is the tap target and the screen stays on. */
const STAGE = 212;
const RADIUS = 99;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const SPARKS = 14;

/** The tap target: gradient circle inside a progress ring, with a ripple per tap and a burst at the target. */
function CounterCircle({ count, target, label, onTap }: { count: number; target: number; label: string; onTap: () => void }) {
  const done = count >= target;
  const progress = useRef(new Animated.Value(Math.min(1, count / target))).current;
  const press = useRef(new Animated.Value(1)).current;
  const roll = useRef(new Animated.Value(1)).current;
  const [ripples, setRipples] = useState<number[]>([]);
  const [burst, setBurst] = useState(0);
  const wasDone = useRef(done);

  useEffect(() => {
    Animated.timing(progress, { toValue: Math.min(1, count / target), duration: 250, useNativeDriver: false }).start();
  }, [count, target, progress]);

  useEffect(() => {
    if (done && !wasDone.current) setBurst((b) => b + 1);
    wasDone.current = done;
  }, [done]);

  const handle = () => {
    press.setValue(0.92);
    Animated.spring(press, { toValue: 1, friction: 4, tension: 200, useNativeDriver: true }).start();
    roll.setValue(0);
    Animated.timing(roll, { toValue: 1, duration: 240, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
    if (!done) setRipples((r) => [...r.slice(-3), Date.now()]);
    onTap();
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={done ? `${label} round complete. Tap to start another` : `Count one ${label}. ${count} of ${target}`}
      onPress={handle}
      style={{ width: STAGE, height: STAGE, alignItems: 'center', justifyContent: 'center' }}
    >
      <Svg width={STAGE} height={STAGE} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={STAGE / 2} cy={STAGE / 2} r={RADIUS} stroke={ng.line} strokeWidth={5} fill="none" />
        <AnimatedCircle
          cx={STAGE / 2}
          cy={STAGE / 2}
          r={RADIUS}
          stroke={done ? ng.emerald : ng.amber}
          strokeWidth={5}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${CIRCUMFERENCE} ${CIRCUMFERENCE}`}
          strokeDashoffset={progress.interpolate({ inputRange: [0, 1], outputRange: [CIRCUMFERENCE, 0] })}
        />
      </Svg>
      {ripples.map((id) => (
        <Ripple key={id} onDone={() => setRipples((r) => r.filter((x) => x !== id))} />
      ))}
      {burst ? <SparkBurst key={burst} /> : null}
      <Animated.View
        style={{
          transform: [{ scale: press }],
          borderRadius: 84,
          shadowColor: done ? ng.emerald : ng.amber,
          shadowOpacity: 0.25,
          shadowRadius: 18,
          shadowOffset: { width: 0, height: 12 },
          elevation: 8,
        }}
      >
        <LinearGradient
          colors={done ? ['#5BE3A0', '#2FA36B'] : ['#F7C866', '#E0A030']}
          style={{ width: 168, height: 168, borderRadius: 84, alignItems: 'center', justifyContent: 'center', gap: 2 }}
        >
          <Animated.Text
            style={{
              fontFamily: fonts.displayBold,
              fontSize: 52,
              lineHeight: 56,
              color: done ? ng.bg : ng.amberInk,
              opacity: roll.interpolate({ inputRange: [0, 1], outputRange: [0.2, 1] }),
              transform: [{ translateY: roll.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }],
            }}
          >
            {done ? '✓' : count}
          </Animated.Text>
          <Text style={{ fontFamily: fonts.interSemibold, fontSize: 13, color: done ? ng.bg : ng.amberInk }}>
            {done ? `${target} done` : `of ${target}`}
          </Text>
        </LinearGradient>
      </Animated.View>
    </Pressable>
  );
}

/** One amber ring that grows out from the circle and fades. */
function Ripple({ onDone }: { onDone: () => void }) {
  const t = useRef(new Animated.Value(0)).current;
  // Kept in a ref so a re-render of the counter doesn't restart the ripple.
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    Animated.timing(t, { toValue: 1, duration: 600, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(() => done.current());
  }, [t]);
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        width: 168,
        height: 168,
        borderRadius: 84,
        borderWidth: 2,
        borderColor: ng.amber,
        opacity: t.interpolate({ inputRange: [0, 1], outputRange: [0.8, 0] }),
        transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [1, 1.3] }) }],
      }}
    />
  );
}

/** Amber and emerald sparks flying out once when a round completes. */
function SparkBurst() {
  const t = useRef(new Animated.Value(0)).current;
  const sparks = useMemo(
    () =>
      Array.from({ length: SPARKS }, (_, i) => {
        const angle = (i / SPARKS) * 2 * Math.PI + Math.random() * 0.4;
        const dist = 96 + Math.random() * 22;
        return { x: Math.cos(angle) * dist, y: Math.sin(angle) * dist, color: i % 2 ? ng.amber : ng.emerald, size: 5 + Math.random() * 3 };
      }),
    [],
  );
  useEffect(() => {
    Animated.timing(t, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [t]);
  return (
    <>
      {sparks.map((p, i) => (
        <Animated.View
          key={i}
          pointerEvents="none"
          style={{
            position: 'absolute',
            width: p.size,
            height: p.size,
            borderRadius: p.size / 2,
            backgroundColor: p.color,
            opacity: t.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 0.8, 0] }),
            transform: [
              { translateX: t.interpolate({ inputRange: [0, 1], outputRange: [0, p.x] }) },
              { translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, p.y] }) },
              { scale: t.interpolate({ inputRange: [0, 1], outputRange: [1, 0.4] }) },
            ],
          }}
        />
      ))}
    </>
  );
}

function FocusCounter({
  count,
  total,
  item,
  onTap,
  onClose,
}: {
  count: number;
  total: number;
  item: DhikrItem;
  onTap: () => void;
  onClose: () => void;
}) {
  useKeepAwake();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Count one ${item.label}. ${count} of ${item.target}`}
      onPress={onTap}
      style={{ flex: 1, backgroundColor: '#050807', alignItems: 'center', justifyContent: 'center', gap: 6 }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close focus counter"
        onPress={onClose}
        hitSlop={14}
        style={{ position: 'absolute', top: 56, right: 24 }}
      >
        <Ionicons name="close" size={26} color={ng.faint} />
      </Pressable>
      {item.arabic ? (
        <Text accessibilityLanguage="ar" style={{ fontFamily: fonts.arabic, fontSize: 30, lineHeight: 52, color: ng.muted }}>
          {item.arabic}
        </Text>
      ) : null}
      <Text style={{ fontFamily: fonts.displayBold, fontSize: 120, lineHeight: 132, color: count >= item.target ? ng.emerald : ng.amber }}>
        {count >= item.target ? '✓' : count}
      </Text>
      <Text style={{ fontFamily: fonts.interMedium, fontSize: 15, color: ng.muted }}>
        {count >= item.target ? `${item.target} done · tap for another round` : `${item.label} · of ${item.target}`}
      </Text>
      <Text style={{ position: 'absolute', bottom: 56, fontFamily: fonts.inter, fontSize: 12, color: ng.faint }}>
        Tap anywhere · {total} today · screen stays on
      </Text>
    </Pressable>
  );
}

function DhikrSheet({
  item,
  canDelete,
  onClose,
  onSave,
  onDelete,
}: {
  item: DhikrItem | 'new' | null;
  canDelete: boolean;
  onClose: () => void;
  onSave: (d: DhikrItem) => void;
  onDelete: (d: DhikrItem) => void;
}) {
  const isNew = item === 'new';
  const [label, setLabel] = useState('');
  const [arabic, setArabic] = useState('');
  const [target, setTarget] = useState('33');

  useEffect(() => {
    if (!item) return;
    setLabel(isNew ? '' : item.label);
    setArabic(isNew ? '' : item.arabic);
    setTarget(String(isNew ? 33 : item.target));
  }, [item, isNew]);

  const n = Math.round(Number(target));
  const ok = label.trim().length > 0 && Number.isFinite(n) && n > 0 && n <= 100_000;

  return (
    <Sheet visible={!!item} onClose={onClose}>
      <Text className="font-display text-xl text-ng-ink">{isNew ? 'Add a dhikr' : 'Edit dhikr'}</Text>
      {isNew ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2" keyboardShouldPersistTaps="handled">
          {DHIKR_SUGGESTIONS.map((d) => (
            <Chip
              key={d.label}
              label={d.label}
              tone="amber"
              selected={label === d.label}
              onPress={() => {
                setLabel(d.label);
                setArabic(d.arabic);
                setTarget(String(d.target));
              }}
            />
          ))}
        </ScrollView>
      ) : null}
      <Field label="Name" value={label} onChangeText={setLabel} placeholder="e.g. La ilaha illallah" />
      <Field
        label="Arabic (optional)"
        value={arabic}
        onChangeText={setArabic}
        placeholder="لَا إِلَٰهَ إِلَّا اللَّهُ"
        style={{ textAlign: 'right' }}
      />
      <View className="gap-1.5">
        <Muted>Count per round</Muted>
        <View className="flex-row flex-wrap items-center gap-2">
          {TARGETS.map((t) => (
            <Chip key={t} label={String(t)} tone="amber" selected={n === t} onPress={() => setTarget(String(t))} />
          ))}
        </View>
        <Field label="Or type a number" value={target} onChangeText={setTarget} keyboardType="number-pad" />
      </View>
      <Button
        label={isNew ? 'Add' : 'Save'}
        variant="amber"
        disabled={!ok}
        className="h-12"
        onPress={() =>
          onSave({ id: isNew ? Crypto.randomUUID() : (item as DhikrItem).id, label: label.trim(), arabic: arabic.trim(), target: n })
        }
      />
      {!isNew && item && canDelete ? <Button label="Remove from list" variant="subtle" onPress={() => onDelete(item)} /> : null}
    </Sheet>
  );
}
