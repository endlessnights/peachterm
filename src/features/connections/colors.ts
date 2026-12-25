// Copyright 2026 Bakhti Baymukhamedov
// SPDX-License-Identifier: Apache-2.0

// The user's own colours for connections and folders. The shades are CSS
// (`[data-color]` in layout.css). There is no red: red always means production.

import type { ConnectionTree, Folder, ItemColor, ItemRef, Uuid } from '../../shared/types';

export const ITEM_COLORS: readonly ItemColor[] = [
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'violet',
  'pink',
  'gray',
];

/** The item's own colour, else the nearest coloured folder's, else none. */
export function shownColor(
  folders: Folder[],
  own: ItemColor | null | undefined,
  parentId: Uuid | null,
): ItemColor | undefined {
  if (own) return own;
  const seen = new Set<Uuid>();
  for (let cursor = parentId; cursor && !seen.has(cursor);) {
    seen.add(cursor);
    const id = cursor;
    const folder = folders.find((f) => f.id === id);
    if (folder?.color) return folder.color;
    cursor = folder?.parentId ?? null;
  }
  return undefined;
}

export function connectionColor(tree: ConnectionTree, id: Uuid): ItemColor | undefined {
  const c = tree.connections.find((x) => x.id === id);
  return c && shownColor(tree.folders, c.color, c.folderId);
}

/** The colour every item has itself; `undefined` when they differ. */
export function commonColor(tree: ConnectionTree, items: ItemRef[]): ItemColor | null | undefined {
  const own = items.map(
    (item) =>
      (item.kind === 'folder' ? tree.folders : tree.connections).find((x) => x.id === item.id)
        ?.color ?? null,
  );
  return own.every((c) => c === own[0]) ? own[0] : undefined;
}
