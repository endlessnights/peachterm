// Copyright 2026 Bakhti Baymukhamedov
// SPDX-License-Identifier: Apache-2.0

import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog } from '../../components/Dialog';
import { notify, reportError } from '../../components/Toasts';
import type { Uuid } from '../../shared/types';
import { useConnections } from '../connections/store';
import { folderPath } from '../connections/tree';
import { filterEntries } from '../palette/search';
import { useNotes } from './store';

/**
 * Bring a note to other saved connections, chosen from the bookmarks: as an
 * independent copy or as the same note. Nothing is overwritten: a replaced note
 * is only detached and stays under "Attach an existing note".
 */
export function CopyNoteDialog({
  noteId,
  title,
  connectionId,
  onClose,
}: {
  noteId: Uuid;
  title: string;
  /** Where the note is being viewed; not offered as a destination. */
  connectionId: Uuid;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const tree = useConnections((s) => s.tree);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Set<Uuid>>(new Set());
  const [share, setShare] = useState(false);
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);

  const options = useMemo(
    () =>
      tree.connections
        .filter((c) => c.id !== connectionId)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((c) => ({
          id: c.id,
          title: c.name,
          details: [c.host, c.folderId ? folderPath(tree.folders, c.folderId) : '']
            .filter(Boolean)
            .join(' · '),
        })),
    [tree, connectionId],
  );
  const shown = filterEntries(query, options);

  const toggle = (id: Uuid) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const submit = async () => {
    setBusy(true);
    try {
      const result = await useNotes.getState().copyTo(noteId, [...picked], share, replace);
      notify(
        result.replaced > 0
          ? t('notes.copyTo.doneReplaced', { n: result.copied, old: result.replaced })
          : t('notes.copyTo.done', { n: result.copied }),
      );
      onClose();
    } catch (e) {
      reportError(e);
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={t('notes.copyTo.title', { title })}
      onClose={onClose}
      persistent
      footer={
        <>
          <button className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            className="btn btn-primary"
            disabled={picked.size === 0 || busy}
            onClick={() => void submit()}
          >
            {t(share ? 'notes.copyTo.submitShare' : 'notes.copyTo.submit')}
          </button>
        </>
      }
    >
      <div className="dialog-body">
        <input
          className="input"
          type="search"
          value={query}
          placeholder={t('conn.searchPlaceholder')}
          aria-label={t('conn.searchAria')}
          onChange={(e) => setQuery(e.target.value)}
          data-autofocus
        />
        <div className="preview-table" role="group" aria-label={t('notes.copyTo.targets')}>
          {shown.map((o) => (
            <label className="check preview-row" key={o.id}>
              <input type="checkbox" checked={picked.has(o.id)} onChange={() => toggle(o.id)} />
              <span className="preview-main">
                <strong>{o.title}</strong>
                <span className="hint">{o.details}</span>
              </span>
            </label>
          ))}
          {shown.length === 0 && <div className="palette-empty">{t('palette.empty')}</div>}
        </div>
        <div role="radiogroup" aria-label={t('notes.copyTo.how')} className="radio-list">
          <label className="check">
            <input
              type="radio"
              name="copy-mode"
              checked={!share}
              onChange={() => setShare(false)}
            />
            {t('notes.copyTo.separate')}
          </label>
          <label className="check">
            <input type="radio" name="copy-mode" checked={share} onChange={() => setShare(true)} />
            {t('notes.copyTo.shared')}
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
          {t('notes.copyTo.replace')}
        </label>
        <div className="hint">{t('notes.copyTo.replaceHint')}</div>
      </div>
    </Dialog>
  );
}
