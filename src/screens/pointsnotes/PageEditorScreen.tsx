import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type NativeSyntheticEvent,
  type TextInputSelectionChangeEventData,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import type { RouteProp } from '@react-navigation/native';
import { useNavigation, useRoute } from '@react-navigation/native';
import Markdown from 'react-native-markdown-display';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { SimplePrompt } from '../../components/SimplePrompt';
import { useDatabase } from '../../context/DatabaseContext';
import { useTheme } from '../../context/ThemeContext';
import { deleteNoteNode, getNoteNode, migrateBlocksToBodyIfNeeded, updateNoteNode } from '../../db/repos';
import type { PointsNotesStackParamList } from '../../navigation/RootNavigator';

type R = RouteProp<PointsNotesStackParamList, 'PageEditor'>;

type Mode = 'edit' | 'preview';

function insertAround(
  text: string,
  sel: { start: number; end: number } | null,
  left: string,
  right: string,
): { next: string; cursor: number } {
  const { start, end } = sel ?? { start: text.length, end: text.length };
  const selected = text.slice(start, end);
  const next = text.slice(0, start) + left + selected + right + text.slice(end);
  const cursor = start + left.length + selected.length + right.length;
  return { next, cursor };
}

function insertLinePrefix(text: string, sel: { start: number; end: number } | null, prefix: string): string {
  const { start } = sel ?? { start: text.length, end: text.length };
  const before = text.slice(0, start);
  const lineStart = before.lastIndexOf('\n') + 1;
  return text.slice(0, lineStart) + prefix + text.slice(lineStart);
}

export function PageEditorScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const route = useRoute<R>();
  const { pageId, quick } = route.params;
  const { db, ready, revision, bump } = useDatabase();
  const { isDark } = useTheme();
  const { height: winH } = useWindowDimensions();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [mode, setMode] = useState<Mode>(quick ? 'edit' : 'preview');
  const [titlePrompt, setTitlePrompt] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  /** Latest caret/selection from the editor — updated on every onSelectionChange. */
  const selectionRef = useRef<{ start: number; end: number }>({ start: 0, end: 0 });
  /** Captured in toolbar onPressIn before blur resets selection (fixes Bold/List/etc.). */
  const toolbarSelectionRef = useRef<{ start: number; end: number }>({ start: 0, end: 0 });
  const bodyFocusedRef = useRef(false);
  const inputRef = useRef<TextInput>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    if (!db) return;
    setHydrated(false);
    await migrateBlocksToBodyIfNeeded(db, pageId);
    const node = await getNoteNode(db, pageId);
    if (node) {
      setTitle(node.title);
      setBody(node.body_markdown ?? '');
      // An empty page opens ready to type.
      if (!node.body_markdown?.trim()) setMode('edit');
    }
    setHydrated(true);
  }, [db, pageId]);

  useEffect(() => {
    if (ready && db) void load();
  }, [ready, db, revision, load]);

  const persistBody = useCallback(
    async (next: string) => {
      if (!db) return;
      await updateNoteNode(db, pageId, { body_markdown: next });
      bump();
    },
    [db, pageId, bump],
  );

  useEffect(() => {
    if (!hydrated || !db) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      void persistBody(body);
    }, 500);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [body, db, persistBody, hydrated]);

  // A quick note left empty isn't kept.
  const bodyRef = useRef(body);
  bodyRef.current = body;
  useEffect(
    () => () => {
      if (quick && db && !bodyRef.current.trim()) void deleteNoteNode(db, pageId).then(bump);
    },
    [quick, db, pageId, bump],
  );

  const saveTitle = async (next: string) => {
    setTitlePrompt(false);
    if (!db || !next.trim()) return;
    await updateNoteNode(db, pageId, { title: next.trim() });
    setTitle(next.trim());
    bump();
  };

  const ink = isDark ? '#ECF2EE' : '#ECF2EE';
  const muted = isDark ? '#9AA8A1' : '#6F7D76';
  const surface = isDark ? '#151D1A' : '#FFFFFF';
  const border = isDark ? '#3A4842' : '#E8E6E1';

  const captureToolbarSelection = useCallback(() => {
    const len = body.length;
    const s = selectionRef.current;
    toolbarSelectionRef.current = {
      start: Math.min(s.start, len),
      end: Math.min(s.end, len),
    };
  }, [body.length]);

  const selForToolbar = () => toolbarSelectionRef.current;

  const applyWrap = (left: string, right: string) => {
    const { next } = insertAround(body, selForToolbar(), left, right);
    setBody(next);
    inputRef.current?.focus();
  };

  const applyHeading = () => {
    const next = insertLinePrefix(body, selForToolbar(), '## ');
    setBody(next);
    inputRef.current?.focus();
  };

  const applyBullet = () => {
    const next = insertLinePrefix(body, selForToolbar(), '- ');
    setBody(next);
    inputRef.current?.focus();
  };

  const applyLink = () => {
    const { next } = insertAround(body, selForToolbar(), '[', '](https://)');
    setBody(next);
    inputRef.current?.focus();
  };

  const minEditorH = Math.max(420, winH - insets.top - insets.bottom - 200);

  const markdownStyles = {
    body: { color: ink, fontSize: 16, lineHeight: 26 },
    heading1: { color: ink, fontSize: 26, fontWeight: '700' as const, marginBottom: 8 },
    heading2: { color: ink, fontSize: 22, fontWeight: '600' as const, marginTop: 16, marginBottom: 8 },
    heading3: { color: ink, fontSize: 18, fontWeight: '600' as const, marginTop: 12 },
    paragraph: { marginTop: 0, marginBottom: 10 },
    bullet_list: { marginBottom: 8 },
    link: { color: '#3DD68C', textDecorationLine: 'underline' as const },
    code_inline: {
      backgroundColor: isDark ? '#26322D' : '#ECF2EE',
      paddingHorizontal: 6,
      fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    },
    fence: {
      backgroundColor: isDark ? '#26322D' : '#ECF2EE',
      padding: 12,
      marginVertical: 8,
      borderRadius: 8,
    },
  };

  return (
    <KeyboardAvoidingView
      className={`flex-1 ${isDark ? 'bg-dsurface' : 'bg-surface'}`}
      behavior="padding"
      style={{ paddingTop: insets.top + 8 }}
    >
      <View className="flex-row items-center gap-3 px-5 pb-2">
        <Pressable onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Back" hitSlop={6} className="h-11 w-11 items-center justify-center rounded-[14px] border border-ng-line bg-ng-card">
          <Ionicons name="chevron-back" size={20} color="#ECF2EE" />
        </Pressable>
        <Pressable onPress={() => setTitlePrompt(true)} className="min-w-0 flex-1">
          <Text className={`text-xl font-semibold ${isDark ? 'text-dink' : 'text-ink'}`} numberOfLines={2}>
            {title || 'Untitled page'}
          </Text>
          <Text className={`text-xs ${isDark ? 'text-dink-muted' : 'text-ink-muted'}`}>
            {mode === 'preview'
              ? 'Preview · Edit to change'
              : 'Tap title · Markdown · autosaved'}
          </Text>
        </Pressable>
      </View>

      <View className="mx-4 mb-2 flex-row rounded-2xl border p-1" style={{ borderColor: border }}>
        <Pressable
          onPress={() => setMode('edit')}
          className={`flex-1 items-center rounded-xl py-2 ${mode === 'edit' ? (isDark ? 'bg-dsurface-card' : 'bg-white') : ''}`}
        >
          <Text className={`text-sm font-semibold ${mode === 'edit' ? 'text-accent' : 'text-ng-muted'}`}>Edit</Text>
        </Pressable>
        <Pressable
          onPress={() => setMode('preview')}
          className={`flex-1 items-center rounded-xl py-2 ${mode === 'preview' ? (isDark ? 'bg-dsurface-card' : 'bg-white') : ''}`}
        >
          <Text className={`text-sm font-semibold ${mode === 'preview' ? 'text-accent' : 'text-ng-muted'}`}>Preview</Text>
        </Pressable>
      </View>

      {mode === 'edit' ? (
        <ScrollView
          keyboardShouldPersistTaps="always"
          contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
          className="flex-1 px-4"
          nestedScrollEnabled
        >
          <ScrollView
            horizontal
            keyboardShouldPersistTaps="always"
            showsHorizontalScrollIndicator={false}
            className="mb-2 pb-1"
            nestedScrollEnabled
          >
            <View className="flex-row flex-wrap gap-2">
              <ToolbarBtn
                icon="create-outline"
                label="Bold"
                onPressIn={() => captureToolbarSelection()}
                onPress={() => applyWrap('**', '**')}
                isDark={isDark}
              />
              <ToolbarBtn
                icon="color-wand-outline"
                label="Italic"
                onPressIn={() => captureToolbarSelection()}
                onPress={() => applyWrap('*', '*')}
                isDark={isDark}
              />
              <ToolbarBtn
                icon="document-text-outline"
                label="H2"
                onPressIn={() => captureToolbarSelection()}
                onPress={applyHeading}
                isDark={isDark}
              />
              <ToolbarBtn
                icon="list-outline"
                label="List"
                onPressIn={() => captureToolbarSelection()}
                onPress={applyBullet}
                isDark={isDark}
              />
              <ToolbarBtn
                icon="link-outline"
                label="Link"
                onPressIn={() => captureToolbarSelection()}
                onPress={applyLink}
                isDark={isDark}
              />
              <ToolbarBtn
                icon="code-slash-outline"
                label="Code"
                onPressIn={() => captureToolbarSelection()}
                onPress={() => applyWrap('`', '`')}
                isDark={isDark}
              />
            </View>
          </ScrollView>

          <TextInput
            ref={inputRef}
            value={body}
            onChangeText={setBody}
            onFocus={() => {
              bodyFocusedRef.current = true;
            }}
            onBlur={() => {
              bodyFocusedRef.current = false;
            }}
            onSelectionChange={(e: NativeSyntheticEvent<TextInputSelectionChangeEventData>) => {
              if (!bodyFocusedRef.current) return;
              const s = e.nativeEvent.selection;
              selectionRef.current = s;
            }}
            multiline
            scrollEnabled
            placeholder="Start writing… Use the toolbar for bold, lists, links, and more."
            placeholderTextColor={muted}
            textAlignVertical="top"
            style={{
              minHeight: minEditorH,
              backgroundColor: surface,
              borderWidth: 1,
              borderColor: border,
              borderRadius: 16,
              paddingHorizontal: 16,
              paddingVertical: 14,
              fontSize: 16,
              lineHeight: 24,
              color: ink,
            }}
          />
        </ScrollView>
      ) : (
        <ScrollView
          className="flex-1 px-4"
          contentContainerStyle={{ paddingBottom: insets.bottom + 24, minHeight: minEditorH }}
        >
          {body.trim() === '' ? (
            <Text className={`mt-8 text-center ${isDark ? 'text-dink-muted' : 'text-ink-muted'}`}>
              Nothing here yet — switch to Edit and write something.
            </Text>
          ) : (
            <Markdown style={markdownStyles}>{body}</Markdown>
          )}
        </ScrollView>
      )}

      <SimplePrompt
        visible={titlePrompt}
        title="Page title"
        initialValue={title}
        onSubmit={saveTitle}
        onCancel={() => setTitlePrompt(false)}
      />
    </KeyboardAvoidingView>
  );
}

function ToolbarBtn({
  icon,
  label,
  onPress,
  onPressIn,
  isDark,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  onPressIn?: () => void;
  isDark: boolean;
}) {
  return (
    <Pressable
      onPressIn={onPressIn}
      onPress={onPress}
      className={`flex-row items-center gap-1 rounded-xl border px-3 py-2 ${isDark ? 'border-dink-muted/40 bg-dsurface-card' : 'border-ink-faint/25 bg-white'}`}
    >
      <Ionicons name={icon} size={16} color={isDark ? '#3DD68C' : '#3DD68C'} />
      <Text className={`text-xs font-semibold ${isDark ? 'text-dink' : 'text-ink'}`}>{label}</Text>
    </Pressable>
  );
}
