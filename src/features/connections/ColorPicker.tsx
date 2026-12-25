// Copyright 2026 Bakhti Baymukhamedov
// SPDX-License-Identifier: Apache-2.0

import { useTranslation } from 'react-i18next';
import { Dialog } from '../../components/Dialog';
import { reportError } from '../../components/Toasts';
import type { ItemColor, ItemRef } from '../../shared/types';
import { ITEM_COLORS, commonColor } from './colors';
import { useConnections } from './store';

/** `value` undefined = the chosen items have different colours. */
export function ColorPicker({
  value,
  onPick,
}: {
  value: ItemColor | null | undefined;
  onPick: (color: ItemColor | null) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="swatches" role="group" aria-label={t('conn.color.title')}>
      {[null, ...ITEM_COLORS].map((color) => (
        <button
          key={color ?? 'none'}
          type="button"
          className="swatch item-swatch"
          data-color={color ?? undefined}
          aria-pressed={value === color}
          aria-label={t(`conn.color.${color ?? 'none'}`)}
          title={t(`conn.color.${color ?? 'none'}`)}
          data-autofocus={value === color || undefined}
          onClick={() => onPick(color)}
        />
      ))}
    </div>
  );
}

/** Colour for any mix of connections and folders; a click applies and closes. */
export function ColorDialog({ items, onClose }: { items: ItemRef[]; onClose: () => void }) {
  const { t } = useTranslation();
  const value = useConnections((s) => commonColor(s.tree, items));
  const pick = (color: ItemColor | null) =>
    void useConnections.getState().setColor(items, color).then(onClose, reportError);
  return (
    <Dialog
      title={t('conn.color.title')}
      onClose={onClose}
      footer={
        <button className="btn" onClick={onClose}>
          {t('common.cancel')}
        </button>
      }
    >
      <div className="dialog-body">
        <ColorPicker value={value} onPick={pick} />
        <div className="hint">{t('conn.color.hint')}</div>
      </div>
    </Dialog>
  );
}
