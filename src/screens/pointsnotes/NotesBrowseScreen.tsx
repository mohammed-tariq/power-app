import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RouteProp } from '@react-navigation/native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { SimplePrompt } from '../../components/SimplePrompt';
import { useDatabase } from '../../context/DatabaseContext';
import { useTheme } from '../../context/ThemeContext';
import { deleteNoteNode, getNoteChildren, insertNoteNode } from '../../db/repos';
import type { NoteNodeRow } from '../../db/types';
import type { PointsNotesStackParamList } from '../../navigation/RootNavigator';
import { showAlert } from '../../components/Dialog';

type Nav = NativeStackNavigationProp<PointsNotesStackParamList, 'NotesBrowse'>;
type R = RouteProp<PointsNotesStackParamList, 'NotesBrowse'>;

export function NotesBrowseScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<Nav>();
  const route = useRoute<R>();
  const { parentId, title } = route.params;
  const { db, ready, revision, bump } = useDatabase();
  const { isDark } = useTheme();
  const [nodes, setNodes] = useState<NoteNodeRow[]>([]);
  const [prompt, setPrompt] = useState<'folder' | 'page' | null>(null);

  const refresh = useCallback(async () => {
    if (!db) return;
    setNodes(await getNoteChildren(db, parentId));
  }, [db, parentId]);

  useEffect(() => {
    if (ready && db) void refresh();
  }, [ready, db, revision, refresh]);

  const submitPrompt = async (value: string) => {
    const kind = prompt;
    setPrompt(null);
    if (!db || !kind) return;
    const t = value.trim();
    if (!t) return;
    if (kind === 'folder') {
      await insertNoteNode(db, { parent_id: parentId, type: 'folder', title: t });
      bump();
    } else {
      const row = await insertNoteNode(db, { parent_id: parentId, type: 'page', title: t });
      bump();
      navigation.navigate('PageEditor', { pageId: row.id });
    }
  };

  const bg = isDark ? 'bg-dsurface' : 'bg-surface';
  const card = isDark ? 'border-dink-muted/30 bg-dsurface-card' : 'border-ink-faint/20 bg-white';
  const ink = isDark ? 'text-dink' : 'text-ink';
  const muted = isDark ? 'text-dink-muted' : 'text-ink-muted';

  return (
    <View className={`flex-1 ${bg}`} style={{ paddingTop: insets.top + 8 }}>
      <View className="flex-row items-center gap-3 px-5 pb-2">
        <Pressable onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Back" hitSlop={6} className="h-11 w-11 items-center justify-center rounded-[14px] border border-ng-line bg-ng-card">
          <Ionicons name="chevron-back" size={20} color="#ECF2EE" />
        </Pressable>
        <View className="min-w-0 flex-1">
          <Text className={`text-xl font-semibold ${ink}`} numberOfLines={1}>
            {title}
          </Text>
          <Text className={`text-xs ${muted}`}>Folder</Text>
        </View>
      </View>

      <View className="flex-row gap-2 px-5 pb-3">
        <Pressable
          onPress={() => setPrompt('folder')}
          className="flex-1 flex-row items-center justify-center gap-1 rounded-2xl border border-accent/40 bg-accent/10 py-2 active:opacity-80"
        >
          <Ionicons name="folder-open-outline" size={18} color="#3DD68C" />
          <Text className="text-xs font-semibold text-accent-dark">Folder</Text>
        </Pressable>
        <Pressable
          onPress={() => setPrompt('page')}
          className="flex-1 flex-row items-center justify-center gap-1 rounded-2xl border border-accent/40 bg-accent/10 py-2 active:opacity-80"
        >
          <Ionicons name="document-text-outline" size={18} color="#3DD68C" />
          <Text className="text-xs font-semibold text-accent-dark">Page</Text>
        </Pressable>
      </View>

      <FlatList
        data={nodes}
        keyExtractor={(n) => n.id}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 24, gap: 10 }}
        ListEmptyComponent={
          <Text className={`mt-6 text-center ${muted}`}>Empty folder — add a page or subfolder.</Text>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => {
              if (item.type === 'folder') {
                navigation.push('NotesBrowse', { parentId: item.id, title: item.title });
              } else {
                navigation.navigate('PageEditor', { pageId: item.id });
              }
            }}
            className={`flex-row items-center rounded-2xl border p-4 ${card}`}
          >
            <Ionicons
              name={item.type === 'folder' ? 'folder-outline' : 'document-text-outline'}
              size={22}
              color={isDark ? '#9AA8A1' : '#6F7D76'}
            />
            <Text className={`ml-3 flex-1 text-base font-medium ${ink}`} numberOfLines={2}>
              {item.title}
            </Text>
            <Pressable
              onPress={() => {
                showAlert('Delete?', item.title, [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: async () => {
                      if (!db) return;
                      await deleteNoteNode(db, item.id);
                      bump();
                    },
                  },
                ]);
              }}
              hitSlop={8}
              className="p-2"
            >
              <Ionicons name="trash-outline" size={20} color="#C1121F" />
            </Pressable>
          </Pressable>
        )}
      />

      <SimplePrompt
        visible={prompt !== null}
        title={prompt === 'folder' ? 'New folder' : 'New page'}
        placeholder={prompt === 'folder' ? 'Folder name' : 'Page title'}
        onSubmit={submitPrompt}
        onCancel={() => setPrompt(null)}
      />
    </View>
  );
}
