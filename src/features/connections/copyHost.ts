// Copyright 2026 Bakhti Baymukhamedov
// SPDX-License-Identifier: Apache-2.0

import { notify, reportError } from '../../components/Toasts';
import { i18n } from '../../i18n';

/**
 * Copy a saved connection's host / IP address to the clipboard. Shared by the
 * sidebar and the tab context menus so the behaviour lives in one place.
 */
export async function copyHost(host: string): Promise<void> {
  try {
    if (!navigator.clipboard) throw new Error('clipboard unavailable');
    await navigator.clipboard.writeText(host);
    notify(i18n.t('clipboard.copied', { host }));
  } catch {
    reportError({ code: 'clipboard', message: i18n.t('clipboard.failed') });
  }
}
