// The conversation being read: which one is open, as Gmail has it, the email shown in it (and whether it's closed),
// the folded middle of a long one, pictures from the internet, dark colours, and the label menu.
import { useCallback, useState } from "react";
import { api } from "../../api";
import { DARK } from "../places";
import type { Full } from "../types";
import type { Translator } from "./useTranslate";

export function useReader({ setTr, setLangs, trans }: Pick<Translator, "setTr" | "setLangs" | "trans">) {
  const [open, setOpen] = useState<{ account: string; id?: string; message?: string } | null>(null);
  const [thread, setThread] = useState<Full | null>(null);
  const [threadError, setThreadError] = useState("");
  const [shown, setShown] = useState("");
  /** The email being read, closed again by clicking its header (in a conversation of several). */
  const [closed, setClosed] = useState(false);
  const [folded, setFolded] = useState(true);
  const [pictures, setPictures] = useState(false);
  const [dark, setDark] = useState(() => localStorage.getItem(DARK) !== "off");
  const [labelling, setLabelling] = useState(false);

  const openKey = open ? `${open.account}/${open.id || ""}/${open.message || ""}` : "";
  const readThread = useCallback(async (o: { account: string; id?: string; message?: string }, quiet = false) => {
    if (!quiet) {
      setThread(null);
      setThreadError("");
      setPictures(false);
      setFolded(true);
      setLabelling(false);
      setTr(null);
      setLangs(null);
      trans.current?.abort();
    }
    try {
      const t = await api<Full>(
        `/api/mail/thread?${new URLSearchParams({ account: o.account, ...(o.id ? { id: o.id } : { message: o.message || "" }) })}`,
      );
      setThread(t);
      // The email asked for (else the newest) is the one shown; read again after sending, the new one.
      setClosed(false);
      setShown(quiet ? t.messages.at(-1)!.id : t.messages.find((m) => m.id === o.message)?.id || t.messages.at(-1)!.id);
      return t;
    } catch (e) {
      if (!quiet) setThreadError((e as Error).message);
      return null;
    }
  }, []);
  return {
    open,
    setOpen,
    openKey,
    thread,
    setThread,
    threadError,
    shown,
    setShown,
    closed,
    setClosed,
    folded,
    setFolded,
    pictures,
    setPictures,
    dark,
    setDark,
    labelling,
    setLabelling,
    readThread,
  };
}

export type Reader = ReturnType<typeof useReader>;
