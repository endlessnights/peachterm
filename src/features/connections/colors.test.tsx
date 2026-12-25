// Copyright 2026 Bakhti Baymukhamedov
// SPDX-License-Identifier: Apache-2.0

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { openConnectionEditor } from '../../app/dialogs';
import { __setBackendForTests } from '../../shared/ipc';
import type { Folder } from '../../shared/types';
import { conn, mountApp } from '../../test/appHarness';
import { useTabs } from '../sessions/store';
import { shownColor } from './colors';
import { useConnections } from './store';

afterEach(() => __setBackendForTests(null));

const folder = (id: string, parentId: string | null, extra: Partial<Folder> = {}): Folder => ({
  id,
  name: id,
  parentId,
  expanded: true,
  sortOrder: 0,
  ...extra,
});
const rowOf = (name: string) =>
  screen.getByText(name, { selector: '.row-label' }).closest<HTMLElement>('.tree-row')!;
const stripe = (name: string) =>
  rowOf(name).querySelector<HTMLElement>('.row-color')?.dataset.color ?? null;
const menuItem = async (name: string) => {
  fireEvent.contextMenu(rowOf(name));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Color…' }));
  return screen.findByRole('dialog', { name: 'Color' });
};

describe('own colours', () => {
  it('resolves to the own colour, then the nearest coloured folder, and survives a cycle', () => {
    const folders = [
      folder('top', null, { color: 'blue' }),
      folder('mid', 'top'),
      folder('low', 'mid', { color: 'pink' }),
      folder('x', 'y'),
      folder('y', 'x'),
    ];
    expect(shownColor(folders, 'green', 'low')).toBe('green');
    expect(shownColor(folders, null, 'low')).toBe('pink');
    expect(shownColor(folders, null, 'mid')).toBe('blue');
    expect(shownColor(folders, null, 'x')).toBeUndefined();
    expect(shownColor(folders, null, null)).toBeUndefined();
  });

  it('a folder colour reaches its connections and their tabs; nothing is drawn without one', async () => {
    mountApp({
      folders: [folder('ops', null)],
      connections: [conn('a', 'alpha', { folderId: 'ops' }), conn('b', 'beta')],
    });
    await screen.findByRole('tree');
    fireEvent.doubleClick(rowOf('alpha'));
    await waitFor(() => expect(useTabs.getState().tabs).toHaveLength(1));
    expect(document.querySelector('.row-color, .tab-color')).toBeNull();

    const dialog = await menuItem('ops');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Teal' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect([stripe('ops'), stripe('alpha'), stripe('beta')]).toEqual(['teal', 'teal', null]);
    expect(document.querySelector<HTMLElement>('.tab .tab-color')!.dataset.color).toBe('teal');

    // collapsing sends the folder without a colour command: it must keep it
    await act(() => useConnections.getState().toggleFolder('ops'));
    await act(() => useConnections.getState().refresh());
    expect(stripe('ops')).toBe('teal');
  });

  it('comes after Edit in the menu of a connection', async () => {
    mountApp({ connections: [conn('a', 'alpha')] });
    await screen.findByRole('tree');
    fireEvent.contextMenu(rowOf('alpha'));
    const labels = (await screen.findAllByRole('menuitem')).map((x) => x.textContent ?? '');
    const at = (text: string) => labels.findIndex((l) => l.startsWith(text));
    expect([at('Edit'), at('Color')]).toEqual([at('Rename') + 1, at('Rename') + 2]);
  });

  it('the editor sets and removes the own colour', async () => {
    mountApp({ connections: [conn('a', 'alpha')] });
    await screen.findByRole('tree');
    const pick = async (name: string) => {
      act(() => openConnectionEditor(useConnections.getState().tree.connections[0]!));
      const dialog = await screen.findByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name }));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    };
    await pick('Violet');
    expect(stripe('alpha')).toBe('violet');
    await pick('No color');
    expect(stripe('alpha')).toBeNull();
  });

  it('colours a multi-selection in one go', async () => {
    mountApp({ connections: [conn('a', 'alpha', { color: 'gray' }), conn('b', 'beta')] });
    await screen.findByRole('tree');
    act(() => useConnections.getState().setSelection(['c:a', 'c:b'], 'c:a', 'c:a'));
    const dialog = await menuItem('alpha');
    // they differ, so nothing is shown as the current choice
    expect(within(dialog).queryByRole('button', { pressed: true })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Orange' }));
    await waitFor(() => expect([stripe('alpha'), stripe('beta')]).toEqual(['orange', 'orange']));
  });
});
