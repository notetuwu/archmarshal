// The model's help in the compose window: it writes into the message box (above the signature), and what was there
// can be had back with Undo.
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { streamLines } from "../../api";
import { askText } from "../../Ask";
import { toHtml, toText } from "./html";
import type { DraftCore } from "./useDraft";

export function useComposeAi(core: DraftCore, model: string) {
  const { t } = useTranslation("mail");
  const { d, busy, setBusy, setNote, editor, touched } = core;
  const [wish, setWish] = useState("");
  const [before, setBefore] = useState<string | null>(null);
  const stop = useRef<AbortController | null>(null);
  /** The model writes into the message box (above the signature); what was there can be had back with Undo. */
  async function ai(task: string, instruction = "") {
    if (busy) return;
    if (task === "translate") {
      instruction =
        (await askText({
          title: t("compose.translateTitle"),
          label: t("compose.translatePrompt"),
          value: t("compose.translateDefault"),
          ok: t("compose.translateOk"),
        })) || "";
      if (!instruction) return;
    }
    const el = editor.current!,
      was = el.innerHTML,
      sig = el.querySelector("[data-sig]")?.outerHTML || "",
      ctrl = (stop.current = new AbortController());
    const show = (text: string) => {
      el.innerHTML = toHtml(text) + sig;
    };
    let got = "",
      failed = "";
    setBusy(task);
    setNote("");
    setBefore(null);
    try {
      await streamLines<{ type: string; delta?: string; error?: string }>(
        "/api/mail/ai",
        {
          task,
          model,
          draft: toText(el, false),
          instruction,
          account: d.account,
          thread: d.thread,
          to: d.to,
          subject: d.subject,
          forward: !!d.forward,
        },
        (ev) => {
          if (ev.type === "text" && ev.delta) {
            got += ev.delta;
            show(got.replace(/^\s+/, ""));
          }
          if (ev.type === "error") failed = ev.error || t("compose.aiError");
        },
        ctrl.signal,
      );
    } catch (e) {
      if (!ctrl.signal.aborted) failed = (e as Error).message;
    }
    if (failed || !got.trim()) {
      el.innerHTML = was;
      setNote(failed || (ctrl.signal.aborted ? "" : t("compose.aiNothing")));
    } else {
      show(got.trim());
      setBefore(was);
      touched();
      if (task === "write") setWish("");
    }
    stop.current = null;
    setBusy("");
  }
  return { wish, setWish, before, setBefore, stop, ai };
}
