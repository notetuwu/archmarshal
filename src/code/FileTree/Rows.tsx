// The tree's rows that aren't a file or folder: the row of something new being named, and a note (loading, empty,
// cut, or what went wrong) in a folder. With the lines that show how deep a row is.
import { useTranslation } from "react-i18next";
import { FilePlus, Folder, LoaderCircle, TriangleAlert } from "lucide-react";
import { inDrop } from "./helpers";
import { NameBox } from "./NameBox";
import type { Tree } from "./useTree";
import type { Making, Row } from "./types";

/** The lines that show how deep a row is. */
export const guides = (depth: number) => Array.from({ length: depth }, (_, i) => <i key={i} className="cs-guide" />);

export function MakeRow({
  r,
  over,
  onName,
  onCancel,
}: {
  r: Extract<Row, { make: unknown }>;
  over: string | null;
  onName: (name: string) => void;
  onCancel: () => void;
}) {
  return (
    <div data-home={r.dir} className={`cs-row making${inDrop(over, r.dir)}`}>
      {guides(r.depth)}
      <span className="cs-chev" />
      {r.make === "folder" ? <Folder className="cs-ico dir" /> : <FilePlus className="cs-ico" />}
      <NameBox was="" done={onName} cancel={onCancel} />
    </div>
  );
}

export function NoteRow({ r, over }: { r: Extract<Row, { note: unknown }>; over: string | null }) {
  const { t } = useTranslation("code");
  return (
    <div data-home={r.dir} className={`cs-row note${r.note === "error" ? " warn" : ""}${inDrop(over, r.dir)}`}>
      {guides(r.depth)}
      <span className="cs-chev" />
      {r.note === "loading" ? (
        <>
          <LoaderCircle className="cs-ico spin" />
          <span className="cs-label">{t("fileTree.loading")}</span>
        </>
      ) : (
        <span className="cs-label">
          {r.note === "empty" ? t("fileTree.empty") : r.note === "more" ? t("fileTree.more", { count: 2000 }) : r.text}
        </span>
      )}
    </div>
  );
}

/** What the top folder says instead of rows: what went wrong reading it, that it's being read, or that it's empty. */
export function TopNotes({ tree, making }: { tree: Tree; making: Making | null }) {
  const { t } = useTranslation("code");
  const top = tree.dirs[""];
  return (
    <>
      {!top?.entries && top?.error && (
        <div className="cs-note warn">
          <TriangleAlert />
          <span>{top.error}</span>
          <button type="button" className="link-btn" onClick={() => tree.load("")}>
            {t("common:actions.tryAgain")}
          </button>
        </div>
      )}
      {!top?.entries && !top?.error && (
        <div className="cs-note">
          <LoaderCircle className="cs-ico spin" />
          <span>{t("fileTree.loading")}</span>
        </div>
      )}
      {top?.entries && !top.entries.length && !making && (
        <div className="cs-note">
          <span>{t("fileTree.emptyFolder")}</span>
        </div>
      )}
    </>
  );
}
