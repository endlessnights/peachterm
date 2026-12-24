// Copyright 2026 Bakhti Baymukhamedov
// SPDX-License-Identifier: Apache-2.0

import { useTranslation } from 'react-i18next';
import { toggleSidebar } from '../../app/commands';
import { Icon } from '../../components/Icon';
import { useShortcutLabel } from '../settings/shortcutState';
import { useSettings } from '../settings/store';

/**
 * Show / hide the connections panel. It sits in the panel's header while that is
 * open and in the tab bar while it is not, at the same place on screen, so it
 * does not move when it is clicked.
 */
export function SidebarToggle() {
  const { t } = useTranslation();
  const key = useShortcutLabel('toggleSidebar');
  const visible = useSettings((s) => s.settings.ui.sidebarVisible);
  return (
    <button
      className="icon-btn"
      aria-pressed={visible}
      aria-label={t('tabs.toggleSidebar')}
      title={t('tabs.toggleSidebarKey', { key })}
      onClick={toggleSidebar}
    >
      <Icon name="sidebar" />
    </button>
  );
}
