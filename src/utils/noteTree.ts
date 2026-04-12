import type { NoteNodeRow } from '../db/types';

export type ChildrenMap = Map<string | null, NoteNodeRow[]>;

/** Group nodes by parent; each bucket sorted by sort_order then created_at. */
export function buildNoteChildrenMap(rows: NoteNodeRow[]): ChildrenMap {
  const map: ChildrenMap = new Map();
  for (const r of rows) {
    const key = r.parent_id;
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(r);
  }
  for (const [, arr] of map) {
    arr.sort((a, b) => a.sort_order - b.sort_order || a.created_at - b.created_at);
  }
  return map;
}

export type TreeRow = { node: NoteNodeRow; depth: number };

/** DFS list of visible rows given expanded folder ids (folders only). */
export function flattenVisibleNoteTree(
  map: ChildrenMap,
  expanded: Set<string>,
  parentId: string | null = null,
  depth = 0,
): TreeRow[] {
  const children = map.get(parentId) ?? [];
  const out: TreeRow[] = [];
  for (const node of children) {
    out.push({ node, depth });
    if (node.type === 'folder' && expanded.has(node.id)) {
      out.push(...flattenVisibleNoteTree(map, expanded, node.id, depth + 1));
    }
  }
  return out;
}

/** All folder ids (for default-expand new folders). */
export function folderIds(rows: NoteNodeRow[]): Set<string> {
  const s = new Set<string>();
  for (const r of rows) {
    if (r.type === 'folder') s.add(r.id);
  }
  return s;
}
