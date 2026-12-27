import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import type { RootStackParamList } from '../../navigation/RootNavigator';
import { ng } from '../../theme/nightGarden';
import { tintOf, useKeepInTouch } from './KeepInTouchScreen';

const FACES = 3;

/** Today's "Call" row: shows only while someone is due; faces of who's due, tap for the list. */
export function KeepInTouchCard() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { states } = useKeepInTouch();
  const due = (states ?? []).filter((s) => s.section === 'due');
  if (!due.length) return null;
  const late = due.some((s) => s.late > 0);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Call: ${due.length} due. ${due.map((s) => s.contact.name).join(', ')}`}
      onPress={() => navigation.navigate('KeepInTouch')}
      className="flex-row items-center gap-2.5 rounded-2xl border bg-ng-card px-3.5 py-3 active:opacity-80"
      style={{ borderColor: late ? ng.amberLine : ng.line }}
    >
      <Ionicons name="call-outline" size={18} color={ng.emerald} />
      <Text className="font-inter-semibold text-[15px] text-ng-ink">Call</Text>
      <Text className="flex-1 font-inter text-[13px]" style={{ color: late ? ng.amber : ng.muted }} numberOfLines={1}>
        {`· ${due.length} due`}
      </Text>
      <View className="flex-row">
        {due.slice(0, FACES).map((s, i) => {
          const tint = tintOf(s.contact.name);
          return (
            <View
              key={s.contact.id}
              className="h-8 w-8 items-center justify-center rounded-full border-2 border-ng-card"
              style={{ backgroundColor: tint.bg, marginLeft: i ? -9 : 0 }}
            >
              <Text className="font-inter-semibold text-[12px]" style={{ color: tint.ink }}>
                {s.contact.name.trim().charAt(0).toUpperCase()}
              </Text>
            </View>
          );
        })}
        {due.length > FACES ? (
          <View className="h-8 w-8 items-center justify-center rounded-full border-2 border-ng-card bg-ng-raised" style={{ marginLeft: -9 }}>
            <Text className="font-inter-semibold text-[11px] text-ng-muted">{`+${due.length - FACES}`}</Text>
          </View>
        ) : null}
      </View>
      <Ionicons name="chevron-forward" size={16} color={ng.muted} />
    </Pressable>
  );
}
