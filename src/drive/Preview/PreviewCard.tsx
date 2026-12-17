// The sidebar's preview card (Details.tsx): what a file or folder looks like, at the top of the Details tab, as Google
// Drive's details panel shows it — a click opens it. Every kind has one:
//   picture: its thumbnail · video: its first frame · PDF: its first page (the browser's own PDF drawing, without
//   its toolbar) · text, code, CSV, documents, spreadsheets: a miniature page with their first lines
//   (GET /api/drive/preview, server/drive/preview/) · slides: the first slide · zip: its first entries ·
//   audio: a player · font: a sample in it · folder: its first items · anything else: its type's icon and ending.
import { useTranslation } from "react-i18next";
import type { DriveEntry } from "../../../shared/drive";
import { fileUrl, fmtSize, thumbUrl } from "../api";
import { FileGlyph } from "../FileGlyph";
import { Folder } from "lucide-react";
import { FolderKids } from "./FolderKids";
import { PdfPage } from "./PdfPage";
import { usePreviewData } from "./usePreviewData";

const FONT = /\.(ttf|otf|woff2?)$/i;

export function PreviewCard({
  drive,
  rel,
  entry,
  color,
  onOpen,
}: {
  drive: string;
  rel: string;
  entry: DriveEntry | null;
  color?: string;
  onOpen: () => void;
}) {
  const { t } = useTranslation("drive");
  const isDir = entry ? entry.dir : true;
  const kind = entry?.kind || "folder";
  const font = !isDir && FONT.test(entry?.name || "");
  const { data, kids, broken, setBroken, face } = usePreviewData(drive, rel, isDir, kind, font);

  const name = entry?.name || rel.split("/").pop() || "";
  const ext = name.includes(".") ? name.split(".").pop()!.toUpperCase() : "";
  const plain = (
    <span className="dv-pv-plain">
      <FileGlyph name={name} kind={kind} dir={isDir} full size={44} color={color} />
      {ext && !isDir && <small>{ext}</small>}
    </span>
  );

  let body: React.ReactNode;
  let tone = "";
  if (isDir) {
    body = kids === null ? null : <FolderKids drive={drive} rel={rel} name={name} kids={kids} color={color} />;
  } else if (broken) body = plain;
  else if (kind === "image") {
    tone = " media";
    // (SVG has no thumbnail: the file itself, which the browser draws.)
    body = (
      <img
        src={/\.svg$/i.test(name) ? fileUrl(drive, rel) : thumbUrl(drive, rel)}
        alt=""
        draggable={false}
        onError={() => setBroken(true)}
      />
    );
  } else if (kind === "video") {
    tone = " media";
    body = (
      <video
        src={`${fileUrl(drive, rel)}#t=0.5`}
        preload="metadata"
        muted
        playsInline
        onError={() => setBroken(true)}
      />
    );
  } else if (kind === "pdf") {
    tone = " page";
    body = <PdfPage src={fileUrl(drive, rel)} title={name} />;
  } else if (font) {
    body = face ? (
      <span className="dv-pv-font" style={{ fontFamily: face }}>
        <b>Aa</b>
        <span>
          Aa Bb Cc Dd Ee
          <br />
          0123456789
        </span>
      </span>
    ) : null;
  } else if (!data) body = null;
  else if (data.kind === "text") {
    tone = " page";
    body = <pre className="dv-pv-text">{data.text}</pre>;
  } else if (data.kind === "doc") {
    tone = " page";
    body = (
      <span className="dv-pv-doc">
        {data.blocks.length
          ? data.blocks.map((b, i) => (b.head ? <b key={i}>{b.text}</b> : <span key={i}>{b.text}</span>))
          : null}
      </span>
    );
  } else if (data.kind === "table") {
    tone = " page";
    body = (
      <table className="dv-pv-table">
        <tbody>
          {data.rows.slice(0, 18).map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  } else if (data.kind === "slide") {
    tone = " slide";
    body = (
      <span className="dv-pv-slide">
        <b>{data.title}</b>
        {data.blocks.slice(0, 5).map((b, i) => (
          <span key={i}>{b}</span>
        ))}
      </span>
    );
  } else if (data.kind === "archive") {
    body = (
      <span className="dv-pv-zip">
        {data.entries.slice(0, 7).map((e) => (
          <span key={e.name}>
            {e.dir ? <Folder /> : <FileGlyph name={e.name} kind="" size={14} />}
            <small>{e.name}</small>
            {!e.dir && <i>{fmtSize(e.size)}</i>}
          </span>
        ))}
        {data.total > 7 && <span className="dv-pv-more">{t("info.moreItems", { count: data.total - 7 })}</span>}
      </span>
    );
  } else if (data.kind === "audio") {
    body = (
      <span className="dv-pv-audio">
        <FileGlyph name={name} kind={kind} size={40} />
        {/* (The player takes its own clicks: playing here doesn't open the viewer.) */}
        <audio src={fileUrl(drive, rel)} controls preload="none" onClick={(e) => e.stopPropagation()} />
      </span>
    );
  } else body = plain;

  return (
    <div
      className={`dv-pv${tone}`}
      role="button"
      tabIndex={0}
      title={t("info.previewTip")}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
    >
      {body ?? <span className="dv-pv-wait" />}
    </div>
  );
}
