// The list for what's typed now, from the entries asked for once: filtered and put in order (the person's snippets,
// how well each fits, the server's own order), and filtered again as more is typed.
import { CharCategory, type ChangeDesc, type EditorState } from "@codemirror/state";
import type { CompletionResult } from "@codemirror/autocomplete";
import { TIER, fit } from "./match";
import { marks, metas, type Base, type Entry } from "./meta";

const MAX_SHOWN = 3000;
/** The list for what's typed now, from what was asked for. */
export function build(base: Base, from: number, to: number, state: EditorState): CompletionResult {
  const typed = state.sliceDoc(from, to),
    tl = typed.toLowerCase();
  const found: { e: Entry; tier: number }[] = [];
  let good = 0;
  for (const e of base.entries) {
    const q = e.back ? state.sliceDoc(from - e.back, to) : typed,
      ql = e.back ? q.toLowerCase() : tl;
    const m = fit(q, ql, e.filter, e.lower);
    if (!m) continue;
    // (The marks are on the name that's shown: where it isn't what's matched against, it's looked at by itself.)
    const shown = e.c.displayLabel ?? e.c.label;
    marks.set(e.c, shown === e.filter ? m.at : (fit(typed, tl, shown, shown.toLowerCase())?.at ?? []));
    // (A snippet is found by how its prefix starts, not by letters somewhere in it.)
    if (e.group === 1 && m.tier > TIER.parts) continue;
    if (m.tier < TIER.loose) good++;
    found.push({ e, tier: m.tier });
  }
  // Names that only have the typed letters somewhere in them are offered when nothing fits better.
  const list = good ? found.filter((x) => x.tier < TIER.loose) : found;
  // Among those that fit equally well: the server's in its own order, then the snippets, then the file's words, each
  // from A to Z. Two exceptions put a snippet first: one that is exactly what was typed, and one for a statement
  // whose keyword the list has as well ("fun" offers "function" the snippet, then "function" the keyword right under
  // it, as the person expects the whole shape: VS Code has them the other way round).
  const keywords = new Map<string, { e: Entry; tier: number }>();
  for (const x of list)
    if (x.e.group === 0 && metas.get(x.e.c)?.kind === "keyword" && !keywords.has(x.e.lower)) keywords.set(x.e.lower, x);
  const twinned = new Set<{ e: Entry; tier: number }>();
  const first = (x: { e: Entry; tier: number }) =>
    x.e.group === 1 && (x.tier <= TIER.exactAny || x.e.keyword || keywords.has(x.e.lower));
  const rank = (x: { e: Entry; tier: number }) => (first(x) ? -1 : x.e.group);
  // Before all of that, whatever fits: the person's own snippets (and the folder's) first, then those of the packs
  // they installed, then everything else.
  const whose = (x: { e: Entry }) => x.e.whose ?? 2;
  list.sort(
    (a, b) =>
      whose(a) - whose(b) ||
      a.tier - b.tier ||
      rank(a) - rank(b) ||
      (a.e.sort < b.e.sort ? -1 : a.e.sort > b.e.sort ? 1 : 0) ||
      (a.e.lower < b.e.lower ? -1 : a.e.lower > b.e.lower ? 1 : 0) ||
      (a.e.filter < b.e.filter ? -1 : a.e.filter > b.e.filter ? 1 : 0),
  );
  // (The keyword goes right under its snippet: under the first one, when several have its prefix.)
  for (const x of list) {
    const k = x.e.group === 1 && first(x) ? keywords.get(x.e.lower) : undefined;
    if (k) twinned.add(k);
  }
  const ordered: typeof list = [],
    placed = new Set<{ e: Entry; tier: number }>();
  for (const x of list) {
    if (twinned.has(x)) continue;
    ordered.push(x);
    const k = x.e.group === 1 ? keywords.get(x.e.lower) : undefined;
    if (k && twinned.has(k) && !placed.has(k)) {
      ordered.push(k);
      placed.add(k);
    }
  }
  const result: CompletionResult & { base: Base } = {
    from,
    to,
    base,
    filter: false,
    options: ordered.slice(0, MAX_SHOWN).map((x) => x.e.c),
    getMatch: (c) => marks.get(c) || [],
    // More typed (or taken back): the same entries, filtered again, unless the server held some back.
    update(_cur, from, to, cx) {
      if (base.partial || from < base.safe || !wordOnly(cx.state, from, to)) return null;
      return build(base, from, to, cx.state);
    },
    // What entries bring along is placed by where things were when they were asked for: the list ends when
    // something before that changes.
    map(cur, changes: ChangeDesc) {
      let ok = true;
      changes.iterChangedRanges((a) => {
        if (a < base.safe) ok = false;
      });
      return ok ? cur : null;
    },
  };
  return result;
}
function wordOnly(state: EditorState, from: number, to: number) {
  const cat = state.charCategorizer(to),
    text = state.sliceDoc(from, to);
  for (const ch of text) if (cat(ch) !== CharCategory.Word) return false;
  return true;
}
