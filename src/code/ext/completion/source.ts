// The completion list's source: the server's entries (when the file has one), the snippets for its language, what
// the editor's own language knows and the words of the file, put together and filtered (build.ts).
import { CharCategory } from "@codemirror/state";
import { language, syntaxTree } from "@codemirror/language";
import {
  hasNextSnippetField,
  hasPrevSnippetField,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { LSPPlugin } from "@codemirror/lsp-client";
import type * as lsp from "vscode-languageserver-protocol";
import { fileOf, hostOf } from "../shared";
import { languageOf } from "../snippets/builtin";
import { snippetsFor } from "../snippets/store";
import type { Base, Entry } from "./meta";
import { build } from "./build";
import { snippetEntry } from "./snippet-entry";
import { fromLanguage, wordEntry, words } from "./local";
import { serverEntry, type Asked, type Plugin } from "./server-entry";
import { sayNone } from "./none-note";

/** A server that takes longer than this is left out of the list this once. */
const SERVER_WAIT = 3000;
async function askServer(
  plugin: Plugin,
  cx: CompletionContext,
  trigger: string | null,
): Promise<lsp.CompletionList | null> {
  plugin.client.sync();
  const params: lsp.CompletionParams = {
    textDocument: { uri: plugin.uri },
    position: plugin.toPosition(cx.pos),
    context: trigger ? { triggerKind: 2, triggerCharacter: trigger } : { triggerKind: 1 },
  };
  cx.addEventListener("abort", () => plugin.client.cancelRequest(params));
  let timer = 0;
  const slow = new Promise<null>((done) => {
    timer = window.setTimeout(() => {
      plugin.client.cancelRequest(params);
      done(null);
    }, SERVER_WAIT);
  });
  try {
    const r = await Promise.race([
      plugin.client.request<lsp.CompletionParams, lsp.CompletionItem[] | lsp.CompletionList | null>(
        "textDocument/completion",
        params,
      ),
      slow,
    ]);
    return !r ? null : Array.isArray(r) ? { isIncomplete: false, items: r } : r;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ---- The source ----
export async function complete(cx: CompletionContext): Promise<CompletionResult | null> {
  const { state, pos } = cx,
    path = state.facet(fileOf);
  if (!path || state.readOnly) return null;
  const line = state.doc.lineAt(pos),
    cat = state.charCategorizer(pos);
  let from = pos;
  while (from > line.from && cat(line.text[from - line.from - 1]) === CharCategory.Word) from--;
  const typed = state.sliceDoc(from, pos),
    last = pos > line.from ? line.text[pos - line.from - 1] : "";
  const plugin = cx.view ? LSPPlugin.get(cx.view) : null;
  const server =
    plugin && plugin.client.connected && plugin.client.serverCapabilities?.completionProvider ? plugin : null;
  const provider = server?.client.serverCapabilities?.completionProvider;
  const trigger = !typed && last && provider?.triggerCharacters?.includes(last) ? last : null;
  // By itself the list comes up while a name is typed (not a number), or after a letter the server asks to hear of;
  // in running text (Markdown, a file of no language) only when asked for.
  const prose = !state.facet(language) || languageOf(path) === "markdown";
  if (!cx.explicit && !trigger && (!typed || /^\d/.test(typed) || prose)) return null;
  // While a snippet's places are being filled in, the list doesn't come up by itself (VS Code's default too): what's
  // typed there is a new name, and Tab is to go on to the next place, not to take an entry. Ctrl+Space still asks.
  if (!cx.explicit && !trigger && (hasNextSnippetField(state) || hasPrevSnippetField(state))) return null;
  const node = syntaxTree(state).resolveInner(pos, -1).name;
  const quiet = /String|Comment/.test(node) && !cx.explicit;

  const got = server ? await askServer(server, cx, trigger) : null;
  if (cx.aborted) return null;
  const entries: Entry[] = [];
  const asked: Asked | null = server
    ? { plugin: server, doc: state.doc, from, to: pos, canResolve: !!provider?.resolveProvider }
    : null;
  // (A plain word that is just what's being typed, which a server may offer from the file itself, adds nothing.)
  if (got && asked)
    for (const item of got.items)
      if (!(item.kind === 1 && item.label === typed))
        entries.push(serverEntry(item, got.itemDefaults, asked, got.itemDefaults?.commitCharacters));
  const fromServer = entries.length > 0;
  if (!got && !trigger) {
    entries.push(...(await fromLanguage(cx, from)));
    if (cx.aborted) return null;
  }
  const seen = new Set(entries.map((e) => e.c.label));
  // (No snippets for a member, "a.", or a tag, "<di": there they'd be put in where they don't fit. Nor where the server
  // says nothing fits at all: a new name is being written there, a function's or a parameter's.)
  const before = line.text.slice(0, from - line.from);
  if (!quiet && !trigger && !/[.<]$/.test(before) && !(got && !got.items.length && !got.isIncomplete)) {
    const root = state.facet(hostOf)?.locate(path)?.root ?? null;
    for (const s of snippetsFor(path, root)) {
      const e = snippetEntry(s, before);
      if (e) {
        entries.push(e);
        seen.add(s.prefix);
      }
    }
  }
  if (!fromServer && !quiet && !trigger) {
    const dash = state.languageDataAt<string>("wordChars", pos).join("").includes("-");
    for (const w of words(state, from, pos, dash)) if (!seen.has(w)) entries.push(wordEntry(w));
  }
  const base: Base = {
    entries,
    safe: from - Math.max(0, ...entries.map((e) => e.back)),
    partial: !!got?.isIncomplete || (!!server && !got),
  };
  const result = entries.length ? build(base, from, pos, state) : null;
  if (result?.options.length) return result;
  if (cx.explicit && cx.view) sayNone(cx.view, pos);
  return null;
}
