// Who last changed the cursor's line, as GitLens shows it: a quiet note after the end of the line ("Ana, 3 months
// ago · Fix the totals"), whose tooltip has the commit's whole message, its hash and date; a click shows the commit in
// Source control's history. A line that isn't committed yet says so.
//
// Blame is asked of the server (server/code/gitdo.ts, git blame --porcelain) once for a file and a version of it: when
// the file is shown and again when git or a saved file moved on (../git-prefs.ts: gitVersion), never as the cursor
// moves. The answer is for the text as it was when asked; the edits made since are followed, so a line typed in or
// changed since says "not committed yet" and the others keep their commit. The note never makes the line wider than
// the pane (so nothing scrolls sideways for it): it's cut with an ellipsis where the pane ends, and left out when
// there's no room for it. Switched off in Settings → Code editor →
// Source control, or with "Toggle blame" in the palette. Its look is in ../css/git.css.
import { ChangeSet, StateEffect, StateField, type EditorState, type Extension, type Text } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { forEachDiagnostic } from "@codemirror/lint";
import i18n from "i18next";
import { formatDateTime, formatRelative } from "../../i18n/format";
import { fileOf, hostOf } from "./shared";
import { gitBlame, type BlameCommit, type GitBlame } from "../git-types";
import { gitPrefs, gitVersion, onGitPrefs, showCommit } from "../git-prefs";

/** The text blame was asked for, the edits made to it since, and (once it came) the answer. `v`: the version asked. */
interface Asked {
  base: Text;
  since: ChangeSet;
  v: number;
}
interface Blamed {
  asked: Asked | null;
  got: (Asked & { data: GitBlame }) | null;
}
const ask = StateEffect.define<number>();
const answer = StateEffect.define<{ v: number; data: GitBlame }>();
const blamed = StateField.define<Blamed>({
  create: () => ({ asked: null, got: null }),
  update(b, tr) {
    let { asked, got } = b;
    if (tr.docChanged) {
      if (asked) asked = { ...asked, since: asked.since.compose(tr.changes) };
      if (got) got = { ...got, since: got.since.compose(tr.changes) };
    }
    for (const e of tr.effects) {
      if (e.is(ask)) asked = { base: tr.state.doc, since: ChangeSet.empty(tr.state.doc.length), v: e.value };
      else if (e.is(answer) && asked && asked.v === e.value.v) {
        got = { ...asked, data: e.value.data };
        asked = null;
      }
    }
    return asked === b.asked && got === b.got ? b : { asked, got };
  },
});

/** What the cursor's line was last changed by: a commit, "not committed yet", or nothing known. */
function lineBlame(state: EditorState, n: number): BlameCommit | "new" | null {
  const g = state.field(blamed).got;
  if (!g) return null;
  if (g.data.none) return "new";
  const line = state.doc.line(n);
  let touched = false;
  g.since.iterChangedRanges((_fa, _ta, fb, tb) => {
    if (fb <= line.to && tb >= line.from) touched = true;
  });
  if (touched) return "new";
  const was = g.base.lineAt(g.since.invertedDesc.mapPos(line.from, -1)).number,
    i = g.data.lines[was - 1];
  return i == null ? null : i < 0 ? "new" : g.data.commits[i] || null;
}

class Note extends WidgetType {
  constructor(
    readonly c: BlameCommit | "new",
    readonly root: string,
  ) {
    super();
  }
  eq(o: Note) {
    return o.c === this.c && o.root === this.root;
  }
  toDOM() {
    const el = document.createElement("span"),
      c = this.c;
    el.className = "cs-blame";
    if (c === "new") {
      el.textContent = i18n.t("codeTools:blame.uncommitted");
      return el;
    }
    const when = formatRelative(Math.min(c.at, Date.now())),
      subject = c.subject || i18n.t("codeTools:history.noMessage");
    el.textContent = c.mine
      ? i18n.t("codeTools:blame.mine", { when, subject })
      : i18n.t("codeTools:blame.other", { author: c.author || i18n.t("codeTools:blame.someone"), when, subject });
    el.title = `${c.message || c.subject}\n\n${c.author}${c.email ? ` <${c.email}>` : ""}\n${formatDateTime(c.at)}\n${c.id}\n\n${i18n.t("codeTools:blame.showTip")}`;
    el.classList.add("link");
    el.onmousedown = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    el.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      showCommit(this.root, c.id);
    };
    return el;
  }
  ignoreEvent() {
    return true;
  }
}

/** The note on the cursor's line, and the asking: when the file is shown, and when git moved on while it is. */
const note = ViewPlugin.fromClass(
  class {
    deco: DecorationSet = Decoration.none;
    timer = 0;
    off: () => void;
    constructor(readonly view: EditorView) {
      this.deco = this.make();
      this.off = onGitPrefs(() => {
        this.deco = this.make();
        this.view.dispatch({});
        this.soon();
      });
      this.soon(0);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.selectionSet || u.startState.field(blamed) !== u.state.field(blamed))
        this.deco = this.make();
      if (this.deco.size) this.fit();
    }
    /** How much room there is after the cursor's line, to the pane's right edge (the note is cut there). */
    fit() {
      const view = this.view;
      view.requestMeasure({
        read: () => {
          const end = view.coordsAtPos(view.state.doc.lineAt(view.state.selection.main.head).to, 1),
            box = view.scrollDOM.getBoundingClientRect();
          return end ? Math.floor(box.left + view.scrollDOM.clientWidth - end.right - 30) : 0;
        },
        write: (room) => {
          view.dom.style.setProperty("--cs-blame-room", `${room > 80 ? room : 0}px`);
        },
      });
    }
    /** Asks for blame when there's none for the version there is now (a moment later, so a burst of moves asks once). */
    soon(ms = 300) {
      clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.fetch(), ms);
    }
    fetch() {
      const view = this.view,
        state = view.state,
        path = state.facet(fileOf),
        at = state.facet(hostOf)?.locate(path);
      if (!gitPrefs().blame || !path || !at || state.readOnly) return;
      const b = state.field(blamed),
        v = gitVersion();
      if (b.asked?.v === v || (b.got?.v === v && !b.asked)) return;
      view.dispatch({ effects: ask.of(v) });
      gitBlame(at.root, at.rel, state.doc.toString()).then(
        (data) => {
          if (view.state.facet(fileOf) === path && view.state.field(blamed).asked?.v === v)
            view.dispatch({ effects: answer.of({ v, data }) });
        },
        () => {
          /* no note then; asked again when git moves */
        },
      );
    }
    make(): DecorationSet {
      const state = this.view.state,
        path = state.facet(fileOf),
        at = state.facet(hostOf)?.locate(path);
      if (!gitPrefs().blame || !at) return Decoration.none;
      const sel = state.selection.main,
        line = state.doc.lineAt(sel.head);
      const c = lineBlame(state, line.number);
      if (!c) return Decoration.none;
      // (A line with a problem shows the problem there instead: errorLens.ts writes it after the line's end.)
      let problem = false;
      forEachDiagnostic(state, (_d, from, to) => {
        if (!problem && from <= line.to && to >= line.from) problem = true;
      });
      if (problem) return Decoration.none;
      return Decoration.set([Decoration.widget({ widget: new Note(c, at.root), side: 2 }).range(line.to)]);
    }
    destroy() {
      clearTimeout(this.timer);
      this.off();
    }
  },
  { decorations: (p) => p.deco },
);

export const blame: Extension = [blamed, note];
