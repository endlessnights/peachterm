// Copyright 2026 Bakhti Baymukhamedov
// SPDX-License-Identifier: Apache-2.0

import { Trans, useTranslation } from 'react-i18next';
import { Dialog } from '../../components/Dialog';

const MAX_LINES = 12;

/** "Several lines are about to run on production." Cancel has the focus. */
export function PasteGuardDialog({
  title,
  text,
  onPaste,
  onClose,
}: {
  title: string;
  text: string;
  onPaste: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
  return (
    <Dialog
      title={t('prod.pasteTitle')}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose} data-autofocus>
            {t('common.cancel')}
          </button>
          <button
            className="btn btn-danger"
            onClick={() => {
              onClose();
              onPaste();
            }}
          >
            {t('prod.paste')}
          </button>
        </>
      }
    >
      <div className="dialog-body">
        <p>
          <Trans
            i18nKey="prod.pasteBody"
            values={{ name: title, lines: lines.length }}
            components={{ strong: <strong /> }}
          />
        </p>
        <pre className="paste-preview">
          {lines.slice(0, MAX_LINES).join('\n')}
          {lines.length > MAX_LINES && '\n…'}
        </pre>
      </div>
    </Dialog>
  );
}
