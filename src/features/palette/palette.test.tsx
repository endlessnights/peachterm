// Copyright 2026 Bakhti Baymukhamedov
// SPDX-License-Identifier: Apache-2.0

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { __setBackendForTests } from '../../shared/ipc';
import type { MockSsh } from '../../shared/mockBackend';
import { conn, mountApp, press } from '../../test/appHarness';
import { useTabs } from '../sessions/store';
import { filterEntries, otherLayout, rank } from './search';

afterEach(() => __setBackendForTests(null));

describe('palette search', () => {
  it('needs every word, prefers the start of the name, then word starts, then details', () => {
    expect(rank('pve', 'pve1')).toBeLessThan(rank('pve', 'old-pve')!);
    expect(rank('pve', 'old-pve')).toBeLessThan(rank('pve', 'oldpve')!);
    expect(rank('pve', 'oldpve')).toBeLessThan(rank('pve', 'box', 'root@pve.lan')!);
    expect(rank('pve prod', 'pve1', 'Prod / EU')).not.toBeNull();
    expect(rank('pve nope', 'pve1', 'Prod / EU')).toBeNull();
    expect(rank('', 'anything')).toBe(0);
  });

  it('understands a query typed in the wrong keyboard layout, after exact matches', () => {
    expect(otherLayout('зму')).toBe('pve');
    expect(filterEntries('зму', [{ title: 'pve1' }, { title: 'зму' }]).map((e) => e.title)).toEqual(
      ['зму', 'pve1'],
    );
    expect(rank('ghjl', 'Прод')).not.toBeNull();
  });
});

describe('command palette', () => {
  const mount = async () => {
    const m = mountApp({
      connections: [
        conn('a', 'alpha'),
        conn('p', 'pve1', { host: '10.0.0.10', production: true }),
        conn('q', 'pve2'),
      ],
    });
    await screen.findByRole('tree');
    return (m.backend as unknown as { ssh: MockSsh }).ssh;
  };
  const openPalette = async () => {
    act(() => {
      press({ code: 'KeyK', key: 'k', ctrlKey: true });
    });
    return screen.findByRole('dialog', { name: 'Command palette' });
  };
  const type = (dialog: HTMLElement, value: string) =>
    fireEvent.change(within(dialog).getByRole('combobox'), { target: { value } });
  const options = (dialog: HTMLElement) =>
    within(dialog)
      .queryAllByRole('option')
      .map((o) => o.querySelector('.palette-title')?.textContent);

  it('Ctrl+K, a few letters and Enter open a session', async () => {
    const ssh = await mount();
    const dialog = await openPalette();
    expect(document.activeElement).toBe(within(dialog).getByRole('combobox'));
    type(dialog, 'pve');
    expect(options(dialog)).toEqual(['pve1', 'pve2']);
    expect(within(dialog).getByText('PROD')).toBeTruthy();
    fireEvent.keyDown(within(dialog).getByRole('combobox'), { key: 'ArrowDown' });
    fireEvent.keyDown(within(dialog).getByRole('combobox'), { key: 'Enter' });
    await waitFor(() => expect(ssh.opens.map((o) => o.connectionId)).toEqual(['q']));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('switches to an open tab, runs commands and closes with Escape', async () => {
    const ssh = await mount();
    let dialog = await openPalette();
    type(dialog, 'alpha');
    fireEvent.click(within(dialog).getByRole('option'));
    await waitFor(() => expect(ssh.opens).toHaveLength(1));
    dialog = await openPalette();
    type(dialog, 'pve1');
    fireEvent.keyDown(within(dialog).getByRole('combobox'), { key: 'Enter' });
    await waitFor(() => expect(ssh.opens).toHaveLength(2));
    const first = useTabs.getState().tabs[0]!.id;

    dialog = await openPalette();
    expect(options(dialog)[0]).toBe('alpha'); // the other open tab comes first
    fireEvent.keyDown(within(dialog).getByRole('combobox'), { key: 'Enter' });
    expect(useTabs.getState().activeId).toBe(first);
    expect(ssh.opens).toHaveLength(2); // switched, not connected again

    dialog = await openPalette();
    type(dialog, 'ssh/config');
    fireEvent.keyDown(within(dialog).getByRole('combobox'), { key: 'Enter' });
    expect(await screen.findByRole('dialog', { name: 'Import from SSH config' })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

    dialog = await openPalette();
    type(dialog, 'no such thing');
    expect(within(dialog).getByText('Nothing found')).toBeTruthy();
    fireEvent.keyDown(within(dialog).getByRole('combobox'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('inside a terminal Ctrl+K stays with the shell; Ctrl+Shift+K opens the palette', async () => {
    const ssh = await mount();
    fireEvent.doubleClick(within(screen.getByRole('tree')).getByText('alpha'));
    await waitFor(() => expect(ssh.opens).toHaveLength(1));
    const terminal = document.querySelector('[data-terminal]')!;
    fireEvent.keyDown(terminal, { code: 'KeyK', key: 'k', ctrlKey: true });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.keyDown(terminal, { code: 'KeyK', key: 'K', ctrlKey: true, shiftKey: true });
    expect(await screen.findByRole('dialog', { name: 'Command palette' })).toBeTruthy();
  });
});
