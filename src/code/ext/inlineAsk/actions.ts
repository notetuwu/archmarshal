// What's done with the box's answers: code from one put in place of what it's about (or under it), as one step to
// undo; and the conversation made a chat (of the project, in a tile, when the folder is one), the box closing.
import { isolateHistory } from "@codemirror/commands";
import i18n from "i18next";
import { hostOf } from "../shared";
import { toChat } from "../inlineAsk-store";
import { projectsNow } from "../inlineAsk-bridge";
import { answerOf, friendly } from "./helpers";
import { lastLine, setRange } from "./field";
import type { AskModel } from "./model";

export function putCode(m: AskModel, code: string, below: boolean) {
  const a = m.where(),
    view = m.view,
    st = view.state,
    host = st.facet(hostOf);
  if (!a) return;
  if (st.readOnly) {
    host?.say(i18n.t("codeTools:menu.readOnly"));
    return;
  }
  const text = code.replace(/\r\n?/g, "\n");
  if (below) {
    const end = lastLine(a, st.doc).to;
    view.dispatch({
      changes: { from: end, insert: `\n${text}` },
      annotations: isolateHistory.of("full"),
      userEvent: "input",
    });
    host?.say(i18n.t("codeTools:ask.insertedToast", { line: st.doc.lineAt(end).number }), true);
  } else {
    view.dispatch({
      changes: { from: a.from, to: a.to, insert: text },
      effects: setRange.of({ from: a.from, to: a.from + text.length }),
      annotations: isolateHistory.of("full"),
      userEvent: "input",
    });
    host?.say(i18n.t("codeTools:ask.replacedToast"), true);
  }
}

export async function continueInChat(m: AskModel) {
  if (m.continuing) return;
  m.stop();
  const turns = m.answered().map((t) => ({ q: t.q, a: answerOf(t.a), model: t.model }));
  if (!turns.length) {
    m.note = i18n.t("codeTools:ask.askFirst");
    return m.changed();
  }
  const ctx = m.context();
  if (typeof ctx === "string") {
    m.note = ctx;
    return m.changed();
  }
  m.continuing = true;
  m.note = "";
  m.changed();
  try {
    const { before: _b, after: _a, beforeFrom: _bf, afterFrom: _af, ...about } = ctx;
    const r = await toChat({ ...about, model: m.modelId, turns });
    const host = m.view.state.facet(hostOf),
      pj = projectsNow();
    m.close(false);
    if (!pj) {
      host?.say(i18n.t("codeTools:ask.chatCreatedToast"), true);
      return;
    }
    pj.refresh();
    // (A chat of a project is shown in its project, once the page's list of projects has it.)
    if (r.project)
      for (let i = 0; i < 40 && !projectsNow()?.byChat.has(r.chatId); i++)
        await new Promise((ok) => setTimeout(ok, 150));
    (projectsNow() || pj).openChat(r.chatId);
  } catch (e) {
    m.continuing = false;
    m.note = i18n.t("codeTools:ask.chatError", { error: friendly(e) });
    m.changed();
  }
}
