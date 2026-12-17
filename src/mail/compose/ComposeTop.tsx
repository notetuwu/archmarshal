// The compose window's top: what's being written (new, reply, forward, draft), what the chat changed or that it's
// kept under Drafts, and the buttons to make it larger and to close it.
import { Maximize2, Minimize2, Sparkles, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatList } from "../../i18n/format";
import type { Draft } from "./types";

interface Props {
  d: Draft;
  first: Draft;
  told: string[];
  kept: boolean;
  big: boolean;
  setBig: (f: (b: boolean) => boolean) => void;
  onClose: () => void;
}

export function ComposeTop({ d, first, told, kept, big, setBig, onClose }: Props) {
  const { t } = useTranslation("mail");
  return (
    <div className="compose-top">
      <b>
        {d.reply
          ? t("compose.titleReply")
          : d.forward
            ? t("compose.titleForward")
            : d.draftId && first.draftId
              ? t("compose.titleDraft")
              : t("compose.titleNew")}
      </b>
      {told.length ? (
        <span className="muted compose-told">
          <Sparkles /> {t("compose.changedByChat", { fields: formatList(told.map((k) => t(k))) })}
        </span>
      ) : (
        kept && <span className="muted">{t("compose.saved")}</span>
      )}
      <span className="fill" />
      <button
        className="icon-btn"
        title={big ? t("compose.smallerTip") : t("compose.largerTip")}
        onClick={() => setBig((b) => !b)}
      >
        {big ? <Minimize2 /> : <Maximize2 />}
      </button>
      <button className="icon-btn" title={t("compose.closeTip")} onClick={onClose}>
        <X />
      </button>
    </div>
  );
}
