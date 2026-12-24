// Copyright 2026 Bakhti Baymukhamedov
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import type { RemoteEntry } from '../../shared/types';
import { extensionOf, fileLook } from './fileTypes';

const file = (name: string, extra: Partial<RemoteEntry> = {}): RemoteEntry =>
  ({
    name,
    path: `/x/${name}`,
    kind: 'file',
    targetIsDir: false,
    size: 1,
    modified: null,
    mode: 0o644,
    ...extra,
  }) as RemoteEntry;

const look = (name: string, extra?: Partial<RemoteEntry>) => {
  const l = fileLook(file(name, extra));
  return `${l.icon}/${l.tone}`;
};

describe('file type look', () => {
  it('recognises the common kinds by extension, case-insensitively', () => {
    expect(look('main.rs')).toBe('code/code');
    expect(look('App.TSX')).toBe('code/code');
    expect(look('index.html')).toBe('code/web');
    expect(look('deploy.sh')).toBe('terminal/script');
    expect(look('data.json')).toBe('data/data');
    expect(look('dump.sqlite')).toBe('database/data');
    expect(look('compose.yml')).toBe('server/config');
    expect(look('settings.toml')).toBe('settings/config');
    expect(look('README.md')).toBe('notes/doc');
    expect(look('logo.png')).toBe('image/image');
    expect(look('song.mp3')).toBe('media/media');
    expect(look('backup.tar.gz')).toBe('archive/archive');
    expect(look('server.pem')).toBe('key/key');
  });

  it('knows well-known names that have no useful extension', () => {
    expect(look('Dockerfile')).toBe('server/config');
    expect(look('Makefile')).toBe('terminal/script');
    expect(look('LICENSE')).toBe('notes/doc');
    expect(look('pnpm-lock.yaml')).toBe('lock/secret');
    expect(look('id_ed25519')).toBe('key/secret');
    expect(look('authorized_keys')).toBe('key/key');
  });

  it('treats environment files and dotfiles as configuration or secrets', () => {
    expect(look('.env')).toBe('lock/secret');
    expect(look('.env.production')).toBe('lock/secret');
    expect(look('.bashrc')).toBe('settings/config');
    expect(look('.profile')).toBe('settings/config');
  });

  it('folders, folder symlinks and symlinks are told apart', () => {
    expect(fileLook(file('etc', { kind: 'directory' }))).toEqual({ icon: 'folder', tone: 'dir' });
    expect(fileLook(file('link', { kind: 'symlink', targetIsDir: true }))).toEqual({
      icon: 'folder',
      tone: 'dir',
    });
    expect(fileLook(file('link', { kind: 'symlink' }))).toEqual({ icon: 'symlink', tone: 'link' });
  });

  it('an unknown file is a plain file; an unknown executable is a program', () => {
    expect(look('mystery')).toBe('file/plain');
    expect(look('mystery.zzz')).toBe('file/plain');
    expect(look('run-me', { mode: 0o755 })).toBe('terminal/script');
    expect(look('run-me', { mode: null })).toBe('file/plain');
  });

  it('names only: nothing about the content or the path changes the result', () => {
    expect(look('a.JS')).toBe(look('b.js'));
    expect(extensionOf('.bashrc')).toBe('');
    expect(extensionOf('archive.tar.GZ')).toBe('gz');
    expect(extensionOf('noext')).toBe('');
  });
});
