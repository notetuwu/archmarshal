// The hover box for a place: the problems there at once (the editor's own), and what the language server says
// under them as soon as it has answered; − and + ask it again for the types written shorter or further.
import { EditorView, type Tooltip } from "@codemirror/view";
import { forEachDiagnostic, type Diagnostic } from "@codemirror/lint";
import { completionStatus } from "@codemirror/autocomplete";
import { LSPPlugin } from "@codemirror/lsp-client";
import type * as lsp from "vscode-languageserver-protocol";
import { el } from "./dom";
import { answer } from "./answer";
import type { Hover } from "./parts";

/** The problems at a place: the editor's own (what the language server found, or anything else that put some in). */
function problemsAt(view: EditorView, pos: number, side: number) {
  const list: { d: Diagnostic; from: number; to: number }[] = [];
  const a = pos - (side < 0 ? 1 : 0),
    b = pos + (side > 0 ? 1 : 0);
  forEachDiagnostic(view.state, (d, from, to) => {
    if (from <= b && to >= a) list.push({ d, from, to });
  });
  const rank = { error: 0, warning: 1, info: 2, hint: 3 };
  return list.sort((x, y) => rank[x.d.severity] - rank[y.d.severity]);
}
function problems(view: EditorView, list: ReturnType<typeof problemsAt>): HTMLElement {
  const box = el("div", "cs-hover-part cs-hover-problems");
  for (const { d, from, to } of list) {
    const row = box.appendChild(el("div", `cs-hover-problem ${d.severity}`));
    const text = row.appendChild(el("span", "cs-hover-problem-text"));
    if (d.renderMessage) text.appendChild(d.renderMessage(view));
    else text.textContent = d.message;
    if (d.source) row.appendChild(el("span", "cs-hover-problem-from", d.source));
    for (const act of d.actions || []) {
      const b = row.appendChild(el("button", "btn small", act.name));
      b.type = "button";
      b.addEventListener("mousedown", (e) => {
        e.preventDefault();
        act.apply(view, from, to);
      });
    }
  }
  return box;
}

/** Asks the file's server what's at a place; null when there's no server, it doesn't do this, or it has no answer. */
function ask(view: EditorView, pos: number, level = 0): Promise<Hover | null> {
  const plugin = LSPPlugin.get(view);
  if (!plugin || !plugin.client.connected || plugin.client.serverCapabilities?.hoverProvider === false)
    return Promise.resolve(null);
  try {
    plugin.client.sync();
  } catch {
    return Promise.resolve(null);
  }
  const params: lsp.HoverParams & { verbosityLevel?: number } = {
    position: plugin.toPosition(pos),
    textDocument: { uri: plugin.uri },
  };
  if (level) params.verbosityLevel = level;
  return plugin.client.request<typeof params, Hover | null>("textDocument/hover", params).then(
    (r) => (r && r.contents && (!Array.isArray(r.contents) || r.contents.length) ? r : null),
    () => null,
  );
}

/** The box for a place: the problems there at once; what the server says under them as soon as it has answered
 *  (awaited first when there's no problem to show meanwhile). */
export async function boxAt(view: EditorView, pos: number, side: number): Promise<Tooltip | null> {
  // (Not over the completion list: the pointer resting on the text while typing would lay a box beside it.)
  if (completionStatus(view.state)) return null;
  // (Nor beside a line's problems opened in full (../errorLens/), which say the same.)
  if (view.dom.querySelector(".cs-lens-tip")) return null;
  const found = problemsAt(view, pos, side),
    doc = view.state.doc;
  const asked = ask(view, pos);
  let hover: Hover | null | undefined;
  if (!found.length) {
    hover = await asked;
    if (!hover || view.state.doc !== doc || completionStatus(view.state) || view.dom.querySelector(".cs-lens-tip"))
      return null;
  }
  const plugin = LSPPlugin.get(view);
  let from = found.length ? Math.max(...found.map((f) => f.from)) : pos,
    to = found.length ? Math.min(...found.map((f) => f.to)) : pos;
  if (hover?.range && plugin) {
    try {
      from = plugin.fromPosition(hover.range.start);
      to = Math.max(from, plugin.fromPosition(hover.range.end));
    } catch {
      /* the place asked about */
    }
  }
  if (hover && !hover.range) {
    const w = view.state.wordAt(pos);
    if (w) {
      from = w.from;
      to = w.to;
    }
  }
  const len = view.state.doc.length;
  return {
    pos: Math.min(from, len),
    end: Math.min(Math.max(from, to), len),
    above: true,
    create(v) {
      const dom = el("div", "cs-hover");
      if (found.length) dom.appendChild(problems(v, found));
      // The server's part, put in again in its place when the types are asked for shorter or longer.
      let shown: HTMLElement[] = [],
        level = 0,
        more = false,
        asking = 0;
      const put = (h: Hover) => {
        more = !!h.canIncreaseVerbosity;
        const parts = answer(v, h, { level, more, change });
        if (shown.length) {
          shown[0].before(...parts);
          for (const e of shown) e.remove();
        } else dom.append(...parts);
        shown = parts;
      };
      const change = (by: number) => {
        const want = level + by;
        if (want < 0 || (by > 0 && !more)) return;
        const n = ++asking;
        void ask(v, pos, want).then((h) => {
          if (n !== asking || !h || !dom.isConnected || v.state.doc !== doc) return;
          // (The button that was pressed keeps the keyboard if it had it.)
          const had = dom.contains(document.activeElement) ? (by > 0 ? "plus" : "minus") : "";
          level = want;
          put(h);
          v.requestMeasure();
          if (had)
            (
              dom.querySelector<HTMLButtonElement>(
                `.cs-hover-levels .icon-btn:${had === "plus" ? "first" : "last"}-child:not(:disabled)`,
              ) || dom
            ).focus();
        });
      };
      // With the keyboard inside the box (pinned, Tab or the command again): + and − as the buttons.
      dom.addEventListener("keydown", (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === "+" || e.key === "=") {
          change(1);
          e.preventDefault();
        } else if (e.key === "-") {
          change(-1);
          e.preventDefault();
        }
      });
      if (hover) put(hover);
      else if (hover === undefined)
        void asked.then((h) => {
          if (!h || !dom.isConnected || v.state.doc !== doc) return;
          put(h);
          v.requestMeasure();
        });
      return { dom };
    },
  };
}
