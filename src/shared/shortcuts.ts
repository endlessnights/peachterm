// Copyright 2026 Bakhti Baymukhamedov
// SPDX-License-Identifier: Apache-2.0

// Keyboard shortcut model: accelerator parsing, event matching, formatting and
// validation. Actions, defaults and reserved combinations live in
// shortcutDefaults.json, which the Rust backend reads too (it re-validates
// everything on save).
//
// Accelerator syntax: `Mod` (Ctrl on Windows/Linux, Cmd on macOS), `Ctrl`,
// `Alt`, `Shift`, `Meta`, then a key, joined by `+`, e.g. `Mod+Shift+L`, `F2`.
// Keys are matched by physical position (`KeyboardEvent.code`), so shortcuts
// keep working on non-Latin keyboard layouts.

import { t as tr } from '../i18n';
import definitions from './shortcutDefaults.json';

export type ActionId =
  | 'commandPalette'
  | 'newTab'
  | 'newConnection'
  | 'closeTab'
  | 'openSettings'
  | 'toggleSidebar'
  | 'searchConnections'
  | 'terminalSearch'
  | 'rename'
  | 'lockApp'
  | 'nextTab'
  | 'prevTab'
  | 'duplicateTab'
  | 'splitVertical'
  | 'splitHorizontal'
  | 'toggleSplitOrientation'
  | 'focusNextPane'
  | 'unsplit'
  | 'explainSelection';

export const ACTION_IDS = definitions.actions.map((a) => a.id) as ActionId[];

/** Localized action names; read lazily so a language switch shows at once. */
export const ACTION_LABELS = Object.defineProperties(
  {} as Record<ActionId, string>,
  Object.fromEntries(
    ACTION_IDS.map((id) => [id, { enumerable: true, get: () => tr(`keys.action.${id}`) }]),
  ),
);

export const DEFAULT_BINDINGS: Record<ActionId, string> = Object.fromEntries(
  definitions.actions.map((a) => [a.id, a.default]),
) as Record<ActionId, string>;

export const isMac = (): boolean =>
  typeof navigator !== 'undefined' &&
  /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

export interface Combo {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
  key: string;
}

const NAMED_KEYS = [
  'Tab',
  'Enter',
  'Escape',
  'Space',
  'Backspace',
  'Delete',
  'Insert',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
];
const PUNCTUATION = ",./;'[]\\-=`";
const CODE_PUNCTUATION: Record<string, string> = {
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
};

const isFunctionKey = (key: string, max = 24) => {
  const m = /^F(\d{1,2})$/.exec(key);
  return !!m && Number(m[1]) >= 1 && Number(m[1]) <= max;
};

function keyIsValid(key: string): boolean {
  if (key.length === 1) return /[A-Z0-9]/.test(key) || PUNCTUATION.includes(key);
  return NAMED_KEYS.includes(key) || isFunctionKey(key);
}

export type ParseResult =
  { ok: true; combo: Combo; canonical: string } | { ok: false; error: string };

export function parseAccelerator(accel: string, mac = isMac()): ParseResult {
  const parts = accel.split('+');
  const key = parts[parts.length - 1] ?? '';
  const modifiers = parts.slice(0, -1);
  if (!keyIsValid(key)) return { ok: false, error: tr('keys.err.key', { key }) };
  const on = { Mod: false, Ctrl: false, Alt: false, Shift: false, Meta: false };
  for (const m of modifiers) {
    if (!(m in on)) return { ok: false, error: tr('keys.err.modifier', { key: m }) };
    if (on[m as keyof typeof on]) return { ok: false, error: tr('keys.err.repeated') };
    on[m as keyof typeof on] = true;
  }
  if (modifiers.length === 0 && !isFunctionKey(key, 12)) {
    return { ok: false, error: tr('keys.err.needsModifier') };
  }
  const canonical = [
    ...(['Mod', 'Ctrl', 'Alt', 'Shift', 'Meta'] as const).filter((m) => on[m]),
    key,
  ].join('+');
  return {
    ok: true,
    canonical,
    combo: {
      ctrl: on.Ctrl || (on.Mod && !mac),
      meta: on.Meta || (on.Mod && mac),
      alt: on.Alt,
      shift: on.Shift,
      key,
    },
  };
}

/** The key part of an event, independent of keyboard layout. `null` for modifier-only. */
export function eventKey(e: Pick<KeyboardEvent, 'code' | 'key'>): string | null {
  const { code } = e;
  let m = /^Key([A-Z])$/.exec(code);
  if (m) return m[1]!;
  m = /^Digit(\d)$/.exec(code);
  if (m) return m[1]!;
  if (code in CODE_PUNCTUATION) return CODE_PUNCTUATION[code]!;
  if (isFunctionKey(code)) return code;
  if (NAMED_KEYS.includes(code)) return code;
  if (code === 'Space' || e.key === ' ') return 'Space';
  return null;
}

export function matchesCombo(e: KeyboardEvent, combo: Combo): boolean {
  return (
    e.ctrlKey === combo.ctrl &&
    e.altKey === combo.alt &&
    e.shiftKey === combo.shift &&
    e.metaKey === combo.meta &&
    eventKey(e) === combo.key
  );
}

/** Canonical accelerator for a pressed key combination (used by the recorder). */
export function eventToAccelerator(e: KeyboardEvent, mac = isMac()): string | null {
  const key = eventKey(e);
  if (!key) return null;
  const mods: string[] = [];
  // The platform's primary modifier is stored as `Mod` so settings are portable.
  if (mac ? e.metaKey : e.ctrlKey) mods.push('Mod');
  if (mac && e.ctrlKey) mods.push('Ctrl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (!mac && e.metaKey) mods.push('Meta');
  return [...mods, key].join('+');
}

export function formatAccelerator(accel: string, mac = isMac()): string {
  if (!accel) return 'Not set';
  const parts = accel.split('+');
  const key = parts.pop() ?? '';
  const keyLabel = key.startsWith('Arrow') ? key.slice(5) : key === 'Escape' ? 'Esc' : key;
  if (mac) {
    const sym: Record<string, string> = { Mod: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Meta: '⌘' };
    const order = ['Ctrl', 'Alt', 'Shift', 'Mod', 'Meta'];
    const mods = [...parts].sort((a, b) => order.indexOf(a) - order.indexOf(b));
    return mods.map((m) => sym[m] ?? m).join('') + keyLabel;
  }
  const names: Record<string, string> = { Mod: 'Ctrl', Meta: 'Win' };
  return [...parts.map((m) => names[m] ?? m), keyLabel].join('+');
}

/**
 * Terminal programs (shells, vim, tmux, mc, htop…) consume these keys, so the
 * application does not intercept them while a terminal has focus: bare
 * Ctrl+letter (control characters), Alt+key (readline/meta) and plain F-keys.
 */
export function isTerminalUnsafe(combo: Combo, mac = isMac()): boolean {
  const control = combo.ctrl && !combo.alt && !combo.shift && !combo.meta;
  if (control && (/^[A-Z]$/.test(combo.key) || '[]\\'.includes(combo.key))) return true;
  if (combo.alt && !combo.ctrl && !combo.meta) return true;
  if (!combo.ctrl && !combo.alt && !combo.shift && !combo.meta && isFunctionKey(combo.key, 12)) {
    return true;
  }
  void mac;
  return false;
}

const MOD_ORDER = ['Mod', 'Ctrl', 'Alt', 'Shift', 'Meta'];

/** The same accelerator with Shift added (`Mod+W` -> `Mod+Shift+W`). */
export function withShift(accel: string): string {
  const parts = accel.split('+');
  const key = parts.pop() ?? '';
  const mods = new Set(parts);
  mods.add('Shift');
  return [...[...mods].sort((a, b) => MOD_ORDER.indexOf(a) - MOD_ORDER.indexOf(b)), key].join('+');
}

export type Bindings = Partial<Record<ActionId, string>>;

/**
 * What each action is bound to. An explicit user binding always wins. A
 * *default* that would clash with a binding the user already has (for example
 * after an upgrade introduced a new action) is left unassigned instead of
 * silently taking the combination over; the user can assign it in Settings.
 */
export function effectiveBindings(overrides: Record<string, string>): Record<ActionId, string> {
  const result = {} as Record<ActionId, string>;
  const taken: Combo[] = [];
  const parse = (accel: string) => {
    const p = parseAccelerator(accel);
    return p.ok ? p.combo : null;
  };
  for (const id of ACTION_IDS) {
    if (id in overrides) {
      result[id] = overrides[id]!;
      const combo = overrides[id] ? parse(overrides[id]!) : null;
      if (combo) taken.push(combo);
    }
  }
  for (const id of ACTION_IDS) {
    if (id in overrides) continue;
    const combo = parse(DEFAULT_BINDINGS[id]);
    if (combo && taken.some((t) => sameCombo(t, combo))) {
      result[id] = '';
      continue;
    }
    result[id] = DEFAULT_BINDINGS[id];
    if (combo) taken.push(combo);
  }
  return result;
}

export interface Problem {
  action: string;
  kind: 'invalid' | 'reserved' | 'conflict';
  message: string;
}

const RESERVED_KEYS = {
  'changes the web view zoom': 'zoom',
  'closes the window (handled by the operating system)': 'closeWindow',
  'hides the application (handled by macOS)': 'hide',
  'is the Windows secure attention sequence': 'sas',
  'minimises the window (handled by macOS)': 'minimise',
  'opens Spotlight (handled by macOS)': 'spotlight',
  'opens developer tools': 'devtools',
  'opens the page source viewer': 'source',
  'opens the system menu': 'sysmenu',
  'opens the web view print dialog': 'print',
  'opens the window menu': 'winmenu',
  'quits the application (handled by macOS)': 'quit',
  'reloads the web view and would discard the open tabs': 'reload',
  'switches applications (handled by macOS)': 'switchApps',
  'switches applications (handled by the operating system)': 'switchAppsOs',
  'switches windows (handled by the operating system)': 'switchWindows',
} as const;

/** The localized sentence fragment for a reserved combination's (English) reason id. */
export function reservedText(reason: string): string {
  const key = RESERVED_KEYS[reason as keyof typeof RESERVED_KEYS];
  return key ? tr(`keys.reason.${key}`) : reason;
}

function reservedReason(combo: Combo, mac: boolean): string | null {
  const lists = mac ? [definitions.reserved, definitions.reservedMac] : [definitions.reserved];
  for (const list of lists) {
    for (const entry of list) {
      const parsed = parseAccelerator(entry.accel, mac);
      if (parsed.ok && sameCombo(parsed.combo, combo)) return reservedText(entry.reason);
    }
  }
  if (!mac && combo.meta) return tr('keys.reason.superKey');
  return null;
}

export const sameCombo = (a: Combo, b: Combo) =>
  a.ctrl === b.ctrl &&
  a.alt === b.alt &&
  a.shift === b.shift &&
  a.meta === b.meta &&
  a.key === b.key;

/** Same rules as the Rust validator, for instant feedback in the UI. */
export function checkBindings(overrides: Record<string, string>, mac = isMac()): Problem[] {
  const problems: Problem[] = [];
  const seen: { combo: Combo; action: ActionId }[] = [];
  for (const id of ACTION_IDS) {
    const accel = overrides[id] ?? DEFAULT_BINDINGS[id];
    if (!accel) continue;
    const parsed = parseAccelerator(accel, mac);
    if (!parsed.ok) {
      problems.push({
        action: id,
        kind: 'invalid',
        message: tr('keys.invalid', { error: parsed.error }),
      });
      continue;
    }
    const reason = reservedReason(parsed.combo, mac);
    if (reason) {
      problems.push({
        action: id,
        kind: 'reserved',
        message: tr('keys.reservedProblem', { reason }),
      });
      continue;
    }
    const clash = seen.find((s) => sameCombo(s.combo, parsed.combo));
    if (clash) {
      problems.push({
        action: id,
        kind: 'conflict',
        message: tr('keys.usedBy', { action: ACTION_LABELS[clash.action] }),
      });
    } else {
      seen.push({ combo: parsed.combo, action: id });
    }
  }
  return problems;
}

/** The first free, valid combination that keeps the user's intent (adds Shift/Alt). */
export function suggestAlternative(
  accel: string,
  overrides: Record<string, string>,
  action: ActionId,
  mac = isMac(),
): string | null {
  const parsed = parseAccelerator(accel, mac);
  if (!parsed.ok) return null;
  const parts = parsed.canonical.split('+');
  const key = parts.pop()!;
  const base = new Set(parts);
  const candidates: string[][] = [];
  if (!base.has('Shift')) candidates.push([...base, 'Shift']);
  if (!base.has('Alt')) candidates.push([...base, 'Alt']);
  candidates.push([...base, 'Shift', 'Alt']);
  const order = ['Mod', 'Ctrl', 'Alt', 'Shift', 'Meta'];
  for (const mods of candidates) {
    const candidate = [...mods]
      .sort((a, b) => order.indexOf(a) - order.indexOf(b))
      .concat(key)
      .join('+');
    const trial = { ...overrides, [action]: candidate };
    const p = parseAccelerator(candidate, mac);
    if (!p.ok || isTerminalUnsafe(p.combo, mac)) continue;
    if (checkBindings(trial, mac).every((x) => x.action !== action)) return candidate;
  }
  return null;
}

/** Keys the WebView would otherwise act on (reload, devtools, print, zoom…). */
export function isWebViewDefault(e: KeyboardEvent, mac = isMac()): boolean {
  const key = eventKey(e);
  if (!key) return false;
  const mod = mac ? e.metaKey : e.ctrlKey;
  if (key === 'F5' || key === 'F12') return !e.altKey;
  if (mod && !e.altKey) {
    if (['R', 'P', 'U', 'F', 'G', 'S', 'O', '0', '=', '-'].includes(key)) return true;
    if (e.shiftKey && ['I', 'J', 'C', 'R'].includes(key)) return true;
  }
  return false;
}
