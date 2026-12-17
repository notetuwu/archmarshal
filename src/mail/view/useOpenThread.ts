// A conversation opened: read from Gmail, the chat panel (when open) turned to it, a draft in Drafts opened for
// writing, and the conversation marked read, as in any mailbox (for an account that may change things).
import { type Dispatch, type SetStateAction, useEffect } from "react";
import { post } from "../../api";
import { focusOf } from "../format";
import type { Msg, Page, Unread } from "../types";
import type { Reader } from "./useReader";
import type { Side } from "./useSide";

interface Parts {
  reader: Reader;
  box: string;
  list: Page | null;
  setList: Dispatch<SetStateAction<Page | null>>;
  setCounts: Dispatch<SetStateAction<Unread>>;
  setSide: Dispatch<SetStateAction<Side | null>>;
  continueDraft: (m: Msg) => void;
}

export function useOpenThread({ reader, box, list, setList, setCounts, setSide, continueDraft }: Parts) {
  const { open, openKey, setThread, readThread } = reader;
  useEffect(() => {
    if (!open) {
      setThread(null);
      return;
    }
    let gone = false;
    readThread(open).then((t) => {
      if (!t || gone) return;
      // The chat panel, when it's open, is about what's being read.
      setSide((was) => (was ? { ...was, focus: focusOf(t) } : was));
      // In Drafts, a draft opens for writing.
      const kept = t.messages.filter((m) => m.draft).at(-1);
      if (box === "DRAFT" && kept) continueDraft(kept);
      // Opened means read, as in any mailbox (for an account that may change things).
      if (!t.unread || !list?.accounts.some((a) => a.email === t.account && !a.readOnly)) return;
      post("/api/mail/move", { account: t.account, id: t.id, action: "read" })
        .then(() => {
          setList((was) =>
            was
              ? {
                  ...was,
                  threads: was.threads.map((x) =>
                    x.id === t.id && x.account === t.account ? { ...x, unread: false } : x,
                  ),
                }
              : was,
          );
          setCounts((c) => ({
            total: Math.max(0, c.total - 1),
            by: { ...c.by, [t.account]: Math.max(0, (c.by[t.account] || 0) - 1) },
          }));
        })
        .catch(() => {});
    });
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openKey]);
}
