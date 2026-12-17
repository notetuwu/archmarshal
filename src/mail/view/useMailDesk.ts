// What the chat's mail tools ask (src/mailDesk.ts): done as the person would do it by hand, and answered.
import { type MutableRefObject, useEffect, useRef } from "react";
import type { DeskAck, DeskCommand } from "../../../shared/mail-desk";
import { type ComposeHandle, type Draft, emptyDraft } from "../compose";
import { takeDesk, tellDesk } from "../../mailDesk";
import type { Reader } from "./useReader";

interface Parts {
  setSubs: (subs: boolean) => void;
  setSmart: (smart: boolean) => void;
  setAccount: (account: string) => void;
  setTyped: (typed: string) => void;
  setQ: (q: string) => void;
  reader: Reader;
  load: (more?: string, quiet?: boolean) => void;
  setAsking: (asking: { text: string; chat: string } | null) => void;
  reportNow: MutableRefObject<() => void>;
  composeRef: MutableRefObject<ComposeHandle | null>;
  opening: MutableRefObject<number>;
  compose: (draft: Draft) => void;
}

export function useMailDesk(p: Parts) {
  const { setSubs, setSmart, setAccount, setTyped, setQ, load, setAsking, reportNow, composeRef, opening, compose } = p;
  const { open, setOpen, readThread } = p.reader;
  const deskNow = useRef<(cmd: DeskCommand) => void>(() => {});
  deskNow.current = (cmd) => {
    const ack = (a: Omit<DeskAck, "id">) =>
      tellDesk({ ack: { id: cmd.id, compose: composeRef.current?.state() ?? null, ...a } });
    if (cmd.do === "search") {
      setSubs(false);
      setSmart(false);
      setAccount("");
      setTyped(cmd.q);
      setQ(cmd.q);
      setOpen(null);
      return ack({ ok: true });
    }
    if (cmd.do === "open") {
      setSubs(false);
      setOpen({ account: cmd.account, id: cmd.thread });
      return ack({ ok: true });
    }
    if (cmd.do === "list") {
      setOpen(null);
      return ack({ ok: true });
    }
    if (cmd.do === "reload") {
      load("", true);
      if (open) readThread(open, true);
      return ack({ ok: true });
    }
    if (cmd.do === "asking") {
      setAsking(cmd.text ? { text: cmd.text, chat: cmd.chat } : null);
      return ack({ ok: true });
    }
    if (cmd.do === "report") {
      reportNow.current();
      return ack({ ok: true });
    }
    if (cmd.do === "compose") {
      const was = composeRef.current?.state();
      if (was && (was.to.trim() || was.subject.trim() || was.body.trim()))
        return ack({ ok: false, error: "An email is being written already." });
      opening.current = cmd.id;
      setSubs(false);
      compose({
        ...emptyDraft(String(cmd.draft.account || "")),
        ...(cmd.draft as Partial<Draft>),
        quote: !!cmd.draft.reply,
      });
      if (cmd.open) setOpen({ account: cmd.open.account, id: cmd.open.thread });
      return;
    }
    const c = composeRef.current;
    if (!c) return ack({ ok: false, error: "No email is being written." });
    if (cmd.do === "fill") {
      const r = c.fill(cmd.set, cmd.base);
      return ack({ ok: true, ...r });
    }
    if (cmd.do === "send")
      c.send(cmd.expect).then((error) =>
        tellDesk({
          ack: { id: cmd.id, ok: !error, ...(error ? { error } : {}), compose: composeRef.current?.state() ?? null },
        }),
      );
  };
  useEffect(() => takeDesk((cmd) => deskNow.current(cmd)), []);
}
