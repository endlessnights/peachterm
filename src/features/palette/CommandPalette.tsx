// Copyright 2026 Bakhti Baymukhamedov
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { connect } from '../../app/actions';
import { runAction } from '../../app/commands';
import { openSettings, useDialogs } from '../../app/dialogs';
import { Icon, type IconName } from '../../components/Icon';
import {
  ACTION_IDS,
  ACTION_LABELS,
  effectiveBindings,
  formatAccelerator,
} from '../../shared/shortcuts';
import { useConnections } from '../connections/store';
import { folderPath } from '../connections/tree';
import { useRecent } from '../sessions/recentStore';
import { useTabs } from '../sessions/store';
import { useSettings } from '../settings/store';
import { filterEntries } from './search';

type Group = 'tabs' | 'connections' | 'actions';

interface Entry {
  id: string;
  group: Group;
  icon: IconName;
  title: string;
  /** Searchable and shown after the title. */
  details?: string;
  hint?: string;
  production?: boolean;
  run: () => void;
}

const MAX_SHOWN = 60;

/**
 * Type to find a server, an open tab or a command; Enter runs it. Choosing a
 * connection opens a new session, choosing a tab switches to it.
 */
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const tree = useConnections((s) => s.tree);
  const tabs = useTabs((s) => s.tabs);
  const activeId = useTabs((s) => s.activeId);
  const recent = useRecent((s) => s.ids);
  const overrides = useSettings((s) => s.settings.shortcuts);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    input.current?.focus();
    return () => previous?.focus?.();
  }, []);

  const entries = useMemo<Entry[]>(() => {
    const recentRank = (id: string) => {
      const i = recent.indexOf(id);
      return i === -1 ? recent.length : i;
    };
    const open: Entry[] = tabs
      .filter((tab) => tab.id !== activeId)
      .map((tab) => ({
        id: `tab:${tab.id}`,
        group: 'tabs',
        icon: tab.kind === 'ssh' ? 'plug' : 'terminal',
        title: tab.title,
        details: tab.subtitle,
        run: () => useTabs.getState().activate(tab.id),
      }));
    const servers: Entry[] = [...tree.connections]
      .sort((a, b) => recentRank(a.id) - recentRank(b.id) || a.name.localeCompare(b.name))
      .map((c) => ({
        id: `connection:${c.id}`,
        group: 'connections',
        icon: 'server',
        title: c.name,
        details: [
          `${c.username ? `${c.username}@` : ''}${c.host}`,
          c.folderId ? folderPath(tree.folders, c.folderId) : '',
        ]
          .filter(Boolean)
          .join(' · '),
        production: c.production,
        run: () => connect(c),
      }));
    const bindings = effectiveBindings(overrides);
    const actions: Entry[] = ACTION_IDS.filter((id) => id !== 'commandPalette').map((id) => ({
      id: `action:${id}`,
      group: 'actions',
      icon: 'settings',
      title: ACTION_LABELS[id],
      hint: bindings[id] ? formatAccelerator(bindings[id]) : undefined,
      run: () => runAction(id),
    }));
    actions.push({
      id: 'action:data',
      group: 'actions',
      icon: 'download',
      title: t('palette.importSshConfig'),
      run: () => useDialogs.getState().open({ kind: 'importSshConfig' }),
    });
    actions.push({
      id: 'action:backup',
      group: 'actions',
      icon: 'lock',
      title: t('palette.backup'),
      run: () => openSettings('data'),
    });
    return [...open, ...servers, ...actions];
  }, [tabs, activeId, tree, recent, overrides, t]);

  const shown = useMemo(() => {
    const found = filterEntries(query, entries);
    // One heading per group: keep groups together, the best match decides the order.
    const order = [...new Set(found.map((e) => e.group))];
    return order.flatMap((g) => found.filter((e) => e.group === g)).slice(0, MAX_SHOWN);
  }, [query, entries]);
  const current = Math.min(index, Math.max(0, shown.length - 1));

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [current, shown]);

  const run = (entry: Entry | undefined) => {
    if (!entry) return;
    onClose();
    entry.run();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step && shown.length > 0) {
      e.preventDefault();
      setIndex((current + step + shown.length) % shown.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(shown[current]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === 'Tab') {
      e.preventDefault(); // the field is the only stop; arrows move the selection
    }
  };

  return (
    <div
      className="dialog-backdrop palette-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label={t('palette.title')}
        onKeyDown={onKeyDown}
      >
        <div className="palette-field">
          <Icon name="search" />
          <input
            ref={input}
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={shown[current] ? `palette-${current}` : undefined}
            aria-label={t('palette.placeholder')}
            placeholder={t('palette.placeholder')}
            value={query}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
          />
        </div>
        <div className="palette-list" id="palette-list" role="listbox" ref={list}>
          {shown.length === 0 && <div className="palette-empty">{t('palette.empty')}</div>}
          {shown.map((entry, i) => (
            <div key={entry.id} role="presentation">
              {entry.group !== shown[i - 1]?.group && (
                <div className="palette-group" role="presentation">
                  {t(`palette.group.${entry.group}`)}
                </div>
              )}
              <div
                id={`palette-${i}`}
                className="palette-item"
                role="option"
                aria-selected={i === current}
                onMouseMove={() => i !== current && setIndex(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => run(entry)}
              >
                <Icon name={entry.icon} />
                <span className="palette-title">{entry.title}</span>
                {entry.production && <span className="prod-badge">{t('prod.badge')}</span>}
                {entry.details && <span className="palette-details">{entry.details}</span>}
                {entry.hint && <span className="kbd">{entry.hint}</span>}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
