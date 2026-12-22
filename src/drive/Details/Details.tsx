// The right sidebar: what the one selected file or folder is, as Google Drive's details panel — in the panel slot
// beside the list (the one the viewer used). Head: the thing's icon and name, and the close button. Then two tabs
// (the kit's .tabs): **Details** — the preview card that opens the thing (Preview.tsx: every kind has one), the
// description (a quiet field, saved when it's left or Enter is pressed), who has access (the people's avatars, a line
// saying who, and "Manage access", which opens the share dialog), and the file's facts, each a label over its value
// (type, size, storage used, location, owner, modified, created, last opened); and **Activity** — what happened to
// it, by day: who uploaded, deleted, renamed, moved, shared, opened. A folder's activity covers everything under it by
// default, with a .seg to narrow it to the folder itself. The menu's Properties item selects the thing and scrolls here
// to its facts (scrollFacts, counted up by the caller). A guest (guest.ts) has the preview, the owner's description
// (read only, when there is one) and the facts that are theirs to know — no access, no activity.
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DriveEntry } from "../../../shared/drive";
import { useDrive } from "../context";
import { FileGlyph } from "../FileGlyph";
import { PreviewCard } from "../Preview";
import { AccessSection } from "./AccessSection";
import { ActivityTab } from "./ActivityTab";
import { DescriptionSection } from "./DescriptionSection";
import { FactsSection } from "./FactsSection";
import type { DetailsInfo } from "./types";
import { useDescription } from "./useDescription";
import { useDetailsData } from "./useDetailsData";

export function Details({
  drive,
  info,
  version,
  scrollFacts,
  color,
  onOpen,
  onManage,
  onClose,
}: {
  drive: string;
  info: DetailsInfo;
  version: number;
  scrollFacts: number;
  /** A folder's own colour (Drive's folder colours), worn by its icon in the head; nothing for a file. */
  color?: string;
  onOpen: (e: DriveEntry) => void;
  onManage: (rel: string, name: string, dir: boolean) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation("drive");
  const { toast, theirs } = useDrive();
  const [picked, setTab] = useState<"details" | "activity">("details");
  const tab = theirs ? "details" : picked;
  const [below, setBelow] = useState(true); // a folder's activity: everything under it (false: the folder alone)
  const factsRef = useRef<HTMLElement>(null);
  const entry = info.entry;
  const isDir = entry ? entry.dir : true;
  const name = entry?.name || info.name;
  const rel = info.rel;

  // The menu's Properties item: the Details tab, scrolled to the file's facts.
  useEffect(() => {
    if (!scrollFacts) return;
    setTab("details");
    const id = requestAnimationFrame(() => factsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    return () => cancelAnimationFrame(id);
  }, [scrollFacts]);
  const desc = useDescription(drive, rel, toast);
  const { counts, bgEntry, acts, lastOpened, people, where } = useDetailsData(
    drive,
    info,
    isDir,
    below,
    version,
    theirs,
  );
  const thing = info.entry || bgEntry; // the entry when there is one: its size and dates

  return (
    <aside className="dv-info">
      <div className="dv-info-head">
        <FileGlyph
          name={name}
          kind={entry?.kind || "folder"}
          dir={isDir}
          full={entry ? entry.hasKids : true}
          size={20}
          color={color}
        />
        <b title={name}>{name}</b>
        <button type="button" className="icon-btn" title={t("info.closeTip")} onClick={onClose}>
          <X />
        </button>
      </div>
      {!theirs && (
        <div className="tabs dv-info-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "details"}
            className={tab === "details" ? "on" : ""}
            onClick={() => setTab("details")}
          >
            {t("info.detailsTab")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "activity"}
            className={tab === "activity" ? "on" : ""}
            onClick={() => setTab("activity")}
          >
            {t("info.activityTab")}
          </button>
        </div>
      )}
      {tab === "details" ? (
        <div className="dv-info-body">
          <PreviewCard
            drive={drive}
            rel={rel}
            entry={thing}
            color={color}
            onOpen={() => {
              if (thing) onOpen(thing);
            }}
          />

          <DescriptionSection desc={desc} theirs={theirs} />
          {!theirs && <AccessSection people={people} onManage={() => onManage(rel, name, isDir)} />}
          <FactsSection
            factsRef={factsRef}
            name={name}
            isDir={isDir}
            thing={thing}
            counts={counts}
            where={where}
            lastOpened={lastOpened}
          />
        </div>
      ) : (
        <ActivityTab rel={rel} isDir={isDir} acts={acts} below={below} setBelow={setBelow} />
      )}
    </aside>
  );
}
