import React, { useState } from 'react';
import { Pressable, RefreshControl, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO } from 'date-fns';

import { showToast } from '../../components/Dialog';
import { Muted, Screen } from '../../components/ui';
import { StackHeader } from '../../components/ui/kit';
import { useDatabase } from '../../context/DatabaseContext';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { senderOf, setMailState, type MailRow } from '../../services/mail';
import { ng } from '../../theme/nightGarden';
import { EmailAiSheet } from './EmailAiSheet';
import { useMail } from './useMail';

/** Mail: the reading feed and the emails that need you. Other inbox email isn't listed: Gmail has it. */
export function MailScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { db, bump } = useDatabase();
  const { deck, needs, connected, refreshing, refresh, left, leftMins } = useMail();
  const [aiFor, setAiFor] = useState<MailRow | null>(null);
  const total = deck?.length ?? 0;

  /** Needs you items clear once opened or marked done. */
  const done = async (r: MailRow) => {
    if (!db) return;
    await setMailState(db, r.id, 'done');
    bump();
    showToast('Cleared from Needs you');
  };

  return (
    <Screen withNav={false} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
      <StackHeader title="Mail" subtitle={needs.length ? `${needs.length} need${needs.length > 1 ? '' : 's'} you` : 'Reading and replies'} />

      {!connected ? (
        <View className="gap-2 rounded-[20px] bg-ng-card p-5">
          <Ionicons name="mail-unread-outline" size={26} color={ng.emerald} />
          <Text className="font-display text-[18px] text-ng-ink">Connect your Gmail</Text>
          <Muted>
            Your reading list and the emails that need you show up here once the Gmail script is running. The steps are in docs/mail/SETUP.md.
          </Muted>
        </View>
      ) : (
        <>
          {/* Reading */}
          <View className="gap-3 rounded-[20px] bg-ng-card p-5">
            <Text className="font-inter text-[13px] text-ng-muted">Reading</Text>
            {left ? (
              <Text className="font-display text-[34px] leading-[38px] text-ng-ink">
                {left}
                <Text className="font-inter text-[15px] text-ng-muted">{`  new · ${leftMins} min`}</Text>
              </Text>
            ) : (
              <Text className="font-display text-[20px] text-ng-ink">{total ? 'All caught up' : 'Nothing new yet'}</Text>
            )}
            {total ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => navigation.navigate('Main', { screen: 'Read' })}
                className="h-11 items-center justify-center rounded-full active:opacity-80"
                style={{ backgroundColor: left ? ng.emerald : ng.raised }}
              >
                <Text className="font-display-medium text-[15px]" style={{ color: left ? ng.bg : ng.muted }}>
                  {left === total ? 'Start reading' : left ? 'Continue' : 'See today’s'}
                </Text>
              </Pressable>
            ) : (
              <Muted className="text-xs">New posts from your writers show up here as they arrive.</Muted>
            )}
          </View>

          {/* Needs you */}
          <View className="gap-1">
            <Text className="pb-1 font-inter text-[13px] text-ng-muted">Needs you{needs.length ? ` · ${needs.length}` : ''}</Text>
            {needs.length ? (
              needs.map((r) => <NeedRow key={r.id} row={r} onOpen={() => setAiFor(r)} onAi={() => setAiFor(r)} />)
            ) : (
              <Muted>Nothing in your email needs you right now. Replies from people, job replies and anything due show up here.</Muted>
            )}
          </View>

          <Muted className="text-center text-xs">Tap an email for its summary, to open it, or to have AI add a reminder or a task.</Muted>
        </>
      )}

      <EmailAiSheet row={aiFor} onClose={() => setAiFor(null)} onDone={done} />
    </Screen>
  );
}

function AiButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Ask AI about this email" onPress={onPress} hitSlop={8} className="h-9 w-9 items-center justify-center rounded-full bg-ng-raised active:opacity-70">
      <Ionicons name="sparkles-outline" size={16} color={ng.emerald} />
    </Pressable>
  );
}

function NeedRow({ row, onOpen, onAi }: { row: MailRow; onOpen: () => void; onAi: () => void }) {
  const reply = row.need_kind === 'reply';
  const due = row.due_day ? `Due ${format(parseISO(row.due_day), 'd MMM')}` : null;
  return (
    <View className="flex-row items-center gap-3 border-b border-ng-line py-3">
      <Pressable accessibilityRole="button" accessibilityLabel={`${reply ? 'Reply' : 'Check'}: ${row.title}`} onPress={onOpen} className="flex-1 flex-row items-center gap-3 active:opacity-70">
        <View className="h-2 w-2 rounded-full" style={{ backgroundColor: reply ? ng.amber : ng.emerald }} />
        <View className="flex-1 gap-0.5">
          <Text className="font-inter-medium text-[14.5px] text-ng-ink" numberOfLines={1}>
            {row.title}
          </Text>
          <Text className="font-inter text-xs text-ng-faint" numberOfLines={1}>
            {[due, row.need_sub || senderOf(row)].filter(Boolean).join(' · ')}
          </Text>
        </View>
      </Pressable>
      <AiButton onPress={onAi} />
    </View>
  );
}
