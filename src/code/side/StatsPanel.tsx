// The side bar's Stats tab: the folder's files and lines of code, counted (server/code/stats.ts does the counting).
// It counts when the tab is first shown and when asked again, and says when it did. Shown: the totals, then a table
// by language (each with its own colour, see stats-langs.ts), by folder, and the biggest files (a click opens one).
// Folders and files can be left out: typed above, as Search's field, or with the button on a folder's row; kept for the
// project. A project with several folders is counted folder by folder and shown as one, with a menu to look at one alone.
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { collator, formatDateTime, formatList, formatNumber, formatTime } from "../../i18n/format";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Check, ChevronDown, Copy, EyeOff, Lock, LoaderCircle, RefreshCw, TriangleAlert } from "lucide-react";
import { api } from "../../api";
import { baseName, dirName, kept } from "../files";
import { hueOf } from "./stats-langs";
import type { SideProps } from "./types";

interface Sum {
  files: number;
  lines: number;
  code: number;
  comment: number;
  blank: number;
}
type Named = Sum & { name: string };
/** What the server answers for one folder (server/code/stats.ts). */
interface Counted extends Sum {
  root: string;
  at: number;
  took: number;
  git: boolean;
  binary: number;
  generated: number;
  large: number;
  unread: number;
  cut?: boolean;
  langs: Named[];
  folders: Named[];
  biggest: { path: string; lines: number; lang: string }[];
}
interface Progress {
  state: "idle" | "listing" | "counting";
  done?: number;
  total?: number;
  at?: string;
}
type Root = SideProps["roots"][number];

const qs = (root: string, exclude: string) => new URLSearchParams({ root, ...(exclude ? { exclude } : {}) }).toString();
const num = (n: number) => formatNumber(n);
/** "3 files", "1 line": a count with its word (`key`: a plural key of the codeTools texts). */
const things = (n: number, key: "stats.files" | "stats.lines") => i18n.t(key, { ns: "codeTools", count: n, n: num(n) });
/** A part of the whole in percent: one decimal while it's small, "<0.1%" for what would round to nothing. */
function share(part: number, whole: number): string {
  const pc = (x: number, digits: number) =>
    formatNumber(x, { style: "percent", maximumFractionDigits: digits, minimumFractionDigits: digits });
  if (!whole || !part) return pc(0, 0);
  const p = part / whole;
  return p < 0.001 ? `<${pc(0.001, 1)}` : p < 0.1 ? pc(p, 1) : pc(p, 0);
}
/** "14:32" today, "11 Dec, 14:32" otherwise. */
function when(at: number): string {
  return new Date(at).toDateString() === new Date().toDateString()
    ? formatTime(at)
    : formatDateTime(at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
const took = (ms: number) =>
  formatNumber(ms < 950 ? Math.max(0.1, ms / 1000) : Math.round(ms / 1000), {
    style: "unit",
    unit: "second",
    unitDisplay: "narrow",
    maximumFractionDigits: 1,
  });
const add = (to: Sum, s: Sum) => {
  to.files += s.files;
  to.lines += s.lines;
  to.code += s.code;
  to.comment += s.comment;
  to.blank += s.blank;
};
const bySize = (a: Named, b: Named) => b.lines - a.lines || b.files - a.files || collator().compare(a.name, b.name);

/** What the tab shows: one folder's count, or several as one. */
interface Shown extends Sum {
  at: number;
  took: number;
  git: boolean;
  someGit: boolean;
  binary: number;
  generated: number;
  large: number;
  unread: number;
  cut: boolean;
  langs: Named[];
  folders: Named[];
  biggest: { path: string; lines: number; lang: string }[];
  /** What the rows under "By folder" are: the project's folders, or the folders at the top of one. */
  foldersAre: "roots" | "top";
}
function shownOf(roots: Root[], counts: Record<string, Counted>): Shown | null {
  const have = roots.filter((r) => counts[r.path]);
  if (!have.length || have.length < roots.length) return null;
  const out: Shown = {
    files: 0,
    lines: 0,
    code: 0,
    comment: 0,
    blank: 0,
    at: Infinity,
    took: 0,
    git: true,
    someGit: false,
    binary: 0,
    generated: 0,
    large: 0,
    unread: 0,
    cut: false,
    langs: [],
    folders: [],
    biggest: [],
    foldersAre: have.length > 1 ? "roots" : "top",
  };
  const langs = new Map<string, Named>();
  for (const r of have) {
    const c = counts[r.path];
    add(out, c);
    out.at = Math.min(out.at, c.at);
    out.took += c.took;
    out.git &&= c.git;
    out.someGit ||= c.git;
    out.cut ||= !!c.cut;
    out.binary += c.binary;
    out.generated += c.generated;
    out.large += c.large;
    out.unread += c.unread;
    for (const l of c.langs) {
      const had = langs.get(l.name);
      if (had) add(had, l);
      else langs.set(l.name, { ...l });
    }
    if (have.length > 1)
      out.folders.push({
        name: r.name,
        files: c.files,
        lines: c.lines,
        code: c.code,
        comment: c.comment,
        blank: c.blank,
      });
    else out.folders = c.folders;
    out.biggest.push(...c.biggest.map((b) => ({ ...b, path: r.prefix + b.path })));
  }
  out.langs = [...langs.values()].sort(bySize);
  if (have.length > 1) out.folders.sort(bySize);
  out.biggest = out.biggest.sort((a, b) => b.lines - a.lines || a.path.localeCompare(b.path)).slice(0, 25);
  return out;
}

/** The counts as plain text, in columns, for pasting somewhere. */
function asText(title: string, s: Shown): string {
  const t = (key: string, o?: Record<string, unknown>) => i18n.t(key, { ns: "codeTools", ...o });
  const table = (head: string, rows: Named[]) => {
    const cells = [
      [
        head,
        t("stats.col.files"),
        t("stats.col.lines"),
        t("stats.col.code"),
        t("stats.col.comments"),
        t("stats.col.blank"),
        t("stats.col.share"),
      ],
      ...rows.map((r) => [
        r.name || t("stats.topFiles"),
        num(r.files),
        num(r.lines),
        num(r.code),
        num(r.comment),
        num(r.blank),
        share(r.lines, s.lines),
      ]),
    ];
    const w = cells[0].map((_, i) => Math.max(...cells.map((c) => c[i].length)));
    return cells
      .map((c) =>
        c
          .map((x, i) => (i ? x.padStart(w[i]) : x.padEnd(w[i])))
          .join("  ")
          .trimEnd(),
      )
      .join("\n");
  };
  const parts = [
    t("stats.text.title", { title, when: when(s.at) }),
    t("stats.text.totals", {
      files: things(s.files, "stats.files"),
      lines: things(s.lines, "stats.lines"),
      code: num(s.code),
      codeShare: share(s.code, s.lines),
      comments: num(s.comment),
      commentShare: share(s.comment, s.lines),
      blank: num(s.blank),
      blankShare: share(s.blank, s.lines),
    }),
    table(t("stats.col.language"), s.langs),
    table(t("stats.col.folder"), s.folders),
    s.biggest.length
      ? [
          t("stats.biggest"),
          ...s.biggest.map((b) => `${num(b.lines).padStart(num(s.biggest[0].lines).length)}  ${b.path}`),
        ].join("\n")
      : "",
  ];
  return parts.filter(Boolean).join("\n\n") + "\n";
}

/** Which of the project's folders is looked at: the kit's menu, as the model is picked. */
function RootMenu({ roots, value, onChange }: { roots: Root[]; value: string; onChange: (path: string) => void }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        wrap.current?.querySelector("button")?.focus();
      }
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open]);
  const { t } = useTranslation("codeTools");
  const picked = roots.find((r) => r.path === value);
  const entry = (path: string, name: string, title: string) => (
    <button
      type="button"
      key={path || "all"}
      role="option"
      aria-selected={path === value}
      className={`menu-item${path === value ? " on" : ""}`}
      title={title}
      onClick={() => {
        onChange(path);
        setOpen(false);
      }}
    >
      <span className="grow">{name}</span>
      {path === value ? <Check className="tick" /> : <span className="tick" />}
    </button>
  );
  return (
    <div className="menu-wrap st-pick" ref={wrap}>
      <button
        type="button"
        className={`cp-tool model-btn${open ? " open" : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        title={t("stats.folderTip")}
      >
        <span>{picked ? picked.name : t("stats.allFolders")}</span>
        <ChevronDown />
      </button>
      {open && (
        <div className="menu down" role="listbox">
          <div className="menu-list">
            {entry("", t("stats.allFolders"), t("stats.allFoldersTip"))}
            <div className="menu-head">
              <span>{t("stats.oneFolder")}</span>
              <small>{roots.length}</small>
            </div>
            {roots.map((r) => entry(r.path, r.name, r.path))}
          </div>
        </div>
      )}
    </div>
  );
}

/** A table of counts: a name with its bar, files, lines and its share of all lines. `leave`: leaves a row's folder out. */
function Table({
  rows,
  total,
  colour,
  what,
  leave,
}: {
  rows: Named[];
  total: number;
  colour: boolean;
  what: string;
  leave?: (name: string) => void;
}) {
  const { t } = useTranslation("codeTools");
  const most = Math.max(1, ...rows.map((r) => r.lines));
  return (
    <div className="st-table" role="table" aria-label={what}>
      <div className="st-row st-cols" role="row">
        <span role="columnheader">{what}</span>
        <span role="columnheader">{t("stats.col.files")}</span>
        <span role="columnheader">{t("stats.col.lines")}</span>
        <span role="columnheader">{t("stats.col.share")}</span>
      </div>
      {rows.map((r) => {
        const c = colour ? hueOf(r.name) : null;
        const name = r.name || t("stats.topFiles");
        return (
          <div
            className="st-row"
            role="row"
            key={r.name}
            style={c ? ({ "--st-hue": c.hue, "--st-k": c.strength } as CSSProperties) : undefined}
            title={t("stats.rowTip", {
              name,
              files: things(r.files, "stats.files"),
              lines: things(r.lines, "stats.lines"),
              code: num(r.code),
              comments: num(r.comment),
              blank: num(r.blank),
              share: share(r.lines, total),
            })}
          >
            <span className={`st-name${r.name ? "" : " quiet"}`} role="cell">
              {c && <i className="st-dot" />}
              <span>{name}</span>
              {leave && r.name && (
                <button
                  type="button"
                  className="icon-btn st-leave"
                  title={t("stats.leaveTip", { name })}
                  aria-label={t("stats.leaveTip", { name })}
                  onClick={() => leave(r.name)}
                >
                  <EyeOff />
                </button>
              )}
            </span>
            <span className="st-bar" aria-hidden="true">
              <em style={{ width: `${r.lines ? Math.max(1.5, (r.lines / most) * 100) : 0}%` }} />
            </span>
            <span className="st-n" role="cell">
              {num(r.files)}
            </span>
            <span className="st-n" role="cell">
              {num(r.lines)}
            </span>
            <span className="st-n st-share" role="cell">
              {share(r.lines, total)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** How many rows a table shows before "Show all" (a few more than that are simply shown: no link for three rows). */
const FEW = 12;
const fewOf = <T,>(rows: T[], all: boolean | undefined) => (all || rows.length <= FEW + 3 ? rows : rows.slice(0, FEW));

/** (The code view calls a tab as a plain function, inside its own render: so the tab with its state is a component
 *  of its own below, and this only places it.) */
export function StatsPanel(props: SideProps) {
  return <Stats {...props} />;
}

function Stats({ root, roots, shown, open, say, changeN, hidden }: SideProps) {
  const { t } = useTranslation("codeTools");
  const [counts, setCounts] = useState<Record<string, Counted>>({});
  const [busy, setBusy] = useState<{ name: string; progress: Progress | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState("");
  const [copied, setCopied] = useState(false);
  const [all, setAll] = useState<Record<string, boolean>>({});
  /** The folders the counts are of (their paths), and the change number they were counted at. */
  const [counted, setCounted] = useState<{ key: string; changeN: number } | null>(null);
  const run = useRef(0),
    live = useRef({ changeN }),
    copiedTimer = useRef(0);
  live.current = { changeN };
  // What's left out, remembered for the view's main folder. Typing counts again a moment after it stops.
  const outKey = `code-stats-exclude:${root.replace(/[\\/]+$/, "").toLowerCase()}`,
    readOut = () => {
      const v = kept.get<unknown>(outKey, "");
      return typeof v === "string" ? v : "";
    };
  const [typed, setTyped] = useState(readOut),
    [exclude, setExclude] = useState(() => readOut().trim()),
    outFor = useRef(outKey);
  if (outFor.current !== outKey) {
    outFor.current = outKey;
    setTyped(readOut());
    setExclude(readOut().trim());
  }
  const leaveOut = (text: string, now = false) => {
    setTyped(text);
    kept.set(outKey, text);
    if (now) setExclude(text.trim());
  };
  useEffect(() => {
    const i = window.setTimeout(() => setExclude(typed.trim()), 700);
    return () => window.clearTimeout(i);
  }, [typed]);
  const key = [exclude, ...roots.map((r) => r.path)].join("\n");

  const count = useCallback(async () => {
    const mine = ++run.current,
      list = roots,
      startedAt = live.current.changeN;
    setError(null);
    const got: Record<string, Counted> = {};
    try {
      for (const r of list) {
        setBusy({ name: r.name, progress: null });
        // (The count is one request; how far it is gets asked beside it.)
        const timer = window.setInterval(() => {
          api<Progress>(`/api/code/x/stats/progress?${qs(r.path, exclude)}`)
            .then((p) => {
              if (run.current === mine && p.state !== "idle") setBusy({ name: r.name, progress: p });
            })
            .catch(() => {
              /* the count itself says what's wrong */
            });
        }, 400);
        try {
          got[r.path] = await api<Counted>(`/api/code/x/stats?${qs(r.path, exclude)}`);
        } catch (e) {
          const why = (e as Error).message || t("inlineAi.noAnswer");
          throw new Error(list.length > 1 ? `${r.name}: ${why}` : why);
        } finally {
          window.clearInterval(timer);
        }
        if (run.current !== mine) return;
      }
      setCounts(got);
      setCounted({ key: [exclude, ...list.map((r) => r.path)].join("\n"), changeN: startedAt });
    } catch (e) {
      if (run.current === mine) setError((e as Error).message);
    } finally {
      if (run.current === mine) setBusy(null);
    }
  }, [roots, t, exclude]);

  // Counted when the tab is first shown, and again when the project's folders aren't the ones counted.
  useEffect(() => {
    if (shown && roots.length && !busy && !error && counted?.key !== key) void count();
  }, [shown, key, busy, error, counted, count, roots.length]);
  useEffect(
    () => () => {
      run.current++;
      window.clearTimeout(copiedTimer.current);
    },
    [],
  );
  useEffect(() => {
    setError(null);
  }, [key]);
  useEffect(() => {
    if (view && !roots.some((r) => r.path === view)) setView("");
  }, [roots, view]);

  const current = counted?.key === key;
  const seen = useMemo(
    () => (current ? shownOf(view ? roots.filter((r) => r.path === view) : roots, counts) : null),
    [current, view, roots, counts],
  );
  const stale = !!counted && current && counted.changeN !== changeN;
  const title = view
    ? roots.find((r) => r.path === view)?.name || ""
    : roots.length > 1
      ? t("stats.allFolders")
      : roots[0]?.name || "";

  const copy = () => {
    if (!seen) return;
    const done = () => {
      setCopied(true);
      window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(false), 1600);
    };
    const failed = () => say(t("stats.copyError"));
    if (navigator.clipboard) navigator.clipboard.writeText(asText(title, seen)).then(done, failed);
    else failed();
  };

  const p = busy?.progress;
  const doing = !busy
    ? ""
    : !p || p.state === "listing"
      ? p?.total
        ? roots.length > 1
          ? t("stats.findingInCount", { name: busy.name, n: num(p.total) })
          : t("stats.findingCount", { n: num(p.total) })
        : roots.length > 1
          ? t("stats.findingIn", { name: busy.name })
          : t("stats.finding")
      : roots.length > 1
        ? t("stats.countingIn", {
            name: busy.name,
            done: num(p.done || 0),
            count: p.total || 0,
            total: num(p.total || 0),
          })
        : t("stats.counting", { done: num(p.done || 0), count: p.total || 0, total: num(p.total || 0) });
  const langs = seen ? fewOf(seen.langs, all.langs) : [];
  const folders = seen ? fewOf(seen.folders, all.folders) : [];
  const more = (id: string, n: number, showAll: string) =>
    n > FEW + 3 && (
      <button type="button" className="link-btn st-more" onClick={() => setAll((a) => ({ ...a, [id]: !a[id] }))}>
        {all[id] ? t("stats.showBiggest", { count: FEW }) : showAll}
      </button>
    );
  const only = seen ? seen.binary + seen.generated + seen.large + seen.unread : 0;

  return (
    <div className="st">
      <div className="st-head">
        {roots.length > 1 ? (
          <RootMenu roots={roots} value={view} onChange={setView} />
        ) : (
          <span className="st-title">{t("stats.title")}</span>
        )}
        <span className="st-fill" />
        <button
          type="button"
          className="icon-btn"
          disabled={!seen}
          title={copied ? t("common:actions.copied") : t("stats.copyTip")}
          onClick={copy}
        >
          {copied ? <Check /> : <Copy />}
        </button>
        <button
          type="button"
          className={`icon-btn${stale && !busy ? " st-stale" : ""}`}
          disabled={!!busy}
          onClick={() => void count()}
          title={busy ? t("stats.countingShort") : stale ? t("stats.staleTip") : t("stats.againTip")}
        >
          <RefreshCw />
        </button>
      </div>
      <label className="srch-glob st-out">
        <span>{t("stats.exclude")}</span>
        <input
          value={typed}
          spellCheck={false}
          placeholder="vendor, docs/old, *.csv"
          title={t("stats.excludeTip")}
          onChange={(e) => leaveOut(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") setExclude(typed.trim());
          }}
        />
      </label>
      <div className="st-body">
        {busy && (
          <div className="st-doing" role="status">
            <span className="st-doing-what">
              <LoaderCircle className="spin" />
              <span>{doing}</span>
            </span>
            {p?.state === "counting" && (
              <span className="st-track">
                <em style={{ width: `${p.total ? Math.min(100, ((p.done || 0) / p.total) * 100) : 0}%` }} />
              </span>
            )}
            {p?.at && (
              <small title={p.at}>
                <bdi>{p.at}</bdi>
              </small>
            )}
          </div>
        )}
        {error && !busy && (
          <div className="cs-note warn" role="alert">
            <TriangleAlert />
            <span>{t("stats.error", { error })}</span>
            <button type="button" className="btn small" onClick={() => void count()}>
              <RefreshCw /> {t("common:actions.tryAgain")}
            </button>
          </div>
        )}
        {seen && !seen.files && (
          <div className="empty">
            {exclude
              ? t("stats.emptyExcluded")
              : view || roots.length < 2
                ? t("stats.emptyFolder")
                : t("stats.emptyFolders")}
          </div>
        )}
        {seen && seen.files > 0 && (
          <>
            <div className="st-when">
              {t("stats.counted", { when: when(seen.at), took: took(seen.took) })}
              {stale && (
                <>
                  {" "}
                  <button type="button" className="link-btn" disabled={!!busy} onClick={() => void count()}>
                    {t("stats.recount")}
                  </button>
                </>
              )}
            </div>
            <section className="box st-totals" aria-label={t("stats.totals")}>
              <div className="st-figs">
                <div>
                  <b>{num(seen.files)}</b>
                  <span>{t("stats.fileWord", { count: seen.files })}</span>
                </div>
                <div>
                  <b>{num(seen.lines)}</b>
                  <span>{t("stats.lineWord", { count: seen.lines })}</span>
                </div>
              </div>
              {seen.lines > 0 && (
                <>
                  <div className="st-split" aria-hidden="true">
                    <em className="code" style={{ flexGrow: seen.code }} />
                    <em className="comment" style={{ flexGrow: seen.comment }} />
                    <em className="blank" style={{ flexGrow: seen.blank }} />
                  </div>
                  <div className="st-kinds">
                    <div>
                      <i className="code" />
                      <span>{t("stats.col.code")}</span>
                      <b>{num(seen.code)}</b>
                      <small>{share(seen.code, seen.lines)}</small>
                    </div>
                    <div>
                      <i className="comment" />
                      <span>{t("stats.col.comments")}</span>
                      <b>{num(seen.comment)}</b>
                      <small>{share(seen.comment, seen.lines)}</small>
                    </div>
                    <div>
                      <i className="blank" />
                      <span>{t("stats.col.blank")}</span>
                      <b>{num(seen.blank)}</b>
                      <small>{share(seen.blank, seen.lines)}</small>
                    </div>
                  </div>
                </>
              )}
            </section>

            {seen.langs.length > 0 && (
              <section aria-label={t("stats.byLanguage")}>
                <h2 className="st-label">
                  <span>{t("stats.byLanguage")}</span>
                  <small>{num(seen.langs.length)}</small>
                </h2>
                <Table rows={langs} total={seen.lines} colour what={t("stats.col.language")} />
                {more(
                  "langs",
                  seen.langs.length,
                  t("stats.showAllLanguages", { count: seen.langs.length, n: num(seen.langs.length) }),
                )}
              </section>
            )}
            {seen.folders.length > 0 && (
              <section aria-label={t("stats.byFolder")}>
                <h2 className="st-label">
                  <span>{t("stats.byFolder")}</span>
                  <small>{num(seen.folders.length)}</small>
                </h2>
                <Table
                  rows={folders}
                  total={seen.lines}
                  colour={false}
                  what={t("stats.col.folder")}
                  leave={
                    roots.length === 1
                      ? (name) =>
                          leaveOut(
                            [typed.trim().replace(/,$/, ""), `./${name.replace(/[,{}*]/g, "?")}`]
                              .filter(Boolean)
                              .join(", "),
                            true,
                          )
                      : undefined
                  }
                />
                {more(
                  "folders",
                  seen.folders.length,
                  t("stats.showAllFolders", { count: seen.folders.length, n: num(seen.folders.length) }),
                )}
              </section>
            )}
            {seen.biggest.length > 0 && (
              <section aria-label={t("stats.biggest")}>
                <h2 className="st-label">
                  <span>{t("stats.biggest")}</span>
                  <small>{num(seen.biggest.length)}</small>
                </h2>
                <div className="st-files">
                  {seen.biggest.map((b) => {
                    const c = hueOf(b.lang),
                      dir = dirName(b.path),
                      locked = hidden?.(b.path);
                    return (
                      <button
                        type="button"
                        className="st-file"
                        key={b.path}
                        style={{ "--st-hue": c.hue, "--st-k": c.strength } as CSSProperties}
                        onClick={() => open(b.path)}
                        title={`${b.path}\n${b.lang}, ${things(b.lines, "stats.lines")}${locked ? `\n${t("problems.hiddenTip")}` : ""}`}
                      >
                        <i className="st-dot" />
                        <span className="st-file-name">
                          <b>{baseName(b.path)}</b>
                          {locked && <Lock />}
                          {dir && <small>{dir}</small>}
                        </span>
                        <span className="st-n">{num(b.lines)}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            <div className="st-foot">
              {only > 0 && (
                <p>
                  {t("stats.only", {
                    count: only,
                    n: num(only),
                    list: formatList(
                      [
                        seen.binary && t("stats.binary", { n: num(seen.binary) }),
                        seen.generated && t("stats.generated", { n: num(seen.generated) }),
                        seen.large && t("stats.large", { n: num(seen.large) }),
                        seen.unread && t("stats.unread", { n: num(seen.unread) }),
                      ].filter((x): x is string => !!x),
                      "unit",
                    ),
                  })}
                </p>
              )}
              <p>
                {seen.git ? t("stats.skipGit") : seen.someGit ? t("stats.skipSomeGit") : t("stats.skipNoGit")}{" "}
                {t("stats.saved")}
              </p>
              {exclude && <p>{t("stats.alsoOut", { list: exclude })}</p>}
              {seen.cut && <p className="warn">{t("stats.cut")}</p>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
