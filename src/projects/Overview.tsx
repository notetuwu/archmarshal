// A project's home, the Overview tab: what someone with several chats in one folder wants on arriving. Where was I
// (the chats and files opened last), what needs me (the chats that wait, failed or were cut off, first in the list),
// what happened since (a line that counts what finished meanwhile, and a dot on each chat that did). Its head names the
// project (renamed in place), its folders, the branch and what changed since the last commit, and how many chats work
// right now; the message box that starts a new chat stands under it (ChatView's), and under that the rest. It reads in
// a narrow tile (one column) and a wide one (cards side by side); the tab scrolls by itself.
import { askConfirm } from "../Ask";
import { useEffect, useMemo, useRef, useState } from "react";
import i18n from "i18next";
import { Trans, useTranslation } from "react-i18next";
import {
  Check,
  ChevronDown,
  Columns2,
  FileDiff,
  FileText,
  Folder,
  FolderKanban,
  GitBranch,
  LoaderCircle,
  Lock,
  Pencil,
  Search,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import type { ChatRun, ProjectSummary } from "../../shared/projects";
import type { GitState } from "../../shared/code";
import type { LoopState } from "../../shared/loop";
import type { ModelList } from "../../shared/types";
import { api } from "../api";
import { baseName, folderName, getGit, kept } from "../code/files";
import { loopLine } from "../loop/loop";
import { helpersOf, RunMark, shortAgo } from "./parts";
import { RenameField } from "./Rename";
import { formatRelative } from "../i18n/format";

type PChat = ProjectSummary["chats"][number];
type Family = ReturnType<typeof helpersOf>;

/** "now", "5 minutes ago", "yesterday", "3 weeks ago", in the language shown. */
export const agoWords = (at?: number) => (at ? formatRelative(at) : "");

/** Where a chat stands, in a word and a class: what it does, what it needs, or how it ended. */
function standing(c: PChat, run: ChatRun | undefined, loop: LoopState | undefined, unseen: boolean) {
  const s = run?.state || "idle",
    doing = loop ? loopLine(loop) : s !== "idle" ? run?.doing : "";
  if (s === "working") return { kind: "working", word: i18n.t("projects:overview.status.working"), doing };
  if (s === "waiting") return { kind: "waiting", word: i18n.t("projects:overview.status.waiting"), doing };
  if (s === "error") return { kind: "error", word: i18n.t("projects:overview.status.error"), doing };
  if (c.last?.cut) return { kind: "cut", word: i18n.t("projects:overview.status.cut"), doing: "" };
  if (unseen) return { kind: "new", word: i18n.t("projects:overview.status.new"), doing: "" };
  if (!c.last) return { kind: "empty", word: i18n.t("projects:overview.status.notStarted"), doing: "" };
  return { kind: "done", word: i18n.t("projects:overview.status.done"), doing: "" };
}
/** Whether a chat wants the person: it waits, failed, or was cut off (itself, or a chat it started). */
const needsYou = (kinds: string[]) => kinds.some((k) => k === "waiting" || k === "error" || k === "cut");

export interface HomeProps {
  project: ProjectSummary;
  runs: Record<string, ChatRun>;
  loops: Record<string, LoopState>;
  models: ModelList;
  family: Family;
  /** When each chat was last in sight, and when the person last left the page (what's new is counted from these). */
  opened: Record<string, number>;
  left?: number;
  /** The chats in sight in a tile now. */
  inSight: Set<string>;
  /** The files opened last in the project's folder, the last one first. */
  files: { path: string; at: number }[];
  /** Whether the Overview is in sight (the branch and changes are read again when it comes back). */
  shown: boolean;
  onOpen: (chat: string) => void;
  onBeside: (chat: string) => void;
  onOpenFile: (path: string) => void;
  onRename: (chat: string, title: string) => void;
  onDelete: (chat: string) => Promise<void>;
  onRenameProject: (name: string) => void;
}

/** The head: the project's name, then a line of facts (its folders, the branch and what changed, what works now) and
 *  a line of what happened since the person was last here. `lines`: the project's folders and what's kept from the
 *  model, with the ways to change them. */
export function OverviewHead({
  project,
  runs,
  opened,
  left,
  shown,
  folders,
  hide,
  note,
  onAddFolder,
  onDropFolder,
  onKept,
  onRenameProject,
}: Pick<HomeProps, "project" | "runs" | "opened" | "left" | "shown" | "onRenameProject"> & {
  folders: { path: string; name?: string }[];
  hide: string[];
  note: string;
  onAddFolder: () => void;
  onDropFolder: (path: string) => void;
  onKept: () => void;
}) {
  const { t } = useTranslation("projects");
  const [naming, setNaming] = useState(false);
  const [git, setGit] = useState<GitState | null>(null);
  const working = project.chats.filter((c) => runs[c.id]?.state === "working").length;
  const waiting = project.chats.filter((c) => runs[c.id]?.state === "waiting").length;
  // (Read when it's shown, and again when a chat stops working: it may have changed files.)
  useEffect(() => {
    if (shown) getGit(project.folder).then(setGit, () => setGit(null));
  }, [project.folder, shown, working]);
  const changed = git?.changes.length || 0;
  // What happened since the person was last here: chats that finished, or stopped to wait for them, meanwhile.
  const since = useMemo(() => {
    if (!left) return null;
    let done = 0,
      failed = 0;
    for (const c of project.chats) {
      const r = runs[c.id];
      if (!r || r.since <= Math.max(left, opened[c.id] || 0)) continue;
      if (r.state === "idle") done++;
      else if (r.state === "error") failed++;
    }
    return done || failed ? { done, failed } : null;
  }, [project.chats, runs, left, opened]);
  return (
    <div className="pj-ov-head">
      <div className="pj-ov-title">
        <FolderKanban />
        {naming ? (
          <RenameField
            title={project.name}
            onDone={(n) => {
              setNaming(false);
              if (n) onRenameProject(n);
            }}
          />
        ) : (
          <h1 title={t("overviewHead.nameTip", { name: project.name })} onDoubleClick={() => setNaming(true)}>
            {project.name}
          </h1>
        )}
        {!naming && (
          <button
            type="button"
            className="icon-btn pj-ov-rename"
            title={t("overviewHead.renameTip")}
            onClick={() => setNaming(true)}
          >
            <Pencil />
          </button>
        )}
      </div>
      <div className="pj-ov-facts">
        <span className="pj-ov-fact" title={t("overviewHead.mainFolderTip", { folder: project.folder })}>
          <Folder />
          <span>{folderName(project.folder)}</span>
        </span>
        {folders.map((f) => (
          <span key={f.path} className="pj-ov-fact" title={t("overviewHead.extraFolderTip", { folder: f.path })}>
            <Folder />
            <span>{f.name || folderName(f.path)}</span>
            <button
              type="button"
              className="pj-line-x"
              title={t("head.removeFolderTip")}
              onClick={() => onDropFolder(f.path)}
            >
              <X />
            </button>
          </span>
        ))}
        <button type="button" className="link-btn" title={t("overviewHead.addFolderTip")} onClick={onAddFolder}>
          {t("overviewHead.addFolder")}
        </button>
        {git?.repo && (
          <span className="pj-ov-fact" title={t("overviewHead.branchTip")}>
            <GitBranch />
            <span>{git.branch || t("overviewHead.noBranch")}</span>
          </span>
        )}
        {git?.repo && (
          <span
            className={`pj-ov-fact${changed ? "" : " quiet"}`}
            title={
              changed
                ? git.changes
                    .slice(0, 12)
                    .map((c) => `${c.git} ${c.path}`)
                    .join("\n") + (changed > 12 ? `\n${t("overviewHead.moreChanges", { count: changed - 12 })}` : "")
                : t("overviewHead.noChangesTip")
            }
          >
            <FileDiff />
            <span>{changed ? t("overviewHead.changed", { count: changed }) : t("overviewHead.noChanges")}</span>
          </span>
        )}
        {git && !git.repo && (
          <span className="pj-ov-fact quiet" title={t("overviewHead.noRepoTip")}>
            <GitBranch />
            <span>{t("overviewHead.noRepo")}</span>
          </span>
        )}
        {working > 0 && (
          <span className="pj-ov-fact working">
            <LoaderCircle className="spin" />
            <span>{t("overviewHead.working", { count: working })}</span>
          </span>
        )}
        {waiting > 0 && (
          <span className="pj-ov-fact waiting">
            <span className="row-mark waiting">
              <i />
            </span>
            <span>{t("overviewHead.waiting", { count: waiting })}</span>
          </span>
        )}
        <span className="pj-ov-fact quiet" title={t("overviewHead.privateTip")}>
          <Lock />
          <span>{hide.length ? t("overviewHead.private") : t("overviewHead.noPrivate")}</span>
          <button type="button" className="link-btn" onClick={onKept}>
            {t("overviewHead.change")}
          </button>
        </span>
      </div>
      {since && (
        <p className="pj-ov-since">
          {since.done ? (
            <>
              {t("overviewHead.sinceFinished", { count: since.done, when: agoWords(left) })}
              {since.failed > 0 && <> {t("overviewHead.sinceFailedToo", { count: since.failed })}</>}
            </>
          ) : (
            t("overviewHead.sinceFailed", { count: since.failed, when: agoWords(left) })
          )}
        </p>
      )}
      {note && (
        <p className="pj-ov-note">
          <TriangleAlert />
          <span>{note}</span>
        </p>
      )}
    </div>
  );
}

type Sort = "opened" | "active" | "name";
const SORTS: Sort[] = ["opened", "active", "name"];
const sortLabel = (k: Sort) =>
  k === "opened"
    ? i18n.t("projects:overview.sort.opened")
    : k === "active"
      ? i18n.t("projects:overview.sort.active")
      : i18n.t("projects:overview.sort.name");
/** How many of the rest are listed before "Show all"; how many chats and files "Pick up" shows. */
const REST = 8,
  CARDS = 4,
  FILES = 8;

/** Under the message box: where you left off, then all the chats by what they need. */
export function Overview({
  project,
  runs,
  loops,
  models,
  family,
  opened,
  left,
  inSight,
  files,
  onOpen,
  onBeside,
  onOpenFile,
  onRename,
  onDelete,
}: HomeProps) {
  const { t } = useTranslation("projects");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>(() => {
    const s = kept.get<string>("portal-pj-sort", "active");
    return SORTS.some((k) => k === s) ? (s as Sort) : "active";
  });
  const [sorting, setSorting] = useState(false);
  const sortEl = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!sorting) return;
    const away = (e: Event) => {
      if (!sortEl.current?.contains(e.target as Node)) setSorting(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setSorting(false);
      }
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", esc, true);
    };
  }, [sorting]);
  const [all, setAll] = useState(false);
  const [naming, setNaming] = useState("");
  const [trouble, setTrouble] = useState("");

  const modelName = (id?: string) => (id ? models.models.find((m) => m.id === id)?.name || id : "");
  const unseen = (c: PChat) => {
    const r = runs[c.id],
      seen = opened[c.id] ?? left;
    return !!r && r.state === "idle" && !!seen && r.since > seen && !inSight.has(c.id);
  };
  const st = (c: PChat) => standing(c, runs[c.id], loops[c.id], unseen(c));
  const activeAt = (c: PChat) =>
    Math.max(c.updatedAt, runs[c.id]?.state && runs[c.id].state !== "idle" ? runs[c.id].since : 0);
  const order = (a: PChat, b: PChat) =>
    sort === "name"
      ? (a.title || "").localeCompare(b.title || "", undefined, { sensitivity: "base" })
      : sort === "opened"
        ? (opened[b.id] || 0) - (opened[a.id] || 0) || activeAt(b) - activeAt(a)
        : activeAt(b) - activeAt(a);

  if (!project.chats.length)
    return (
      <div className="pj-ov">
        <p className="pj-ov-empty">{t("overview.empty")}</p>
        {files.length > 0 && <Files files={files} onOpenFile={onOpenFile} />}
      </div>
    );

  // Pick up where you left off: the chats opened last (helpers too: one may have been opened on its own).
  const recent = project.chats
    .filter((c) => opened[c.id])
    .sort((a, b) => opened[b.id] - opened[a.id])
    .slice(0, CARDS);
  // All the chats, found and sorted, grouped by what they need.
  const q = query.trim().toLowerCase();
  const hit = (c: PChat) =>
    !q || (c.title || t("page.newChat")).toLowerCase().includes(q) || !!c.last?.text.toLowerCase().includes(q);
  const shownOwn = family.own.filter((c) => hit(c) || (family.of.get(c.id) || []).some(hit)).sort(order);
  const kindsOf = (c: PChat) => [c, ...(family.of.get(c.id) || [])].map((x) => st(x).kind);
  const groups: [id: string, name: string, list: PChat[]][] = [
    ["needs", t("overview.needsYou"), shownOwn.filter((c) => needsYou(kindsOf(c)))],
    ["working", t("overview.working"), shownOwn.filter((c) => !needsYou(kindsOf(c)) && kindsOf(c).includes("working"))],
    ["rest", t("overview.rest"), shownOwn.filter((c) => !needsYou(kindsOf(c)) && !kindsOf(c).includes("working"))],
  ];
  const sortName = sortLabel(sort);
  const del = async (c: PChat) => {
    const title = c.title || t("page.newChat");
    if (
      !(await askConfirm({
        ask:
          c.place.kind === "worktree" && !c.place.ended
            ? t("overview.deleteCopyConfirm", { title })
            : t("overview.deleteConfirm", { title }),
        ok: t("common:actions.delete"),
        danger: true,
      }))
    )
      return;
    setTrouble("");
    try {
      await onDelete(c.id);
    } catch (e) {
      setTrouble(t("overview.deleteError", { error: (e as Error).message }));
    }
  };

  /** One line of a chat: where it stands, its title, its last message (or what it does), when, and its actions. */
  const row = (c: PChat, helper?: boolean) => {
    const s = st(c),
      busy = s.kind === "working" || s.kind === "waiting",
      apart = c.place.kind === "worktree" && !c.place.ended;
    const line =
      s.doing ||
      (c.last
        ? c.last.from === "user"
          ? t("overview.lastYou", { text: c.last.text })
          : c.last.from === "chat"
            ? t("overview.lastChat", { text: c.last.text })
            : c.last.text
        : "");
    const at = sort === "opened" && opened[c.id] ? opened[c.id] : activeAt(c),
      renaming = naming === c.id;
    // (While it's renamed the line is no button: the field is in it.)
    const Line = renaming ? "div" : "button";
    return (
      <div key={c.id} className={`pj-ov-line${helper ? " helper" : ""}${renaming ? " naming" : ""}`}>
        <Line
          {...(renaming
            ? {}
            : {
                type: "button" as const,
                onClick: () => onOpen(c.id),
                title: helper
                  ? t("overview.helperTip", { title: c.title || t("page.newChat") })
                  : c.title || t("page.newChat"),
              })}
          className="pj-over-chat"
        >
          <RunMark run={runs[c.id]} unread={s.kind === "new"} />
          <span className="pj-over-main">
            {renaming ? (
              <RenameField
                title={c.title || t("page.newChat")}
                onDone={(n) => {
                  setNaming("");
                  if (n) onRename(c.id, n);
                }}
              />
            ) : (
              <b>{c.title || t("page.newChat")}</b>
            )}
            {!helper && (
              <small>
                {s.kind !== "done" && <span className={`pj-ov-state ${s.kind}`}>{s.word}</span>}
                {line && (
                  <span className="pj-ov-said" title={c.last?.text}>
                    {line}
                  </span>
                )}
                {!line && c.model && <span>{modelName(c.model)}</span>}
                {apart && <span>{t("overview.inCopy")}</span>}
              </small>
            )}
          </span>
          <span
            className="row-time"
            title={
              sort === "opened" && opened[c.id]
                ? t("overview.openedTip", { when: agoWords(opened[c.id]) })
                : t("overview.activeTip", { when: agoWords(activeAt(c)) })
            }
          >
            {inSight.has(c.id) ? t("overview.open") : shortAgo(at)}
          </span>
        </Line>
        {!renaming && (
          <span className="pj-ov-acts">
            <button
              type="button"
              className="icon-btn"
              title={t("overview.openRightTip")}
              onClick={() => onBeside(c.id)}
            >
              <Columns2 />
            </button>
            <button
              type="button"
              className="icon-btn"
              title={t("common:actions.rename")}
              onClick={() => setNaming(c.id)}
            >
              <Pencil />
            </button>
            <button
              type="button"
              className="icon-btn"
              disabled={busy}
              title={busy ? t("overview.busyDeleteTip") : t("overview.deleteTip")}
              onClick={() => del(c)}
            >
              <Trash2 />
            </button>
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="pj-ov">
      <section className="pj-ov-sec" aria-label={t("overview.recent")}>
        <h2>{t("overview.recent")}</h2>
        {recent.length ? (
          <div className="pj-ov-cards">
            {recent.map((c) => {
              const s = st(c),
                here = inSight.has(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  className={`pj-ov-card ${s.kind}`}
                  onClick={() => onOpen(c.id)}
                  title={c.title || t("page.newChat")}
                >
                  <span className="pj-ov-card-top">
                    <RunMark run={runs[c.id]} unread={s.kind === "new"} />
                    <b>{c.title || t("page.newChat")}</b>
                  </span>
                  <span className="pj-ov-card-said">
                    {s.doing ? (
                      <i>{s.doing}</i>
                    ) : c.last ? (
                      <>
                        {c.last.from === "user" ? (
                          <Trans
                            t={t}
                            i18nKey="overview.lastYouCard"
                            values={{ text: c.last.text || t("overview.noMessages") }}
                            components={{ i: <i /> }}
                          />
                        ) : c.last.from === "chat" ? (
                          <Trans
                            t={t}
                            i18nKey="overview.lastChatCard"
                            values={{ text: c.last.text || t("overview.noMessages") }}
                            components={{ i: <i /> }}
                          />
                        ) : (
                          c.last.text || t("overview.noMessages")
                        )}
                      </>
                    ) : (
                      <i>{t("overview.noMessages")}</i>
                    )}
                  </span>
                  <span className="pj-ov-card-foot">
                    <span className={`pj-ov-state ${s.kind}`} title={s.doing || undefined}>
                      {s.word}
                    </span>
                    {c.model && <span title={t("overview.modelTip")}>{modelName(c.model)}</span>}
                    <span>{here ? t("overview.openNow") : t("overview.opened", { when: agoWords(opened[c.id]) })}</span>
                    <span>{t("overview.active", { when: agoWords(activeAt(c)) })}</span>
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="pj-ov-empty small">{t("overview.recentEmpty")}</p>
        )}
        <Files files={files} onOpenFile={onOpenFile} />
      </section>

      <section className="pj-ov-sec" aria-label={t("overview.all")}>
        <div className="pj-ov-bar">
          <h2>
            {t("overview.all")} <span>{project.chats.length}</span>
          </h2>
          <label className="pj-ov-find" title={t("overview.findTip")}>
            <Search />
            <input
              value={query}
              placeholder={t("overview.findPlaceholder")}
              spellCheck={false}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && query) {
                  e.stopPropagation();
                  setQuery("");
                }
              }}
            />
            {query && (
              <button type="button" className="icon-btn" title={t("common:actions.clear")} onClick={() => setQuery("")}>
                <X />
              </button>
            )}
          </label>
          <div className="menu-wrap pj-ov-sort" ref={sortEl}>
            <button
              type="button"
              className={`btn small${sorting ? " open" : ""}`}
              aria-haspopup="menu"
              aria-expanded={sorting}
              title={t("overview.sortTip")}
              onClick={() => setSorting((o) => !o)}
            >
              <span>{sortName}</span>
              <ChevronDown />
            </button>
            {sorting && (
              <div className="menu down pj-pop right" role="menu">
                <div className="menu-head">
                  <span>{t("overview.sortBy")}</span>
                </div>
                {SORTS.map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="menuitemradio"
                    aria-checked={sort === k}
                    className={`menu-item${sort === k ? " on" : ""}`}
                    onClick={() => {
                      setSort(k);
                      kept.set("portal-pj-sort", k);
                      setSorting(false);
                    }}
                  >
                    <span className="grow">{sortLabel(k)}</span>
                    {sort === k && <Check className="tick" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        {trouble && (
          <p className="pj-ov-note">
            <TriangleAlert />
            <span>{trouble}</span>
          </p>
        )}
        {!shownOwn.length && <p className="pj-ov-empty small">{t("overview.noMatch", { query: query.trim() })}</p>}
        {groups.map(([id, name, list]) => {
          if (!list.length) return null;
          const top = id === "rest" && !all && !q ? list.slice(0, REST) : list;
          return (
            <div key={id} className={`pj-ov-group ${id}`}>
              <h3>
                {name}
                <span>{list.length}</span>
              </h3>
              {top.map((c) => {
                const helpers = (family.of.get(c.id) || []).filter((h) => !q || hit(h) || hit(c));
                return (
                  <div key={c.id} className="pj-over-row">
                    {row(c)}
                    {helpers.length > 0 && (
                      <div className="pj-ov-helpers" aria-label={t("overview.helpersAria")}>
                        {helpers.map((h) => row(h, true))}
                      </div>
                    )}
                  </div>
                );
              })}
              {top.length < list.length && (
                <button type="button" className="link-btn pj-over-more" onClick={() => setAll(true)}>
                  {t("overview.showAll", { count: list.length })}
                </button>
              )}
            </div>
          );
        })}
      </section>
    </div>
  );
}

/** The files opened last: a click opens one. */
function Files({ files, onOpenFile }: { files: { path: string; at: number }[]; onOpenFile: (path: string) => void }) {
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

/** Deletes a chat for good (its data, its copy). */
export const deleteChat = (id: string) => api(`/api/chats/${id}`, { method: "DELETE" });
