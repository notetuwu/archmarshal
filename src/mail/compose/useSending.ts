// Sending, closing and discarding the email being written: closing keeps it under Drafts, the bin takes it out.
import { useTranslation } from "react-i18next";
import { askConfirm } from "../../Ask";
import { post } from "../../api";
import { toText } from "./html";
import type { Draft } from "./types";
import type { DraftCore } from "./useDraft";

export function useSending(core: DraftCore, onSent: (d: Draft) => void, onClose: (kept: boolean) => void) {
  const { t } = useTranslation("mail");
  const { d, busy, setBusy, busyNow, setNote, editor, now, dirty, saving, timer, payload, save, empty } = core;
  async function send() {
    if (busy) return;
    const text = toText(editor.current!, false);
    if (!d.subject.trim() && !(await askConfirm({ ask: t("compose.noSubjectConfirm"), ok: t("common:actions.send") })))
      return;
    if (
      /\[[^\]\n]{2,60}\]/.test(text) &&
      !(await askConfirm({ ask: t("compose.placeholdersConfirm"), ok: t("common:actions.send") }))
    )
      return;
    await deliver();
  }
  /** Sends what the window holds: "" once sent, else why not. (The chat's mail_send comes here once the person said yes
   *  to who it goes to and its subject, so it doesn't ask again.) */
  async function deliver(): Promise<string> {
    setBusy("send");
    busyNow.current = "send";
    setNote("");
    clearTimeout(timer.current);
    try {
      if (saving.current) await saving.current.catch(() => {});
      await post("/api/mail/send", payload());
      dirty.current = false;
      onSent(now.current.d);
      return "";
    } catch (e) {
      setNote((e as Error).message);
      setBusy("");
      busyNow.current = "";
      return (e as Error).message;
    }
  }
  /** Closing keeps it under Drafts; the bin takes it out of there too. */
  async function close() {
    if (busy === "send") return;
    clearTimeout(timer.current);
    setBusy("close");
    try {
      onClose(await save());
    } catch (e) {
      setNote(t("compose.saveError", { error: (e as Error).message }));
      dirty.current = false;
      setBusy("");
    }
  }
  async function discard() {
    if (!empty && !(await askConfirm({ ask: t("compose.discardConfirm"), ok: t("common:ask.discard"), danger: true })))
      return;
    clearTimeout(timer.current);
    dirty.current = false;
    if (saving.current) await saving.current.catch(() => {});
    if (now.current.d.draftId)
      await post("/api/mail/draft/delete", { account: d.account, draftId: now.current.d.draftId }).catch(() => {});
    onClose(false);
  }
  return { send, deliver, close, discard };
}
