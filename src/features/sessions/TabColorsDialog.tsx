// Copyright 2026 Bakhti Baymukhamedov
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useState } from 'react';
import { Dialog } from '../../components/Dialog';
import { useSettings } from '../settings/store';
import { PRESETS, PRESET_ORDER, effectivePreset } from '../terminal/palettes';
import { useTabs } from './store';
import { useTranslation } from 'react-i18next';

/**
 * Terminal colours for ONE tab. The choice changes nothing else: not the
 * application theme, not other tabs, not the connection, and the session keeps
 * running (only the xterm colours are swapped).
 */
export function TabColorsDialog({ tabId, onClose }: { tabId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const tab = useTabs((s) => s.tabs.find((t) => t.id === tabId));
  const setTabColors = useTabs((s) => s.setTabColors);
  const setColorPreview = useTabs((s) => s.setColorPreview);
  const appearance = useSettings((s) => s.settings.appearance);
  const [choice, setChoice] = useState<string | null>(tab?.colors ?? null);
  // Whatever way the dialog goes away, a temporary preview never outlives it.
  useEffect(() => () => useTabs.getState().setColorPreview(null), []);
  if (!tab) return null;
  const choose = (next: string | null) => {
    setChoice(next);
    // Preview only: this tab's colours on screen, nothing saved, nothing reconnected.
    setColorPreview({ tabId, colors: next });
  };
  const cancel = () => {
    setColorPreview(null);
    onClose();
  };
  const global = PRESETS[effectivePreset(appearance)].name;
  const apply = () => {
    setTabColors(tabId, choice);
    setColorPreview(null);
    onClose();
  };
  return (
    <Dialog
      title={t('tabColors.title')}
      onClose={cancel}
      footer={
        <>
          <button className="btn" onClick={cancel}>
            {t('common.cancel')}
          </button>
          <button className="btn btn-primary" onClick={apply}>
            {t('settings.ok')}
          </button>
        </>
      }
    >
      <div className="dialog-body">
        <p className="hint">{t('tabColors.hint', { title: tab.title })}</p>
        <div role="radiogroup" aria-label={t('tabColors.group')} className="radio-list">
          <label className="check">
            <input
              type="radio"
              name="tab-colors"
              checked={choice === null}
              onChange={() => choose(null)}
            />
            {t('tabColors.follow', { name: global })}
          </label>
          {PRESET_ORDER.map((id) => (
            <label className="check" key={id}>
              <input
                type="radio"
                name="tab-colors"
                checked={choice === id}
                onChange={() => choose(id)}
              />
              {PRESETS[id].name}
            </label>
          ))}
        </div>
      </div>
    </Dialog>
  );
}
