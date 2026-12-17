// Entries where no language server answers: the words of the file, and what the editor's own language knows (CSS
// properties and values, HTML tags, Python's names).
import { EditorState as State, type EditorState } from "@codemirror/state";
import { ensureSyntaxTree, language, type Language } from "@codemirror/language";
import {
  CompletionContext as Context,
  completeFromList,
  insertCompletionText,
  pickedCompletion,
  startCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
  type CompletionSource,
} from "@codemirror/autocomplete";
import { GLYPHS } from "./kinds";
import { metas, type Entry } from "./meta";

// ---- The words of the file ----
const WORDS_AROUND = 200_000,
  MAX_WORDS = 4000;
export function words(state: EditorState, from: number, to: number, dash: boolean): string[] {
  const re = dash ? /[\p{L}_$][\p{L}\p{N}_$-]{2,}/gu : /[\p{L}_$][\p{L}\p{N}_$]{2,}/gu;
  const out = new Set<string>();
  // (Nearest first, so in a very long file what's around the cursor is what's offered.)
  for (const text of [
    state.sliceDoc(Math.max(0, from - WORDS_AROUND), from),
    state.sliceDoc(to, Math.min(state.doc.length, to + WORDS_AROUND)),
  ]) {
    for (const m of text.matchAll(re)) {
      out.add(m[0]);
      if (out.size >= MAX_WORDS) return [...out];
    }
  }
  return [...out];
}
export function wordEntry(w: string): Entry {
  const c: Completion = { label: w, type: "text" };
  metas.set(c, { kind: "text" });
  return { c, filter: w, lower: w.toLowerCase(), sort: "", group: 2, back: 0 };
}

// ---- What the editor's own language knows (CSS properties, HTML tags, Python's names), where no server answers ----
const LANG_KINDS: Record<string, string> = { namespace: "module", type: "type", tag: "keyword", attribute: "property" };
/** CSS's values, as its own source offers them where it can tell a value is wanted. */
const cssValues = new WeakMap<CompletionSource, readonly Completion[]>();
function valuesOf(src: CompletionSource, lang: Language): readonly Completion[] {
  let got = cssValues.get(src);
  if (!got) {
    const scratch = State.create({ doc: "a{x:a;}", extensions: lang.extension });
    ensureSyntaxTree(scratch, scratch.doc.length, 200);
    const r = src(new Context(scratch, 5, true));
    got = r && !(r instanceof Promise) ? r.options : [];
    cssValues.set(src, got);
  }
  return got;
}
export async function fromLanguage(cx: CompletionContext, from: number): Promise<Entry[]> {
  const out: Entry[] = [];
  const line = cx.state.doc.lineAt(cx.pos),
    lang = cx.state.facet(language);
  // (CSS's own source can't always tell a value from a selector while the line isn't finished, "  display: fl" with no
  // ";" yet: inside a rule, after a property's name and its colon, it's a value.)
  const value =
    !!lang &&
    /^(css|scss|sass|less)$/.test(lang.name) &&
    /^\s+[\w-]+\s*:\s*[^;{}:]*$/.test(cx.state.sliceDoc(line.from, from));
  for (const src of cx.state.languageDataAt<CompletionSource | readonly (string | Completion)[]>(
    "autocomplete",
    cx.pos,
  )) {
    let r: CompletionResult | null = null;
    try {
      r = await (typeof src === "function" ? src : completeFromList(src))(cx);
    } catch {
      continue;
    }
    if (value && typeof src === "function" && lang && (!r || r.options[0]?.type === "property"))
      r = { from, options: valuesOf(src, lang) };
    if (!r || r.from > from || cx.aborted) continue;
    const back = from - r.from;
    for (const o of r.options) {
      // (The language's own snippets are left to ours.)
      if (o.type === "keyword" && typeof o.apply === "function") continue;
      const orig = o.apply;
      const c: Completion = {
        ...o,
        apply: (view, _c, f, t) => {
          if (typeof orig === "function") orig(view, o, f - back, t);
          else
            view.dispatch({
              ...insertCompletionText(view.state, orig ?? o.label, f - back, t),
              annotations: pickedCompletion.of(o),
            });
          // (A CSS property goes in as "display: ": its values are offered next, as VS Code does.)
          if (typeof orig === "string" && /:\s$/.test(orig)) setTimeout(() => startCompletion(view), 0);
        },
      };
      const t = (o.type || "").split(" ")[0],
        kind = LANG_KINDS[t] || (t in GLYPHS ? t : "text");
      metas.set(c, { kind });
      const filter = o.label;
      out.push({
        c,
        filter,
        lower: filter.toLowerCase(),
        sort: String(200 - (o.boost || 0)).padStart(3, "0"),
        group: 0,
        back,
      });
    }
  }
  return out;
}
