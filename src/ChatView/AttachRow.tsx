// What's attached to the message being written, as chips: the references to code (outside code mode), pictures and
// text files (a click opens them), and what the box has to say.
import { useTranslation } from "react-i18next";
import { FileText, X } from "lucide-react";
import { linesIn, sizeOf } from "../TextReader";
import { picSrc } from "./helpers";
import type { ChatCtx } from "./useChat";

export function AttachRow({ c }: { c: ChatCtx }) {
  const { t } = useTranslation("chat");
  const { attached, setAttached, fileNote, sharp, refs, code, viewPic, setReading, picked } = c;
  return (
    <div className="cp-attach">
      {!code.row && refs.chips}
      {attached.map((f, i) =>
        "picture" in f ? (
          <span
            key={i}
            className="cp-file pic"
            role="button"
            tabIndex={0}
            title={t("attach.pictureTip")}
            onClick={() => viewPic(f)}
            onKeyDown={(e) => {
              if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                viewPic(f);
              }
            }}
          >
            <img src={picSrc(f.picture)} alt={f.name} />
            <button
              type="button"
              title={t("common:actions.remove")}
              onClick={(e) => {
                e.stopPropagation();
                setAttached((now) => now.filter((_, n) => n !== i));
              }}
            >
              <X />
            </button>
          </span>
        ) : (
          <span
            key={i}
            className="cp-file text att-tile"
            role="button"
            tabIndex={0}
            title={t("attach.fileTip", { name: f.name, size: sizeOf(f.text) })}
            onClick={() => setReading(i)}
            onKeyDown={(e) => {
              if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                setReading(i);
              }
            }}
          >
            <FileText />
            <span className="att-name">{f.name}</span>
            {f.pasted && <small>{linesIn(f.text)}</small>}
            <button
              type="button"
              title={t("common:actions.remove")}
              onClick={(e) => {
                e.stopPropagation();
                setReading(null);
                setAttached((now) => now.filter((_, n) => n !== i));
              }}
            >
              <X />
            </button>
          </span>
        ),
      )}
      {fileNote && <span className="cp-note">{fileNote}</span>}
      {sharp.note}
      {attached.some((f) => "picture" in f) && picked?.vision === false && (
        <span className="cp-note">{t("attach.noVision", { model: picked.name })}</span>
      )}
    </div>
  );
}
