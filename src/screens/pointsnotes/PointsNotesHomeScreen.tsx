import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { NotesExplorerTree } from '../../components/NotesExplorerTree';
import { SimplePrompt } from '../../components/SimplePrompt';
import { useDatabase } from '../../context/DatabaseContext';
import { useTheme } from '../../context/ThemeContext';
import { deleteNoteNode, getAllNoteNodes, insertNoteNode } from '../../db/repos';
import type { NoteNodeRow } from '../../db/types';
import type { PointsNotesStackParamList } from '../../navigation/RootNavigator';
import { buildNoteChildrenMap, flattenVisibleNoteTree, folderIds } from '../../utils/noteTree';
import { showAlert } from '../../components/Dialog';

type Nav = NativeStackNavigationProp<PointsNotesStackParamList, 'PointsNotesHome'>;

type PromptState =
  | null
  | { mode: 'root'; kind: 'folder' | 'page' }
  | { mode: 'child'; parentId: string; kind: 'folder' | 'page' };

export function PointsNotesHomeScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<Nav>();
  const { db, ready, revision, bump } = useDatabase();
  const { isDark } = useTheme();
  const [allNodes, setAllNodes] = useState<NoteNodeRow[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [prompt, setPrompt] = useState<PromptState>(null);
  const prevFolderIdsRef = useRef<Set<string>>(new Set());

  const refresh = useCallback(async () => {
    if (!db) return;
    setAllNodes(await getAllNoteNodes(db));
  }, [db]);

  useEffect(() => {
    if (ready && db) void refresh();
  }, [ready, db, revision, refresh]);

  /** New folders expand by default; user-collapsed folders stay collapsed across refresh. */
  useEffect(() => {
    const current = folderIds(allNodes);
    setExpanded((prev) => {
      const next = new Set(prev);
      for (const id of current) {
        if (!prevFolderIdsRef.current.has(id)) next.add(id);
      }
      prevFolderIdsRef.current = new Set(current);
      return next;
    });
  }, [allNodes]);

  const childrenMap = useMemo(() => buildNoteChildrenMap(allNodes), [allNodes]);

  const treeRows = useMemo(
    () => flattenVisibleNoteTree(childrenMap, expanded, null, 0),
    [childrenMap, expanded],
  );

  const toggleFolder = useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const submitPrompt = async (value: string) => {
    const p = prompt;
    setPrompt(null);
    if (!db || !p) return;
    const t = value.trim();
    if (!t) return;

    if (p.mode === 'root') {
      if (p.kind === 'folder') {
        await insertNoteNode(db, { parent_id: null, type: 'folder', title: t });
        bump();
      } else {
        const row = await insertNoteNode(db, { parent_id: null, type: 'page', title: t });
        bump();
        navigation.navigate('PageEditor', { pageId: row.id });
      }
      return;
    }

    if (p.kind === 'folder') {
      await insertNoteNode(db, { parent_id: p.parentId, type: 'folder', title: t });
      bump();
      setExpanded((prev) => new Set(prev).add(p.parentId));
    } else {
      const row = await insertNoteNode(db, { parent_id: p.parentId, type: 'page', title: t });
      bump();
      setExpanded((prev) => new Set(prev).add(p.parentId));
      navigation.navigate('PageEditor', { pageId: row.id });
    }
  };

  const confirmDelete = (node: NoteNodeRow) => {
    showAlert('Delete?', node.title, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          if (!db) return;
          await deleteNoteNode(db, node.id);
          bump();
        },
      },
    ]);
  };

  const onFolderLongPress = (folder: NoteNodeRow) => {
    showAlert(folder.title, 'Add inside this folder', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'New subfolder',
        onPress: () => setPrompt({ mode: 'child', parentId: folder.id, kind: 'folder' }),
      },
      {
        text: 'New page',
        onPress: () => setPrompt({ mode: 'child', parentId: folder.id, kind: 'page' }),
      },
    ]);
  };

  const bg = isDark ? 'bg-dsurface' : 'bg-surface';
  const ink = isDark ? 'text-dink' : 'text-ink';
  const muted = isDark ? 'text-dink-muted' : 'text-ink-muted';

  const promptTitle =
    prompt?.mode === 'child'
      ? prompt.kind === 'folder'
        ? 'New subfolder'
        : 'New page in folder'
      : prompt?.kind === 'folder'
        ? 'New folder'
        : 'New page';

  const promptPlaceholder =
    prompt?.mode === 'child'
      ? prompt.kind === 'folder'
        ? 'Folder name'
        : 'Page title'
      : prompt?.kind === 'folder'
        ? 'Folder name'
        : 'Page title';

  return (
    <View className={`flex-1 ${bg}`} style={{ paddingTop: insets.top + 8 }}>
      <View className="flex-row items-center gap-3 px-5 pb-3">
        {navigation.canGoBack() ? (
          <Pressable
            onPress={() => navigation.goBack()}
            accessibilityRole="button"
            accessibilityLabel="Back"
            className="h-11 w-11 items-center justify-center rounded-[14px] border border-ng-line bg-ng-card"
          >
            <Ionicons name="chevron-back" size={20} color="#ECF2EE" />
          </Pressable>
        ) : null}
        <View className="flex-1">
          <Text className={`text-2xl font-semibold ${ink}`}>Notes</Text>
          <Text className={`text-sm ${muted}`}>Tap a folder to open it. Long-press a folder to add inside it.</Text>
        </View>
      </View>

      <View className="flex-row gap-2 px-5 pb-2">
        <Pressable
          onPress={() => setPrompt({ mode: 'root', kind: 'folder' })}
          className="flex-1 flex-row items-center justify-center gap-2 rounded-2xl border border-accent/40 bg-accent/10 py-3 active:opacity-80"
        >
          <Ionicons name="folder-open-outline" size={20} color="#3DD68C" />
          <Text className="text-sm font-semibold text-accent-dark">Folder</Text>
        </Pressable>
        <Pressable
          onPress={() => setPrompt({ mode: 'root', kind: 'page' })}
          className="flex-1 flex-row items-center justify-center gap-2 rounded-2xl border border-accent/40 bg-accent/10 py-3 active:opacity-80"
        >
          <Ionicons name="document-text-outline" size={20} color="#3DD68C" />
          <Text className="text-sm font-semibold text-accent-dark">Page</Text>
        </Pressable>
      </View>

      <Text className={`px-5 pb-2 text-xs font-semibold uppercase tracking-wide ${muted}`}>
        Notes explorer
      </Text>

      <ScrollView
        className="flex-1 px-4"
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
        keyboardShouldPersistTaps="handled"
      >
        {treeRows.length === 0 ? (
          <Text className={`mt-4 text-center ${muted}`}>
            No notes yet — create a folder or page above.
          </Text>
        ) : (
          <NotesExplorerTree
            rows={treeRows}
            expanded={expanded}
            onToggleFolder={toggleFolder}
            onOpenPage={(pageId) => navigation.navigate('PageEditor', { pageId })}
            onDelete={confirmDelete}
            onFolderLongPress={onFolderLongPress}
            isDark={isDark}
          />
        )}
      </ScrollView>

      <SimplePrompt
        visible={prompt !== null}
        title={promptTitle}
        placeholder={promptPlaceholder}
        onSubmit={submitPrompt}
        onCancel={() => setPrompt(null)}
      />
    </View>
  );
}
