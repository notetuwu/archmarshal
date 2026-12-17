// A peek's model: what it's looking for, the places it found by file, the one chosen, its height (kept), and going
// to a place. The box (PeekBox.tsx) draws it and redraws when it changes.
import type { EditorView } from "@codemirror/view";
import i18n from "i18next";
import type { Chosen, Group, PeekPlace, PeekPos, Place } from "./types";
import { kindKeys } from "./kinds";
import { currentPeek, setCurrentPeek } from "./current";
import { peekField, setPeek } from "./field";
import { savedHeight } from "./height";

// ---- A peek (one at a time: current.ts) ----
export class Model {
  phase: "wait" | "message" | "ready" = "wait";
  message = "";
  groups: Group[] = [];
  places: Place[] = [];
  chosen: Chosen | null = null;
  /** The keyboard goes into it when it's first drawn; scrolled into sight once. */
  focus = true;
  shown = false;
  height: number;
  readonly opened = Date.now();
  private subs = new Set<() => void>();
  constructor(
    readonly view: EditorView,
    readonly pos: number,
    readonly what: string,
    public word: string,
    readonly here: { path: string; line: number; ch: number },
  ) {
    this.height = savedHeight(view);
  }
  get live() {
    return currentPeek() === this && this.view.state.field(peekField, false) === this;
  }
  sub(f: () => void) {
    this.subs.add(f);
    return () => {
      this.subs.delete(f);
    };
  }
  changed() {
    for (const f of this.subs) f();
  }
  /** Closes it; `focus`: the keyboard goes back to the text. */
  close(focus: boolean) {
    if (currentPeek() === this) setCurrentPeek(null);
    if (this.view.state.field(peekField, false) === this) this.view.dispatch({ effects: setPeek.of(null) });
    if (focus) this.view.focus();
  }
  fill(places: PeekPlace[] | string) {
    if (!this.live) return;
    if (typeof places === "string" || !places.length) {
      this.phase = "message";
      this.message = typeof places === "string" ? places : i18n.t(kindKeys(this.what).none, { ns: "codeTools" });
      return this.changed();
    }
    const byPath = new Map<string, Group>();
    for (const pl of places) {
      let g = byPath.get(pl.path);
      if (!g) {
        const parts = pl.path.split(/[\\/]/),
          text = pl.text == null ? null : pl.text.replace(/\r\n?/g, "\n");
        g = {
          path: pl.path,
          name: parts.pop() || pl.path,
          dir: parts.join("/"),
          text,
          lines: text == null ? null : text.split("\n"),
          places: [],
          open: true,
        };
        byPath.set(pl.path, g);
      }
      g.places.push({ ...pl, group: g });
    }
    this.groups = [...byPath.values()];
    for (const g of this.groups)
      g.places.sort((a, b) => a.from.line - b.from.line || a.from.character - b.from.character);
    this.places = this.groups.flatMap((g) => g.places);
    // (References are all of one name, which may not be the word at the cursor: from a keyword such as `export` the
    // server finds the name's. When their texts agree, the head says that name.)
    if (this.what === "reference") {
      const names = new Set(
        this.places.map((x) =>
          x.from.line === x.to.line ? x.group.lines?.[x.from.line]?.slice(x.from.character, x.to.character) : undefined,
        ),
      );
      const [only] = names;
      if (names.size === 1 && only && /^[\p{L}\p{N}_$#@.-]{1,80}$/u.test(only)) this.word = only;
    }
    // (The place the cursor is on, when it's one of them, as for a name's references; else the first.)
    const h = this.here;
    const p =
      this.places.find(
        (x) =>
          x.path === h.path &&
          x.from.line === h.line &&
          x.from.character <= h.ch &&
          (x.to.line > h.line || x.to.character >= h.ch),
      ) || this.places[0];
    this.chosen = { g: p.group, p };
    if (this.groups.length > 8) for (const g of this.groups) g.open = g === p.group;
    this.phase = "ready";
    this.changed();
  }
  rows(): Chosen[] {
    const out: Chosen[] = [];
    for (const g of this.groups) {
      out.push({ g, p: null });
      if (g.open) for (const p of g.places) out.push({ g, p });
    }
    return out;
  }
  choose(c: Chosen) {
    this.chosen = c;
    this.changed();
  }
  /** Goes to the chosen place (or `at` in its file): the box closes first. */
  go(c: Chosen | null = this.chosen, at?: PeekPos) {
    const p = c?.p || (at && c?.g.places[0]);
    if (!p) return;
    this.close(true);
    p.go(at);
  }
}
