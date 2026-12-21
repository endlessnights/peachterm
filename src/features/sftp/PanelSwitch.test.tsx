// Copyright 2026 Bakhti Baymukhamedov
// SPDX-License-Identifier: Apache-2.0

import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../../i18n';
import { PanelSwitch } from './PanelSwitch';

// jsdom has no layout: give the box a width we control and make the hidden probe's
// width depend on the label text (7px per character plus icons and padding), the
// way a real font does, so the language really matters.
let boxWidth = 400;
let observers: (() => void)[] = [];
const proto = HTMLElement.prototype;
const original = {
  clientWidth: Object.getOwnPropertyDescriptor(proto, 'clientWidth'),
  offsetWidth: Object.getOwnPropertyDescriptor(proto, 'offsetWidth'),
};

beforeEach(() => {
  boxWidth = 400;
  observers = [];
  Object.defineProperty(proto, 'clientWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('sftp-switch-box') ? boxWidth : 0;
    },
  });
  Object.defineProperty(proto, 'offsetWidth', {
    configurable: true,
    get(this: HTMLElement) {
      if (!this.classList.contains('sftp-switch-probe')) return 0;
      const text = [...this.querySelectorAll('.sftp-switch-label')];
      return 8 + text.reduce((sum, el) => sum + 14 + 6 + 24 + (el.textContent?.length ?? 0) * 7, 0);
    },
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        observers.push(cb);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(async () => {
  if (original.clientWidth) Object.defineProperty(proto, 'clientWidth', original.clientWidth);
  if (original.offsetWidth) Object.defineProperty(proto, 'offsetWidth', original.offsetWidth);
  vi.unstubAllGlobals();
  await act(async () => {
    await i18n.changeLanguage('en');
  });
});

const resize = (width: number) => {
  boxWidth = width;
  act(() => observers.forEach((cb) => cb()));
};
const group = () => screen.getByRole('group', { name: 'Panel' });
const buttons = () => [...group().querySelectorAll('button')];
const box = () => document.querySelector('.sftp-switch-box') as HTMLElement;

describe('Files | Notes switch', () => {
  it('shows icon and text on a wide panel and keeps the existing design', () => {
    render(<PanelSwitch showNotes={false} onSelect={() => undefined} />);
    expect(buttons().map((b) => b.textContent)).toEqual(['Files', 'Notes']);
    expect(buttons().every((b) => b.querySelector('svg'))).toBe(true);
    expect(box().hasAttribute('data-compact')).toBe(false);
    expect(buttons().every((b) => !b.hasAttribute('title'))).toBe(true);
  });

  it('falls back to centred icons with tooltips on a narrow panel', () => {
    boxWidth = 80;
    render(<PanelSwitch showNotes={false} onSelect={() => undefined} />);
    expect(box().hasAttribute('data-compact')).toBe(true);
    expect(buttons().map((b) => b.textContent)).toEqual(['', '']); // no text
    expect(buttons().map((b) => b.title)).toEqual(['Files', 'Notes']);
    // the accessible names stay complete, so screen readers lose nothing
    expect(screen.getByRole('button', { name: 'Files' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Notes' })).toBeTruthy();
  });

  it('follows the panel width live in both directions', () => {
    render(<PanelSwitch showNotes={false} onSelect={() => undefined} />);
    resize(90);
    expect(box().hasAttribute('data-compact')).toBe(true);
    resize(300);
    expect(box().hasAttribute('data-compact')).toBe(false);
    expect(buttons().map((b) => b.textContent)).toEqual(['Files', 'Notes']);
    resize(0); // a hidden panel has no width to judge: keep the labels
    expect(box().hasAttribute('data-compact')).toBe(false);
  });

  it('still switches views and reports the current one in both modes', () => {
    const onSelect = vi.fn();
    const { rerender } = render(<PanelSwitch showNotes={false} onSelect={onSelect} />);
    expect(buttons()[0]!.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(buttons()[1]!);
    expect(onSelect).toHaveBeenLastCalledWith('notes');
    resize(60);
    rerender(<PanelSwitch showNotes onSelect={onSelect} />);
    expect(buttons()[1]!.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(buttons()[0]!);
    expect(onSelect).toHaveBeenLastCalledWith('files');
  });

  it('measures in the current language: longer labels switch to icons earlier', async () => {
    const labels: Record<string, [string, string]> = {};
    for (const lng of ['en', 'ru', 'de', 'fr', 'es', 'sr-Latn']) {
      await act(async () => {
        await i18n.changeLanguage(lng);
      });
      labels[lng] = [i18n.t('sftp.dock.files'), i18n.t('sftp.dock.notes')];
    }
    const width = (lng: string) => labels[lng]!.reduce((s, l) => s + 44 + l.length * 7, 8);
    const widths = Object.keys(labels).map((l) => width(l));
    expect(Math.max(...widths)).toBeGreaterThan(Math.min(...widths)); // languages do differ
    for (const lng of Object.keys(labels)) {
      await act(async () => {
        await i18n.changeLanguage(lng);
      });
      const { unmount } = render(<PanelSwitch showNotes={false} onSelect={() => undefined} />);
      resize(width(lng)); // exactly enough room: text stays
      expect(box().hasAttribute('data-compact'), `${lng} fits`).toBe(false);
      resize(width(lng) - 1); // one pixel short: icons only
      expect(box().hasAttribute('data-compact'), `${lng} compact`).toBe(true);
      unmount();
    }
  });
});
