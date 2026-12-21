// Copyright 2026 Bakhti Baymukhamedov
// SPDX-License-Identifier: Apache-2.0

import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '../../components/Icon';

/**
 * The Files | Notes switch in the dock header. It shows icon + text while the
 * labels fit in the panel's real width and falls back to centred icons (with a
 * tooltip) when they do not. The decision compares the width the labelled
 * switch *would* need (measured on a hidden probe, so it follows the current
 * language) with the width the header actually gives it; a ResizeObserver
 * re-checks whenever the panel is resized.
 */
export function PanelSwitch({
  showNotes,
  onSelect,
}: {
  showNotes: boolean;
  onSelect: (view: 'files' | 'notes') => void;
}) {
  const { t, i18n } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);

  useLayoutEffect(() => {
    const measure = () => {
      const available = box.current?.clientWidth ?? 0;
      const needed = probe.current?.offsetWidth ?? 0;
      // Unmeasurable (hidden, no layout): keep the full labels.
      setCompact(available > 0 && needed > available);
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (box.current) observer.observe(box.current);
    return () => observer.disconnect();
  }, [i18n.language]);

  const items = [
    { view: 'files' as const, icon: 'folder' as const, label: t('sftp.dock.files') },
    { view: 'notes' as const, icon: 'notes' as const, label: t('sftp.dock.notes') },
  ];
  return (
    <div className="sftp-switch-box" ref={box} data-compact={compact || undefined}>
      <div className="segmented sftp-switch" role="group" aria-label={t('sftp.dock.panel')}>
        {items.map((item) => (
          <button
            key={item.view}
            type="button"
            aria-pressed={item.view === 'notes' ? showNotes : !showNotes}
            aria-label={compact ? item.label : undefined}
            title={compact ? item.label : undefined}
            onClick={() => onSelect(item.view)}
          >
            <Icon name={item.icon} size={14} />
            {!compact && <span className="sftp-switch-label">{item.label}</span>}
          </button>
        ))}
      </div>
      {/* Hidden: how wide the labelled switch needs to be. */}
      <div className="segmented sftp-switch-probe" aria-hidden="true" ref={probe}>
        {items.map((item) => (
          <span className="seg-probe" key={item.view}>
            <Icon name={item.icon} size={14} />
            <span className="sftp-switch-label">{item.label}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
