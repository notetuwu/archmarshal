// A fenced code block in an answer: a small one stays in the text (CodeBlock.tsx); a big one becomes an artifact, a
// card in the answer that opens the code in a panel beside the conversation. A block the model gave a file name is a
// file of the chat's project, and an "edit" block changes one: the files are known to the panel by name, a page's
// preview takes its stylesheets, scripts and data from them, and its links lead from one page to the next. Nothing
// is stored for any of this: it is read out of the answers' Markdown each time they are drawn.
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  Download,
  FileText,
  FolderDown,
  Pencil,
  RefreshCw,
  TriangleAlert,
  X,
} from "lucide-react";
import { CodeBlock, CodeLines, LINE, linesOf, textOf, useCopy, type CodeMarks, type Node } from "./CodeBlock";
import { zip } from "./zip";

/** A code block with more lines than this is an artifact. */
export const ARTIFACT_LINES = 30;
/** A window wider than this has room for the panel beside the conversation, so the panel opens by itself when an
 *  artifact starts to be written. (The stylesheet turns the panel into a drawer up to the same width.) */
export const ARTIFACT_WIDE = 1250;

/** A file of the chat's project: the latest code block with this name, with the edits made to it since. */
export interface ProjectFile {
  /** The name as files are compared: lower case, with "/" between folders and nothing before the first. */
  id: string;
  /** The name as the model wrote it. */
  name: string;
  lang: string;
  text: string;
  /** Still being written. */
  writing: boolean;
}
/** What an "edit" block did to its file. */
export interface EditDone {
  /** The text part the block is in ("<message>.<part>") and the block's own text: how the block finds this. */
  part: string;
  text: string;
  /** The file, by id. */
  id: string;
  /** How many changes the block has so far (whole ones), how many of them didn't fit the file, and the lines the
   *  others left changed (first line from 0, how many). */
  total: number;
  failed: number;
  marks: [number, number][];
  writing: boolean;
}
export interface Project {
  /** In the order they're offered: index.html, the other pages, then the rest by name. */
  files: ProjectFile[];
  edits: EditDone[];
  /** For each message of the chat: how many files the answer writes. */
  named: number[];
}
/** What opens a project file in the panel, as `shown` and `open` take it. */
export const fileKey = (id: string) => `file:${id}`;
/** How the panel is to show what is opened: an edit that is being written (the chat shows the page it changes), or
 *  the lines an edit changed. */
export interface OpenHow {
  edit?: boolean;
  marks?: [number, number][];
}
/** What the chat asks of the panel besides the file: the preview or the code, lines to point out. `n` tells one
 *  asking from the next. */
export interface PanelShow {
  preview?: boolean;
  marks?: [number, number][];
  n: number;
}

/** What the chat gives the code blocks of one text part of an answer. Without it (the small chat beside something),
 *  every block stays in the text. */
export interface ArtifactHost extends Project {
  /** Names the part within the chat ("<message>.<part>"); with a block's place in the part's text it names an
   *  artifact that has no file name. */
  part: string;
  /** The Markdown the part is drawn from, and whether it is still being written. */
  source: string;
  live: boolean;
  /** The artifact shown in the panel, and the panel's element (there once the panel is open). */
  shown: string | null;
  panel: HTMLElement | null;
  /** `byItself`: asked for by an artifact that started to be written, not by the person. */
  open: (key: string, byItself?: boolean, how?: OpenHow) => void;
  close: () => void;
}
export const Artifacts = createContext<ArtifactHost | null>(null);

const NAMES: Record<string, [name: string, extension: string]> = {
  html: ["HTML", "html"],
  htm: ["HTML", "html"],
  svg: ["SVG", "svg"],
  xml: ["XML", "xml"],
  css: ["CSS", "css"],
  scss: ["SCSS", "scss"],
  less: ["Less", "less"],
  js: ["JavaScript", "js"],
  javascript: ["JavaScript", "js"],
  mjs: ["JavaScript", "mjs"],
  jsx: ["JSX", "jsx"],
  ts: ["TypeScript", "ts"],
  typescript: ["TypeScript", "ts"],
  tsx: ["TSX", "tsx"],
  py: ["Python", "py"],
  python: ["Python", "py"],
  rb: ["Ruby", "rb"],
  ruby: ["Ruby", "rb"],
  php: ["PHP", "php"],
  java: ["Java", "java"],
  kotlin: ["Kotlin", "kt"],
  kt: ["Kotlin", "kt"],
  swift: ["Swift", "swift"],
  c: ["C", "c"],
  cpp: ["C++", "cpp"],
  "c++": ["C++", "cpp"],
  cs: ["C#", "cs"],
  csharp: ["C#", "cs"],
  go: ["Go", "go"],
  golang: ["Go", "go"],
  rust: ["Rust", "rs"],
  rs: ["Rust", "rs"],
  lua: ["Lua", "lua"],
  r: ["R", "r"],
  perl: ["Perl", "pl"],
  sh: ["Shell", "sh"],
  bash: ["Bash", "sh"],
  shell: ["Shell", "sh"],
  zsh: ["Zsh", "sh"],
  powershell: ["PowerShell", "ps1"],
  ps1: ["PowerShell", "ps1"],
  bat: ["Batch", "bat"],
  sql: ["SQL", "sql"],
  json: ["JSON", "json"],
  yaml: ["YAML", "yaml"],
  yml: ["YAML", "yaml"],
  toml: ["TOML", "toml"],
  ini: ["INI", "ini"],
  md: ["Markdown", "md"],
  markdown: ["Markdown", "md"],
  diff: ["Diff", "diff"],
  dockerfile: ["Dockerfile", "dockerfile"],
  makefile: ["Makefile", "mk"],
  graphql: ["GraphQL", "graphql"],
  vue: ["Vue", "vue"],
  svelte: ["Svelte", "svelte"],
  text: ["Text", "txt"],
  plaintext: ["Text", "txt"],
  txt: ["Text", "txt"],
};

// ---- Which blocks are files, and what they're called ----------------------------------------------------------------

/** A file's name, with or without folders before it: "app.py", "src/app.ts". */
const FILE = /^[\w@.-]+(?:[/\\][\w@.-]+)*\.[A-Za-z0-9]{1,8}$/;
const NAMED = /(?:^|\s)(?:title|filename|file|name)\s*=\s*(?:"([^"]+)"|'([^']+)'|(\S+))/i;
const FENCE_END = /^\s*(?:`{3,}|~{3,})\s*$/;
const FENCE_START = /^([ \t>]*)(`{3,}|~{3,})(.*)$/;

/** A name with "/" between its folders and nothing before the first; `fileId` is that in lower case. */
const pathOf = (name: string) => name.replace(/\\/g, "/").replace(/^(?:\.?\/)+/, "");
const fileId = (name: string) => pathOf(name).toLowerCase();
const baseOf = (name: string) => name.split(/[/\\]/).pop() || name;
const endOf = (name: string) => (/\.([A-Za-z0-9]+)$/.exec(name)?.[1] || "").toLowerCase();
export const isPage = (f: { lang: string; name: string }) =>
  f.lang === "html" || f.lang === "htm" || /\.html?$/i.test(f.name);
const isSvg = (f: { lang: string; name: string; text: string }) =>
  f.lang === "svg" || /\.svg$/i.test(f.name) || (f.lang === "xml" && /<svg[\s>]/i.test(f.text));
const isScript = (f: ProjectFile) => /^(js|mjs)$/.test(endOf(f.name)) || f.lang === "js" || f.lang === "javascript";

/** The line before the fence, when it is nothing but a file's name: plain, bold or in backticks, as a heading or
 *  not, with or without a colon at its end. */
function nameBefore(before: string) {
  let line = (before.trimEnd().split("\n").pop() || "").trim().replace(/^#{1,6}\s+/, "");
  for (let i = 0; i < 4; i++) {
    line = line.replace(/:$/, "").trim();
    const wrapped = /^(\*\*|__|\*|_|`)(.+)\1$/.exec(line);
    if (!wrapped) break;
    line = wrapped[2].trim();
  }
  return FILE.test(line) ? line : "";
}

/** The language and the file name a fence gives: its first word (```ts, ```ts:src/app.ts), what follows it
 *  (```html index.html, ```python title="app.py"), or else the line before it. */
function named(word: string, meta: string, before: () => string) {
  let lang = word,
    file = "";
  const colon = lang.indexOf(":");
  if (colon > 0 && FILE.test(lang.slice(colon + 1))) {
    file = lang.slice(colon + 1);
    lang = lang.slice(0, colon);
  }
  if (!file && meta) {
    const said = NAMED.exec(meta),
      first = meta.split(/\s+/)[0];
    file = said ? said[1] || said[2] || said[3] : FILE.test(first) ? first : "";
  }
  return { lang: lang.toLowerCase(), file: file || nameBefore(before()) };
}
/** The file a fence says it edits (```edit style.css), or "". */
const edited = (word: string, meta: string) =>
  word.toLowerCase() === "edit"
    ? meta
        .trim()
        .split(/\s+/)[0]
        ?.replace(/^["'`]+|["'`:]+$/g, "") || ""
    : "";

/** What a piece of Markdown does to the project, in the order it's written: a named code block is a file, an edit
 *  block changes one. (The Markdown reader gives the same blocks as they are drawn; this goes over the text once
 *  more, so the whole chat's files are known at once.) */
type Op = { file: ProjectFile } | { edit: string; text: string; writing: boolean };
function opsIn(source: string, live: boolean): Op[] {
  const lines = source.split("\n"),
    found: Op[] = [];
  for (let i = 0; i < lines.length; i++) {
    const start = FENCE_START.exec(lines[i]);
    if (!start || (start[2][0] === "`" && start[3].includes("`"))) continue;
    const mark = start[2],
      body: string[] = [];
    let at = i + 1,
      closed = false;
    for (; at < lines.length; at++) {
      const end = /^[ \t>]*(`{3,}|~{3,})\s*$/.exec(lines[at]);
      if (end && end[1][0] === mark[0] && end[1].length >= mark.length) {
        closed = true;
        break;
      }
      body.push(lines[at].startsWith(start[1]) ? lines[at].slice(start[1].length) : lines[at].trimStart());
    }
    const info = start[3].trim(),
      word = info.split(/\s+/)[0] || "",
      meta = info.slice(word.length).trim(),
      text = body.join("\n"),
      writing = live && !closed;
    const edit = edited(word, meta);
    if (edit) found.push({ edit, text, writing });
    else {
      const { lang, file } = named(word, meta, () => {
        let b = i - 1;
        while (b >= 0 && !lines[b].trim()) b--;
        return b >= 0 ? lines[b] : "";
      });
      if (file) found.push({ file: { id: fileId(file), name: file, lang: lang || endOf(file), text, writing } });
    }
    i = at;
  }
  return found;
}

/** The changes of an edit block: each a text to find and what to put in its place. Only whole ones (a change that
 *  is still being written isn't made yet). */
function changesIn(text: string) {
  const changes: { find: string; put: string }[] = [];
  let find: string[] | null = null,
    put: string[] | null = null;
  for (const line of text.split("\n")) {
    if (/^<{5,9} ?SEARCH\s*$/.test(line)) {
      find = [];
      put = null;
    } else if (find && !put && /^={5,9}\s*$/.test(line)) put = [];
    else if (find && put && /^>{5,9} ?REPLACE\s*$/.test(line)) {
      changes.push({ find: find.join("\n"), put: put.join("\n") });
      find = put = null;
    } else if (put) put.push(line);
    else if (find) find.push(line);
  }
  return changes;
}

/** One change made to a file's text (undefined: there's no such file): the first place the text to find is at,
 *  exactly, or else with the ends of lines not counting. Nothing to find: the text is added at the end, or makes
 *  the file. Null when the text to find isn't there. */
function changed(
  text: string | undefined,
  c: { find: string; put: string },
): { text: string; from: number; lines: number } | null {
  if (!c.find.trim()) {
    const before = text ? (text.endsWith("\n") ? text : `${text}\n`) : "";
    return { text: before + c.put, from: before ? before.split("\n").length - 1 : 0, lines: linesOf(c.put) };
  }
  if (text === undefined) return null;
  const at = text.indexOf(c.find);
  if (at >= 0) {
    // (Lines taken away leave no empty line behind.)
    const after = text.slice(at + c.find.length);
    return {
      text: text.slice(0, at) + c.put + (!c.put && after.startsWith("\n") ? after.slice(1) : after),
      from: text.slice(0, at).split("\n").length - 1,
      lines: linesOf(c.put),
    };
  }
  const lines = text.split(/\r?\n/),
    want = c.find.split(/\r?\n/).map((l) => l.trimEnd());
  for (let i = 0; i + want.length <= lines.length; i++) {
    if (!want.every((w, j) => lines[i + j].trimEnd() === w)) continue;
    const put = c.put ? c.put.split(/\r?\n/) : [];
    lines.splice(i, want.length, ...put);
    return { text: lines.join("\n"), from: i, lines: put.length };
  }
  return null;
}

const rank = (f: ProjectFile) =>
  baseOf(f.id) === "index.html" || baseOf(f.id) === "index.htm" ? (f.id.includes("/") ? 1 : 0) : isPage(f) ? 2 : 3;

/** The chat's project: every named code block of every answer, the latest block of a name being the file, and every
 *  edit made to it after. `seen` keeps what each text part gave, so only the part being written is read again. */
export function projectOf(
  messages: { role: string; live?: boolean; parts?: { type: string; text?: string }[] }[],
  seen: Map<string, { text: string; live: boolean; ops: Op[] }>,
): Project {
  const byId = new Map<string, ProjectFile>(),
    count: number[] = [],
    edits: EditDone[] = [];
  messages.forEach((m, i) => {
    if (m.role !== "assistant") return;
    const here = new Set<string>(),
      parts = m.parts || [];
    parts.forEach((p, j) => {
      if (p.type !== "text" || typeof p.text !== "string") return;
      const key = `${i}.${j}`,
        live = !!m.live && j === parts.length - 1;
      let had = seen.get(key);
      if (!had || had.text !== p.text || had.live !== live)
        seen.set(key, (had = { text: p.text, live, ops: opsIn(p.text, live) }));
      for (const op of had.ops) {
        if ("file" in op) {
          byId.set(op.file.id, op.file);
          here.add(op.file.id);
          continue;
        }
        const id = fileId(op.edit),
          was = byId.get(id),
          changes = changesIn(op.text),
          marks: [number, number][] = [];
        let text = was?.text,
          failed = 0;
        for (const c of changes) {
          const now = changed(text, c);
          if (now) {
            text = now.text;
            marks.push([now.from, now.lines]);
          } else failed++;
        }
        if (text !== undefined && text !== was?.text)
          byId.set(id, { id, name: was?.name || op.edit, lang: was?.lang || endOf(op.edit), text, writing: false });
        edits.push({ part: key, text: op.text, id, total: changes.length, failed, marks, writing: op.writing });
      }
    });
    count[i] = here.size;
  });
  return {
    files: [...byId.values()].sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id)),
    edits,
    named: count,
  };
}

/** The project file a reference in a page means ("style.css", "./js/app.js", "../index.html", "/about.html#team"),
 *  seen from the file `from`: the path it makes, or else the file whose name is it or ends with it. */
function fileFor(ref: string, from: string, files: ProjectFile[]): ProjectFile | undefined {
  let path = ref.split("#")[0].split("?")[0].trim().replace(/\\/g, "/");
  if (!path || /^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith("//")) return undefined;
  try {
    path = decodeURIComponent(path);
  } catch {
    /* as written */
  }
  const made: string[] = [];
  for (const step of ((path.startsWith("/") ? "" : from.slice(0, from.lastIndexOf("/") + 1)) + path).split("/")) {
    if (step === "..") made.pop();
    else if (step && step !== ".") made.push(step);
  }
  const full = made.join("/").toLowerCase(),
    plain = fileId(path.replace(/^(?:\.\.?\/)+/, ""));
  // A link to a folder, or to a page without its ending.
  const ways = (p: string) => (p ? [p, `${p}.html`, `${p}/index.html`] : ["index.html"]);
  for (const p of [...ways(full), ...ways(plain)]) {
    const f = files.find((x) => x.id === p);
    if (f) return f;
  }
  return plain ? files.find((x) => x.id.endsWith(`/${plain}`) || plain.endsWith(`/${x.id}`)) : undefined;
}

// ---- In the answer ---------------------------------------------------------------------------------------------------

/** What a fenced block is: its language, its code, the file name the model gave it (or the file it edits), and
 *  where it is in the text. */
function fenceOf(node: Node | undefined, host: ArtifactHost | null) {
  const code = node?.children?.find((c) => c.tagName === "code");
  if (!code) return null;
  const cls = code.properties?.className;
  const word =
    (Array.isArray(cls) ? cls : [])
      .map(String)
      .find((c) => c.startsWith("language-"))
      ?.slice(9) || "";
  const meta = typeof code.data?.meta === "string" ? code.data.meta.trim() : "";
  const start = node?.position?.start?.offset,
    end = node?.position?.end?.offset;
  const edit = edited(word, meta);
  const { lang, file } = edit
    ? { lang: "edit", file: "" }
    : named(word, meta, () => (host && start != null ? host.source.slice(0, start) : ""));
  const text = textOf(code).replace(/\n$/, "");
  let writing = false;
  if (host && start != null && end != null) {
    // Still being written: the answer is, nothing comes after the block yet, and its fence isn't closed.
    const own = host.source.slice(start, end).split("\n");
    writing = host.live && !host.source.slice(end).trim() && !(own.length > 1 && FENCE_END.test(own[own.length - 1]));
  }
  return { lang, text, file, edit, writing, key: host && start != null ? `${host.part}:${start}` : "" };
}

/** In place of Markdown's `pre`. A block is a card when it has many lines, when it is a page or a picture with a
 *  file name, and when it is one of several files of its answer (a website's short stylesheet is a card like its
 *  pages). An edit block is always a card. */
export function Fence({ node, children }: { node?: Node; children?: ReactNode }) {
  const host = useContext(Artifacts);
  const f = fenceOf(node, host);
  if (!f) return <pre>{children}</pre>;
  if (host && f.edit)
    return (
      <EditCard
        host={host}
        name={f.edit}
        writing={f.writing}
        done={host.edits.find((e) => e.part === host.part && e.text === f.text)}
      />
    );
  const file = host && f.file ? host.files.find((x) => x.id === fileId(f.file)) : undefined;
  const big = linesOf(f.text) > ARTIFACT_LINES;
  if (host && file && (big || isPage(file) || isSvg(file) || (host.named[parseInt(host.part, 10)] || 0) > 1))
    return (
      <ArtifactCard
        host={host}
        id={fileKey(file.id)}
        lang={f.lang || file.lang}
        text={f.text}
        title={file.name}
        writing={f.writing}
        file={file}
      />
    );
  if (host && f.key && big)
    return <ArtifactCard host={host} id={f.key} lang={f.lang} text={f.text} title={f.file} writing={f.writing} />;
  return <CodeBlock lang={f.lang} text={f.text} />;
}

/** The artifact in the answer: a card that opens it beside the conversation. A project file is shown by the chat
 *  (it knows all of them); a block without a name draws the panel itself while it is the one shown, into the chat's
 *  element for it, so the panel always has the code as it is now. */
function ArtifactCard({
  host,
  id,
  lang,
  text,
  title: given,
  writing,
  file,
}: {
  host: ArtifactHost;
  id: string;
  lang: string;
  text: string;
  title: string;
  writing: boolean;
  file?: ProjectFile;
}) {
  const { t } = useTranslation("chat");
  const known = NAMES[lang],
    kind = known?.[0] || lang,
    lines = linesOf(text);
  const title = given || (kind ? t("art.codeOf", { kind }) : t("art.code"));
  const shown = host.shown === id;
  /** The file was written again or edited further down: the panel has it as it is now. */
  const older = !!file && !writing && file.text !== text;
  // It started to be written just now: the panel opens on it by itself (the chat decides whether there's room).
  const { open } = host;
  useEffect(() => {
    if (writing) open(id, true);
  }, [writing, id, open]);
  return (
    <>
      <button
        type="button"
        className={`art-card${shown ? " on" : ""}`}
        onClick={() => host.open(id)}
        title={older ? t("art.olderTip") : shown ? undefined : t("art.openTip")}
      >
        <FileText />
        <b>{title}</b>
        <small>
          {writing
            ? t("art.writingLines", { count: lines })
            : [kind, t("art.lines", { count: lines }), older && t("art.older")].filter(Boolean).join(" · ")}
        </small>
      </button>
      {!file &&
        shown &&
        host.panel &&
        createPortal(
          <ArtifactPanel
            title={title}
            lang={lang}
            text={text}
            writing={writing}
            onClose={host.close}
            saveAs={
              given
                ? baseOf(given)
                : `${lang === "html" || lang === "htm" ? "index" : lang === "svg" ? "image" : "code"}.${known?.[1] || "txt"}`
            }
          />,
          host.panel,
        )}
    </>
  );
}

/** An edit in the answer: which file, how many changes, and whether they fitted. A click opens the file with the
 *  changed lines pointed out. */
function EditCard({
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

// ---- The preview of a page -------------------------------------------------------------------------------------------

/** Where a previewed page thinks it is: nowhere that exists. What it asks for by a relative address would otherwise
 *  be asked of Archmarshal's own server. */
const HOME = "https://preview.invalid";

/** Put into a page before it is shown. The page is in a frame that can't reach Archmarshal, so it can't be told from
 *  outside where to go: a click on a link (a form sent to a page, a window opened, a script that goes to another
 *  address through __preview) says where it leads, and the panel shows that file. fetch() of a file of the chat
 *  answers with that file. It also says that it is there: when the frame loads something that doesn't, the page left
 *  for somewhere the panel couldn't follow. */
const FOLLOW = `(function () {
  var hash = HASH, files = FILES, home = "${HOME}";
  var tell = function (m) { parent.postMessage(m, "*"); };
  var say = function (href) { tell({ type: "artifact-nav", href: String(href) }); };
  var at = function (id) { try { id = decodeURIComponent(id); } catch (e) {} var el = document.getElementById(id) || document.getElementsByName(id)[0]; if (el) el.scrollIntoView(); };
  var own = function (ref) {
    var u; try { u = new URL(String(ref), document.baseURI); } catch (e) { return null; }
    if (u.origin !== home) return null;
    var p = u.pathname.slice(1); try { p = decodeURIComponent(p); } catch (e) {} p = p.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(files, p)) return p;
    for (var k in files) if (p && (k.slice(-p.length - 1) === "/" + p || p.slice(-k.length - 1) === "/" + k)) return k;
    return null;
  };
  var leave = function (ref) { ref = String(ref); if (ref.charAt(0) === "#") at(ref.slice(1)); else say(ref); };
  window.__preview = { go: leave };
  Object.defineProperty(window.__preview, "to", { set: leave });
  addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest("a[href], area[href]") : null;
    if (!a || e.button) return;
    var href = a.getAttribute("href") || "";
    if (/^\\s*javascript:/i.test(href)) return;
    e.preventDefault();
    if (href.charAt(0) === "#") { if (href.length > 1) at(href.slice(1)); else scrollTo(0, 0); }
    else if (href) say(href);
  }, true);
  // (The frame doesn't send forms at all, and so there is no "submit" to hear: the button's click stands for it.)
  addEventListener("click", function (e) {
    var b = e.target && e.target.closest ? e.target.closest("button, input") : null, f = b && b.form;
    if (!f || e.defaultPrevented || e.button || (b.type !== "submit" && b.type !== "image")) return;
    var action = b.getAttribute("formaction") || f.getAttribute("action");
    if (action && (b.getAttribute("formmethod") || f.getAttribute("method") || "get").toLowerCase() === "get") say(action);
  });
  addEventListener("submit", function (e) { e.preventDefault(); });
  window.open = function (u) { if (u) say(u); return null; };
  var kinds = { json: "application/json", html: "text/html", htm: "text/html", css: "text/css", js: "text/javascript", mjs: "text/javascript", svg: "image/svg+xml", xml: "application/xml", csv: "text/csv" };
  var real = window.fetch;
  if (real) window.fetch = function (input, init) {
    var asked = input && typeof input === "object" && "url" in input ? input.url : input;
    var k = /^get$/i.test((init && init.method) || (input && input.method) || "GET") ? own(asked) : null;
    if (k === null) return real.apply(this, arguments);
    return Promise.resolve(new Response(files[k], { status: 200, headers: { "Content-Type": (kinds[k.split(".").pop()] || "text/plain") + "; charset=utf-8" } }));
  };
  tell({ type: "artifact-here" });
  if (hash) addEventListener("DOMContentLoaded", function () { at(hash); });
})();`;
const inScript = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");
const svgUrl = (f: ProjectFile) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(f.text)}`;

/** A script as the preview runs it. A page can't be kept from going elsewhere by script, and can't be asked where
 *  it went, so the plain ways of going (location.href = …, location.assign(…)) are turned into FOLLOW's __preview,
 *  which says where instead. */
const goes = (js: string) =>
  js
    .replace(/(?<![\w$.])(?:(?:window|self|top|parent|document)\.)?location\.href\s*=(?!=)/g, "__preview.to =")
    .replace(/(?<![\w$.])(?:window|self|document)\.location\s*=(?!=)/g, "__preview.to =")
    .replace(/(?<![\w$.])(?:(?:window|self|document)\.)?location\.(?:assign|replace)\s*\(/g, "__preview.go(");
/** A module as the preview runs it: what it imports by a relative name is asked for by its whole address, which the
 *  page's import map knows (a module in a data: address has no folder to be relative to). */
const imports = (js: string, from: string) =>
  goes(js).replace(
    /(\bfrom\s*|\bimport\s*\(?\s*)(["'])(\.{1,2}\/[^"'\n]+)\2/g,
    (all, before: string, quote: string, ref: string) => {
      try {
        return `${before}${quote}${new URL(ref, `${HOME}/${from}`).href}${quote}`;
      } catch {
        return all;
      }
    },
  );

/** A stylesheet as the preview has it: what it imports from the chat's files is put into it, and its pictures from
 *  them (SVG) become data URLs. */
function cssFor(css: string, from: string, files: ProjectFile[], depth = 0): string {
  return css
    .replace(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?([^;]*);/gi, (all, ref: string, media: string) => {
      const f = depth < 6 ? fileFor(ref, from, files) : undefined;
      if (!f) return all;
      const inner = cssFor(f.text, f.id, files, depth + 1);
      return media.trim() ? `@media ${media.trim()} {\n${inner}\n}` : inner;
    })
    .replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, (all, _quote: string, ref: string) => {
      const f = fileFor(ref, from, files);
      return f && isSvg(f) ? `url("${svgUrl(f)}")` : all;
    });
}

/** A page as the preview shows it: the chat's stylesheets and scripts it links are put into it, the chat's SVG
 *  pictures become data URLs, modules find each other, and FOLLOW is put first. What isn't among the chat's files
 *  is left as it is written. */
function pageFor(text: string, id: string, files: ProjectFile[], hash: string) {
  const doc = new DOMParser().parseFromString(text, "text/html");
  const get = (ref: string | null) => (ref ? fileFor(ref, id, files) : undefined);
  const here = files.find((f) => f.id === id),
    folder = pathOf(here?.name || "").replace(/[^/]*$/, "");
  doc.querySelectorAll("link[href]").forEach((link) => {
    const f = get(link.getAttribute("href")),
      rel = (link.getAttribute("rel") || "").toLowerCase().split(/\s+/);
    if (!f) return;
    if (rel.includes("stylesheet")) {
      const style = doc.createElement("style"),
        media = link.getAttribute("media");
      if (media) style.setAttribute("media", media);
      style.textContent = cssFor(f.text, f.id, files);
      style.setAttribute("data-file", f.name);
      link.replaceWith(style);
    } else if (isSvg(f)) link.setAttribute("href", svgUrl(f));
  });
  doc.querySelectorAll("style:not([data-file])").forEach((style) => {
    style.textContent = cssFor(style.textContent || "", id, files);
  });
  const runs = (type: string | null) => !type || /^(module|(text|application)\/(java|ecma)script)$/i.test(type.trim());
  const safe = (js: string) => js.replace(/<\/(script)/gi, "<\\/$1");
  doc.querySelectorAll("script").forEach((script) => {
    const type = script.getAttribute("type"),
      module = (type || "").trim().toLowerCase() === "module";
    if (!runs(type)) return;
    if (!script.hasAttribute("src")) {
      script.textContent = safe(module ? imports(script.textContent || "", folder) : goes(script.textContent || ""));
      return;
    }
    const f = get(script.getAttribute("src"));
    if (!f) return;
    const own = doc.createElement("script");
    if (type) own.setAttribute("type", type);
    own.textContent = safe(module ? imports(f.text, pathOf(f.name)) : goes(f.text));
    // A script that was to wait for the page ("defer") would now run where it stands: it goes to the page's end.
    if (script.hasAttribute("defer") && !module) {
      script.remove();
      doc.body.append(own);
    } else script.replaceWith(own);
  });
  doc.querySelectorAll("*").forEach((el) => {
    for (const a of [...el.attributes])
      if (/^on[a-z]+$/i.test(a.name) && /location/.test(a.value)) el.setAttribute(a.name, goes(a.value));
  });
  doc.querySelectorAll("[src]:not(script):not(iframe):not(frame)").forEach((el) => {
    const f = get(el.getAttribute("src"));
    if (f && isSvg(f)) el.setAttribute("src", svgUrl(f));
  });
  const first: Element[] = [];
  const base = doc.createElement("base");
  base.setAttribute("href", `${HOME}/${folder}`);
  first.push(base);
  const follow = doc.createElement("script");
  const given: Record<string, string> = {};
  for (const f of files) given[f.id] = f.text;
  follow.textContent = FOLLOW.replace("HASH", () => inScript(hash)).replace("FILES", () => inScript(given));
  first.push(follow);
  // Modules of the chat import each other by address: each address stands for the file's text.
  const scripts = files.filter(isScript);
  if (
    scripts.length &&
    doc.querySelector('script[type="module" i]') &&
    !doc.querySelector('script[type="importmap" i]')
  ) {
    const map = doc.createElement("script"),
      to: Record<string, string> = {};
    map.setAttribute("type", "importmap");
    for (const f of scripts)
      to[new URL(pathOf(f.name), `${HOME}/`).href] =
        `data:text/javascript;charset=utf-8,${encodeURIComponent(imports(f.text, pathOf(f.name)))}`;
    map.textContent = inScript({ imports: to });
    first.push(map);
  }
  doc.head.prepend(...first);
  return `<!doctype html>\n${doc.documentElement.outerHTML}`;
}

// ---- The panel -------------------------------------------------------------------------------------------------------

/** A value that changes at most every `ms` (0: at once). The preview of a page that is still being written isn't
 *  loaded again with every piece. */
function useSlowly<T>(value: T, ms: number) {
  const [slow, setSlow] = useState(value);
  const last = useRef(0);
  useEffect(() => {
    const timer = window.setTimeout(
      () => {
        last.current = Date.now();
        setSlow(value);
      },
      ms ? Math.max(0, last.current + ms - Date.now()) : 0,
    );
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return ms ? slow : value;
}

function save(what: Blob, name: string) {
  const url = URL.createObjectURL(what),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The project's files, to go from one to another: the kit's menu, as the model is picked. */
function FileMenu({ files, value, onChange }: { files: ProjectFile[]; value: string; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as globalThis.Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    // (A click into the preview doesn't reach this page: the menu closes when the page loses the keyboard to it.)
    const left = () => setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    window.addEventListener("blur", left);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc, true);
      window.removeEventListener("blur", left);
    };
  }, [open]);
  const { t } = useTranslation("chat");
  const picked = files.find((f) => f.id === value);
  return (
    <div className="menu-wrap art-files" ref={wrap}>
      <button
        type="button"
        className={`cp-tool model-btn${open ? " open" : ""}`}
        onClick={() => setOpen((o) => !o)}
        title={t("art.filesTip")}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <FileText />
        <span>{picked?.name}</span>
        <ChevronDown />
      </button>
      {open && (
        <div className="menu down" role="listbox">
          <div className="menu-list">
            <div className="menu-head">
              <span>{t("art.files")}</span>
              <small>{files.length}</small>
            </div>
            {files.map((f) => (
              <button
                type="button"
                key={f.id}
                role="option"
                aria-selected={f.id === value}
                className={`menu-item${f.id === value ? " on" : ""}`}
                onClick={() => {
                  onChange(f.id);
                  setOpen(false);
                }}
              >
                <span className="grow">{f.name}</span>
                <span className="cap">{f.writing ? t("art.writing") : t("art.lines", { count: linesOf(f.text) })}</span>
                {f.id === value ? <Check className="tick" /> : <span className="tick" />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** A project file in the panel (drawn by the chat, which knows the project). `zipName` names the download of all
 *  the files; `show` is what the chat asks to be shown of the file; `onPreviewed` hears which page is looked at. */
export function FilePanel({
  file,
  files,
  zipName,
  show,
  onFile,
  onPreviewed,
  onClose,
}: {
  file: ProjectFile;
  files: ProjectFile[];
  zipName: string;
  show: PanelShow | null;
  onFile: (id: string) => void;
  onPreviewed: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <ArtifactPanel
      title={file.name}
      lang={file.lang}
      text={file.text}
      writing={file.writing}
      saveAs={baseOf(file.name)}
      onClose={onClose}
      project={{ id: file.id, files, open: onFile, zipName, show, onPreviewed }}
    />
  );
}

const NO_FILES: ProjectFile[] = [];

function ArtifactPanel({
  title,
  lang,
  text,
  writing,
  saveAs,
  onClose,
  project,
}: {
  title: string;
  lang: string;
  text: string;
  writing: boolean;
  saveAs: string;
  onClose: () => void;
  /** For a project file: which one it is, all of them, and how another is opened (see FilePanel for the rest). */
  project?: {
    id: string;
    files: ProjectFile[];
    open: (id: string) => void;
    zipName: string;
    show: PanelShow | null;
    onPreviewed: (id: string) => void;
  };
}) {
  const { t } = useTranslation("chat");
  /** HTML and SVG can be looked at, not only read. */
  const svg = isSvg({ lang, name: saveAs, text }),
    page = !svg && isPage({ lang, name: saveAs });
  const [preview, setPreview] = useState(false);
  const [copied, copy] = useCopy(text);
  const body = useRef<HTMLDivElement>(null),
    frame = useRef<HTMLIFrameElement>(null);
  const stick = useRef(true);
  // The code follows what's being written, unless they scrolled up to read.
  useLayoutEffect(() => {
    const el = body.current;
    if (el && writing && stick.current) el.scrollTop = el.scrollHeight;
  }, [text, writing]);

  const here = project?.id || "",
    files = project?.files || NO_FILES,
    many = files.length > 1;
  /** The files looked at, in order, for Back and Forward; where a link pointed within its page; what to say when a
   *  link led nowhere (`again`: with a way to show the page again); and the lines to point out in the code. */
  const [trail, setTrail] = useState({ list: [here], at: 0 });
  const [hash, setHash] = useState("");
  const [note, setNote] = useState<{ text: string; again?: boolean } | null>(null);
  const [marks, setMarks] = useState<CodeMarks | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    setTrail((t) => (t.list[t.at] === here ? t : { list: [...t.list.slice(0, t.at + 1), here], at: t.at + 1 }));
    setNote(null);
    setMarks(null);
  }, [here]);
  const go = (id: string, to = "") => {
    setHash(to);
    setNote(null);
    project?.open(id);
  };
  const step = (by: number) => {
    const id = trail.list[trail.at + by];
    if (id === undefined) return;
    setTrail((t) => ({ ...t, at: t.at + by }));
    go(id);
  };
  // What the chat asks to be shown: the preview or the code, and the lines an edit changed.
  const show = project?.show;
  useEffect(() => {
    if (!show) return;
    if (show.preview !== undefined) setPreview(show.preview);
    if (show.marks?.length) setMarks({ list: show.marks, n: show.n });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show?.n]);
  useLayoutEffect(() => {
    const el = body.current,
      pre = el?.querySelector("pre");
    if (!el || !pre || !marks) return;
    el.scrollTop = Math.max(0, marks.list[0][0] * parseFloat(getComputedStyle(pre).fontSize) * LINE - 70);
  }, [marks, preview]);

  // While anything is being written the preview is made again at most once a second: also when a stylesheet the
  // page links arrives, or is edited, after the page.
  const slowly = writing || files.some((f) => f.writing) ? 1000 : 0;
  const drawn = useSlowly(text, slowly),
    others = useSlowly(files, slowly);
  const seen = preview && (page || svg);
  const doc = useMemo(() => {
    if (!seen) return "";
    const now = others.find((f) => f.id === here)?.text ?? drawn;
    return svg
      ? `<!doctype html><html><body style="margin:0;min-height:100vh;display:grid;place-items:center">${now}</body></html>`
      : pageFor(now, here, others, hash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seen, svg, drawn, others, here, hash, round]);
  const onPreviewed = project?.onPreviewed;
  useEffect(() => {
    if (seen && page && here) onPreviewed?.(here);
  }, [seen, page, here, onPreviewed]);

  // What the page in the preview says (FOLLOW; nothing else in the frame is listened to): that it is there, or that
  // a link was clicked. Something loaded in the frame that didn't say it's there isn't the page any more.
  const there = useRef(false);
  const loaded = () => {
    if (page && !there.current) setNote({ text: t("art.preview.lost"), again: true });
    there.current = false;
  };
  useEffect(() => {
    const said = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow || !e.data || typeof e.data !== "object") return;
      if (e.data.type === "artifact-here") {
        there.current = true;
        return;
      }
      let href =
        e.data.type === "artifact-nav" && typeof e.data.href === "string" ? e.data.href.trim().slice(0, 2000) : "";
      if (!href) return;
      if (href.startsWith(`${HOME}/`)) href = href.slice(HOME.length);
      if (/^(?:https?:)?\/\//i.test(href)) {
        window.open(href.startsWith("//") ? `https:${href}` : href, "_blank", "noopener,noreferrer");
        return;
      }
      if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return;
      const to = fileFor(href, here, files);
      if (to) go(to.id, href.includes("#") ? href.slice(href.indexOf("#") + 1) : "");
      else setNote({ text: t("art.preview.noFile", { name: baseOf(href.split("#")[0].split("?")[0]) || href }) });
    };
    window.addEventListener("message", said);
    return () => window.removeEventListener("message", said);
  });

  return (
    <>
      <div className="art-head">
        <button type="button" className="icon-btn art-back" title={t("art.backToChat")} onClick={onClose}>
          <ArrowLeft />
        </button>
        {many ? (
          <FileMenu files={files} value={here} onChange={(id) => go(id)} />
        ) : (
          <b title={title}>
            <FileText /> <span>{title}</span>
          </b>
        )}
        {writing && <small className="dots">{t("art.writingDots")}</small>}
        <span className="fill" />
        {many && preview && (
          <>
            <button
              type="button"
              className="icon-btn"
              title={t("common:actions.back")}
              disabled={trail.at <= 0}
              onClick={() => step(-1)}
            >
              <ArrowLeft />
            </button>
            <button
              type="button"
              className="icon-btn"
              title={t("common:actions.forward")}
              disabled={trail.at >= trail.list.length - 1}
              onClick={() => step(1)}
            >
              <ArrowRight />
            </button>
          </>
        )}
        {(page || svg) && (
          <div className="seg">
            <button type="button" className={preview ? "" : "on"} onClick={() => setPreview(false)}>
              {t("art.code")}
            </button>
            <button type="button" className={preview ? "on" : ""} onClick={() => setPreview(true)}>
              {t("art.preview.label")}
            </button>
          </div>
        )}
        <button
          type="button"
          className="icon-btn"
          title={copied ? t("common:actions.copied") : t("art.copyTip")}
          onClick={copy}
        >
          {copied ? <Check /> : <Copy />}
        </button>
        <button
          type="button"
          className="icon-btn"
          title={t("art.downloadTip", { name: saveAs })}
          onClick={() => save(new Blob([text], { type: "text/plain;charset=utf-8" }), saveAs)}
        >
          <Download />
        </button>
        {many && (
          <button
            type="button"
            className="icon-btn"
            title={t("art.downloadAllTip")}
            onClick={() =>
              save(zip(files.map((f) => ({ name: f.name, text: f.text }))), `${project?.zipName || "files"}.zip`)
            }
          >
            <FolderDown />
          </button>
        )}
        <button type="button" className="icon-btn art-close" title={t("common:actions.close")} onClick={onClose}>
          <X />
        </button>
      </div>
      {note && (
        <div className="art-note" role="status">
          <span>{note.text}</span>
          {note.again && (
            <button
              type="button"
              className="icon-btn"
              title={t("art.preview.reloadTip")}
              onClick={() => {
                setNote(null);
                setRound((n) => n + 1);
              }}
            >
              <RefreshCw />
            </button>
          )}
          <button type="button" className="icon-btn" title={t("common:actions.dismiss")} onClick={() => setNote(null)}>
            <X />
          </button>
        </div>
      )}
      {seen ? (
        // Scripts may run, but the page inside is a stranger to Archmarshal: no "allow-same-origin".
        <iframe
          key={round}
          ref={frame}
          onLoad={loaded}
          className="art-frame"
          title={t("art.preview.frame", { name: title })}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          srcDoc={doc}
        />
      ) : (
        <div
          className="art-body codeblock"
          ref={body}
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
          }}
        >
          <CodeLines lang={lang} text={text} marks={marks} />
        </div>
      )}
    </>
  );
}
