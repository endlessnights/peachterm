// Copyright 2026 Bakhti Baymukhamedov
// SPDX-License-Identifier: Apache-2.0

import { act, createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { openConnectionEditor, openSettings } from '../../app/dialogs';
import { __setBackendForTests } from '../../shared/ipc';
import type { MockSsh } from '../../shared/mockBackend';
import type { ImportPreview } from '../../shared/types';
import { conn, mountApp } from '../../test/appHarness';
import { fakeTerminals } from '../../test/setup';
import { useSettings } from '../settings/store';
import { useConnections } from './store';

afterEach(() => __setBackendForTests(null));

const find = (id: string) => useConnections.getState().tree.connections.find((c) => c.id === id)!;

describe('jump host and production in the connection editor', () => {
  const edit = async (id: string) => {
    act(() => openConnectionEditor(find(id)));
    return screen.findByRole('dialog');
  };

  it('offers other connections, never one that would close a loop, and saves both settings', async () => {
    mountApp({
      connections: [conn('b', 'bastion'), conn('t', 'target', { jumpId: 'b' }), conn('o', 'other')],
    });
    await screen.findByRole('tree');
    let dialog = await edit('b');
    const labels = (d: HTMLElement) =>
      [
        ...within(d)
          .getByLabelText(/Connect through/)
          .querySelectorAll('option'),
      ].map((o) => o.textContent);
    expect(labels(dialog)).toEqual(['Directly', 'other (root@o.example.com)']);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    dialog = await edit('o');
    fireEvent.change(within(dialog).getByLabelText(/Connect through/), { target: { value: 't' } });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Production server' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(find('o')).toMatchObject({ jumpId: 't', production: true }));
    const row = screen.getByText('other', { selector: '.row-label' }).closest('.tree-row')!;
    // the label in the list is opt-in; tabs and terminals are always marked
    const badge = () => within(row as HTMLElement).queryByText('PROD');
    expect(badge()).toBeNull();
    act(() =>
      useSettings.setState((s) => ({
        settings: { ...s.settings, general: { ...s.settings.general, showProductionBadge: true } },
      })),
    );
    expect(badge()).toBeTruthy();
  });

  it('says so when the jump host was deleted instead of pretending to be direct', async () => {
    mountApp({ connections: [conn('t', 'target', { jumpId: 'gone' })] });
    await screen.findByRole('tree');
    const dialog = await edit('t');
    const select = within(dialog).getByLabelText(/Connect through/) as HTMLSelectElement;
    expect(select.value).toBe('gone');
    expect(select.selectedOptions[0]!.textContent).toMatch(/Deleted connection/);
  });
});

describe('pasting into a production server', () => {
  const start = async (production: boolean, clipboard: string) => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { readText: async () => clipboard, writeText: async () => undefined },
      configurable: true,
    });
    const m = mountApp({ connections: [conn('a', 'alpha', { production })] });
    const ssh = (m.backend as unknown as { ssh: MockSsh }).ssh;
    fireEvent.doubleClick(within(await screen.findByRole('tree')).getByText('alpha'));
    await waitFor(() => expect(ssh.opens).toHaveLength(1));
    return {
      view: document.querySelector<HTMLElement>('.terminal-view')!,
      term: fakeTerminals[0]!,
    };
  };
  const host = (view: HTMLElement) => view.querySelector('.terminal-host')!;
  const nativePaste = (view: HTMLElement, text: string) => {
    const event = createEvent.paste(host(view), { clipboardData: { getData: () => text } });
    fireEvent(host(view), event);
    return event.defaultPrevented;
  };

  it('asks before several lines run, with Cancel focused, and pastes only on request', async () => {
    const { view, term } = await start(true, 'systemctl stop db\nrm -rf /srv/x\n');
    expect(view.dataset.production).toBe('true');
    expect(screen.getByRole('tab').dataset.production).toBe('true');
    fireEvent.contextMenu(host(view));
    let dialog = await screen.findByRole('dialog', { name: 'Paste into production?' });
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(dialog.querySelector('pre')!.textContent).toBe('systemctl stop db\nrm -rf /srv/x');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(term.pasted).toEqual([]);

    fireEvent.contextMenu(host(view));
    dialog = await screen.findByRole('dialog', { name: 'Paste into production?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Paste and run' }));
    expect(term.pasted).toEqual(['systemctl stop db\nrm -rf /srv/x\n']);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it("also covers the web view's own paste, and a single line with a line break", async () => {
    const { view, term } = await start(true, '');
    expect(nativePaste(view, 'reboot\n')).toBe(true);
    expect(await screen.findByRole('dialog', { name: 'Paste into production?' })).toBeTruthy();
    expect(term.pasted).toEqual([]);
  });

  it('never asks for text without a line break or on other servers', async () => {
    const prod = await start(true, 'uptime');
    fireEvent.contextMenu(host(prod.view));
    await waitFor(() => expect(prod.term.pasted).toEqual(['uptime']));
    expect(nativePaste(prod.view, 'uptime')).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('leaves servers without the mark alone', async () => {
    const { view, term } = await start(false, 'a\nb\n');
    expect(view.dataset.production).toBeUndefined();
    fireEvent.contextMenu(host(view));
    await waitFor(() => expect(term.pasted).toEqual(['a\nb\n']));
    expect(nativePaste(view, 'a\nb')).toBe(false);
  });
});

describe('import from ~/.ssh/config', () => {
  const preview: ImportPreview = {
    token: 'ssh-1',
    fileName: 'config',
    formatVersion: 0,
    exportedAt: null,
    folderCount: 1,
    connectionCount: 1,
    newCount: 1,
    duplicateCount: 0,
    changedCount: 0,
    invalidCount: 1,
    relocatedCount: 0,
    unsupportedFields: ['LocalForward'],
    keyPathsPresent: 0,
    keyPathsMissing: 0,
    needsKey: 0,
    invalid: [{ kind: 'host', index: 0, reason: 'cloud: it needs a ProxyCommand' }],
    items: [],
    itemsTruncated: false,
  } as unknown as ImportPreview;

  it('reads the default file, shows the preview and imports through the same path', async () => {
    const m = mountApp({ connections: [] });
    const ssh = (m.backend as unknown as { ssh: MockSsh }).ssh;
    await screen.findByRole('tree');
    act(() => openSettings('data'));
    fireEvent.click(await screen.findByRole('button', { name: 'Import from ~/.ssh/config' }));
    const dialog = await screen.findByRole('dialog', { name: 'Import from SSH config' });
    ssh.portability.nextImport = preview;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Read ~/.ssh/config' }));
    expect(await screen.findByText(/cloud: it needs a ProxyCommand/)).toBeTruthy();
    expect(screen.queryByText(/format version/)).toBeNull();
    expect(ssh.portability.sshConfigPicks).toEqual([false]);
    expect(ssh.portability.imports).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Import 1 profile' }));
    await waitFor(() => expect(ssh.portability.imports[0]?.token).toBe('ssh-1'));
  });
});

describe('the sidebar toggle', () => {
  it('is one button: in the panel header while it is open, in the tab bar while it is not', async () => {
    mountApp({ connections: [conn('a', 'alpha')] });
    await screen.findByRole('tree');
    const button = () => screen.getByRole('button', { name: 'Toggle sidebar' });
    expect(button().closest('.sidebar-header')?.firstElementChild).toBe(button());
    fireEvent.click(button());
    await waitFor(() => expect(screen.queryByRole('tree')).toBeNull());
    expect(button().closest('.tabbar')).toBeTruthy();
    fireEvent.click(button());
    await screen.findByRole('tree');
    expect(button().closest('.sidebar-header')).toBeTruthy();
  });
});
