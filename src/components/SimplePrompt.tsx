import React, { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useAutoFocus } from '../hooks/useAutoFocus';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';

import { useTheme } from '../context/ThemeContext';

type Props = {
  visible: boolean;
  title: string;
  placeholder?: string;
  initialValue?: string;
  onSubmit: (value: string) => void;
  onCancel: () => void;
};

export function SimplePrompt({
  visible,
  title,
  placeholder,
  initialValue = '',
  onSubmit,
  onCancel,
}: Props) {
  const focusRef = useAutoFocus(visible);
  const { isDark } = useTheme();
  const [value, setValue] = useState(initialValue);

  useEffect(() => {
    if (visible) setValue(initialValue);
  }, [visible, initialValue]);

  const bg = isDark ? 'bg-dsurface-card' : 'bg-white';
  const ink = isDark ? 'text-dink' : 'text-ink';

  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onCancel}>
      <KeyboardAvoidingView behavior="padding" className="flex-1">
      <Pressable
        className="flex-1 items-center justify-center bg-black/50 px-6"
        onPress={onCancel}
      >
        <Pressable
          className={`w-full max-w-sm rounded-3xl border p-5 ${bg} ${isDark ? 'border-dink-muted/30' : 'border-ink-faint/20'}`}
          onPress={(e) => e.stopPropagation()}
        >
          <Text className={`text-lg font-semibold ${ink}`}>{title}</Text>
          <TextInput
              ref={focusRef}
            value={value}
            onChangeText={setValue}
            placeholder={placeholder}
            placeholderTextColor={isDark ? '#6F7D76' : '#9AA8A1'}
            className={`mt-4 rounded-2xl border px-4 py-3 text-base ${ink} ${isDark ? 'border-dink-muted/40 bg-dsurface' : 'border-ink-faint/30 bg-surface'}`}
            returnKeyType="done"
            onSubmitEditing={() => onSubmit(value.trim())}
          />
          <View className="mt-5 flex-row justify-end gap-3">
            <Pressable onPress={onCancel} className="rounded-full px-4 py-2 active:opacity-70">
              <Text className={`font-medium ${isDark ? 'text-dink-muted' : 'text-ink-muted'}`}>
                Cancel
              </Text>
            </Pressable>
            <Pressable
              onPress={() => onSubmit(value.trim())}
              className="rounded-full bg-accent px-5 py-2 active:opacity-90"
            >
              <Text className="font-semibold text-white">OK</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}
