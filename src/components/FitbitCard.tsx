import React, { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO, subDays } from 'date-fns';

import { useDatabase } from '../context/DatabaseContext';
import { connectHealth, healthDays, healthStatus, openHealthSettings, syncHealth, type HealthDay, type HealthStatus } from '../services/health';
import { ng } from '../theme/nightGarden';
import { showToast } from './Dialog';
import { Button, Card, Muted } from './ui';

/**
 * Fitbit through Health Connect: connect once, then a small "last night / today" strip.
 * Everything else (charts, stages, zones) stays in Google Health.
 */
export function FitbitCard() {
  const { db, bump } = useDatabase();
  const [status, setStatus] = useState<HealthStatus | null>(null);
  const [today, setToday] = useState<HealthDay | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const s = await healthStatus();
    setStatus(s);
    if (s === 'on' && db) {
      const to = format(new Date(), 'yyyy-MM-dd');
      const rows = await healthDays(db, format(subDays(new Date(), 1), 'yyyy-MM-dd'), to);
      setToday(rows.find((r) => r.day === to) ?? rows[rows.length - 1] ?? null);
    }
  }, [db]);

  useEffect(() => {
    void load();
  }, [load]);

  const connect = async () => {
    if (!db) return;
    setBusy(true);
    try {
      const n = await connectHealth();
      if (!n) {
        showToast('Nothing was allowed. Tap Connect again and allow the data.');
        return;
      }
      const days = await syncHealth(db, { force: true });
      bump();
      showToast(days ? `Fitbit connected · ${days} days read` : 'Connected. No data yet: in the Fitbit app, turn on Health Connect sharing.');
      await load();
    } catch (e) {
      showToast(`Couldn't connect: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const refresh = async () => {
    if (!db) return;
    setBusy(true);
    try {
      await syncHealth(db, { force: true });
      bump();
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (!status || status === 'unavailable') return null;

  if (status !== 'on') {
    return (
      <Card style={{ gap: 10 }}>
        <View className="flex-row items-center gap-2">
          <Ionicons name="watch-outline" size={18} color={ng.emerald} />
          <Text className="font-inter-semibold text-[15px] text-ng-ink">Connect your Fitbit</Text>
        </View>
        <Muted className="text-xs">
          Sabr reads steps, sleep, workouts, heart and weight from Health Connect, so walks, badminton, sleep and steps tick themselves. Charts stay in Google Health.
        </Muted>
        {status === 'needs_update' ? (
          <Button label="Update Health Connect" variant="outline" onPress={openHealthSettings} />
        ) : (
          <Button label={busy ? 'Connecting…' : 'Connect'} disabled={busy} onPress={connect} />
        )}
      </Card>
    );
  }

  const time = (iso: string | null) => (iso ? format(parseISO(iso), 'h:mm a') : '—');
  const hours = (m: number | null) => (m ? `${Math.floor(m / 60)} h ${m % 60} m` : '—');
  return (
    <Card style={{ gap: 8 }}>
      <View className="flex-row items-center gap-2">
        <Ionicons name="watch-outline" size={16} color={ng.emerald} />
        <Text className="font-inter-semibold text-[14px] text-ng-ink">From your Fitbit</Text>
        <Text onPress={refresh} className="ml-auto font-inter-semibold text-[13px] text-ng-emerald">
          {busy ? 'Reading…' : 'Refresh'}
        </Text>
      </View>
      <View className="flex-row gap-2">
        <Stat label="Sleep" value={hours(today?.sleep_min ?? null)} sub={today?.sleep_start ? `${time(today.sleep_start)}–${time(today.sleep_end)}` : 'no sleep yet'} />
        <Stat label="Steps" value={today?.steps ? today.steps.toLocaleString() : '—'} sub="today" />
        <Stat label="Resting HR" value={today?.rest_hr ? String(Math.round(today.rest_hr)) : '—'} sub="bpm" />
      </View>
      {!today ? <Muted className="text-xs">No data yet. In the Fitbit app: You › Settings › Health Connect, turn sharing on.</Muted> : null}
    </Card>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <View className="flex-1 rounded-xl px-3 py-2" style={{ backgroundColor: ng.raised }}>
      <Muted className="text-[11px]">{label}</Muted>
      <Text className="font-inter-semibold text-[15px] text-ng-ink">{value}</Text>
      <Muted className="text-[11px]">{sub}</Muted>
    </View>
  );
}
