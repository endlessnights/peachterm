// Copyright 2026 Bakhti Baymukhamedov
// SPDX-License-Identifier: Apache-2.0

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { __setBackendForTests } from '../../shared/ipc';
import type { MockSsh } from '../../shared/mockBackend';
import { conn, mountApp } from '../../test/appHarness';
import { fakeTerminals } from '../../test/setup';
import { useTabs } from './store';
import { useTabActivity } from './tabActivity';

afterEach(() => {
  vi.restoreAllMocks();
  __setBackendForTests(null);
});

/** Two connected tabs; "beta" is active, "alpha" was left long ago. */
async function twoTabs() {
  const m = mountApp({ connections: [conn('a', 'alpha'), conn('b', 'beta')] });
  const ssh = (m.backend as unknown as { ssh: MockSsh }).ssh;
  const tree = await screen.findByRole('tree');
  for (const [i, name] of ['alpha', 'beta'].entries()) {
    fireEvent.doubleClick(within(tree).getByText(name));
    await waitFor(() => expect(ssh.opens).toHaveLength(i + 1));
    await waitFor(() => expect(useTabs.getState().tabs[i]?.status).toBe('connected'));
  }
  await waitFor(() => expect(fakeTerminals[1]!.written.join('')).toContain('mock shell ready'));
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 60_000);
  const print = (tab: number) =>
    act(() => ssh.emit(ssh.opens[tab]!.sessionId, { kind: 'data', data: btoa('x') } as never));
  const mark = (tab: number) =>
    document.querySelectorAll('.tab')[tab]!.querySelector<HTMLElement>('.tab-activity');
  return { ssh, print, mark, clock, now };
}

describe('activity in tabs that are not shown', () => {
  it('marks output of a background tab, never of the visible one, until it is opened', async () => {
    const { print, mark } = await twoTabs();
    print(1);
    expect(mark(1)).toBeNull();
    print(0);
    expect(mark(0)!.getAttribute('aria-label')).toBe('New output');
    act(() => useTabs.getState().activate(useTabs.getState().tabs[0]!.id));
    expect(mark(0)).toBeNull();
  });

  it('a bell outranks output and is not downgraded by later output', async () => {
    const { print, mark } = await twoTabs();
    print(0);
    act(() => fakeTerminals[0]!.bell());
    expect(mark(0)!.dataset.kind).toBe('bell');
    print(0);
    expect(mark(0)!.dataset.kind).toBe('bell');
    act(() => fakeTerminals[1]!.bell());
    expect(mark(1)).toBeNull();
  });

  it('a pane of a split counts as visible', async () => {
    const { print, mark } = await twoTabs();
    const [a, b] = useTabs.getState().tabs;
    act(() => {
      useTabs.getState().dropTab(a!.id, 'single', 'left');
      useTabs.getState().activate(b!.id);
    });
    print(0);
    expect(mark(0)).toBeNull();
  });

  it('ignores the tail of output right after leaving a tab', async () => {
    const { print, mark, clock, now } = await twoTabs();
    const [a, b] = useTabs.getState().tabs;
    act(() => useTabs.getState().activate(a!.id));
    act(() => useTabs.getState().activate(b!.id));
    clock.mockReturnValue(now + 60_200);
    print(0);
    expect(mark(0)).toBeNull();
    clock.mockReturnValue(now + 61_000);
    print(0);
    expect(mark(0)).toBeTruthy();
  });

  it('forgets a closed tab', async () => {
    const { print } = await twoTabs();
    print(0);
    expect(Object.keys(useTabActivity.getState().marks)).toHaveLength(1);
    act(() => useTabs.getState().closeTab(useTabs.getState().tabs[0]!.id));
    expect(useTabActivity.getState().marks).toEqual({});
  });
});
