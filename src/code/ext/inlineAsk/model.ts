// The question box's conversation: its turns (a question and its answer, streamed in), the draft, the model asked,
// and asking, stopping and closing. What's sent along is in context.ts; putting code in and going on in a chat in
// actions.ts. The box (AskBox.tsx) draws it and redraws when it changes.
import type { EditorView } from "@codemirror/view";
import i18n from "i18next";
import { suggestNow } from "../inlineAi/store";
import { askModelId, pollAsk, startAsk, stopAsk } from "../inlineAsk-store";
import { answerOf, friendly, savedHeight, type Kind, type Turn } from "./helpers";
import { askField, lastLine, setAsk, type Ask } from "./field";
import { askContext } from "./context";
import { continueInChat, putCode } from "./actions";

export class AskModel {
  turns: Turn[] = [];
  draft = "";
  modelId = askModelId() || suggestNow().settings.model || "";
  /** A sentence for the whole box (Continue in a chat failed). */
  note = "";
  continuing = false;
  closed = false;
  /** The keyboard goes into the field when it's drawn; scrolled into sight once. */
  focus = true;
  shown = false;
  height: number;
  lastHeight = 0;
  private subs = new Set<() => void>();
  constructor(
    public view: EditorView,
    readonly kind: Kind,
    readonly name: string,
    /** Why nothing can be asked here ("": it can). */ readonly locked: string,
  ) {
    this.height = savedHeight(view);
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
  /** Where it is now (null: the view shows another file, or it's closed). */
  where(): Ask | null {
    const v = this.view.state.field(askField, false);
    return v && v.m === this ? v : null;
  }
  get busy() {
    const t = this.turns.at(-1);
    return !!t && (t.state === "asking" || t.state === "thinking" || t.state === "writing");
  }
  /** Its lines, as the head says them. */
  lines(): { from: number; to: number } | null {
    const a = this.where();
    return a ? { from: this.view.state.doc.lineAt(a.from).number, to: lastLine(a, this.view.state.doc).number } : null;
  }

  /** What's sent along with every question: the code as it is now, and some of the file around it. */
  context() {
    return askContext(this);
  }
  /** The questions that have an answer (an error has none). */
  answered() {
    return this.turns.filter((t) => answerOf(t.a).trim() && t.state !== "error" && !t.ctrl);
  }

  async send(text: string) {
    const q = text.trim();
    if (!q || this.busy || this.locked || this.continuing) return;
    if (!this.modelId) {
      this.note = i18n.t("codeTools:ask.pickModel");
      return this.changed();
    }
    const ctx = this.context();
    const t: Turn = { q, a: "", state: "asking", error: "", model: this.modelId, id: "", ctrl: new AbortController() };
    const earlier = this.answered().map((x) => ({ q: x.q, a: answerOf(x.a) }));
    this.turns.push(t);
    this.draft = "";
    this.note = "";
    this.changed();
    if (typeof ctx === "string") {
      t.state = "error";
      t.error = ctx;
      t.ctrl = null;
      return this.changed();
    }
    const signal = t.ctrl!.signal;
    try {
      t.id = await startAsk({ ...ctx, model: this.modelId, turns: earlier, question: q });
      if (signal.aborted) {
        stopAsk(t.id);
        return;
      }
      for (let at = 0; ;) {
        const r = await pollAsk(t.id, at, signal);
        t.a += r.text;
        at = r.at;
        if (r.error) t.error = r.error;
        t.state = r.done
          ? r.error && !answerOf(t.a).trim()
            ? "error"
            : r.error
              ? "stopped"
              : "done"
          : answerOf(t.a)
            ? "writing"
            : r.thinking
              ? "thinking"
              : "asking";
        this.changed();
        if (r.done) break;
      }
    } catch (e) {
      if (signal.aborted) t.state = "stopped";
      else {
        t.state = "error";
        t.error = friendly(e);
      }
      this.changed();
    } finally {
      t.ctrl = null;
      this.changed();
    }
  }
  /** Stops the answer that's being written (what came of it stays). */
  stop() {
    const t = this.turns.at(-1);
    if (!t?.ctrl) return;
    t.ctrl.abort();
    if (t.id) stopAsk(t.id);
    t.state = "stopped";
    this.changed();
  }
  /** Closes the box (the answer under way stops); `focus`: the keyboard goes back to the text. */
  close(focus: boolean) {
    this.stop();
    this.closed = true;
    if (this.where()) this.view.dispatch({ effects: setAsk.of(null) });
    if (focus) this.view.focus();
  }

  /** Puts code from an answer in place of what it's about (`below`: on a new line under it), as one step to undo. */
  put(code: string, below: boolean) {
    putCode(this, code, below);
  }
  /** The conversation becomes a chat, with the code as its first message's context; the box closes. */
  toChat() {
    return continueInChat(this);
  }
}
