// Copyright 2026 Bakhti Baymukhamedov
// SPDX-License-Identifier: Apache-2.0

// Pasting into a server the user marked as production. A line break in the
// clipboard is a command that runs at once, so such a paste asks first.

import { useDialogs } from '../../app/dialogs';
import type { Uuid } from '../../shared/types';
import { useConnections } from '../connections/store';

export const isProduction = (connectionId: Uuid): boolean =>
  !!useConnections.getState().tree.connections.find((c) => c.id === connectionId)?.production;

export const runsAtOnce = (text: string): boolean => /[\r\n]/.test(text);

/** Paste now, or after the user confirmed it. Returns whether it asked. */
export function guardedPaste(
  connectionId: Uuid,
  title: string,
  text: string,
  paste: (text: string) => void,
): boolean {
  if (!runsAtOnce(text) || !isProduction(connectionId)) {
    paste(text);
    return false;
  }
  useDialogs.getState().open({ kind: 'pasteGuard', title, text, onPaste: () => paste(text) });
  return true;
}
