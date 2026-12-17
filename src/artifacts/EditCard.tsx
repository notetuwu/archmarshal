// An edit in the answer: a card with which file it changes, how many changes, and whether they fitted.
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Pencil, TriangleAlert } from "lucide-react";
import { fileKey, type ArtifactHost, type EditDone } from "./host";
import { fileId } from "./names";

/** An edit in the answer: which file, how many changes, and whether they fitted. A click opens the file with the
 *  changed lines pointed out. */
export function EditCard({
  host,
  name,
  writing,
  done,
}: {
  host: ArtifactHost;
  name: string;
  writing: boolean;
  done?: EditDone;
}) {
  const { t } = useTranslation("chat");
  const id = fileKey(fileId(name)),
    file = host.files.find((f) => fileKey(f.id) === id);
  const total = done?.total || 0,
    failed = done?.failed || 0,
    shown = host.shown === id;
  const { open } = host,
    there = !!file;
  useEffect(() => {
    if (writing && there) open(id, true, { edit: true });
  }, [writing, there, id, open]);
  const wrong = !writing && (failed > 0 || !total);
  return (
    <button
      type="button"
      className={`art-card edit${shown ? " on" : ""}`}
      disabled={!file}
      onClick={() => host.open(id, false, { marks: done?.marks })}
      title={failed ? t("art.edit.failedTip") : !file ? t("art.edit.noFileTip") : t("art.edit.tip")}
    >
      <Pencil />
      <b>{file?.name || name}</b>
      {writing ? (
        <small>{total ? t("art.edit.editingCount", { count: total }) : t("art.edit.editing")}</small>
      ) : wrong ? (
        <small className="warn">
          <TriangleAlert />{" "}
          {!total
            ? t("art.edit.none")
            : total === 1
              ? t("art.edit.oneFailed")
              : t("art.edit.someFailed", { count: total, failed })}
        </small>
      ) : (
        <small>{t("art.edit.done", { count: total })}</small>
      )}
    </button>
  );
}
