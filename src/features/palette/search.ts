// Copyright 2026 Bakhti Baymukhamedov
// SPDX-License-Identifier: Apache-2.0

// Ranking for the command palette. Pure, so the rules are testable on their own.

/** The same physical keys on the Russian and the US layout. */
const RU = 'йцукенгшщзхъфывапролджэячсмитьбюё';
const EN = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";

/** What was meant if the layout was not switched ("зму" -> "pve"). */
export function otherLayout(text: string): string {
  return [...text.toLowerCase()]
    .map((c) => {
      const ru = RU.indexOf(c);
      if (ru >= 0) return EN[ru];
      const en = EN.indexOf(c);
      return en >= 0 ? RU[en] : c;
    })
    .join('');
}

/** Lower is better; `null` = no match. Every word of the query must occur. */
function rankWords(query: string, title: string, details: string): number | null {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const name = title.toLowerCase();
  const rest = details.toLowerCase();
  let score = 0;
  for (const word of words) {
    const at = name.indexOf(word);
    if (at === 0) score += 0;
    else if (at > 0) score += /[\s\-_.:/@(]/.test(name[at - 1]!) ? 1 : 2;
    else if (rest.includes(word)) score += 4;
    else return null;
  }
  return score;
}

export function rank(query: string, title: string, details = ''): number | null {
  if (!query.trim()) return 0;
  const direct = rankWords(query, title, details);
  if (direct !== null) return direct;
  const other = rankWords(otherLayout(query), title, details);
  return other === null ? null : other + 10;
}

/** Matching entries, best first; equal ranks keep their order. */
export function filterEntries<T extends { title: string; details?: string }>(
  query: string,
  entries: T[],
): T[] {
  return entries
    .map((entry, index) => ({ entry, index, score: rank(query, entry.title, entry.details) }))
    .filter((r): r is { entry: T; index: number; score: number } => r.score !== null)
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((r) => r.entry);
}
