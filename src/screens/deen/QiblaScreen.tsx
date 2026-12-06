import React, { useEffect, useRef, useState } from 'react';
import { Text, Vibration, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle, G, Path } from 'react-native-svg';

import { IconButton, Muted, Screen, ScreenTitle } from '../../components/ui';
import { resolveCoords, type Coords } from '../../services/prayerTimes';
import { fonts, ng } from '../../theme/nightGarden';

const KAABA = { latitude: 21.4225, longitude: 39.8262 };
const ALIGN_DEG = 5;
const toRad = (d: number) => (d * Math.PI) / 180;
const toDeg = (r: number) => (r * 180) / Math.PI;

/** Initial great-circle bearing from `from` to the Kaaba, degrees clockwise from true north. */
function qiblaBearing(from: Coords): number {
  const φ1 = toRad(from.latitude);
  const φ2 = toRad(KAABA.latitude);
  const Δλ = toRad(KAABA.longitude - from.longitude);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function distanceKm(from: Coords): number {
  const R = 6371;
  const dφ = toRad(KAABA.latitude - from.latitude);
  const dλ = toRad(KAABA.longitude - from.longitude);
  const a = Math.sin(dφ / 2) ** 2 + Math.cos(toRad(from.latitude)) * Math.cos(toRad(KAABA.latitude)) * Math.sin(dλ / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function compassPoint(deg: number): string {
  return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8]!;
}

export function QiblaScreen() {
  const navigation = useNavigation();
  const [coords, setCoords] = useState<Coords | null>(null);
  const [heading, setHeading] = useState<number | null>(null);
  const [noSensor, setNoSensor] = useState(false);
  const wasAligned = useRef(false);

  useEffect(() => {
    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;
    void (async () => {
      const c = await resolveCoords();
      if (cancelled) return;
      setCoords(c);
      try {
        const { granted } = await Location.getForegroundPermissionsAsync();
        if (!granted) {
          setNoSensor(true);
          return;
        }
        sub = await Location.watchHeadingAsync((h) => {
          setHeading(h.trueHeading >= 0 ? h.trueHeading : h.magHeading);
        });
      } catch {
        setNoSensor(true);
      }
    })();
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, []);

  const bearing = coords ? qiblaBearing(coords) : null;
  // Needle angle relative to where the top of the phone points.
  const rel = bearing != null && heading != null ? (bearing - heading + 360) % 360 : null;
  const off = rel == null ? null : Math.min(rel, 360 - rel);
  const aligned = off != null && off <= ALIGN_DEG;

  useEffect(() => {
    if (aligned && !wasAligned.current) Vibration.vibrate(80);
    wasAligned.current = aligned;
  }, [aligned]);

  return (
    <Screen withNav={false} contentClassName="items-center">
      <View className="flex-row items-center gap-3 self-stretch">
        <IconButton accessibilityLabel="Back to Deen" onPress={() => navigation.goBack()}>
          <Ionicons name="chevron-back" size={20} color={ng.ink} />
        </IconButton>
        <ScreenTitle className="text-2xl">Qibla</ScreenTitle>
      </View>

      <View
        className="mt-3 rounded-xl border px-3.5 py-2"
        style={aligned ? { backgroundColor: ng.emeraldSoft, borderColor: ng.emeraldLine } : { backgroundColor: ng.card, borderColor: ng.line }}
      >
        <Text className={`font-inter-semibold text-sm ${aligned ? 'text-ng-emerald' : 'text-ng-ink'}`}>
          {noSensor
            ? 'Compass unavailable: allow location to use it'
            : rel == null
              ? 'Finding direction…'
              : aligned
                ? "You're facing the Qibla"
                : `Turn ${rel <= 180 ? 'right' : 'left'} ${Math.round(off!)}°`}
        </Text>
      </View>

      <View style={{ width: 300, height: 300, marginTop: 8 }} accessibilityLabel="Compass">
        <Svg width={300} height={300} viewBox="0 0 300 300">
          <Circle cx={150} cy={150} r={148} fill={ng.card} stroke={ng.line} strokeWidth={2} />
          <Circle cx={150} cy={150} r={132} fill="none" stroke={ng.line} strokeWidth={1} strokeDasharray="4 4" />
          {/* Cardinal ring turns with the phone so N stays north. */}
          <G transform={`rotate(${heading == null ? 0 : -heading} 150 150)`}>
            <Path d="M150 18v10" stroke={ng.muted} strokeWidth={2} />
          </G>
          <G transform={`rotate(${rel ?? 0} 150 150)`}>
            <Path d="M150 46l14 104h-28z" fill={aligned ? ng.emerald : ng.amber} />
            <Path d="M150 254l-14-104h28z" fill={ng.line} />
          </G>
          <Circle cx={150} cy={150} r={10} fill={ng.ink} />
        </Svg>
        {heading != null ? <CardinalLabels heading={heading} /> : null}
      </View>

      <View className="mt-2 flex-row gap-2.5 self-stretch">
        <Stat label="Direction" value={bearing == null ? '--' : `${Math.round(bearing)}° ${compassPoint(bearing)}`} />
        <Stat label="To Makkah" value={coords ? `~${Math.round(distanceKm(coords)).toLocaleString()} km` : '--'} />
      </View>
      <Muted className="text-center text-xs">
        Hold your phone flat, away from metal. It vibrates when aligned.{coords ? ` From ${coords.label}.` : ''}
      </Muted>
    </Screen>
  );
}

function CardinalLabels({ heading }: { heading: number }) {
  const r = 120;
  return (
    <>
      {(['N', 'E', 'S', 'W'] as const).map((l, i) => {
        const a = toRad(i * 90 - heading);
        return (
          <Text
            key={l}
            style={{
              position: 'absolute',
              left: 150 + r * Math.sin(a) - 8,
              top: 150 - r * Math.cos(a) - 9,
              width: 16,
              textAlign: 'center',
              fontFamily: l === 'N' ? fonts.interSemibold : fonts.inter,
              fontSize: 13,
              color: l === 'N' ? ng.muted : ng.faint,
            }}
          >
            {l}
          </Text>
        );
      })}
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-1 gap-1 rounded-2xl border border-ng-line bg-ng-card p-3.5">
      <Muted className="text-xs">{label}</Muted>
      <Text className="font-display-bold text-[22px] text-ng-ink">{value}</Text>
    </View>
  );
}
