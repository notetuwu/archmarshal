// The thing's facts in the sidebar (Details.tsx), each a label over its value: type, size, storage used, location,
// owner, modified, created, last opened (a guest sees the ones that are theirs to know).
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import type { DriveEntry } from "../../../shared/drive";
import { fmtSize, fmtWhen, typeName } from "../api";
import { useDrive } from "../context";

/** `thing`: the entry with its size and dates (null while the folder on screen's is read); `counts`: a folder's. */
export function FactsSection({
  name,
  isDir,
  thing,
  counts,
  where,
  lastOpened,
  factsRef,
}: {
  factsRef: RefObject<HTMLElement | null>;
  name: string;
  isDir: boolean;
  thing: DriveEntry | null;
  counts: { dirs: number; files: number } | null;
  where: string;
  lastOpened: number;
}) {
  const { t } = useTranslation("drive");
  const { theirs } = useDrive();
  const facts: [string, React.ReactNode][] = [
    [t("props.type"), typeName(thing || { name, dir: isDir, kind: "folder" })],
    ...(isDir
      ? [
          [
            t("props.contains"),
            counts
              ? t("props.containsCount", {
                  folders: t("props.folders", { count: counts.dirs }),
                  files: t("props.files", { count: counts.files }),
                })
              : "…",
          ] as [string, string],
        ]
      : ([
          [t("props.size"), thing ? fmtSize(thing.size) : "…"],
          [t("info.storage"), thing ? fmtSize(thing.size) : "…"],
        ] as [string, string][])),
    [t("info.location"), where || (theirs ? t("guest.shareTop") : t("info.driveTop"))],
    ...(theirs ? [] : [[t("info.owner"), t("info.ownerYou")] as [string, string]]),
    ...(thing
      ? ([
          [t("props.modified"), fmtWhen(thing.mtime)],
          [t("props.created"), fmtWhen(thing.ctime)],
        ] as [string, string][])
      : []),
    ...(theirs ? [] : [[t("info.lastOpened"), lastOpened ? fmtWhen(lastOpened) : t("info.never")] as [string, string]]),
  ];
  return (
    <section className="dv-info-sec" ref={factsRef}>
      <h4>{isDir ? t("info.folderDetails") : t("info.fileDetails")}</h4>
      <dl className="dv-facts">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
