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
import {
  Ban,
  Eye,
  FolderInput,
  FolderPlus,
  Pencil,
  Share2,
  TextQuote,
  Trash2,
  Upload,
  UserRound,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DriveActivityEvent, DriveEntry } from "../../shared/drive";
import { Avatar } from "../Avatar";
import { formatDate, formatDateTime, formatTime } from "../i18n/format";
import {
  activityGet,
  fmtSize,
  fmtWhen,
  get,
  noteGet,
  notePut,
  q,
  shareCovering,
  typeName,
  type ShareView,
} from "./api";
import { useDrive } from "./DriveView";
import { FileGlyph } from "./FileGlyph";
import { GUEST } from "./guest";
import { PreviewCard } from "./Preview";

/** What the sidebar shows: the one selected thing with its entry, or — for the folder on screen (the menu's
 *  Properties on blank space) — a folder with no entry of its own; its dates are read from its parent's listing. */
export interface DetailsInfo {
  entry: DriveEntry | null;
  rel: string;
  name: string;
}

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
  const { toast } = useDrive();
  const [tab, setTab] = useState<"details" | "activity">("details");
  const [counts, setCounts] = useState<{ dirs: number; files: number } | null>(null);
  const [bgEntry, setBgEntry] = useState<DriveEntry | null>(null);
  const [note, setNote] = useState<{ text: string; updated: number } | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [acts, setActs] = useState<DriveActivityEvent[] | null>(null);
  const [lastOpened, setLastOpened] = useState(0);
  const [below, setBelow] = useState(true); // a folder's activity: everything under it (false: the folder alone)
  const [people, setPeople] = useState<ShareView[] | null>(null);
  const factsRef = useRef<HTMLElement>(null);
  const entry = info.entry;
  const isDir = entry ? entry.dir : true;
  const name = entry?.name || info.name;
  const rel = info.rel;
  const thing = info.entry || bgEntry; // the entry when there is one: its size and dates
  const where = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";

  // The menu's Properties item: the Details tab, scrolled to the file's facts.
  useEffect(() => {
    if (!scrollFacts) return;
    setTab("details");
    const id = requestAnimationFrame(() => factsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    return () => cancelAnimationFrame(id);
  }, [scrollFacts]);

  // The description, read when the sidebar opens on a thing (nothing kept between two things).
  useEffect(() => {
    setEditing(false);
    setDraft("");
    setNote(null);
    let live = true;
    noteGet(drive, rel).then(
      (r) => {
        if (live) setNote(r);
      },
      () => {
        if (live) setNote({ text: "", updated: 0 });
      },
    );
    return () => {
      live = false;
    };
  }, [drive, rel]);

  // Who has access (the shares of it and of the folders above that reach it; one removed here doesn't count).
  useEffect(() => {
    if (GUEST) return;
    let live = true;
    setPeople(null);
    shareCovering(drive, rel).then(
      (r) => {
        if (live) setPeople(r.shares.filter((s) => (s.effective || s.role) !== "none"));
      },
      () => {
        if (live) setPeople([]);
      },
    );
    return () => {
      live = false;
    };
  }, [drive, rel, version]);

  // The activity and when the thing was last opened (the folder's list follows the scope switch).
  useEffect(() => {
    let live = true;
    activityGet(drive, rel, isDir && below).then(
      (r) => {
        if (live) {
          setActs(r.events);
          setLastOpened(r.lastOpened);
        }
      },
      () => {
        if (live) {
          setActs([]);
          setLastOpened(0);
        }
      },
    );
    return () => {
      live = false;
    };
  }, [drive, rel, isDir, below, version]);

  // A folder's counts (what it holds), as the file list's folder rows say.
  useEffect(() => {
    if (!isDir) {
      setCounts(null);
      return;
    }
    let live = true;
    get<{ entries: DriveEntry[] }>(`/list${q(drive)}&dir=${encodeURIComponent(rel)}`).then(
      (r) => {
        if (live)
          setCounts({ dirs: r.entries.filter((e) => e.dir).length, files: r.entries.filter((e) => !e.dir).length });
      },
      () => {
        /* the panel just says … */
      },
    );
    return () => {
      live = false;
    };
  }, [drive, rel, isDir, version]);

  // The folder on screen with no entry of its own: its dates from its parent's listing (the drive's top has none).
  useEffect(() => {
    if (info.entry || !rel) {
      setBgEntry(null);
      return;
    }
    let live = true;
    get<{ entries: DriveEntry[] }>(`/list${q(drive)}&dir=${encodeURIComponent(where)}`).then(
      (r) => {
        if (live) setBgEntry(r.entries.find((e) => e.name === name) || null);
      },
      () => {
        if (live) setBgEntry(null);
      },
    );
    return () => {
      live = false;
    };
  }, [drive, rel, where, name, info.entry, version]);

  const saveDesc = () => {
    const text = draft.trim();
    if (text === (note?.text || "")) {
      setEditing(false);
      return;
    }
    notePut(drive, rel, text).then(
      (r) => {
        setNote({ text, updated: r.updated });
        setEditing(false);
      },
      (e) => toast((e as Error).message, true),
    );
  };

  const whatOf = (a: DriveActivityEvent) => {
    switch (a.what) {
      case "upload":
        return t("activity.upload");
      case "update":
        return t("activity.update");
      case "delete":
        return t("activity.delete");
      case "rename":
        return a.detail ? t("activity.rename", { name: a.detail }) : t("activity.renamed");
      case "move":
        return a.detail ? t("activity.moveFrom", { folder: a.detail }) : t("activity.move");
      case "mkdir":
        return t("activity.mkdir");
      case "share":
        return t("activity.share", { email: a.detail });
      case "unshare":
        return t("activity.unshare", { email: a.detail });
      case "override":
        return t("activity.override");
      case "desc":
        return t("activity.desc");
      case "open":
        return t("activity.open");
      default:
        return a.what;
    }
  };
  const iconOf = (what: DriveActivityEvent["what"]) =>
    what === "upload" || what === "update"
      ? Upload
      : what === "delete"
        ? Trash2
        : what === "rename"
          ? Pencil
          : what === "move"
            ? FolderInput
            : what === "mkdir"
              ? FolderPlus
              : what === "share" || what === "override"
                ? Share2
                : what === "unshare"
                  ? Ban
                  : what === "desc"
                    ? TextQuote
                    : Eye;
  const guestOf = (a: DriveActivityEvent) =>
    a.who.startsWith("guest:") ? a.who.slice(6) : a.who === "me" ? "" : a.who;
  // (Days as headings: Today, Yesterday, then the date.)
  const dayOf = (at: number) => {
    const d = new Date(at),
      now = new Date();
    const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const days = Math.round((start(now) - start(d)) / 86_400_000);
    return days === 0 ? t("info.today") : days === 1 ? t("info.yesterday") : formatDate(at, { dateStyle: "medium" });
  };

  // Who has access, in one line: only you; one person; a few; or shared through a folder above.
  const shown = people || [];
  const accessLine = !shown.length
    ? t("info.accessOnlyYou")
    : shown.length === 1
      ? t("info.accessOne", { email: shown[0].email })
      : t("info.accessMany", { count: shown.length });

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
    [t("info.location"), where || (GUEST ? t("guest.shareTop") : t("info.driveTop"))],
    ...(GUEST ? [] : [[t("info.owner"), t("info.ownerYou")] as [string, string]]),
    ...(thing
      ? ([
          [t("props.modified"), fmtWhen(thing.mtime)],
          [t("props.created"), fmtWhen(thing.ctime)],
        ] as [string, string][])
      : []),
    ...(GUEST ? [] : [[t("info.lastOpened"), lastOpened ? fmtWhen(lastOpened) : t("info.never")] as [string, string]]),
  ];

  let lastDay = "";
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
      {!GUEST && (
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

          {GUEST ? (
            note?.text ? (
              <section className="dv-info-sec">
                <p className="dv-desc-read">{note.text}</p>
              </section>
            ) : null
          ) : (
            <section className="dv-info-sec">
              {editing ? (
                <textarea
                  className="dv-desc-field"
                  value={draft}
                  maxLength={2000}
                  autoFocus
                  spellCheck={false}
                  rows={3}
                  placeholder={t("info.descriptionPlaceholder")}
                  aria-label={t("info.description")}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={saveDesc}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      saveDesc();
                    }
                    if (e.key === "Escape") {
                      e.stopPropagation();
                      setDraft(note?.text || "");
                      setEditing(false);
                    }
                  }}
                />
              ) : (
                <button
                  type="button"
                  className={`dv-desc${note?.text ? "" : " empty"}`}
                  title={note?.text ? t("info.editDescriptionTip") : undefined}
                  onClick={() => {
                    setDraft(note?.text || "");
                    setEditing(true);
                  }}
                >
                  {note?.text || t("info.addDescription")}
                  <Pencil />
                </button>
              )}
            </section>
          )}

          {!GUEST && (
            <section className="dv-info-sec">
              <h4>{t("info.access")}</h4>
              <div className="dv-access">
                <span className="dv-avatars">
                  <span className="avatar dv-me" title={t("info.ownerYou")}>
                    <UserRound />
                  </span>
                  {shown.slice(0, 4).map((s) => (
                    <span key={s.id} title={s.email}>
                      <Avatar name={s.email} />
                    </span>
                  ))}
                  {shown.length > 4 && <span className="avatar dv-avatars-more">+{shown.length - 4}</span>}
                </span>
                <span className="dv-access-line">{people === null ? "…" : accessLine}</span>
              </div>
              <button type="button" className="btn dv-access-btn" onClick={() => onManage(rel, name, isDir)}>
                <Share2 />
                {t("info.manage")}
              </button>
            </section>
          )}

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
        </div>
      ) : (
        <div className="dv-info-body">
          {isDir && (
            <div className="seg dv-act-scope" role="group" aria-label={t("info.scopeTip")}>
              <button type="button" className={below ? "" : "on"} onClick={() => setBelow(false)}>
                {t("info.scopeHere")}
              </button>
              <button type="button" className={below ? "on" : ""} onClick={() => setBelow(true)}>
                {t("info.scopeBelow")}
              </button>
            </div>
          )}
          {acts === null ? (
            <p className="muted small">{t("loading")}</p>
          ) : !acts.length ? (
            <p className="dv-act-empty">{t("info.activityEmpty")}</p>
          ) : (
            <div className="dv-acts">
              {acts.map((a, i) => {
                const I = iconOf(a.what);
                const day = dayOf(a.at),
                  head = day !== lastDay;
                lastDay = day;
                const guest = guestOf(a);
                return (
                  <div key={`${a.at}-${i}`}>
                    {head && <h5 className="dv-act-day">{day}</h5>}
                    <div className="dv-act">
                      {guest ? (
                        <Avatar name={guest} />
                      ) : (
                        <span className="avatar dv-me">
                          <UserRound />
                        </span>
                      )}
                      <span className="dv-act-body">
                        <span>
                          <b>{guest || t("activity.you")}</b> <I className="dv-act-ic" /> {whatOf(a)}
                        </span>
                        {a.rel !== rel && (
                          <span className="dv-act-item">
                            <FileGlyph
                              name={a.rel.split("/").pop() || ""}
                              kind=""
                              dir={!/\.[^/]+$/.test(a.rel)}
                              size={14}
                            />
                            {a.rel.slice(rel ? rel.length + 1 : 0)}
                          </span>
                        )}
                        {a.what === "override" && a.detail && <small>{a.detail}</small>}
                        <small title={formatDateTime(a.at)}>{formatTime(a.at)}</small>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
