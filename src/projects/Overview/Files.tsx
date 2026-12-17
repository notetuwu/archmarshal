// The files opened last in the project's folder, on the Overview: a click opens one.
import { useTranslation } from "react-i18next";
import { FileText } from "lucide-react";
import { baseName } from "../../code/files";
import { agoWords, FILES } from "./helpers";

/** The files opened last: a click opens one. */
export function Files({
  files,
  onOpenFile,
}: {
  files: { path: string; at: number }[];
  onOpenFile: (path: string) => void;
}) {
  const { t } = useTranslation("projects");
  if (!files.length) return <p className="pj-ov-empty small">{t("files.empty")}</p>;
  return (
    <div className="pj-ov-files" aria-label={t("files.aria")}>
      {files.slice(0, FILES).map((f) => {
        const dir = f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/")) : "";
        return (
          <button
            key={f.path}
            type="button"
            className="pj-ov-file"
            title={t("files.openedTip", { path: f.path, when: agoWords(f.at) })}
            onClick={() => onOpenFile(f.path)}
          >
            <FileText />
            <span className="pj-ov-file-name">{baseName(f.path)}</span>
            {dir && <span className="pj-ov-file-dir">{dir}</span>}
          </button>
        );
      })}
    </div>
  );
}
