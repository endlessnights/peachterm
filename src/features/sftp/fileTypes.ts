// Copyright 2026 Bakhti Baymukhamedov
// SPDX-License-Identifier: Apache-2.0

// What kind of file is this, judging by its name only? Pure and offline: nothing
// is read from the server, and a name can never change what PeachTerm does with
// a file; it only picks an icon and a colour.

import type { IconName } from '../../components/Icon';
import type { RemoteEntry } from '../../shared/types';
import { isDir } from './model';

export type FileTone =
  | 'dir'
  | 'code'
  | 'web'
  | 'script'
  | 'data'
  | 'config'
  | 'doc'
  | 'image'
  | 'media'
  | 'archive'
  | 'key'
  | 'secret'
  | 'link'
  | 'plain';

export interface FileLook {
  icon: IconName;
  tone: FileTone;
}

const byExtension: Record<string, FileLook> = {};
const add = (look: FileLook, ...extensions: string[]) =>
  extensions.forEach((e) => (byExtension[e] = look));

add(
  { icon: 'code', tone: 'code' },
  'js',
  'mjs',
  'cjs',
  'jsx',
  'ts',
  'tsx',
  'py',
  'rs',
  'go',
  'java',
  'kt',
  'c',
  'h',
  'cc',
  'cpp',
  'hpp',
  'cs',
  'rb',
  'php',
  'swift',
  'lua',
  'pl',
  'r',
  'scala',
  'dart',
  'zig',
);
add({ icon: 'code', tone: 'web' }, 'html', 'htm', 'css', 'scss', 'sass', 'less', 'vue', 'svelte');
add(
  { icon: 'terminal', tone: 'script' },
  'sh',
  'bash',
  'zsh',
  'fish',
  'ps1',
  'bat',
  'cmd',
  'service',
);
add({ icon: 'data', tone: 'data' }, 'json', 'jsonc', 'xml', 'csv', 'tsv', 'sql', 'ndjson');
add({ icon: 'database', tone: 'data' }, 'db', 'sqlite', 'sqlite3', 'mdb', 'rdb');
add(
  { icon: 'settings', tone: 'config' },
  'yaml',
  'yml',
  'toml',
  'ini',
  'conf',
  'cfg',
  'cnf',
  'properties',
  'env',
  'editorconfig',
  'rc',
);
add(
  { icon: 'notes', tone: 'doc' },
  'md',
  'markdown',
  'txt',
  'rst',
  'log',
  'pdf',
  'doc',
  'docx',
  'odt',
  'rtf',
  'xls',
  'xlsx',
  'ods',
  'ppt',
  'pptx',
);
add(
  { icon: 'image', tone: 'image' },
  'png',
  'jpg',
  'jpeg',
  'gif',
  'svg',
  'webp',
  'bmp',
  'ico',
  'tif',
  'tiff',
  'avif',
);
add(
  { icon: 'media', tone: 'media' },
  'mp3',
  'wav',
  'flac',
  'ogg',
  'm4a',
  'mp4',
  'mkv',
  'avi',
  'mov',
  'webm',
);
add(
  { icon: 'archive', tone: 'archive' },
  'zip',
  'tar',
  'gz',
  'tgz',
  'bz2',
  'xz',
  'zst',
  '7z',
  'rar',
  'deb',
  'rpm',
  'iso',
  'img',
  'jar',
  'war',
);
add(
  { icon: 'key', tone: 'key' },
  'pem',
  'key',
  'crt',
  'cer',
  'pub',
  'p12',
  'pfx',
  'gpg',
  'asc',
  'ppk',
);
add({ icon: 'lock', tone: 'secret' }, 'lock', 'kdbx', 'enc');

/** Whole names that say more than their extension. Compared in lower case. */
const byName: Record<string, FileLook> = {
  dockerfile: { icon: 'server', tone: 'config' },
  'docker-compose.yml': { icon: 'server', tone: 'config' },
  'docker-compose.yaml': { icon: 'server', tone: 'config' },
  'compose.yml': { icon: 'server', tone: 'config' },
  'compose.yaml': { icon: 'server', tone: 'config' },
  makefile: { icon: 'terminal', tone: 'script' },
  'package.json': { icon: 'data', tone: 'config' },
  'package-lock.json': { icon: 'lock', tone: 'secret' },
  'pnpm-lock.yaml': { icon: 'lock', tone: 'secret' },
  'yarn.lock': { icon: 'lock', tone: 'secret' },
  'cargo.lock': { icon: 'lock', tone: 'secret' },
  '.env': { icon: 'lock', tone: 'secret' },
  '.gitignore': { icon: 'settings', tone: 'config' },
  '.gitattributes': { icon: 'settings', tone: 'config' },
  '.dockerignore': { icon: 'settings', tone: 'config' },
  authorized_keys: { icon: 'key', tone: 'key' },
  known_hosts: { icon: 'key', tone: 'key' },
  id_rsa: { icon: 'key', tone: 'secret' },
  id_ed25519: { icon: 'key', tone: 'secret' },
  id_ecdsa: { icon: 'key', tone: 'secret' },
  readme: { icon: 'notes', tone: 'doc' },
  license: { icon: 'notes', tone: 'doc' },
  changelog: { icon: 'notes', tone: 'doc' },
  crontab: { icon: 'settings', tone: 'config' },
};

const PLAIN: FileLook = { icon: 'file', tone: 'plain' };

/** Last extension without the dot, lower case; hidden files like `.bashrc` have none. */
export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

export function fileLook(
  entry: Pick<RemoteEntry, 'name' | 'kind' | 'targetIsDir' | 'mode'>,
): FileLook {
  if (isDir(entry)) return { icon: 'folder', tone: 'dir' };
  if (entry.kind === 'symlink') return { icon: 'symlink', tone: 'link' };
  const name = entry.name.toLowerCase();
  const exact = byName[name] ?? byName[name.replace(/\.[^.]*$/, '')];
  if (exact) return exact;
  // `.env.production`, `.env.local` ...
  if (name.startsWith('.env')) return byName['.env']!;
  const byExt = byExtension[extensionOf(name)];
  if (byExt) return byExt;
  // dotfiles such as .bashrc, .vimrc, .profile are configuration
  if (name.startsWith('.')) return { icon: 'settings', tone: 'config' };
  // an owner-executable regular file with no known type is most likely a program
  if (entry.kind === 'file' && entry.mode !== null && (entry.mode & 0o100) !== 0) {
    return { icon: 'terminal', tone: 'script' };
  }
  return PLAIN;
}
