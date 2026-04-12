import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import type { NoteNodeRow } from '../db/types';
import type { TreeRow } from '../utils/noteTree';

const INDENT_PX = 16;

type Props = {
  rows: TreeRow[];
  expanded: Set<string>;
  onToggleFolder: (folderId: string) => void;
  onOpenPage: (pageId: string) => void;
  onDelete: (node: NoteNodeRow) => void;
  onFolderLongPress?: (folder: NoteNodeRow) => void;
  isDark: boolean;
};

/**
 * VS Code–style explorer: chevron + icon + label, nested with left indent.
 */
export function NotesExplorerTree({
  rows,
  expanded,
  onToggleFolder,
  onOpenPage,
  onDelete,
  onFolderLongPress,
  isDark,
}: Props) {
  const ink = isDark ? '#F3F2EE' : '#1C1B19';
  const muted = isDark ? '#6B6560' : '#A39E97';
  const rowBg = isDark ? 'rgba(30,29,27,0.55)' : 'rgba(255,255,255,0.9)';

  return (
    <View>
      {rows.map(({ node, depth }) => {
        const isFolder = node.type === 'folder';
        const isOpen = isFolder && expanded.has(node.id);
        const padLeft = 6 + depth * INDENT_PX;

        return (
          <View
            key={node.id}
            className="mb-0.5 flex-row items-center overflow-hidden rounded-md"
            style={{ backgroundColor: rowBg, paddingLeft: padLeft }}
          >
            <Pressable
              onPress={() => {
                if (isFolder) onToggleFolder(node.id);
                else onOpenPage(node.id);
              }}
              onLongPress={
                isFolder && onFolderLongPress ? () => onFolderLongPress(node) : undefined
              }
              delayLongPress={400}
              className="min-w-0 flex-1 flex-row items-center py-2 pr-1"
            >
              <View style={{ width: 22, alignItems: 'center' }}>
                {isFolder ? (
                  <Ionicons
                    name={isOpen ? 'chevron-down' : 'chevron-forward'}
                    size={15}
                    color={muted}
                  />
                ) : (
                  <View style={{ width: 15 }} />
                )}
              </View>

              <Ionicons
                name={
                  isFolder ? (isOpen ? 'folder-open-outline' : 'folder-outline') : 'document-text-outline'
                }
                size={17}
                color={isFolder ? (isDark ? '#A39E97' : '#6B6560') : muted}
                style={{ marginRight: 8 }}
              />

              <Text style={{ color: ink, fontSize: 15, lineHeight: 20, flex: 1 }} numberOfLines={2}>
                {node.title}
              </Text>
            </Pressable>

            <Pressable onPress={() => onDelete(node)} hitSlop={10} className="p-2">
              <Ionicons name="trash-outline" size={18} color="#C1121F" />
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}
