// The head of the artifact panel: the file (or the menu of the project's files), Back and Forward through the pages
// looked at, code or preview, copy, download, and close.
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight, Check, Copy, Download, FileText, FolderDown, X } from "lucide-react";
import { useCopy } from "../CodeBlock";
import { zip } from "../zip";
import type { ProjectFile } from "./host";
import { save } from "./panel-helpers";
import { FileMenu } from "./FileMenu";

export function PanelHead({
  title,
  text,
  writing,
  saveAs,
  files,
  here,
  zipName,
  preview,
  setPreview,
  canPreview,
  trail,
  step,
  go,
  onClose,
}: {
  title: string;
  text: string;
  writing: boolean;
  saveAs: string;
  files: ProjectFile[];
  here: string;
  zipName?: string;
  preview: boolean;
  setPreview: (on: boolean) => void;
  /** A page or an SVG picture: it can be looked at, not only read. */
  canPreview: boolean;
  trail: { list: string[]; at: number };
  step: (by: number) => void;
  go: (id: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation("chat");
  const [copied, copy] = useCopy(text);
  const many = files.length > 1;
  return (
    <div className="art-head">
      <button type="button" className="icon-btn art-back" title={t("art.backToChat")} onClick={onClose}>
        <ArrowLeft />
      </button>
      {many ? (
        <FileMenu files={files} value={here} onChange={(id) => go(id)} />
      ) : (
        <b title={title}>
          <FileText /> <span>{title}</span>
        </b>
      )}
      {writing && <small className="dots">{t("art.writingDots")}</small>}
      <span className="fill" />
      {many && preview && (
        <>
          <button
            type="button"
            className="icon-btn"
            title={t("common:actions.back")}
            disabled={trail.at <= 0}
            onClick={() => step(-1)}
          >
            <ArrowLeft />
          </button>
          <button
            type="button"
            className="icon-btn"
            title={t("common:actions.forward")}
            disabled={trail.at >= trail.list.length - 1}
            onClick={() => step(1)}
          >
            <ArrowRight />
          </button>
        </>
      )}
      {canPreview && (
        <div className="seg">
          <button type="button" className={preview ? "" : "on"} onClick={() => setPreview(false)}>
            {t("art.code")}
          </button>
          <button type="button" className={preview ? "on" : ""} onClick={() => setPreview(true)}>
            {t("art.preview.label")}
          </button>
        </div>
      )}
      <button
        type="button"
        className="icon-btn"
        title={copied ? t("common:actions.copied") : t("art.copyTip")}
        onClick={copy}
      >
        {copied ? <Check /> : <Copy />}
      </button>
      <button
        type="button"
        className="icon-btn"
        title={t("art.downloadTip", { name: saveAs })}
        onClick={() => save(new Blob([text], { type: "text/plain;charset=utf-8" }), saveAs)}
      >
        <Download />
      </button>
      {many && (
        <button
          type="button"
          className="icon-btn"
          title={t("art.downloadAllTip")}
          onClick={() => save(zip(files.map((f) => ({ name: f.name, text: f.text }))), `${zipName || "files"}.zip`)}
        >
          <FolderDown />
        </button>
      )}
      <button type="button" className="icon-btn art-close" title={t("common:actions.close")} onClick={onClose}>
        <X />
      </button>
    </div>
  );
}
