import React, { useEffect, useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO } from 'date-fns';

import { Sheet } from '../../components/ui/kit';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { askAboutEmail, openEmail, plainText, senderOf, type MailRow } from '../../services/mail';
import { ng } from '../../theme/nightGarden';

const QUICK: { label: string; icon: React.ComponentProps<typeof Ionicons>['name']; text: string }[] = [
  {
    label: 'Remind me',
    icon: 'alarm-outline',
    text: 'Add a reminder for this email. Use its deadline or event date if it has one, otherwise tomorrow. Keep the title short.',
  },
  { label: 'Add as a task', icon: 'checkbox-outline', text: 'Add a task for what this email needs me to do. Keep the title short; put any date it mentions as the due day.' },
  { label: 'Help me reply', icon: 'create-outline', text: 'Draft a short, friendly reply to this email that I can paste into Gmail.' },
  { label: 'What does it mean?', icon: 'help-circle-outline', text: 'Explain this email in two lines and tell me what, if anything, I should do.' },
];

/**
 * One email: what it is and what it needs, the email itself, Open email (that exact email), Done, and
 * handing it to AI with an instruction (quick ones, or whatever the user types).
 * onDone clears it from Needs you; Open email clears it too.
 */
export function EmailAiSheet({ row, onClose, onDone }: { row: MailRow | null; onClose: () => void; onDone?: (r: MailRow) => void | Promise<void> }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [text, setText] = useState('');
  useEffect(() => setText(''), [row?.id]);
  // The tap that opened the sheet can land on it as it appears (a ghost tap on a chip): ignore taps for a moment.
  const openedAt = useRef(0);
  useEffect(() => {
    if (row) openedAt.current = Date.now();
  }, [row?.id]);
  const settled = () => Date.now() - openedAt.current > 450;

  const go = (instruction: string) => {
    if (!row || !instruction.trim() || !settled()) return;
    onClose();
    navigation.navigate('Main', { screen: 'Ask', params: { ask: { text: askAboutEmail(row, instruction), at: Date.now() } } });
  };

  const done = async (open: boolean) => {
    if (!row || !settled()) return;
    const r = row;
    onClose();
    if (open) await openEmail(r);
    await onDone?.(r);
  };

  const text_ = row ? plainText(row.snippet) : '';
  const due = row?.due_day ? `Due ${format(parseISO(row.due_day), 'd MMM')}` : null;

  return (
    <Sheet visible={!!row} onClose={onClose}>
      {row ? (
        <>
          <View className="gap-1">
            <Text className="font-inter text-xs text-ng-faint" numberOfLines={1}>
              {[senderOf(row), format(row.sent_at, 'd MMM, h:mm a')].join(' · ')}
            </Text>
            <Text className="font-display text-[19px] leading-[25px] text-ng-ink">{row.title ?? row.subject ?? 'Email'}</Text>
            {row.need_sub || due ? (
              <Text className="font-inter text-[13.5px] leading-[20px]" style={{ color: ng.emerald }}>
                {[due, row.need_sub].filter(Boolean).join(' · ')}
              </Text>
            ) : null}
          </View>
          <View className="gap-1.5 rounded-2xl border border-ng-line bg-ng-bg p-4">
            {row.title && row.subject && row.subject !== row.title ? (
              <Text className="font-inter-medium text-[13.5px] text-ng-ink" numberOfLines={2}>
                {row.subject}
              </Text>
            ) : null}
            <Text className="font-inter text-[13.5px] leading-[20px] text-ng-muted" numberOfLines={12}>
              {text_ || 'No preview for this email.'}
            </Text>
          </View>
          <View className="flex-row gap-2">
            <Pressable
              accessibilityRole="button"
              onPress={() => void done(true)}
              className="h-11 flex-1 flex-row items-center justify-center gap-2 rounded-full active:opacity-80"
              style={{ backgroundColor: ng.emerald }}
            >
              <Ionicons name="open-outline" size={16} color={ng.bg} />
              <Text className="font-display-medium text-[14.5px]" style={{ color: ng.bg }}>
                Open email
              </Text>
            </Pressable>
            {onDone ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => void done(false)}
                className="h-11 flex-row items-center justify-center gap-1.5 rounded-full border border-ng-line px-5 active:opacity-70"
              >
                <Ionicons name="checkmark" size={16} color={ng.muted} />
                <Text className="font-inter-medium text-[14px] text-ng-ink">Done</Text>
              </Pressable>
            ) : null}
          </View>
          <Text className="mt-1 font-inter-medium text-[13px] text-ng-muted">Ask AI to do something with it</Text>
          <View className="flex-row flex-wrap gap-2">
            {QUICK.map((q) => (
              <Pressable
                key={q.label}
                accessibilityRole="button"
                onPress={() => go(q.text)}
                className="flex-row items-center gap-1.5 rounded-full border border-ng-line bg-ng-raised px-3.5 py-2 active:opacity-70"
              >
                <Ionicons name={q.icon} size={15} color={ng.emerald} />
                <Text className="font-inter-medium text-[13px] text-ng-ink">{q.label}</Text>
              </Pressable>
            ))}
          </View>
          <View className="flex-row items-center gap-2 rounded-2xl border border-ng-line bg-ng-bg pl-4 pr-1.5">
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Or tell AI what to do…"
              placeholderTextColor={ng.faint}
              className="flex-1 py-3 font-inter text-[14px] text-ng-ink"
              returnKeyType="send"
              onSubmitEditing={() => go(text)}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send to AI"
              disabled={!text.trim()}
              onPress={() => go(text)}
              className="h-9 w-9 items-center justify-center rounded-full active:opacity-70"
              style={{ backgroundColor: text.trim() ? ng.emerald : ng.raised }}
            >
              <Ionicons name="arrow-up" size={18} color={text.trim() ? ng.bg : ng.faint} />
            </Pressable>
          </View>
        </>
      ) : null}
    </Sheet>
  );
}
