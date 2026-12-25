// Copyright 2026 Bakhti Baymukhamedov
// SPDX-License-Identifier: Apache-2.0

import { useTranslation } from 'react-i18next';
import { SortableContext, horizontalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ContextMenu, type MenuEntry } from '../../components/ContextMenu';
import { Icon } from '../../components/Icon';
import {
  closeAllTabsForHost,
  closeOtherTabs,
  closeOtherTabsForHost,
  closeTabsToTheRight,
  duplicateTab,
  tabColorsDialog,
  tunnelsDialog,
  requestCloseTab,
  tabsForSameConnection,
} from '../../app/actions';
import { notify } from '../../components/Toasts';
import { showNotesOfTab } from '../notes/open';
import { connectionColor } from '../connections/colors';
import { copyHost } from '../connections/copyHost';
import { SidebarToggle } from '../connections/SidebarToggle';
import { useConnections } from '../connections/store';
import { useShortcutLabel } from '../settings/shortcutState';
import { shownTabs } from './layout';
import { moveToNewPane, splitFocused } from './splitActions';
import { useSettings } from '../settings/store';
import { defaultProfile, useProfiles } from '../terminal/profilesStore';
import { openLocalShell } from '../../app/actions';
import { useTabs, type Tab } from './store';
import { useTabActivity } from './tabActivity';

/** Wheel over the tab strip scrolls it sideways (vertical wheel -> horizontal). */
export function wheelToScroll(el: HTMLElement, e: WheelEvent): boolean {
  if (el.scrollWidth <= el.clientWidth) return false;
  const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? el.clientWidth : 1;
  const raw = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
  if (raw === 0) return false;
  el.scrollLeft += raw * unit;
  return true;
}

/** Scroll just enough to bring the tab fully into view. */
export function revealTab(strip: HTMLElement, tab: HTMLElement) {
  const left = tab.offsetLeft - strip.offsetLeft;
  const right = left + tab.offsetWidth;
  if (left < strip.scrollLeft) strip.scrollLeft = left;
  else if (right > strip.scrollLeft + strip.clientWidth)
    strip.scrollLeft = right - strip.clientWidth;
}

export function TabBar() {
  const { t } = useTranslation();
  const stripRef = useRef<HTMLDivElement>(null);
  const revealed = useRef<string | null>(null);
  const tabs = useTabs((s) => s.tabs);
  const activeId = useTabs((s) => s.activeId);
  const activate = useTabs((s) => s.activate);
  const layout = useTabs((s) => s.layout);
  const visible = new Set(shownTabs(layout));
  const [menu, setMenu] = useState<{ x: number; y: number; entries: MenuEntry[] } | null>(null);
  /** The tab whose title is being edited in place (at most one). */
  const [editingId, setEditingId] = useState<string | null>(null);

  const openMenu = (tab: Tab, x: number, y: number) => {
    const all = useTabs.getState().tabs;
    const index = all.findIndex((t) => t.id === tab.id);
    const sameHost = tabsForSameConnection(tab.id);
    const showSplitActions = useSettings.getState().settings.general.showSplitActions;
    // The host of the saved connection THIS tab was opened from (local shells have none).
    const host =
      tab.kind === 'ssh'
        ? useConnections.getState().tree.connections.find((c) => c.id === tab.connectionId)?.host
        : undefined;
    const entries: MenuEntry[] = [
      ...(host
        ? ([
            {
              kind: 'item',
              label: t('tabs.copyIp'),
              icon: 'copy',
              onSelect: () => void copyHost(host),
            },
            { kind: 'separator' },
          ] as MenuEntry[])
        : []),
      {
        kind: 'item',
        label: t('tabs.rename'),
        icon: 'edit',
        // inline rename (the old dialog component still exists but is no longer opened from here)
        onSelect: () => setEditingId(tab.id),
      },
      {
        kind: 'item',
        label: t('tabs.duplicate'),
        icon: 'copy',
        onSelect: () => duplicateTab(tab.id),
      },
      {
        kind: 'item',
        label: t('tabs.terminalColors'),
        onSelect: () => tabColorsDialog(tab.id),
      },
      ...(tab.kind === 'ssh'
        ? ([
            {
              kind: 'item',
              label: t('tabs.notes'),
              onSelect: () => showNotesOfTab(tab.id),
            },
            {
              kind: 'item',
              label: t('tabs.tunnels'),
              onSelect: () => tunnelsDialog(tab.id),
            },
          ] as MenuEntry[])
        : []),
      { kind: 'separator' },
      // Hidden unless Settings → General → "additional split actions" is on; the
      // handlers stay either way. "Remove from split" below is always offered.
      ...(showSplitActions
        ? ([
            {
              kind: 'item',
              label: t('tabs.splitH'),
              icon: 'splitHorizontal',
              onSelect: () => {
                useTabs.getState().activate(tab.id);
                splitFocused('horizontal');
              },
            },
            {
              kind: 'item',
              label: t('tabs.splitV'),
              icon: 'splitVertical',
              onSelect: () => {
                useTabs.getState().activate(tab.id);
                splitFocused('vertical');
              },
            },
            {
              kind: 'item',
              label: t('tabs.paneLeft'),
              onSelect: () => moveToNewPane(tab.id, 'left'),
            },
            {
              kind: 'item',
              label: t('tabs.paneRight'),
              onSelect: () => moveToNewPane(tab.id, 'right'),
            },
            {
              kind: 'item',
              label: t('tabs.paneTop'),
              onSelect: () => moveToNewPane(tab.id, 'top'),
            },
            {
              kind: 'item',
              label: t('tabs.paneBottom'),
              onSelect: () => moveToNewPane(tab.id, 'bottom'),
            },
          ] as MenuEntry[])
        : []),
      {
        kind: 'item',
        label: t('tabs.removeFromSplit'),
        disabled: !visible.has(tab.id) || !layout,
        onSelect: () => {
          const leaf =
            layout &&
            [
              ...(function* walk(
                n: typeof layout,
              ): Generator<{ id: string; tabId: string | null }> {
                if (n.kind === 'leaf') yield n;
                else {
                  yield* walk(n.a);
                  yield* walk(n.b);
                }
              })(layout),
            ].find((l) => l.tabId === tab.id);
          if (leaf) useTabs.getState().removePane(leaf.id);
          else notify(t('tabs.notInSplit'));
        },
      },
      { kind: 'separator' },
      {
        kind: 'item',
        label: t('tabs.close'),
        icon: 'close',
        onSelect: () => requestCloseTab(tab.id),
      },
      {
        kind: 'item',
        label: t('tabs.closeOthers'),
        disabled: all.length < 2,
        onSelect: () => closeOtherTabs(tab.id),
      },
      {
        kind: 'item',
        label: t('tabs.closeRight'),
        disabled: index === all.length - 1,
        onSelect: () => closeTabsToTheRight(tab.id),
      },
      { kind: 'separator' },
      {
        kind: 'item',
        label: t('tabs.closeOthersHost'),
        disabled: sameHost.length < 2,
        onSelect: () => closeOtherTabsForHost(tab.id),
      },
      {
        kind: 'item',
        label: t('tabs.closeAllHost'),
        danger: true,
        onSelect: () => closeAllTabsForHost(tab.id),
      },
    ];
    setMenu({ x, y, entries });
  };
  useEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    // native listener: React's wheel handlers are passive and cannot preventDefault
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      if (wheelToScroll(el, e)) e.preventDefault();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);
  // Reveal the active tab when it changes (new tab, shortcut, sidebar, restore);
  // a manual scroll afterwards is left alone.
  const tabCount = tabs.length;
  useLayoutEffect(() => {
    const strip = stripRef.current;
    if (!strip || !activeId || revealed.current === activeId) return;
    const el = Array.from(strip.children).find(
      (c) => (c as HTMLElement).dataset.tabId === activeId,
    ) as HTMLElement | undefined;
    if (!el) return;
    revealTab(strip, el);
    revealed.current = activeId;
  }, [activeId, tabCount]);

  const profilesLoaded = useProfiles((s) => s.loaded);
  const refreshProfiles = useProfiles((s) => s.refresh);
  useEffect(() => {
    if (!profilesLoaded) void refreshProfiles();
  }, [profilesLoaded, refreshProfiles]);

  const startDefault = async () => {
    if (!useProfiles.getState().loaded) await useProfiles.getState().refresh();
    const profile = defaultProfile();
    if (profile) openLocalShell(profile);
    else notify(t('tabs.noLocalShell'));
  };
  const profileMenu = (x: number, y: number) => {
    const { profiles, defaultId } = useProfiles.getState();
    const entries: MenuEntry[] = profiles.map((p) => ({
      kind: 'item' as const,
      label: p.id === defaultId ? t('tabs.defaultSuffix', { name: p.name }) : p.name,
      icon: 'terminal' as const,
      onSelect: () => openLocalShell(p),
    }));
    if (entries.length === 0) {
      entries.push({
        kind: 'item',
        label: t('tabs.noShells'),
        disabled: true,
        onSelect: () => {},
      });
    }
    entries.push(
      { kind: 'separator' },
      {
        kind: 'item',
        label: t('tabs.refreshProfiles'),
        icon: 'refresh',
        onSelect: () => void refreshProfiles(),
      },
    );
    setMenu({ x, y, entries });
  };
  const sidebarVisible = useSettings((s) => s.settings.ui.sidebarVisible);

  return (
    <div className="tabbar">
      {/* While the sidebar is open its own header holds the same button. */}
      {!sidebarVisible && (
        <div className="tabbar-toggle">
          <SidebarToggle />
        </div>
      )}
      <div className="tabs-wrap">
        <SortableContext items={tabs.map((t) => t.id)} strategy={horizontalListSortingStrategy}>
          <div ref={stripRef} className="tabs" role="tablist" aria-label={t('tabs.sessions')}>
            {tabs.map((tab) => (
              <SortableTab
                key={tab.id}
                tab={tab}
                active={tab.id === activeId}
                shown={visible.has(tab.id)}
                editing={editingId === tab.id}
                onEdit={setEditingId}
                onActivate={activate}
                onMenu={openMenu}
              />
            ))}
          </div>
        </SortableContext>
        <button
          className="icon-btn tabs-add"
          aria-label={t('tabs.newLocal')}
          title={t('tabs.newLocalHint')}
          onClick={() => void startDefault()}
          onContextMenu={(e) => {
            e.preventDefault();
            profileMenu(e.clientX, e.clientY);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
              e.preventDefault();
              const r = e.currentTarget.getBoundingClientRect();
              profileMenu(r.left, r.bottom);
            }
          }}
        >
          <Icon name="plus" />
        </button>
      </div>
      {menu && (
        <ContextMenu x={menu.x} y={menu.y} entries={menu.entries} onClose={() => setMenu(null)} />
      )}
    </div>
  );
}

function SortableTab({
  tab,
  active,
  shown,
  editing,
  onEdit,
  onActivate,
  onMenu,
}: {
  tab: Tab;
  active: boolean;
  /** The tab is visible in a pane of a split. */
  shown: boolean;
  /** The title is an input right now. */
  editing: boolean;
  onEdit: (id: string | null) => void;
  onActivate: (id: string) => void;
  onMenu: (tab: Tab, x: number, y: number) => void;
}) {
  const { t } = useTranslation();
  const closeLabel = useShortcutLabel('closeTab');
  const production = useConnections(
    (s) =>
      tab.kind === 'ssh' && !!s.tree.connections.find((c) => c.id === tab.connectionId)?.production,
  );
  const color = useConnections((s) =>
    tab.kind === 'ssh' ? connectionColor(s.tree, tab.connectionId) : undefined,
  );
  const activity = useTabActivity((s) => s.marks[tab.id]);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: tab.id,
    disabled: editing, // no accidental tab drags while typing
  });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      className="tab"
      data-tab-id={tab.id}
      role="tab"
      aria-selected={active}
      data-dragging={isDragging || undefined}
      data-pane={shown ? '' : undefined}
      data-production={production || undefined}
      title={`${production ? `${t('prod.badge')} · ` : ''}${tab.subtitle}${tab.customTitle ? ` (${tab.defaultTitle})` : ''}`}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu(tab, e.clientX, e.clientY);
      }}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      onMouseDown={(e) => {
        // Middle-click closes, like most tabbed apps.
        if (e.button === 1) {
          e.preventDefault();
          requestCloseTab(tab.id);
        }
      }}
      onClick={() => onActivate(tab.id)}
    >
      {color && <span className="tab-color" data-color={color} />}
      <span
        className="status-dot"
        data-status={tab.status}
        aria-label={t(`status.${tab.status}`)}
      />
      {editing ? (
        <TabTitleEditor tab={tab} onDone={() => onEdit(null)} />
      ) : (
        <span
          className="tab-title"
          onDoubleClick={(e) => {
            e.stopPropagation();
            onEdit(tab.id);
          }}
        >
          {tab.title}
        </span>
      )}
      {activity && (
        <span
          className="tab-activity"
          data-kind={activity}
          role="img"
          aria-label={t(`tabs.activity.${activity}`)}
        >
          {activity === 'bell' && <Icon name="bell" size={12} />}
        </span>
      )}
      <button
        className="icon-btn"
        aria-label={t('tabs.closeNamed', { title: tab.title })}
        title={t('tabs.closeKey', { key: closeLabel })}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          requestCloseTab(tab.id);
        }}
      >
        <Icon name="close" size={12} />
      </button>
    </div>
  );
}

/**
 * Inline rename: Enter or blur saves, Escape cancels, a blank name keeps the
 * old one. It renames this tab only (`renameTab` writes the tab's own
 * `customTitle`); the saved connection and other tabs are never touched.
 */
function TabTitleEditor({ tab, onDone }: { tab: Tab; onDone: () => void }) {
  const { t } = useTranslation();
  const renameTab = useTabs((s) => s.renameTab);
  const input = useRef<HTMLInputElement>(null);
  const finished = useRef(false);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const finish = (save: boolean) => {
    if (finished.current) return;
    finished.current = true;
    const value = input.current?.value.trim() ?? '';
    if (save && value !== '' && value !== tab.title) {
      // Typing the saved name again simply returns to following it.
      renameTab(tab.id, value === tab.defaultTitle ? null : value);
    }
    onDone();
  };

  return (
    <input
      ref={input}
      className="tab-title-input"
      defaultValue={tab.title}
      maxLength={128}
      aria-label={t('tabs.nameField')}
      spellCheck={false}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation(); // typing must not trigger tab or app shortcuts
        if (e.key === 'Enter') {
          e.preventDefault();
          finish(true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          finish(false);
        }
      }}
      onBlur={() => finish(true)}
    />
  );
}
