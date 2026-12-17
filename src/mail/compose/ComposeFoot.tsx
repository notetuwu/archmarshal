// The bottom of the compose window: a chat asking whether to send it, what went wrong, Send, Attach and the bin.
import { Paperclip, Send, ShieldQuestion, Trash2, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Draft } from "./types";

interface Props {
  d: Draft;
  busy: string;
  note: string;
  asking?: { text: string; chat: string } | null;
  onSend: () => void;
  attach: (list: Iterable<File>) => void;
  onDiscard: () => void;
}

export function ComposeFoot({ d, busy, note, asking, onSend, attach, onDiscard }: Props) {
  const { t } = useTranslation("mail");
  return (
    <>
      {asking && (
        <p className="compose-note compose-asking">
          <ShieldQuestion /> {t("compose.asking")}{" "}
          <button
            type="button"
            className="link-btn"
            title={asking.text}
            onClick={() =>
              window.dispatchEvent(new CustomEvent("archmarshal-go", { detail: { kind: "chat", id: asking.chat } }))
            }
          >
            {t("compose.goToChat")}
          </button>
        </p>
      )}
      {note && (
        <p className="warn compose-note">
          <TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {note}
        </p>
      )}
      <div className="compose-foot">
        <button
          className="btn primary"
          disabled={!!busy || !(d.to.trim() || d.cc.trim() || d.bcc.trim())}
          onClick={onSend}
        >
          <Send /> {busy === "send" ? t("compose.sending") : t("compose.send")}
        </button>
        <label className="btn" title={t("compose.attachTip")}>
          <Paperclip /> {t("compose.attach")}
          <input
            type="file"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files) attach(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        <span className="fill" />
        <button className="icon-btn" title={t("compose.discardTip")} onClick={onDiscard}>
          <Trash2 />
        </button>
      </div>
    </>
  );
}
