// A message of theirs in the conversation: its pictures, text files and references, what they wrote, and Copy,
// Edit and Retry under it.
import { useContext, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { Check, Copy, FileText, Pencil, RotateCcw } from "lucide-react";
import { SentRefs } from "../code/chatRef";
import { openMenu } from "../ContextMenu";
import { openPictures } from "../PictureView";
import { Projects } from "../projects/runs";
import { sizeOf, TextReader } from "../TextReader";
import { picSrc, split } from "./helpers";
import type { Editing, Shown } from "./types";
import { EditAsked } from "./EditAsked";

/** What they sent: the pictures, the text files as chips, and what they wrote. And, when the answer to it never came,
 *  a quiet Retry under it; Copy and Edit under it on the pointer. */
export function Asked({ m, retry, edit }: { m: Shown; retry?: () => void; edit?: Editing }) {
  const { t } = useTranslation("chat");
  const { said: all, files, refs } = split(m.text || "");
  // A message another chat of the project sent: said so above it, in that chat's colour, and a click shows that chat.
  const projects = useContext(Projects),
    from = m.from,
    sender = from && projects.byChat.get(from.chatId);
  const said =
    from && all.startsWith(`Message from ${from.title}:`)
      ? all.slice(`Message from ${from.title}:`.length).trim()
      : all;
  const [reading, setReading] = useState<number | null>(null);
  const read = reading === null ? null : files[reading];
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(said).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      },
      () => {
        /* not allowed */
      },
    );
  };
  if (edit?.on) return <EditAsked said={said} edit={edit} />;
  return (
    <>
      <div
        className={`rc-msg me${from ? " from" : ""}`}
        onContextMenu={(e) =>
          openMenu(
            e,
            [
              said && { icon: Copy, label: t("common:contextMenu.copyMessage"), run: copy },
              edit && { icon: Pencil, label: t("common:contextMenu.editMessage"), run: edit.start },
              retry && { icon: RotateCcw, label: t("common:actions.tryAgain"), run: retry },
            ],
            true,
          )
        }
      >
        {from && (
          <button
            type="button"
            className="from-chat"
            title={t("asked.fromTip", { chat: sender?.title || from.title })}
            onClick={() => projects.openChat(from.chatId)}
          >
            <i />{" "}
            <Trans
              t={t}
              i18nKey="asked.from"
              values={{ chat: sender?.title || from.title }}
              components={{ b: <b /> }}
            />
          </button>
        )}
        {m.images?.length || files.length || refs.length ? (
          <div className="sent-files">
            {(m.images || []).map((p, i) => (
              <button
                key={i}
                type="button"
                className="sent-pic"
                title={t("attach.pictureTip")}
                onClick={() =>
                  openPictures(
                    m.images!.map((x) => ({ src: picSrc(x) })),
                    i,
                  )
                }
              >
                <img src={picSrc(p)} alt="" />
              </button>
            ))}
            {files.map((f, i) => (
              <button
                key={i}
                type="button"
                className="att-tile sent-file"
                title={t("attach.fileTip", { name: f.name, size: sizeOf(f.text) })}
                onClick={() => setReading(i)}
              >
                <FileText />
                <span className="att-name">{f.name}</span>
              </button>
            ))}
            {refs.length > 0 && <SentRefs refs={refs} />}
          </div>
        ) : null}
        {said}
        {read && <TextReader title={read.name} text={read.text} onClose={() => setReading(null)} />}
      </div>
      {(retry || edit || said) && (
        <div className={`rc-acts me${retry || copied ? " shown" : ""}`}>
          {said && (
            <button
              type="button"
              className="icon-btn"
              onClick={copy}
              title={copied ? t("common:actions.copied") : t("asked.copyTip")}
            >
              {copied ? <Check /> : <Copy />}
            </button>
          )}
          {edit && (
            <button
              type="button"
              className="icon-btn"
              onClick={edit.start}
              title={edit.coding ? t("asked.editCodeTip") : t("asked.editTip")}
            >
              <Pencil />
            </button>
          )}
          {retry && (
            <button type="button" className="link-btn rc-retry" onClick={retry}>
              <RotateCcw /> {t("common:actions.tryAgain")}
            </button>
          )}
        </div>
      )}
    </>
  );
}
