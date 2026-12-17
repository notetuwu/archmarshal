// What's done to Mail's conversations by hand: archive, bin, star, a label and the like (with a toast to undo);
// a reply, a reply to all or a forward, ready to write; a draft kept in Gmail, opened to go on writing.
import type { Dispatch, SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import { api, post } from "../../api";
import { type Draft, type Kept, emptyDraft } from "../compose";
import { address, re } from "../format";
import { DONE, UNDO } from "../places";
import type { Msg, Page, Thread, Unread } from "../types";
import type { Reader } from "./useReader";

interface Parts {
  setList: Dispatch<SetStateAction<Page | null>>;
  setCounts: Dispatch<SetStateAction<Unread>>;
  setThread: Reader["setThread"];
  setOpen: Reader["setOpen"];
  say: (text: string, undo?: { account: string; id: string; action: string }) => void;
  load: (more?: string, quiet?: boolean) => void;
  compose: (draft: Draft) => void;
}

export function useMailActions({ setList, setCounts, setThread, setOpen, say, load, compose }: Parts) {
  const { t } = useTranslation("mail");
  /** Archive, bin, star, a label and the like, on the open conversation. */
  async function move(th: { account: string; id: string }, action: string, undoing = false) {
    try {
      await post("/api/mail/move", { account: th.account, id: th.id, action });
      const same = (x: Thread) => x.id === th.id && x.account === th.account,
        [verb, label] = action.split(":");
      if (action === "star" || action === "unstar") {
        setList((was) =>
          was ? { ...was, threads: was.threads.map((x) => (same(x) ? { ...x, starred: action === "star" } : x)) } : was,
        );
        setThread((was) => (was && was.id === th.id ? { ...was, starred: action === "star" } : was));
      } else if (verb === "label" || verb === "unlabel") {
        setThread((was) =>
          was && was.id === th.id
            ? { ...was, labels: verb === "label" ? [...was.labels, label] : was.labels.filter((l) => l !== label) }
            : was,
        );
      } else if (action === "unread") {
        setList((was) =>
          was ? { ...was, threads: was.threads.map((x) => (same(x) ? { ...x, unread: true } : x)) } : was,
        );
        setCounts((c) => ({ total: c.total + 1, by: { ...c.by, [th.account]: (c.by[th.account] || 0) + 1 } }));
        setOpen(null);
        say(t("toast.markedUnread"));
      } else {
        // It left the place being looked at (or came back to it).
        setOpen(null);
        if (undoing) load();
        else setList((was) => (was ? { ...was, threads: was.threads.filter((x) => !same(x)) } : was));
        say(DONE[action] ? t(DONE[action]) : t("toast.done"), undoing ? undefined : { ...th, action: UNDO[action] });
      }
    } catch (e) {
      say((e as Error).message);
    }
  }

  /** A reply (to the sender, or to everyone) or a forward of one email, ready to write. */
  function answer(m: Msg, kind: "reply" | "all" | "forward") {
    const me = address(m.account),
      back = m.mine ? m.to : m.replyTo || m.from;
    if (kind === "forward")
      return compose({
        ...emptyDraft(m.account),
        subject: re(m.subject, "Fwd"),
        forward: m.id,
        thread: m.threadId,
        ...(m.files.length ? { carry: { id: m.id, files: m.files } } : {}),
      });
    const others =
      kind === "all"
        ? [...(m.mine ? [] : m.to.split(",")), ...m.cc.split(",")]
            .map((s) => s.trim())
            .filter((s) => s && address(s) !== me && address(s) !== address(back))
        : [];
    compose({
      ...emptyDraft(m.account),
      to: back,
      cc: others.join(", "),
      subject: re(m.subject, "Re"),
      reply: m.id,
      thread: m.threadId,
      quote: true,
    });
  }
  /** A draft kept in Gmail, opened to go on writing. */
  async function continueDraft(m: Msg) {
    try {
      const r = await api<{
        draftId: string;
        messageId: string;
        thread: string;
        to: string;
        cc: string;
        bcc: string;
        subject: string;
        text: string;
        html: string;
        files: Kept[];
        inReplyTo: string;
        references: string;
      }>(`/api/mail/draft?${new URLSearchParams({ account: m.account, message: m.id })}`);
      compose({
        ...emptyDraft(m.account),
        to: r.to,
        cc: r.cc,
        bcc: r.bcc,
        subject: r.subject,
        html: r.html,
        ...(r.html ? {} : { text: r.text }),
        draftId: r.draftId,
        thread: r.thread,
        inReplyTo: r.inReplyTo,
        references: r.references,
        ...(r.files.length ? { carry: { id: r.messageId, files: r.files } } : {}),
      });
    } catch (e) {
      say((e as Error).message);
    }
  }
  return { move, answer, continueDraft };
}

export type MailActions = ReturnType<typeof useMailActions>;
