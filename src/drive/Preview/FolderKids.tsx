// A folder's preview card (PreviewCard.tsx): its first items, pictures as thumbnails, or that it's empty.
import { Folder } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { DriveEntry } from "../../../shared/drive";
import { thumbUrl } from "../api";
import { FileGlyph } from "../FileGlyph";

/** `kids`: the folder's entries, once read. */
export function FolderKids({
  drive,
  rel,
  name,
  kids,
  color,
}: {
  drive: string;
  rel: string;
  name: string;
  kids: DriveEntry[];
  color?: string;
}) {
  const { t } = useTranslation("drive");
  return !kids.length ? (
    <span className="dv-pv-plain">
      <FileGlyph name={name} kind="folder" dir full={false} size={44} color={color} />
      <small>{t("info.emptyFolder")}</small>
    </span>
  ) : (
    <span className="dv-pv-kids">
      {kids.slice(0, 6).map((k) => (
        <span key={k.name} className="dv-pv-kid">
          {k.kind === "image" ? (
            <img src={thumbUrl(drive, rel ? `${rel}/${k.name}` : k.name)} alt="" loading="lazy" draggable={false} />
          ) : k.dir ? (
            <Folder className="dv-pv-kid-dir" />
          ) : (
            <FileGlyph name={k.name} kind={k.kind} size={22} />
          )}
          <small>{k.name}</small>
        </span>
      ))}
      {kids.length > 6 && <span className="dv-pv-more">{t("info.moreItems", { count: kids.length - 6 })}</span>}
    </span>
  );
}
