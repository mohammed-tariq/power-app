/**
 * Shared pieces for stack screens and forms (header with back, labelled input, bottom sheet,
 * segmented control, date field) so new screens don't re-roll them.
 */
import React, { useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View, type TextInputProps } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useAutoFocus } from '../../hooks/useAutoFocus';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import { format, parseISO } from 'date-fns';

import { ng } from '../../theme/nightGarden';
import { IconButton, Muted } from './index';

export function StackHeader({ title, subtitle, right }: { title: string; subtitle?: string; right?: React.ReactNode }) {
  const navigation = useNavigation();
  return (
    <View className="flex-row items-center gap-3">
      {/* Opened from a notification or link there's nothing behind: go to Today instead. */}
      <IconButton
        accessibilityLabel="Back"
        onPress={() => (navigation.canGoBack() ? navigation.goBack() : (navigation.navigate as (n: string, p?: object) => void)('Main', { screen: 'Home' }))}
      >
        <Ionicons name="chevron-back" size={20} color={ng.ink} />
      </IconButton>
      <View className="flex-1">
        <Text accessibilityRole="header" className="font-display text-2xl text-ng-ink" numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? <Muted className="text-xs">{subtitle}</Muted> : null}
      </View>
      {right}
    </View>
  );
}

let fieldSeq = 0;

export function Field({ label, hint, multiline, autoFocus, ...rest }: TextInputProps & { label: string; hint?: string }) {
  const [nid] = useState(() => `field-${fieldSeq++}`);
  const ref = useAutoFocus(autoFocus);
  return (
    <View className="gap-1.5">
      <Text nativeID={nid} className="font-inter text-[13px] text-ng-muted">
        {label}
      </Text>
      <TextInput
        ref={ref}
        accessibilityLabelledBy={nid}
        placeholderTextColor={ng.faint}
        multiline={multiline}
        textAlignVertical={multiline ? 'top' : 'center'}
        className={`rounded-[14px] border border-ng-line bg-ng-bg px-3.5 font-inter text-[15px] text-ng-ink ${
          multiline ? 'min-h-[110px] py-3' : 'h-[50px]'
        }`}
        {...rest}
      />
      {hint ? <Muted className="text-xs">{hint}</Muted> : null}
    </View>
  );
}

export function Sheet({ visible, onClose, children }: { visible: boolean; onClose: () => void; children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const maxSheet = useWindowDimensions().height * 0.82;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" className="flex-1 justify-end">
        <Pressable className="flex-1 bg-black/55" onPress={onClose} accessibilityLabel="Dismiss" />
        <View
          className="gap-3.5 rounded-t-[28px] border-t border-ng-line bg-ng-card px-5 pt-3"
          style={{ paddingBottom: Math.max(insets.bottom, 16) + 12 }}
        >
          <View className="h-[5px] w-10 self-center rounded-full bg-ng-line-strong" />
          {/* Scrolls when the keyboard leaves too little room, so Save never hides under it. */}
          <ScrollView
            style={{ maxHeight: maxSheet }}
            contentContainerClassName="gap-3.5"
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            bounces={false}
          >
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <View accessibilityRole="tablist" className="flex-row gap-1 rounded-[14px] border border-ng-line bg-ng-bg p-1">
      {options.map((o) => (
        <Pressable
          key={o.value}
          accessibilityRole="tab"
          accessibilityState={{ selected: value === o.value }}
          onPress={() => onChange(o.value)}
          className={`h-10 flex-1 items-center justify-center rounded-[10px] px-1 ${value === o.value ? 'bg-ng-line' : ''}`}
        >
          <Text numberOfLines={1} className={`font-inter-semibold text-[13px] ${value === o.value ? 'text-ng-ink' : 'text-ng-muted'}`}>
            {o.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

/** yyyy-MM-dd date field with the native picker; `value` null = not set. */
export function DateField({
  label,
  value,
  onChange,
  placeholder = 'Pick a date',
  minimumDate,
}: {
  label: string;
  value: string | null;
  onChange: (day: string | null) => void;
  placeholder?: string;
  minimumDate?: Date;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View className="gap-1.5">
      <Text className="font-inter text-[13px] text-ng-muted">{label}</Text>
      <View className="flex-row gap-2">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${value ? format(parseISO(value), 'd MMMM yyyy') : 'not set'}`}
          onPress={() => setOpen(true)}
          className="h-[50px] flex-1 flex-row items-center gap-2 rounded-[14px] border border-ng-line bg-ng-bg px-3.5"
        >
          <Ionicons name="calendar-outline" size={18} color={ng.muted} />
          <Text className={`font-inter text-[15px] ${value ? 'text-ng-ink' : 'text-ng-faint'}`}>
            {value ? format(parseISO(value), 'EEE d MMM yyyy') : placeholder}
          </Text>
        </Pressable>
        {value ? (
          <IconButton accessibilityLabel={`Clear ${label}`} onPress={() => onChange(null)} className="h-[50px] w-[50px]">
            <Ionicons name="close" size={18} color={ng.muted} />
          </IconButton>
        ) : null}
      </View>
      {open ? (
        <DateTimePicker
          value={value ? parseISO(value) : new Date()}
          mode="date"
          minimumDate={minimumDate}
          onChange={(e, d) => {
            setOpen(false);
            if (e.type === 'set' && d) onChange(format(d, 'yyyy-MM-dd'));
          }}
        />
      ) : null}
    </View>
  );
}

/** "HH:mm" → "6:30 PM". */
export const formatHm = (hm: string) => {
  const [h, m] = hm.split(':').map(Number);
  return format(new Date(2000, 0, 1, h, m), 'h:mm a');
};

/** A time of day ("HH:mm") picked with the system clock; clearable unless `required`. */
export function TimeField({
  label,
  value,
  onChange,
  placeholder = 'Off',
  required,
}: {
  label: string;
  value: string | null;
  onChange: (hm: string | null) => void;
  placeholder?: string;
  required?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [h, m] = (value ?? '09:00').split(':').map(Number);
  return (
    <View className="gap-1.5">
      <Text className="font-inter text-[13px] text-ng-muted">{label}</Text>
      <View className="flex-row gap-2">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${value ? formatHm(value) : 'off'}`}
          onPress={() => setOpen(true)}
          className="h-[50px] flex-1 flex-row items-center gap-2 rounded-[14px] border border-ng-line bg-ng-bg px-3.5"
        >
          <Ionicons name="alarm-outline" size={18} color={ng.muted} />
          <Text className={`font-inter text-[15px] ${value ? 'text-ng-ink' : 'text-ng-faint'}`}>{value ? formatHm(value) : placeholder}</Text>
        </Pressable>
        {value && !required ? (
          <IconButton accessibilityLabel={`Clear ${label}`} onPress={() => onChange(null)} className="h-[50px] w-[50px]">
            <Ionicons name="close" size={18} color={ng.muted} />
          </IconButton>
        ) : null}
      </View>
      {open ? (
        <DateTimePicker
          value={new Date(2000, 0, 1, h, m)}
          mode="time"
          onChange={(e, d) => {
            setOpen(false);
            if (e.type === 'set' && d) onChange(format(d, 'HH:mm'));
          }}
        />
      ) : null}
    </View>
  );
}

/** Row with a label on the left and a switch-like pill on the right. */
export function ToggleRow({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      onPress={() => onChange(!value)}
      className="flex-row items-center gap-3 py-1.5"
    >
      <View className="flex-1">
        <Text className="font-inter-medium text-[15px] text-ng-ink">{label}</Text>
        {hint ? <Muted className="text-xs">{hint}</Muted> : null}
      </View>
      <View className={`h-7 w-12 justify-center rounded-full px-0.5 ${value ? 'bg-ng-emerald' : 'bg-ng-line-strong'}`}>
        <View className={`h-6 w-6 rounded-full ${value ? 'self-end bg-ng-bg' : 'self-start bg-ng-muted'}`} />
      </View>
    </Pressable>
  );
}
