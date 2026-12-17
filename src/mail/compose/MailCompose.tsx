// Writing an email: a new one, a reply, a forward, or a draft that's continued. Formatted text with pictures in it,
// files attached, a signature, addresses suggested as they're typed, and the model's help with the text (write it
// from a few words, answer the conversation, correct or reword what's there). The model only ever fills the message
// box: nothing is sent until Send is pressed, and what's sent is what the box shows. While it's written the email is
// kept under Gmail's Drafts, so it's there on the phone too and survives closing the page.
import { type MutableRefObject, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DeskCompose } from "../../../shared/mail-desk";
import type { ModelList } from "../../../shared/types";
import { api } from "../../api";
import { ComposeAi } from "./ComposeAi";
import { ComposeFields } from "./ComposeFields";
import { ComposeFiles } from "./ComposeFiles";
import { ComposeFoot } from "./ComposeFoot";
import { ComposeTop } from "./ComposeTop";
import { DropVeil } from "./DropVeil";
import { FormatBar } from "./FormatBar";
import { signed, toHtml } from "./html";
import { PictureFrame } from "./PictureFrame";
import type { ComposeHandle, Contact, Draft } from "./types";
import { useComposeAi } from "./useComposeAi";
import { useComposeDesk } from "./useComposeDesk";
import { useDraft } from "./useDraft";
import { useFileDrag } from "./useFileDrag";
import { usePictures } from "./usePictures";
import { useSending } from "./useSending";

interface Props {
  first: Draft;
  accounts: string[];
  signatures: Record<string, string>;
  models: ModelList;
  model: string;
  onModel: (id: string) => void;
  onOpenSettings: () => void;
  /** Closed without sending: `kept` says whether it's under Drafts now. */
  onClose: (kept: boolean) => void;
  onSent: (d: Draft) => void;
  /** For the chat's mail tools: the window's handle, what it holds once it's open, and that it changed (a moment after typing). */
  desk?: MutableRefObject<ComposeHandle | null>;
  onOpened?: (s: DeskCompose) => void;
  onChange?: () => void;
  /** A chat asks the person whether to send it (its card's Allow or Deny): said above Send, with the way to that chat. */
  asking?: { text: string; chat: string } | null;
}

export function MailCompose({
  first,
  accounts,
  signatures,
  models,
  model,
  onModel,
  onOpenSettings,
  onClose,
  onSent,
  desk,
  onOpened,
  onChange,
  asking,
}: Props) {
  const { t } = useTranslation("mail");
  const [more, setMore] = useState(!!(first.cc || first.bcc));
  const [big, setBig] = useState(false);
  const [contacts, setContacts] = useState<Contact[]>([]);
  /** The AI's help under the text: closed until asked for. */
  const [aiOpen, setAiOpen] = useState(false);
  const core = useDraft(first, onChange);
  const { d, files, setFiles, busy, note, kept, empty, setEmpty, editor, dirty, timer, changeTimer, touched, set } =
    core;
  const { wish, setWish, before, setBefore, stop, ai } = useComposeAi(core, model);
  const { send, deliver, close, discard } = useSending(core, onSent, onClose);
  const { told, toldTimer, stateNow } = useComposeDesk(core, { first, desk, deliver, setMore, setBefore });
  const pictures = usePictures(core);
  const { pic, setPic, setTick, body, picture, frame } = pictures;
  const { over, handlers, dropped } = useFileDrag(core.attach);

  // The message box starts with what the draft holds (or the plain words it came as), and a new email with the signature.
  useEffect(() => {
    const el = editor.current!;
    el.innerHTML =
      (first.html || (first.text ? toHtml(first.text) : "<div><br></div>")) +
      (first.draftId || first.html.includes("data-sig") ? "" : signed(signatures[first.account] || ""));
    setEmpty(!el.textContent?.trim());
    dirty.current = !first.draftId && !!(first.text || first.html);
    (first.to ? el : document.querySelector<HTMLInputElement>(".compose input[name=to]"))?.focus();
    onOpened?.(stateNow());
    return () => {
      stop.current?.abort();
      clearTimeout(timer.current);
      clearTimeout(toldTimer.current);
      clearTimeout(changeTimer.current);
      if (desk) desk.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    api<Contact[]>(`/api/mail/contacts?account=${encodeURIComponent(d.account)}`)
      .then(setContacts)
      .catch(() => setContacts([]));
  }, [d.account]);
  // Another account to send from: its signature takes the place of the other's.
  const from = (account: string) => {
    editor.current?.querySelector("[data-sig]")?.remove();
    editor.current?.insertAdjacentHTML("beforeend", signed(signatures[account] || ""));
    set({ account });
  };

  const writing = !!busy && busy !== "send" && busy !== "close",
    fixed = !!(d.reply || d.forward || d.draftId);

  return (
    <div className={`compose${over ? " over" : ""}${big ? " big" : ""}`} {...handlers}>
      {over && <DropVeil over={over} dropped={dropped} picture={picture} />}
      <ComposeTop d={d} first={first} told={told} kept={kept} big={big} setBig={setBig} onClose={close} />
      <ComposeFields
        d={d}
        accounts={accounts}
        fixed={fixed}
        from={from}
        set={set}
        contacts={contacts}
        more={more}
        setMore={setMore}
      />
      <FormatBar run={core.run} picture={picture} aiOpen={aiOpen} setAiOpen={setAiOpen} />
      <div className="compose-body" ref={body}>
        <div
          ref={editor}
          className={`compose-text${empty ? " blank" : ""}`}
          onClick={(e) => setPic(e.target instanceof HTMLImageElement ? e.target : null)}
          onScroll={() => pic && setTick((t) => t + 1)}
          contentEditable={!writing}
          suppressContentEditableWarning
          role="textbox"
          aria-multiline
          data-placeholder={t("compose.messagePlaceholder")}
          onInput={() => {
            setBefore(null);
            touched();
          }}
          onPaste={(e) => {
            const pics = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
            if (pics.length) {
              e.preventDefault();
              picture(pics);
            }
          }}
        />
        {pic && frame && <PictureFrame pic={pic} frame={frame} pictures={pictures} touched={touched} />}
      </div>
      {(files.length > 0 || !!d.carry?.files.length) && (
        <ComposeFiles d={d} files={files} setFiles={setFiles} set={set} touched={touched} />
      )}
      {d.reply && (
        <label className="check compose-quote">
          <input type="checkbox" checked={d.quote} onChange={(e) => set({ quote: e.target.checked })} />{" "}
          {t("compose.quote")}
        </label>
      )}
      {d.forward && <span className="muted compose-quote">{t("compose.forwardHint")}</span>}
      {(aiOpen || writing) && (
        <ComposeAi
          d={d}
          wish={wish}
          setWish={setWish}
          writing={writing}
          busy={busy}
          empty={empty}
          before={before}
          ai={ai}
          onStop={() => stop.current?.abort()}
          onUndo={() => {
            editor.current!.innerHTML = before!;
            setBefore(null);
            touched();
          }}
          models={models}
          model={model}
          onModel={onModel}
          onOpenSettings={onOpenSettings}
        />
      )}
      <ComposeFoot
        d={d}
        busy={busy}
        note={note}
        asking={asking}
        onSend={send}
        attach={core.attach}
        onDiscard={discard}
      />
    </div>
  );
}
