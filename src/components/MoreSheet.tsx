import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { MORE_YOURS, openMoreItem, type MoreItem } from '../navigation/moreItems';
import { ng } from '../theme/nightGarden';
import { Sheet } from './ui/kit';

const SETTINGS_TILE: MoreItem = { key: 'Profile', label: 'Settings', hint: 'Your name, notifications, sync, AI', icon: 'settings-outline' };

/** Swipe up on the bottom bar: everything that isn't on the bar, one tap away from any tab. */
export function MoreSheet({ visible, onClose, navigation }: { visible: boolean; onClose: () => void; navigation: { navigate: unknown } }) {
  const open = (it: MoreItem) => {
    onClose();
    openMoreItem(navigation, it);
  };
  return (
    <Sheet visible={visible} onClose={onClose}>
      <View className="flex-row flex-wrap" style={{ rowGap: 16 }}>
        {[...MORE_YOURS, SETTINGS_TILE].map((it) => (
          <Pressable
            key={it.label}
            accessibilityRole="button"
            accessibilityHint={it.hint}
            onPress={() => open(it)}
            className="w-1/4 items-center gap-1.5 active:opacity-70"
          >
            <View className="h-12 w-12 items-center justify-center rounded-2xl bg-ng-raised">
              <Ionicons name={it.icon} size={22} color={ng.emerald} />
            </View>
            <Text className="text-center font-inter text-[11.5px] text-ng-ink" numberOfLines={2}>
              {it.short ?? it.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </Sheet>
  );
}
