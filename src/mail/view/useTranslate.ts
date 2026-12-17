// One email put into another language by the model: shown in place of its text as it's written, until the original
// is asked for; and the menu of languages, which closes on Escape and on a click elsewhere.
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { streamLines } from "../../api";
import { ownLang } from "../langs";
import { LANG } from "../places";
import type { Msg } from "../types";

export function useTranslate(model: string) {
  const { t } = useTranslation("mail");
  /** One email put into another language by the model: shown in place of its text until the original is asked for. */
  const [tr, setTr] = useState<{
    id: string;
    lang: string;
    text: string;
    busy: boolean;
    show: boolean;
    error?: string;
  } | null>(null);
  const [langs, setLangs] = useState<{ find: string } | null>(null);
  const [lang, setLang] = useState(ownLang);
  const trans = useRef<AbortController | null>(null),
    langPop = useRef<HTMLSpanElement>(null);

  /** The email being read, in another language: the model's translation of its words, shown as it's written. */
  async function translate(m: Msg, into: string) {
    const to = into.trim().slice(0, 60);
    if (!to) return;
    trans.current?.abort();
    const ctrl = (trans.current = new AbortController());
    let text = "",
      failed = "";
    setLangs(null);
    setLang(to);
    localStorage.setItem(LANG, to);
    setTr({ id: m.id, lang: to, text: "", busy: true, show: true });
    try {
      await streamLines<{ type: string; delta?: string; error?: string }>(
        "/api/mail/ai",
        { task: "translate", model, draft: m.text, instruction: to },
        (ev) => {
          if (ctrl.signal.aborted) return;
          if (ev.type === "text" && ev.delta) {
            text += ev.delta;
            setTr((was) => (was ? { ...was, text } : was));
          }
          if (ev.type === "error") failed = ev.error || t("read.translateError");
        },
        ctrl.signal,
      );
    } catch (e) {
      if (!ctrl.signal.aborted) failed = (e as Error).message;
    }
    if (!ctrl.signal.aborted)
      setTr((was) => (was ? { ...was, text, busy: false, ...(failed ? { error: failed } : {}) } : was));
  }
  // The language menu closes on Escape and on a click elsewhere.
  const picking = !!langs;
  useEffect(() => {
    if (!picking) return;
    const away = (e: MouseEvent) => {
      if (!langPop.current?.contains(e.target as Node)) setLangs(null);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setLangs(null);
      }
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc, true);
    };
  }, [picking]);
  return { tr, setTr, langs, setLangs, lang, trans, langPop, translate };
}

export type Translator = ReturnType<typeof useTranslate>;
