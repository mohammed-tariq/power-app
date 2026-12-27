import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Pressable, Text, TextInput, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import * as Notifications from 'expo-notifications';
import { getExpoPaymentNotification } from 'expo-payment-notification';

import { showAlert, showToast } from '../../components/Dialog';
import { Button, Card, Chip, Eyebrow, Muted, Screen } from '../../components/ui';
import { formatHm, Field, Segmented, Sheet, StackHeader, TimeField, ToggleRow } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import type { FardPrayerKey } from '../../db/types';
import { planNotifications } from '../../notifications/planner';
import {
  describeReminderRepeat,
  getNotifPrefs,
  getReminders,
  saveNotifPrefs,
  saveReminders,
  type NotifPrefs,
  type Reminder,
} from '../../notifications/prefs';
import { askNotificationPermission, CHANNELS, notificationsAllowed, openBatterySettings, setupNotifications } from '../../notifications/setup';
import { FARD_ORDER } from '../../services/prayerTimes';

const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/** Every notification Sabr can send, with permissions, times and the reminder list. */
export function NotificationsScreen() {
  const { db } = useDatabase();
  const [prefs, setPrefs] = useState<NotifPrefs | null>(null);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [payAccess, setPayAccess] = useState<boolean | null>(null);
  const [scheduled, setScheduled] = useState<number | null>(null);
  const [unrestricted, setUnrestricted] = useState<boolean | null>(null);
  const [editing, setEditing] = useState<Reminder | null>(null);

  const refreshStatus = useCallback(async () => {
    setAllowed(await notificationsAllowed());
    setPayAccess((await getExpoPaymentNotification()?.isListenerEnabled().catch(() => null)) ?? null);
    setScheduled((await Notifications.getAllScheduledNotificationsAsync()).length);
    setUnrestricted(getExpoPaymentNotification()?.isIgnoringBatteryOptimizations?.() ?? null);
  }, []);

  useEffect(() => {
    void getNotifPrefs().then(setPrefs);
    void getReminders().then(setReminders);
    void refreshStatus();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && void refreshStatus());
    return () => sub.remove();
  }, [refreshStatus]);

  const replan = async () => {
    if (!db) return;
    await planNotifications(db).catch(() => undefined);
    await refreshStatus();
  };

  const update = (patch: Partial<NotifPrefs>) => {
    if (!prefs) return;
    const next = { ...prefs, ...patch };
    setPrefs(next);
    void saveNotifPrefs(next).then(replan);
    if ('payments' in patch) getExpoPaymentNotification()?.setAlertsEnabled?.(!!patch.payments);
  };

  const saveList = (list: Reminder[]) => {
    setReminders(list);
    void saveReminders(list).then(replan);
  };

  const turnOn = async () => {
    if (await askNotificationPermission()) {
      await setupNotifications();
      await replan();
      showToast('Notifications are on');
      // Straight on to the background permission: without it OnePlus holds reminders back.
      if (getExpoPaymentNotification()?.isIgnoringBatteryOptimizations?.() === false) allowBackground();
    } else await refreshStatus();
  };

  /** A test in a minute is the real check: lock the phone or close Sabr meanwhile. */
  const test = async (seconds: number) => {
    await setupNotifications();
    await Notifications.scheduleNotificationAsync({
      // "snooze-" ids are left alone by the planner and use alarm-clock timing, like salah reminders.
      identifier: `snooze-test-${Date.now()}`,
      content: {
        title: 'Sabr test',
        body: seconds > 10 ? 'Arrived with Sabr in the background. Reminders will work.' : 'Notifications work. Assalamu alaikum!',
        data: { url: 'ihsan://notifications' },
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: Date.now() + seconds * 1000, channelId: CHANNELS.reminders },
    });
    showToast(seconds > 10 ? 'Now lock your phone or close Sabr. The test arrives in 1 minute.' : 'Test arrives in 5 seconds');
  };

  const allowBackground = () => {
    const mod = getExpoPaymentNotification();
    if (mod?.requestIgnoreBatteryOptimizations) mod.requestIgnoreBatteryOptimizations();
    else void openBatterySettings();
  };

  if (!prefs) return <Screen withNav={false}>{null}</Screen>;
  const togglePrayer = (k: FardPrayerKey) => update({ prayers: { ...prefs.prayers, [k]: !prefs.prayers[k] } });

  return (
    <Screen withNav={false}>
      <StackHeader title="Notifications" subtitle={scheduled != null ? `${scheduled} planned for the next 7 days` : undefined} />

      <Card style={{ gap: 12 }}>
        {allowed === false ? (
          <>
            <Text className="font-inter-semibold text-[15px] text-ng-ink">Notifications are off</Text>
            <Muted className="leading-5">Turn them on so Sabr can remind you about salah, tasks and bills.</Muted>
            <Button label="Turn on notifications" className="h-12" onPress={() => void turnOn()} />
          </>
        ) : (
          <>
            {unrestricted === false ? (
              <Pressable accessibilityRole="button" onPress={allowBackground} className="gap-1 rounded-xl bg-ng-raised px-3 py-3">
                <Text className="font-inter-semibold text-[14px] text-ng-amber">Allow Sabr to run in the background →</Text>
                <Muted className="text-xs leading-[18px]">
                  Your phone is holding back Sabr's reminders while it's closed or locked. Tap, then choose Allow.
                </Muted>
              </Pressable>
            ) : unrestricted ? (
              <Text className="font-inter-medium text-[13px] text-ng-emerald">✓ Allowed to run in the background</Text>
            ) : null}
            <View className="flex-row gap-2">
              <Button label="Test now" variant="subtle" className="h-11 flex-1" onPress={() => void test(5)} />
              <Button label="Test in 1 min" variant="subtle" className="h-11 flex-1" onPress={() => void test(60)} />
            </View>
            <Pressable accessibilityRole="button" onPress={() => void Linking.openSettings()} hitSlop={6}>
              <Muted className="text-xs leading-[18px]">
                OnePlus: also open <Text className="text-ng-emerald">App settings → Battery</Text> and turn on "Allow background activity" and "Allow
                auto launch".
              </Muted>
            </Pressable>
          </>
        )}
      </Card>

      <Card style={{ gap: 10 }}>
        <Eyebrow className="text-ng-emerald">Salah</Eyebrow>
        <Muted className="text-xs">Alert at the start of</Muted>
        <View className="flex-row flex-wrap gap-2">
          {FARD_ORDER.map((f) => (
            <Chip key={f.key} label={f.name} selected={prefs.prayers[f.key]} onPress={() => togglePrayer(f.key)} />
          ))}
        </View>
        <ToggleRow label="Nudge before it ends" hint="30 min before the time ends, only if not logged" value={prefs.lateNudge} onChange={(v) => update({ lateNudge: v })} />
        <ToggleRow label="Fajr wake-up" hint="Alarm-style. Moves earlier when sunrise is close" value={prefs.wake} onChange={(v) => update({ wake: v })} />
        {prefs.wake ? <TimeField label="Wake at" value={prefs.wakeTime} onChange={(t) => t && update({ wakeTime: t })} required /> : null}
        <ToggleRow label="Jumu'ah" hint="Thursday after Maghrib and Friday 11:30: Al-Kahf and salawat" value={prefs.friday} onChange={(v) => update({ friday: v })} />
      </Card>

      <Card style={{ gap: 10 }}>
        <Eyebrow className="text-ng-emerald">Journey</Eyebrow>
        <ToggleRow
          label="Night check-in"
          hint="What's still open tonight, plus habits not ticked yet. Clears once you check in"
          value={prefs.journeyNight}
          onChange={(v) => update({ journeyNight: v })}
        />
        {prefs.journeyNight ? <TimeField label="Remind at" value={prefs.journeyNightTime} onChange={(t) => t && update({ journeyNightTime: t })} required /> : null}
        <ToggleRow label="Don't miss twice" hint="The morning after a night slips: tonight the basics are enough" value={prefs.journeyMissed} onChange={(v) => update({ journeyMissed: v })} />
        {prefs.journeyMissed ? <TimeField label="Nudge at" value={prefs.journeyMissedTime} onChange={(t) => t && update({ journeyMissedTime: t })} required /> : null}
        <ToggleRow label="Week closing" hint="Saturday, only if a weekly target still needs taps" value={prefs.journeyWeek} onChange={(v) => update({ journeyWeek: v })} />
        {prefs.journeyWeek ? <TimeField label="Remind at" value={prefs.journeyWeekTime} onChange={(t) => t && update({ journeyWeekTime: t })} required /> : null}
      </Card>

      <Card style={{ gap: 10 }}>
        <Eyebrow className="text-ng-emerald">Keep in touch</Eyebrow>
        <ToggleRow
          label="Who's due"
          hint="Every Saturday and Sunday evening: who to call this week. People set to the due day also get that day"
          value={prefs.keepInTouch}
          onChange={(v) => update({ keepInTouch: v })}
        />
        {prefs.keepInTouch ? (
          <>
            <TimeField label="Saturday at" value={prefs.keepInTouchSat} onChange={(t) => t && update({ keepInTouchSat: t })} required />
            <TimeField label="Sunday at" value={prefs.keepInTouchSun} onChange={(t) => t && update({ keepInTouchSun: t })} required />
            <TimeField label="Due day at" value={prefs.keepInTouchTime} onChange={(t) => t && update({ keepInTouchTime: t })} required />
          </>
        ) : null}
      </Card>

      <Card style={{ gap: 10 }}>
        <Eyebrow className="text-ng-emerald">Your day</Eyebrow>
        <ToggleRow label="Morning brief" hint="Journey day and closest camp, Top 3, salah times" value={prefs.brief} onChange={(v) => update({ brief: v })} />
        {prefs.brief ? <TimeField label="Brief at" value={prefs.briefTime} onChange={(t) => t && update({ briefTime: t })} required /> : null}
        <ToggleRow label="Task reminders" hint='At the "Remind me" time set on a task' value={prefs.tasks} onChange={(v) => update({ tasks: v })} />
        <ToggleRow label="Evening check" hint="Tasks still open today, with Move to tomorrow" value={prefs.overdue} onChange={(v) => update({ overdue: v })} />
        {prefs.overdue ? <TimeField label="Check at" value={prefs.overdueTime} onChange={(t) => t && update({ overdueTime: t })} required /> : null}
        <ToggleRow
          label="Habit streaks at risk"
          hint={prefs.journeyNight ? 'Listed in the night check-in' : "If a streak habit isn't logged yet"}
          value={prefs.habits}
          onChange={(v) => update({ habits: v })}
        />
        {prefs.habits && !prefs.journeyNight ? <TimeField label="Remind at" value={prefs.habitsTime} onChange={(t) => t && update({ habitsTime: t })} required /> : null}
        <ToggleRow label="Your week in numbers" hint="Sundays: the weekly review" value={prefs.review} onChange={(v) => update({ review: v })} />
        {prefs.review ? <TimeField label="Review at" value={prefs.reviewTime} onChange={(t) => t && update({ reviewTime: t })} required /> : null}
      </Card>

      <Card style={{ gap: 10 }}>
        <Eyebrow className="text-ng-emerald">Money</Eyebrow>
        <ToggleRow label="Payment spotted" hint="A bank or wallet alert becomes “Log it?”" value={prefs.payments} onChange={(v) => update({ payments: v })} />
        {prefs.payments && payAccess === false ? (
          <Pressable accessibilityRole="button" onPress={() => getExpoPaymentNotification()?.openNotificationListenerSettings()} className="rounded-xl bg-ng-raised px-3 py-2.5">
            <Text className="font-inter-semibold text-[13px] text-ng-amber">Allow notification access for Sabr →</Text>
            <Muted className="text-xs">Needed to read bank alerts. Nothing leaves your phone.</Muted>
          </Pressable>
        ) : null}
        <ToggleRow label="Subscriptions and debts" hint="2 days before and on the day" value={prefs.subscriptions} onChange={(v) => update({ subscriptions: v })} />
        <ToggleRow label="Budget warnings" hint="At 80% and 100% of a category's monthly budget" value={prefs.budget} onChange={(v) => update({ budget: v })} />
      </Card>

      <Card style={{ gap: 10 }}>
        <View className="flex-row items-center justify-between">
          <Eyebrow className="text-ng-emerald">Reminders</Eyebrow>
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => setEditing({ id: '', title: '', time: '21:00', repeat: { kind: 'daily' }, on: true, group: 'care' })}
          >
            <Text className="font-inter-semibold text-[13px] text-ng-emerald">+ Add</Text>
          </Pressable>
        </View>
        <ToggleRow label="Send reminders" hint="Care routines and money dates below" value={prefs.reminders} onChange={(v) => update({ reminders: v })} />
        {reminders.map((r) => (
          <Pressable
            key={r.id}
            accessibilityRole="button"
            onPress={() => setEditing(r)}
            className="flex-row items-center gap-3 rounded-xl border border-ng-line px-3 py-2.5 active:opacity-80"
          >
            <View className="flex-1">
              <Text className={`font-inter-medium text-[15px] ${r.on ? 'text-ng-ink' : 'text-ng-muted'}`}>{r.title}</Text>
              <Muted className="text-xs">
                {formatHm(r.time)} · {describeReminderRepeat(r.repeat)}
              </Muted>
            </View>
            <Pressable
              accessibilityRole="switch"
              accessibilityState={{ checked: r.on }}
              hitSlop={8}
              onPress={() => saveList(reminders.map((x) => (x.id === r.id ? { ...x, on: !x.on } : x)))}
              className={`h-7 w-12 justify-center rounded-full px-0.5 ${r.on ? 'bg-ng-emerald' : 'bg-ng-line-strong'}`}
            >
              <View className={`h-6 w-6 rounded-full ${r.on ? 'self-end bg-ng-bg' : 'self-start bg-ng-muted'}`} />
            </Pressable>
          </Pressable>
        ))}
      </Card>

      <Card style={{ gap: 10 }}>
        <Eyebrow className="text-ng-emerald">Quiet hours</Eyebrow>
        <ToggleRow label="Hold notifications at night" hint="Salah and the Fajr wake-up still come through" value={prefs.quiet} onChange={(v) => update({ quiet: v })} />
        {prefs.quiet ? (
          <View className="flex-row gap-3">
            <View className="flex-1">
              <TimeField label="From" value={prefs.quietStart} onChange={(t) => t && update({ quietStart: t })} required />
            </View>
            <View className="flex-1">
              <TimeField label="Until" value={prefs.quietEnd} onChange={(t) => t && update({ quietEnd: t })} required />
            </View>
          </View>
        ) : null}
      </Card>

      <ReminderSheet
        value={editing}
        onClose={() => setEditing(null)}
        onSave={(r) => {
          saveList(r.id ? reminders.map((x) => (x.id === r.id ? r : x)) : [...reminders, { ...r, id: Crypto.randomUUID() }]);
          setEditing(null);
        }}
        onDelete={(id) =>
          showAlert('Delete this reminder?', undefined, [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Delete',
              style: 'destructive',
              onPress: () => {
                saveList(reminders.filter((x) => x.id !== id));
                setEditing(null);
              },
            },
          ])
        }
      />
    </Screen>
  );
}

function ReminderSheet({
  value,
  onClose,
  onSave,
  onDelete,
}: {
  value: Reminder | null;
  onClose: () => void;
  onSave: (r: Reminder) => void;
  onDelete: (id: string) => void;
}) {
  const [r, setR] = useState<Reminder | null>(value);
  useEffect(() => setR(value), [value]);
  if (!r) return <Sheet visible={false} onClose={onClose}>{null}</Sheet>;
  const kind = r.repeat.kind;
  const days = r.repeat.kind === 'weekly' ? r.repeat.days : [];
  const monthDay = r.repeat.kind === 'monthly' ? r.repeat.day : 1;
  const ok = r.title.trim().length > 0 && (kind !== 'weekly' || days.length > 0);

  return (
    <Sheet visible={!!value} onClose={onClose}>
      <Text className="font-display text-xl text-ng-ink">{r.id ? 'Edit reminder' : 'New reminder'}</Text>
      <Field label="Title" value={r.title} onChangeText={(t) => setR({ ...r, title: t })} placeholder="e.g. Minoxidil" />
      <Field label="Note (optional)" value={r.body ?? ''} onChangeText={(t) => setR({ ...r, body: t })} placeholder="Shown under the title" />
      <TimeField label="Time" value={r.time} onChange={(t) => t && setR({ ...r, time: t })} required />
      <Segmented<'daily' | 'weekly' | 'monthly'>
        options={[
          { value: 'daily', label: 'Daily' },
          { value: 'weekly', label: 'Weekly' },
          { value: 'monthly', label: 'Monthly' },
        ]}
        value={kind}
        onChange={(k) =>
          setR({ ...r, repeat: k === 'daily' ? { kind: 'daily' } : k === 'weekly' ? { kind: 'weekly', days: days.length ? days : [new Date().getDay()] } : { kind: 'monthly', day: monthDay } })
        }
      />
      {kind === 'weekly' ? (
        <View className="flex-row justify-between">
          {DAY_LETTERS.map((l, d) => {
            const on = days.includes(d);
            return (
              <Pressable
                key={d}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d]}
                onPress={() => setR({ ...r, repeat: { kind: 'weekly', days: on ? days.filter((x) => x !== d) : [...days, d] } })}
                className={`h-10 w-10 items-center justify-center rounded-full ${on ? 'bg-ng-emerald' : 'border border-ng-line'}`}
              >
                <Text className={`font-inter-semibold text-[13px] ${on ? 'text-ng-bg' : 'text-ng-ink'}`}>{l}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {kind === 'monthly' ? (
        <View className="flex-row items-center gap-3">
          <Muted>Day of the month</Muted>
          <TextInput
            accessibilityLabel="Day of the month"
            keyboardType="number-pad"
            value={String(monthDay)}
            onChangeText={(t) => setR({ ...r, repeat: { kind: 'monthly', day: Math.min(31, Math.max(1, Number(t.replace(/\D/g, '')) || 1)) } })}
            className="h-11 w-16 rounded-xl border border-ng-line bg-ng-bg text-center font-inter text-[15px] text-ng-ink"
          />
        </View>
      ) : null}
      <Segmented<Reminder['group']>
        options={[
          { value: 'care', label: 'Care' },
          { value: 'money', label: 'Money' },
          { value: 'other', label: 'Other' },
        ]}
        value={r.group}
        onChange={(g) => setR({ ...r, group: g })}
      />
      <Button label="Save" className="h-12" disabled={!ok} onPress={() => onSave({ ...r, title: r.title.trim(), body: r.body?.trim() || undefined })} />
      {r.id ? <Button label="Delete" variant="outline" className="h-11" onPress={() => onDelete(r.id)} /> : null}
    </Sheet>
  );
}
