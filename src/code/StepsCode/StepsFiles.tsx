// Under an answer: the files it changed, to open beside the chat.
import { useContext, useMemo } from "react";
import { Pencil } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Part } from "../../../shared/types";
import { nameOf } from "../StepsDiff";
import { StepsHost } from "../StepsHost";
import { canThumb, FileThumb } from "../FileThumb";
import { isCode } from "./step-kinds";

/** Under an answer: the files it changed (each with how much), to open beside the chat with what changed. */
export function StepsFiles({ parts }: { parts: Part[] }) {
  const { t } = useTranslation("code");
  const host = useContext(StepsHost);
  const files = useMemo(() => {
    const by = new Map<string, { file: string; added: number; removed: number; line?: number }>();
    for (const s of parts.filter(isCode)) {
      if (!s.file || s.status !== "done" || (s.kind !== "edit" && s.kind !== "write")) continue;
      const f = by.get(s.file) || { file: s.file, added: 0, removed: 0, line: s.line };
      f.added += s.added || 0;
      f.removed += s.removed || 0;
      by.set(s.file, f);
    }
    return [...by.values()];
  }, [parts]);
  if (!files.length) return null;
  return (
    <div className="steps-files">
      <span className="steps-files-head">
        <Pencil /> {t("stepsCode.changedFiles", { count: files.length })}
      </span>
      {files.map((f) => {
        const inside = (
          <>
            {host.folder && canThumb(f.file) && <FileThumb root={host.folder} path={f.file} v={f.added + f.removed} />}
            <span>{nameOf(f.file)}</span>
            {f.added || f.removed ? (
              <span className="steps-delta">
                {!!f.added && <b className="add">+{f.added}</b>}
                {!!f.removed && <b className="del">−{f.removed}</b>}
              </span>
            ) : null}
          </>
        );
        return host.open ? (
          <button
            type="button"
            key={f.file}
            className="steps-file"
            title={t("stepsCode.fileTip", { file: f.file })}
            onClick={() => host.open!(f.file, f.line, true)}
          >
            {inside}
          </button>
        ) : (
          <span key={f.file} className="steps-file" title={f.file}>
            {inside}
          </span>
        );
      })}
    </div>
  );
}
