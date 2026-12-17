// The artifact in the answer: a card that opens its code beside the conversation.
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { FileText } from "lucide-react";
import { linesOf } from "../CodeBlock";
import type { ArtifactHost, ProjectFile } from "./host";
import { NAMES } from "./languages";
import { baseOf } from "./names";
import { ArtifactPanel } from "./ArtifactPanel";

/** The artifact in the answer: a card that opens it beside the conversation. A project file is shown by the chat
 *  (it knows all of them); a block without a name draws the panel itself while it is the one shown, into the chat's
 *  element for it, so the panel always has the code as it is now. */
export function ArtifactCard({
  host,
  id,
  lang,
  text,
  title: given,
  writing,
  file,
}: {
  host: ArtifactHost;
  id: string;
  lang: string;
  text: string;
  title: string;
  writing: boolean;
  file?: ProjectFile;
}) {
  const { t } = useTranslation("chat");
  const known = NAMES[lang],
    kind = known?.[0] || lang,
    lines = linesOf(text);
  const title = given || (kind ? t("art.codeOf", { kind }) : t("art.code"));
  const shown = host.shown === id;
  /** The file was written again or edited further down: the panel has it as it is now. */
  const older = !!file && !writing && file.text !== text;
  // It started to be written just now: the panel opens on it by itself (the chat decides whether there's room).
  const { open } = host;
  useEffect(() => {
    if (writing) open(id, true);
  }, [writing, id, open]);
  return (
    <>
      <button
        type="button"
        className={`art-card${shown ? " on" : ""}`}
        onClick={() => host.open(id)}
        title={older ? t("art.olderTip") : shown ? undefined : t("art.openTip")}
      >
        <FileText />
        <b>{title}</b>
        <small>
          {writing
            ? t("art.writingLines", { count: lines })
            : [kind, t("art.lines", { count: lines }), older && t("art.older")].filter(Boolean).join(" · ")}
        </small>
      </button>
      {!file &&
        shown &&
        host.panel &&
        createPortal(
          <ArtifactPanel
            title={title}
            lang={lang}
            text={text}
            writing={writing}
            onClose={host.close}
            saveAs={
              given
                ? baseOf(given)
                : `${lang === "html" || lang === "htm" ? "index" : lang === "svg" ? "image" : "code"}.${known?.[1] || "txt"}`
            }
          />,
          host.panel,
        )}
    </>
  );
}
