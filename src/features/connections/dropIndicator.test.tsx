// Copyright 2026 Bakhti Baymukhamedov
// SPDX-License-Identifier: Apache-2.0

import { DndContext } from '@dnd-kit/core';
import { render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { conn } from '../../test/appHarness';
import { SidebarRow } from './SidebarRow';
import type { Row } from './tree';

const row = (depth: number): Row =>
  ({
    key: 'c:a',
    ref: { kind: 'connection', id: 'a' },
    parentId: null,
    depth,
    expanded: false,
    node: { kind: 'connection', connection: conn('a', 'alpha') },
  }) as unknown as Row;

const noop = () => undefined;
const mount = (
  depth: number,
  drop: { zone: 'before' | 'after' | 'into'; invalid: boolean } | null,
) =>
  render(
    <DndContext>
      <SidebarRow
        row={row(depth)}
        active={false}
        selected={false}
        count={0}
        status={undefined}
        renaming={false}
        dragDisabled={false}
        drop={drop}
        focusable
        onClick={noop}
        onDoubleClick={noop}
        onToggle={noop}
        onContextMenu={noop}
        onRename={async () => undefined}
        onCancelRename={noop}
      />
    </DndContext>,
  ).container.querySelector('.tree-row') as HTMLElement;

describe('drop indicator', () => {
  it('marks the row with the zone and the indentation the line should start at', () => {
    const el = mount(2, { zone: 'before', invalid: false });
    expect(el.dataset.drop).toBe('before');
    expect(el.style.getPropertyValue('--indent')).toBe('34px'); // 6 + 2 * 14
    expect(el.hasAttribute('data-drop-invalid')).toBe(false);
  });

  it('carries no marker when nothing is dragged over it, and flags invalid drops', () => {
    expect(mount(0, null).hasAttribute('data-drop')).toBe(false);
    expect(mount(0, { zone: 'after', invalid: true }).hasAttribute('data-drop-invalid')).toBe(true);
  });

  it('the stylesheet draws a 3px rounded line outside the layout flow', () => {
    const css = readFileSync(`${process.cwd()}/src/styles/layout.css`, 'utf8');
    expect(css).toMatch(/\.tree-row\[data-drop='before'\]::before/);
    expect(css).toMatch(/\.tree-row\[data-drop='after'\]::after/);
    expect(css).toMatch(/\.tree-root-drop\[data-over\]::before/);
    const rule = css.slice(
      css.indexOf("content: '';\n  position: absolute;\n  left: var(--indent"),
    );
    expect(rule).toContain('height: 3px');
    expect(rule).toContain('border-radius: 2px');
    expect(rule).toContain('pointer-events: none');
    expect(css).toMatch(/\.tree-row \{[^}]*position: relative/);
  });
});
