// What the chat's mail tools do to the compose window (through MailView, shared/mail-desk.ts): read it as it is,
// change its fields where the person hasn't changed them meanwhile, and send it as it is once the person said yes.
import { type MutableRefObject, useRef, useState } from "react";
import type { DeskCompose, Fill } from "../../../shared/mail-desk";
import { toHtml, toText } from "./html";
import type { ComposeHandle, Draft } from "./types";
import type { DraftCore } from "./useDraft";

/** The fields the chat can change, as the window names them (`changed` from fillFrom). */
const FIELDS: Record<string, string> = {
  to: "compose.fieldTo",
  cc: "compose.fieldCc",
  bcc: "compose.fieldBcc",
  subject: "compose.fieldSubject",
  text: "compose.fieldText",
  "a passage of the text": "compose.fieldText",
  "a paragraph added": "compose.fieldText",
};

interface Parts {
  first: Draft;
  desk?: MutableRefObject<ComposeHandle | null>;
  deliver: () => Promise<string>;
  setMore: (more: boolean) => void;
  setBefore: (before: string | null) => void;
}

export function useComposeDesk(core: DraftCore, { first, desk, deliver, setMore, setBefore }: Parts) {
  const { now, editor, set, touched, busy, busyNow } = core;
  /** What the chat changed last (keys of the fields), for a few seconds. */
  const [told, setTold] = useState<string[]>([]);
  const toldTimer = useRef(0);
  /** The window as the chat's tools read it: the fields, the text without the signature, the files. */
  const stateNow = (): DeskCompose => {
    const { d: o, files: attached } = now.current;
    return {
      kind: o.reply ? "reply" : o.forward ? "forward" : first.draftId ? "draft" : "new",
      account: o.account,
      to: o.to,
      cc: o.cc,
      bcc: o.bcc,
      subject: o.subject,
      body: editor.current ? toText(editor.current, false) : "",
      files: [...(o.carry?.files || []).map((f) => f.name), ...attached.map((f) => f.name)],
    };
  };
  const same = (a: string, b: string) => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();
  /** A change from the chat: a field the person changed since the tool read it (`base`) stays as they wrote it. */
  function fillFrom(set: Fill, base: Partial<Record<string, string>>) {
    const was = stateNow(),
      el = editor.current!,
      changed: string[] = [],
      kept: string[] = [],
      patch: Partial<Draft> = {};
    for (const f of ["to", "cc", "bcc", "subject"] as const) {
      if (set[f] === undefined) continue;
      if (base[f] === undefined || same(base[f]!, was[f])) {
        patch[f] = set[f];
        changed.push(f);
      } else kept.push(f);
    }
    let body = was.body,
      whole = false;
    if (set.body !== undefined) {
      if (base.body === undefined || same(base.body, was.body)) {
        body = set.body;
        whole = true;
        changed.push("text");
      } else kept.push("text");
    }
    if (set.replace?.find) {
      if (body.includes(set.replace.find)) {
        body = body.replace(set.replace.find, set.replace.with);
        whole = true;
        changed.push("a passage of the text");
      } else kept.push("replace");
    }
    const sig = el.querySelector("[data-sig]");
    if (whole) el.innerHTML = toHtml(body.replace(/\s+$/, "")) + (sig?.outerHTML || "");
    if (set.add) {
      // (Added under what's there, which keeps its formatting.)
      const more = `${el.textContent?.trim() ? "<div><br></div>" : ""}${toHtml(set.add.trim())}`;
      if (!el.textContent?.trim()) el.innerHTML = toHtml(set.add.trim()) + (sig?.outerHTML || "");
      else if (el.querySelector("[data-sig]")) el.querySelector("[data-sig]")!.insertAdjacentHTML("beforebegin", more);
      else el.insertAdjacentHTML("beforeend", more);
      changed.push("a paragraph added");
    }
    if (!changed.length) return { changed, kept };
    now.current = { ...now.current, d: { ...now.current.d, ...patch } };
    if (patch.cc || patch.bcc) setMore(true);
    setBefore(null);
    set_(patch);
    setTold([...new Set(changed.map((c) => FIELDS[c]).filter(Boolean))]);
    clearTimeout(toldTimer.current);
    toldTimer.current = window.setTimeout(() => setTold([]), 8000);
    return { changed, kept };
  }
  const set_ = (patch: Partial<Draft>) => {
    if (Object.keys(patch).length) set(patch);
    else touched();
  };
  if (desk)
    desk.current = {
      state: stateNow,
      fill: fillFrom,
      send: async (expect) => {
        const is = stateNow();
        if (busyNow.current || busy) return "the compose window is busy (the AI is writing in it, or it's being sent)";
        if (!(["to", "cc", "bcc", "subject", "body"] as const).every((f) => same(is[f], expect[f])))
          return "the email was changed after the user was asked, so it wasn't sent; ask them again";
        return deliver();
      },
    };
  return { told, toldTimer, stateNow };
}
