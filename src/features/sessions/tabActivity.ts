// Copyright 2026 Bakhti Baymukhamedov
// SPDX-License-Identifier: Apache-2.0

// "Something happened in a tab you are not looking at": new output or a
// terminal bell. Kept in memory only, never saved with the workspace.

import { create } from 'zustand';
import { shownTabs, useTabs } from './store';

export type TabActivity = 'output' | 'bell';

/**
 * Output this soon after leaving a tab is the tail of what was on screen (an
 * echo, a program redrawing because it lost the focus), not news.
 */
const LEAVE_GRACE_MS = 500;

export const useTabActivity = create<{ marks: Record<string, TabActivity> }>(() => ({
  marks: {},
}));

const onScreen = (s: { layout: Parameters<typeof shownTabs>[0]; activeId: string | null }) => {
  const ids = new Set(shownTabs(s.layout));
  if (s.activeId) ids.add(s.activeId);
  return ids;
};
const leftAt = new Map<string, number>();

/** Called for every chunk of output, so the usual cases return early. */
export function noteActivity(tabId: string, kind: TabActivity): void {
  const current = useTabActivity.getState().marks[tabId];
  if (current === 'bell' || current === kind) return;
  const tabs = useTabs.getState();
  if (tabs.activeId === tabId || onScreen(tabs).has(tabId)) return;
  if (kind === 'output' && Date.now() - (leftAt.get(tabId) ?? 0) < LEAVE_GRACE_MS) return;
  useTabActivity.setState((s) => ({ marks: { ...s.marks, [tabId]: kind } }));
}

// Looking at a tab or closing it clears its mark.
useTabs.subscribe((state, previous) => {
  if (
    state.activeId === previous.activeId &&
    state.layout === previous.layout &&
    state.tabs === previous.tabs
  )
    return;
  const shown = onScreen(state);
  const open = new Set(state.tabs.map((t) => t.id));
  for (const id of onScreen(previous)) if (!shown.has(id)) leftAt.set(id, Date.now());
  for (const id of leftAt.keys()) if (!open.has(id)) leftAt.delete(id);
  const { marks } = useTabActivity.getState();
  const kept = Object.entries(marks).filter(([id]) => open.has(id) && !shown.has(id));
  if (kept.length !== Object.keys(marks).length) {
    useTabActivity.setState({ marks: Object.fromEntries(kept) });
  }
});
