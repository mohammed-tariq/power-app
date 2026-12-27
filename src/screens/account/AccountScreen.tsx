import React, { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { formatDistanceToNow } from 'date-fns';

import { showAlert, showToast } from '../../components/Dialog';
import { useDatabase } from '../../context/DatabaseContext';
import { resetData } from '../../sync/resetData';
import { Button, Card, Eyebrow, IconButton, Muted, Screen } from '../../components/ui';
import { useSync } from '../../context/SyncContext';
import { supabase } from '../../services/supabase';
import { ng } from '../../theme/nightGarden';

type Mode = 'signIn' | 'signUp';

/** Cloud account: sign in to back up and sync, or see sync status. */
export function AccountScreen() {
  const navigation = useNavigation();
  const { status, session, lastSyncedAt, error, pending, syncNow } = useSync();
  const { db, bump } = useDatabase();
  const [resetting, setResetting] = useState(false);

  const startFresh = () =>
    showAlert(
      'Start fresh?',
      'Deletes prayers, habits, tasks, goals, money, notes, dhikr and khatm progress, reflections and Ask AI chats on this phone, in the cloud and on your other phones. Your library, courses and settings stay. This can’t be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete everything',
          style: 'destructive',
          onPress: async () => {
            if (!db) return;
            setResetting(true);
            try {
              await resetData(db);
              bump();
              await syncNow();
              showToast('Cleared. Library, courses and settings kept.');
            } catch (e) {
              showAlert('Couldn’t finish', e instanceof Error ? e.message : String(e));
            } finally {
              setResetting(false);
            }
          },
        },
      ],
    );
  const [mode, setMode] = useState<Mode>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const submit = async () => {
    if (!supabase || !email.trim() || password.length < 6) return;
    setBusy(true);
    setMessage(null);
    try {
      const creds = { email: email.trim(), password };
      const { data, error: err } = mode === 'signIn' ? await supabase.auth.signInWithPassword(creds) : await supabase.auth.signUp(creds);
      if (err) setMessage(err.message);
      else if (mode === 'signUp' && !data.session) setMessage('Check your email to confirm, then sign in here.');
      else setPassword('');
    } finally {
      setBusy(false);
    }
  };

  const signOut = () =>
    showAlert('Sign out?', 'Your data stays on this phone and in the cloud. Changes stop syncing until you sign in again.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void supabase?.auth.signOut() },
    ]);

  const header = (
    <View className="flex-row items-center gap-3">
      <IconButton accessibilityLabel="Back" onPress={() => navigation.goBack()}>
        <Ionicons name="chevron-back" size={20} color={ng.ink} />
      </IconButton>
      <View>
        <Text accessibilityRole="header" className="font-display text-2xl text-ng-ink">
          Account & sync
        </Text>
        <Muted className="text-xs">Back up to the cloud and use it on more than one phone</Muted>
      </View>
    </View>
  );

  if (status === 'off') {
    return (
      <Screen withNav={false}>
        {header}
        <Card style={{ gap: 8, padding: 16 }}>
          <Text className="font-inter-semibold text-[15px] text-ng-ink">Cloud sync isn&apos;t set up yet</Text>
          <Muted className="leading-5">
            Add EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY to the app&apos;s .env, then restart. Until then
            everything stays on this phone only.
          </Muted>
        </Card>
      </Screen>
    );
  }

  if (session) {
    const stateLine =
      status === 'syncing'
        ? 'Syncing…'
        : status === 'error'
          ? `Couldn't sync: ${error ?? 'unknown error'}`
          : lastSyncedAt
            ? `Synced ${formatDistanceToNow(lastSyncedAt, { addSuffix: true })}`
            : 'Waiting to sync';
    return (
      <Screen withNav={false}>
        {header}
        <Card tone="prayer">
          <Eyebrow className="text-ng-emerald">Signed in</Eyebrow>
          <Text className="font-inter-semibold text-base text-ng-ink">{session.user.email}</Text>
          <View className="flex-row items-center gap-2">
            {status === 'syncing' ? (
              <ActivityIndicator size="small" color={ng.emerald} />
            ) : (
              <Ionicons
                name={status === 'error' ? 'cloud-offline-outline' : 'cloud-done-outline'}
                size={18}
                color={status === 'error' ? ng.amber : ng.emerald}
              />
            )}
            <Text className={`flex-1 font-inter text-[13px] ${status === 'error' ? 'text-ng-amber' : 'text-ng-muted'}`}>{stateLine}</Text>
          </View>
          {pending > 0 ? <Muted className="text-xs">{pending} changes waiting to upload</Muted> : null}
        </Card>
        <Muted className="leading-5">
          Every change is sent to the cloud a moment after you make it. Changes from your other phones arrive when you open
          the app. Without signal, changes wait here and upload when you&apos;re back online.
        </Muted>
        <Button label={status === 'syncing' ? 'Syncing…' : 'Sync now'} disabled={status === 'syncing'} onPress={() => void syncNow()} className="h-12" />
        <Button label="Sign out" variant="subtle" onPress={signOut} className="h-12" />
        <View className="mt-4 gap-2 rounded-[18px] border border-ng-line p-4">
          <Text className="font-inter-semibold text-[15px] text-ng-ink">Start fresh</Text>
          <Muted className="text-xs leading-[18px]">Clear your tracking data everywhere. Library, courses and settings stay.</Muted>
          <Button
            label={resetting ? 'Clearing…' : 'Start fresh'}
            variant="subtle"
            disabled={resetting || status === 'syncing'}
            onPress={startFresh}
            className="h-11"
          />
        </View>
      </Screen>
    );
  }

  const ok = email.includes('@') && password.length >= 6;
  return (
    <KeyboardAvoidingView behavior="padding" className="flex-1">
      <Screen withNav={false}>
        {header}
        <View accessibilityRole="tablist" className="flex-row gap-1 rounded-[14px] border border-ng-line bg-ng-card p-1">
          {(['signIn', 'signUp'] as Mode[]).map((m) => (
            <Pressable
              key={m}
              accessibilityRole="tab"
              accessibilityState={{ selected: mode === m }}
              onPress={() => {
                setMode(m);
                setMessage(null);
              }}
              className={`h-10 flex-1 items-center justify-center rounded-[10px] ${mode === m ? 'bg-ng-line' : ''}`}
            >
              <Text className={`font-inter-semibold text-sm ${mode === m ? 'text-ng-ink' : 'text-ng-muted'}`}>
                {m === 'signIn' ? 'Sign in' : 'Create account'}
              </Text>
            </Pressable>
          ))}
        </View>
        <View className="gap-1.5">
          <Text nativeID="acct-email" className="font-inter text-[13px] text-ng-muted">
            Email
          </Text>
          <TextInput
            accessibilityLabelledBy="acct-email"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            placeholder="you@example.com"
            placeholderTextColor={ng.faint}
            className="h-[52px] rounded-[14px] border border-ng-line bg-ng-card px-3.5 font-inter text-[15px] text-ng-ink"
          />
        </View>
        <View className="gap-1.5">
          <Text nativeID="acct-pass" className="font-inter text-[13px] text-ng-muted">
            Password (at least 6 characters)
          </Text>
          <TextInput
            accessibilityLabelledBy="acct-pass"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete={mode === 'signIn' ? 'password' : 'new-password'}
            textContentType={mode === 'signIn' ? 'password' : 'newPassword'}
            placeholder="••••••••"
            placeholderTextColor={ng.faint}
            onSubmitEditing={() => void submit()}
            className="h-[52px] rounded-[14px] border border-ng-line bg-ng-card px-3.5 font-inter text-[15px] text-ng-ink"
          />
        </View>
        {message ? <Text className="font-inter text-[13px] text-ng-amber">{message}</Text> : null}
        <Button
          label={busy ? 'Please wait…' : mode === 'signIn' ? 'Sign in' : 'Create account'}
          disabled={!ok || busy}
          variant={ok ? 'primary' : 'subtle'}
          onPress={() => void submit()}
          className="h-12"
        />
        <Muted className="text-xs leading-[18px]">
          After you sign in, everything already on this phone is uploaded, and anything already in your account is added
          here. Your data is private to your account.
        </Muted>
      </Screen>
    </KeyboardAvoidingView>
  );
}
