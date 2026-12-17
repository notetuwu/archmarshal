// The editor's language servers (the page's side; server/code/editor.ts starts them): what makes it understand code —
// completion as you type, errors and warnings under the text, the type and docs on hover, the parameters of a call,
// go to definition, find references, rename, format. It's CodeMirror's LSP client (@codemirror/lsp-client), with a
// workspace of our own: the editor keeps every open file's state whether it's shown or not (cm.ts), so a file stays
// open to its server from when its tab opens until it closes, and what changed while it wasn't shown is sent too.
//
// One connection (one server process) per kind of server and folder, made when the first file of that kind opens,
// and let go a while after the last one closes. Go to definition, references and rename are done here rather than
// by the client's own commands, because those only know the files that are open: here a definition opens its file
// in a tab, references (and several definitions) show in a peek with every file (ext/peek.tsx), and a rename changes the files that aren't open on disk.
import { ChangeSet, type Extension, type Text, type TransactionSpec } from "@codemirror/state";
import { EditorView, showDialog } from "@codemirror/view";
import { setDiagnostics, type Diagnostic } from "@codemirror/lint";
import { LSPClient, LSPPlugin, Workspace, type Transport, type WorkspaceFile } from "@codemirror/lsp-client";
import { formatView } from "./ext/format";
import { lspCompletion } from "./ext/completion";
import { lspHover } from "./ext/hover";
import type * as lsp from "vscode-languageserver-protocol";
import i18n from "i18next";
import type { LspList, LspServerInfo } from "../../shared/editor";
import { api, post } from "../api";
import { peekOpen, type PeekFill, type PeekPlace } from "./ext/peek";
import { ask, covers, judge, locsOf, spotAt } from "./ext/here";
import { baseName, getFile, saveFile } from "./files";

/** What the editor gives the language servers. Paths are as the code view names files ("src/app.ts", or
 *  "[other]/x.py" for a file of another folder of the project). */
export interface LspHost {
  /** The folder a file is in (absolute), and its path there. */
  locate(path: string): { root: string; rel: string } | null;
  /** A file on disk (absolute) as the code view names it; null: it's in none of its folders. */
  nameOf(abs: string): string | null;
  /** Opens a file in a tab and brings it to the front: its view once it's shown. */
  display(path: string): Promise<EditorView | null>;
  /** An open file's text now (shown or not), its view if it's shown, a change to it. */
  doc(path: string): Text | null;
  view(path: string): EditorView | null;
  apply(path: string, spec: TransactionSpec): void;
  /** Puts the server's part into an open file's editor (or takes it out: []). */
  attach(path: string, ext: Extension): void;
  /** Something the status bar shows changed. */
  changed(): void;
  /** A short note for the person. */
  say(text: string): void;
}

/** By extension: which server, and the language's name in the protocol. */
const KINDS: Record<string, [string, string]> = {
  ts: ["typescript", "typescript"],
  mts: ["typescript", "typescript"],
  cts: ["typescript", "typescript"],
  tsx: ["typescript", "typescriptreact"],
  js: ["typescript", "javascript"],
  mjs: ["typescript", "javascript"],
  cjs: ["typescript", "javascript"],
  jsx: ["typescript", "javascriptreact"],
  py: ["python", "python"],
  pyi: ["python", "python"],
  css: ["css", "css"],
  scss: ["css", "scss"],
  less: ["css", "less"],
  html: ["html", "html"],
  htm: ["html", "html"],
  json: ["json", "json"],
  jsonc: ["json", "jsonc"],
  rs: ["rust", "rust"],
  go: ["go", "go"],
  c: ["c", "c"],
  h: ["c", "c"],
  cpp: ["c", "cpp"],
  cc: ["c", "cpp"],
  cxx: ["c", "cpp"],
  hpp: ["c", "cpp"],
  hh: ["c", "cpp"],
  hxx: ["c", "cpp"],
};
const extOf = (path: string) => (/\.([^./\\]+)$/.exec(path)?.[1] || "").toLowerCase();
/** A connection with no files left is ended after this long. */
const IDLE_MS = 120_000;

// ---- Files as the protocol names them ----
export function toUri(abs: string): string {
  const p = abs.replace(/\\/g, "/").replace(/^\/+/, "");
  return `file:///${p
    .split("/")
    .map((s, i) => (i === 0 && /^[a-z]:$/i.test(s) ? s : encodeURIComponent(s)))
    .join("/")}`;
}
export function fromUri(uri: string): string {
  let p = decodeURIComponent(uri.replace(/^file:\/\//i, ""));
  if (/^\/[a-z]:/i.test(p)) p = p.slice(1).replace(/\//g, "\\");
  return p;
}
/** One spelling of a file's URI (servers write the drive letter and the colon in different ways). */
const keyOf = (uri: string) => {
  const p = fromUri(uri);
  return /^[a-z]:/i.test(p) ? p.toLowerCase() : p;
};
/** A file a server names, as the code view names it: an open one's own name, else the path as the disk spells it
 *  (TypeScript 7 writes paths in small letters), in the view's folders; null when it isn't in them. */
async function nameFor(
  uri: string,
  host: LspHost,
  open: Iterable<{ uri: string; path: string }>,
): Promise<string | null> {
  const k = keyOf(uri);
  for (const f of open) if (keyOf(f.uri) === k) return f.path;
  const abs = fromUri(uri);
  const real = await api<{ path: string }>(`/api/code/lsp/real?${new URLSearchParams({ path: abs })}`).then(
    (r) => r.path,
    () => abs,
  );
  return host.nameOf(real);
}

/** A problem a language server found (line and columns from 1). `source`: who found it, with its code ("ts 2322");
 *  `open`: it's in a file whose tab is open (else it's from the disk's copy). */
export interface Problem {
  path: string;
  line: number;
  col: number;
  endCol: number;
  severity: "error" | "warning" | "info" | "hint";
  message: string;
  source?: string;
  open?: boolean;
}
/** What the problems cover, per server running (the Problems tab says it): `all`, every file of its kinds in the
 *  folder (a server that's asked about any file); else only the open ones, and what it reports by itself. */
export interface LspReach {
  name: string;
  state: LspInfo["state"];
  all: boolean;
  checking: boolean;
}
const problemOf = (path: string, d: lsp.Diagnostic, open: boolean): Problem => ({
  path,
  line: d.range.start.line + 1,
  col: d.range.start.character + 1,
  endCol: d.range.end.line === d.range.start.line ? d.range.end.character + 1 : d.range.start.character + 1,
  severity: d.severity === 2 ? "warning" : d.severity === 3 ? "info" : d.severity === 4 ? "hint" : "error",
  message: typeof d.message === "string" ? d.message : d.message.value,
  source: d.source ? `${d.source}${d.code != null ? ` ${d.code}` : ""}` : d.code != null ? String(d.code) : undefined,
  open,
});
/** The kinds of server started for the Problems tab without a file open: those that answer for any file (pull). */
const SWEEP = new Set(["typescript"]);
/** At most this many files that aren't open are asked about, per server. */
const SWEEP_MAX = 3000;
/** How the status bar shows a file's server. */
/** A name a file defines (a class, a function, a member…), from `textDocument/documentSymbol`: `kind` is the
 *  protocol's SymbolKind, `from`/`to` what it covers, `at` its name; lines and columns from 1. */
export interface Sym {
  name: string;
  detail?: string;
  kind: number;
  from: { line: number; col: number };
  to: { line: number; col: number };
  at: { line: number; col: number };
  kids: Sym[];
}
export interface LspInfo {
  name: string;
  state: "missing" | "installing" | "starting" | "ready" | "failed" | "off";
  message?: string;
  progress?: string;
  errors: number;
  warnings: number;
  server: string;
}

// ---- The server list (what's installed; for a folder, as its own TypeScript counts), asked once and after an install ----
const lists = new Map<string, Promise<LspList>>();
export function lspList(root: string, again = false) {
  let p = lists.get(root);
  if (again || !p) {
    p = api<LspList>(`/api/code/lsp?${new URLSearchParams({ root })}`).catch((e) => {
      lists.delete(root);
      throw e;
    });
    lists.set(root, p);
  }
  return p;
}

class File implements WorkspaceFile {
  version = 0;
  constructor(
    public uri: string,
    public languageId: string,
    public doc: Text,
    public path: string,
    private host: LspHost,
  ) {}
  getView() {
    return this.host.view(this.path);
  }
}

/** The files of one connection: those whose tabs are open, whether shown or not. */
class Files extends Workspace {
  files: File[] = [];
  constructor(
    client: LSPClient,
    private conn: Conn,
  ) {
    super(client);
  }
  getFile(uri: string) {
    const k = keyOf(uri);
    return this.files.find((f) => keyOf(f.uri) === k) ?? null;
  }
  syncFiles() {
    const out = [];
    for (const f of this.files) {
      const cur = this.conn.host.doc(f.path);
      if (!cur || cur === f.doc) continue;
      const view = this.conn.host.view(f.path),
        plugin = view && LSPPlugin.get(view);
      // (What the editor collected since the last sync when it began from what the server has; else the whole text.)
      let changes =
        plugin && plugin.syncedDoc === f.doc && plugin.view.state.doc === cur ? plugin.unsyncedChanges : null;
      if (!changes || (changes.empty && !cur.eq(f.doc)))
        changes = ChangeSet.of({ from: 0, to: f.doc.length, insert: cur }, f.doc.length);
      out.push({ file: f, prevDoc: f.doc, changes });
      f.doc = cur;
      f.version++;
      plugin?.clear();
    }
    return out;
  }
  openFile(uri: string, _lang: string, view: EditorView) {
    // A view shows the file (it's open to the server already): the problems the server sent meanwhile go in.
    const f = this.getFile(uri);
    if (f) queueMicrotask(() => this.conn.showProblems(f, view));
  }
  closeFile() {
    /* the file stays open while its tab does (see `drop`) */
  }
  add(f: File) {
    this.files.push(f);
    if (this.client.connected) {
      this.client.didOpen(f);
      this.conn.touched();
    }
  }
  drop(f: File) {
    this.files = this.files.filter((x) => x !== f);
    if (this.client.connected) this.client.didClose(f.uri);
  }
  updateFile(uri: string, update: TransactionSpec) {
    const f = this.getFile(uri);
    if (f) this.conn.host.apply(f.path, update);
  }
  async displayFile(uri: string) {
    const path = await nameFor(uri, this.conn.host, this.conn.owner.open());
    if (!path) {
      this.conn.host.say(i18n.t("code:lsp.outside", { path: fromUri(uri) }));
      return null;
    }
    return this.conn.host.display(path);
  }
}

/** One server for one folder. */
class Conn {
  state: LspInfo["state"] = "starting";
  message = "";
  progress = new Map<string | number, string>();
  client: LSPClient;
  workspace!: Files;
  ws: WebSocket | null = null;
  /** The problems the server sent (or was asked for), by file, with the text they're about: put into a file's
   *  editor when it's shown. */
  problems = new Map<string, { list: lsp.Diagnostic[]; doc: Text }>();
  /** The problems of files that aren't open (by the URI's key): what the server sent by itself, or was asked for. */
  others = new Map<string, { path: string; list: lsp.Diagnostic[] }>();
  /** The folder's files of this server's kinds, as the view names them (the Problems tab): those that aren't open are
   *  asked about too, when the server answers for any file. null: not wanted. */
  project: { path: string; uri: string }[] | null = null;
  idle = 0;
  private handlers = new Set<(m: string) => void>();
  constructor(
    public server: LspServerInfo,
    public root: string,
    public host: LspHost,
    public owner: {
      applyEdit(edit: lsp.WorkspaceEdit | undefined): Promise<number>;
      open(): Iterable<{ uri: string; path: string }>;
    },
  ) {
    this.client = new LSPClient({
      rootUri: toUri(root),
      timeout: 20000,
      workspace: (c) => (this.workspace = new Files(c, this)),
      extensions: [
        // (Completion and the hover, with the parameters of a call, are parts of their own: ext/completion.ts, ext/hover.ts.)
        lspCompletion,
        lspHover,
        {
          clientCapabilities: {
            window: { workDoneProgress: true },
            workspace: {
              configuration: true,
              workspaceFolders: true,
              applyEdit: true,
              workspaceEdit: { documentChanges: true },
              didChangeWatchedFiles: { dynamicRegistration: true },
            },
            textDocument: {
              publishDiagnostics: { versionSupport: false },
              diagnostic: { dynamicRegistration: false, relatedDocumentSupport: false },
              documentSymbol: { hierarchicalDocumentSymbolSupport: true },
            },
          },
        },
        // Problems a server sends by itself: by file, and into its editor when it's shown (or when it's shown next).
        {
          notificationHandlers: {
            "textDocument/publishDiagnostics": (_c, p: lsp.PublishDiagnosticsParams) => {
              const f = this.workspace.getFile(p.uri);
              this.gotProblems(p.uri, p.diagnostics, f?.doc);
              return true;
            },
          },
        },
        // What's typed reaches the server a moment after typing stops (and the problems are asked for again then).
        EditorView.updateListener.of((u) => {
          if (u.docChanged) this.touched();
        }),
      ],
      notificationHandlers: {
        "$/progress": (
          _c,
          p: { token: string | number; value: { kind: string; title?: string; message?: string; percentage?: number } },
        ) => {
          if (p.value.kind === "end") this.progress.delete(p.token);
          else {
            const was = this.progress.get(p.token) || "";
            this.progress.set(
              p.token,
              [
                p.value.title || was.split(" · ")[0],
                p.value.message,
                p.value.percentage != null ? `${Math.round(p.value.percentage)}%` : "",
              ]
                .filter(Boolean)
                .join(" · "),
            );
          }
          this.host.changed();
          return true;
        },
        "window/logMessage": () => true,
      },
    });
  }
  private syncT = 0;
  /** Something changed (typed, or on disk): the server gets the open files' changes, and, when it's one that's asked
   *  for its problems (TypeScript 7), it's asked for those of every open file, the shown ones first. */
  touched() {
    clearTimeout(this.syncT);
    this.syncT = window.setTimeout(() => void this.pull(), 350);
    // (The files that aren't open are asked about a while after the last change: one may change what's wrong in another.)
    clearTimeout(this.sweepT);
    if (this.project) this.sweepT = window.setTimeout(() => void this.sweep(), 1200);
  }
  private sweepT = 0;
  sweeping = false;
  private sweepAgain = false;
  /** Whether the files that aren't open are asked about (the server answers for any file, and they're wanted). */
  get sweeps() {
    return !!this.project && this.state === "ready" && !!this.client.serverCapabilities?.diagnosticProvider;
  }
  /** Asks the server about each of the folder's files of its kinds that isn't open, one after the other. */
  async sweep() {
    if (!this.sweeps || !this.client.connected) return;
    if (this.sweeping) {
      this.sweepAgain = true;
      return;
    }
    this.sweeping = true;
    try {
      this.client.sync();
      const list = this.project!,
        open = new Set(this.workspace.files.map((f) => keyOf(f.uri))),
        seen = new Set<string>();
      let n = 0;
      for (const x of list) {
        const k = keyOf(x.uri);
        if (open.has(k) || seen.has(k)) continue;
        if (this.sweepAgain || this.project !== list || !this.client.connected) return;
        seen.add(k);
        const r = await this.client
          .request<lsp.DocumentDiagnosticParams, lsp.DocumentDiagnosticReport>("textDocument/diagnostic", {
            textDocument: { uri: x.uri },
          })
          .catch(() => null);
        if (r?.kind !== "full" || this.workspace.getFile(x.uri)) continue;
        if (r.items.length) this.others.set(k, { path: x.path, list: r.items });
        else this.others.delete(k);
        if (++n % 200 === 0) this.host.changed();
      }
      // (A file that's gone from the folder, or was opened meanwhile, has no problems of its own here any more.)
      for (const k of [...this.others.keys()]) if (!seen.has(k)) this.others.delete(k);
      this.host.changed();
    } finally {
      this.sweeping = false;
      if (this.sweepAgain) {
        this.sweepAgain = false;
        clearTimeout(this.sweepT);
        this.sweepT = window.setTimeout(() => void this.sweep(), 300);
      }
    }
  }
  /** Files changed on disk: a server that watches through the client hears which. */
  filesChanged(changes: { uri: string; kind: "add" | "change" | "remove" }[]) {
    if (!changes.length || this.state !== "ready" || !this.client.connected) return;
    for (const c of changes) if (c.kind === "remove") this.others.delete(keyOf(c.uri));
    try {
      this.client.notification("workspace/didChangeWatchedFiles", {
        changes: changes.map((c) => ({ uri: c.uri, type: c.kind === "add" ? 1 : c.kind === "change" ? 2 : 3 })),
      });
    } catch {
      /* not connected */
    }
  }
  private pulling = false;
  private again = false;
  async pull() {
    if (this.state !== "ready" || !this.client.connected) return;
    if (this.pulling) {
      this.again = true;
      return;
    }
    this.pulling = true;
    try {
      this.client.sync();
      if (!this.client.serverCapabilities?.diagnosticProvider) return;
      const list = [...this.workspace.files].sort((a, b) => Number(!!b.getView()) - Number(!!a.getView()));
      for (const f of list) {
        const doc = f.doc;
        const r = await this.client
          .request<lsp.DocumentDiagnosticParams, lsp.DocumentDiagnosticReport>("textDocument/diagnostic", {
            textDocument: { uri: f.uri },
          })
          .catch(() => null);
        if (r?.kind === "full" && this.workspace.files.includes(f)) this.gotProblems(f.uri, r.items, doc);
      }
    } finally {
      this.pulling = false;
      if (this.again) {
        this.again = false;
        this.touched();
      }
    }
  }
  private gotProblems(uri: string, list: lsp.Diagnostic[], doc: Text | undefined) {
    const f = this.workspace.getFile(uri);
    // (A file that isn't open: kept for the Problems tab, when it's in the view's folders.)
    if (!f) {
      void this.gotOther(uri, list);
      return;
    }
    if (!doc) return;
    this.problems.set(keyOf(uri), { list, doc });
    const v = f.getView();
    if (v) this.showProblems(f, v);
    this.host.changed();
  }
  private async gotOther(uri: string, list: lsp.Diagnostic[]) {
    const k = keyOf(uri);
    if (!list.length) {
      if (this.others.delete(k)) this.host.changed();
      return;
    }
    const path =
      this.others.get(k)?.path ??
      this.project?.find((x) => keyOf(x.uri) === k)?.path ??
      (await nameFor(uri, this.host, this.owner.open()));
    if (!path || this.workspace.getFile(uri)) return;
    this.others.set(k, { path, list });
    this.host.changed();
  }
  showProblems(f: File, view: EditorView) {
    const p = this.problems.get(keyOf(f.uri)),
      plugin = LSPPlugin.get(view);
    // (Problems about an older text than the server has now: newer ones are on their way.)
    if (!p || !plugin || p.doc !== f.doc) return;
    const doc = view.state.doc,
      synced = plugin.syncedDoc === f.doc ? plugin : null;
    const at = (pos: lsp.Position) => {
      try {
        const n = plugin.fromPosition(pos, f.doc);
        return synced ? synced.unsyncedChanges.mapPos(n) : Math.min(n, doc.length);
      } catch {
        return 0;
      }
    };
    const list: Diagnostic[] = p.list.map((d) => ({
      from: at(d.range.start),
      to: Math.max(at(d.range.start), at(d.range.end)),
      severity: d.severity === 2 ? "warning" : d.severity === 3 ? "info" : d.severity === 4 ? "hint" : "error",
      message: typeof d.message === "string" ? d.message : d.message.value,
      source: d.source ? `${d.source}${d.code != null ? ` ${d.code}` : ""}` : undefined,
    }));
    view.dispatch(setDiagnostics(view.state, list));
  }
  count(path: string) {
    const f = this.workspace?.files.find((x) => x.path === path),
      p = f && this.problems.get(keyOf(f.uri));
    let errors = 0,
      warnings = 0;
    for (const d of p?.list || []) {
      if (d.severity == null || d.severity === 1) errors++;
      else if (d.severity === 2) warnings++;
    }
    return { errors, warnings };
  }
  async start() {
    this.state = "starting";
    this.message = "";
    this.host.changed();
    let info: LspServerInfo | undefined;
    try {
      info = (await lspList(this.root)).servers.find((s) => s.id === this.server.id);
    } catch (e) {
      return this.fail(i18n.t("code:lsp.serverDown", { error: (e as Error).message }));
    }
    if (info) this.server = info;
    if (!info?.ready) {
      this.state = info?.installing ? "installing" : "missing";
      this.message = info?.error || "";
      this.host.changed();
      return;
    }
    const ws = new WebSocket(
      `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/code/lsp/ws?${new URLSearchParams({ server: this.server.id, root: this.root })}`,
    );
    this.ws = ws;
    const transport: Transport = {
      send: (m) => {
        if (ws.readyState !== WebSocket.OPEN) throw new Error(i18n.t("code:lsp.notConnected"));
        ws.send(m);
      },
      subscribe: (h) => {
        this.handlers.add(h);
      },
      unsubscribe: (h) => {
        this.handlers.delete(h);
      },
    };
    ws.onmessage = (ev) => this.heard(String(ev.data));
    ws.onclose = () => {
      if (this.ws === ws && this.state !== "off")
        this.fail(this.message || i18n.t("code:lsp.stopped", { name: this.server.name }));
    };
    ws.onopen = () => {
      this.client.connect(transport);
      this.client.initializing.then(
        () => {
          if (this.ws !== ws) return;
          this.state = "ready";
          this.host.changed();
          for (const f of this.workspace.files) this.host.attach(f.path, this.client.plugin(f.uri, f.languageId));
          this.touched();
        },
        (e) => this.fail(i18n.t("code:lsp.startError", { error: e?.message || e })),
      );
    };
  }
  /** What the server sends: its own requests to the client are answered here (the client only takes replies and
   *  notifications); the rest goes to the client. */
  private heard(text: string) {
    let m: { id?: number | string; method?: string; params?: any };
    try {
      m = JSON.parse(text);
    } catch {
      return;
    }
    if (m.method === "archmarshal/exit") {
      this.message = m.params?.message || "";
      return;
    }
    if (m.method && m.id != null) {
      const reply = (result: unknown, error?: { code: number; message: string }) =>
        this.ws?.readyState === WebSocket.OPEN &&
        this.ws.send(JSON.stringify({ jsonrpc: "2.0", id: m.id, ...(error ? { error } : { result }) }));
      switch (m.method) {
        case "workspace/configuration":
          return reply((m.params?.items || []).map(() => null));
        case "workspace/workspaceFolders":
          return reply([{ uri: toUri(this.root), name: baseName(this.root) }]);
        case "workspace/applyEdit":
          this.owner.applyEdit(m.params?.edit).then(
            (n) => reply({ applied: n >= 0 }),
            () => reply({ applied: false }),
          );
          return;
        case "workspace/diagnostic/refresh":
          this.touched();
          return reply(null);
        case "client/registerCapability":
        case "client/unregisterCapability":
        case "window/workDoneProgress/create":
        case "window/showMessageRequest":
        case "workspace/semanticTokens/refresh":
        case "workspace/inlayHint/refresh":
        case "workspace/codeLens/refresh":
          return reply(null);
        default:
          return reply(null, { code: -32601, message: "Not handled" });
      }
    }
    for (const h of this.handlers) h(text);
  }
  fail(message: string) {
    this.state = "failed";
    this.message = message;
    this.progress.clear();
    this.others.clear();
    try {
      this.client.disconnect();
    } catch {
      /* not connected */
    }
    for (const f of this.workspace?.files || []) this.host.attach(f.path, []);
    this.host.changed();
  }
  stop() {
    this.state = "off";
    this.others.clear();
    clearTimeout(this.sweepT);
    const ws = this.ws;
    this.ws = null;
    try {
      this.client.disconnect();
    } catch {
      /* not connected */
    }
    ws?.close();
    for (const f of this.workspace?.files || []) this.host.attach(f.path, []);
  }
  restart() {
    this.stop();
    this.problems.clear();
    // (A client starts afresh: the files are sent again as it connects.)
    void this.start();
  }
}

/** The language servers of one editor (one code view). */
export function createLsp(host: LspHost) {
  const conns = new Map<string, Conn>();
  const files = new Map<string, { conn: Conn; file: File }>();
  /** A kind of server's connection for a folder, made (and started) when there's none. */
  const connFor = (id: string, root: string) => {
    const key = `${id}|${root.toLowerCase()}`;
    let conn = conns.get(key);
    if (!conn) {
      conn = new Conn({ id, name: id, exts: [], source: "download", ready: false, what: "" }, root, host, owner);
      conns.set(key, conn);
      void conn.start();
    }
    clearTimeout(conn.idle);
    return conn;
  };
  const uriOf = (at: { root: string; rel: string }) => toUri(`${at.root.replace(/[\\/]+$/, "")}/${at.rel}`);
  /** The view's files the Problems tab gave (null: none wanted), each with its kind's connection, if there's one. */
  let wanted: { path: string; conn: Conn | null }[] | null = null;
  /** A connection with no open files, that the Problems tab doesn't want either, is ended a while later. */
  const letGo = (conn: Conn) => {
    const used = () => !!conn.project || [...files.values()].some((y) => y.conn === conn);
    if (used()) return;
    clearTimeout(conn.idle);
    conn.idle = window.setTimeout(() => {
      if (!used()) {
        conn.stop();
        for (const [k, c] of conns) if (c === conn) conns.delete(k);
      }
    }, IDLE_MS);
  };
  const self = {
    /** A file's tab opened (or its text was read again): it's opened to its server, if there's one for its kind. */
    open(path: string, readOnly: boolean) {
      self.close(path);
      const kind = KINDS[extOf(path)],
        at = host.locate(path),
        doc = host.doc(path);
      if (!kind || !at || readOnly || !doc) return;
      const had = conns.size,
        conn = connFor(kind[0], at.root);
      // (A new kind of server: it's given the view's files of its kind too, when the Problems tab wants them.)
      if (wanted && conns.size > had) {
        const paths = wanted.map((w) => w.path);
        queueMicrotask(() => wanted && self.project(paths));
      }
      const file = new File(uriOf(at), kind[1], doc, path, host);
      files.set(path, { conn, file });
      conn.others.delete(keyOf(file.uri));
      conn.workspace.add(file);
      if (conn.state === "ready") host.attach(path, conn.client.plugin(file.uri, file.languageId));
    },
    /** A tab closed. */
    close(path: string) {
      const x = files.get(path);
      if (!x) return;
      files.delete(path);
      x.conn.workspace.drop(x.file);
      x.conn.problems.delete(keyOf(x.file.uri));
      x.conn.touched();
      letGo(x.conn);
    },
    /** The view's files (as it names them) for the Problems tab: the servers that answer for any file are started for
     *  their folders and asked about every file of their kinds, open or not; the others keep what they report by
     *  themselves. null: not wanted any more. */
    project(paths: string[] | null) {
      const by = new Map<Conn, { path: string; uri: string }[]>();
      wanted = paths && [];
      for (const path of paths || []) {
        const kind = KINDS[extOf(path)],
          at = kind && host.locate(path);
        if (!kind || !at) continue;
        const key = `${kind[0]}|${at.root.toLowerCase()}`,
          conn = conns.get(key) ?? (SWEEP.has(kind[0]) ? connFor(kind[0], at.root) : null);
        wanted?.push({ path, conn });
        if (!conn) continue;
        const list = by.get(conn) ?? (by.set(conn, []), by.get(conn)!);
        if (list.length < SWEEP_MAX) list.push({ path, uri: uriOf(at) });
      }
      for (const c of conns.values()) {
        const list = by.get(c) ?? null;
        if (!list && !c.project) continue;
        c.project = list;
        if (list) c.touched();
        else {
          c.others.clear();
          letGo(c);
        }
      }
      host.changed();
    },
    /** What the problems cover, per server; and the extensions of the view's files that are only checked while they're
     *  open (no server that answers for any file), with how many there are. */
    reach(): { servers: LspReach[]; rest: { n: number; exts: string[] } } {
      const live = new Set(conns.values());
      const rest = (wanted || []).filter(
        (w) =>
          !w.conn ||
          !live.has(w.conn) ||
          ((w.conn.state === "ready" || w.conn.state === "failed" || w.conn.state === "off") && !w.conn.sweeps),
      );
      return {
        servers: [...conns.values()].map((c) => ({
          name: c.server.name,
          state: c.state,
          all: c.sweeps,
          checking: c.sweeping || (!!c.project && (c.state === "starting" || c.state === "installing")),
        })),
        rest: { n: rest.length, exts: [...new Set(rest.map((w) => extOf(w.path)))].sort() },
      };
    },
    /** The kinds of file a language server is there for (their extensions). */
    exts: () => Object.keys(KINDS),
    info(path: string): LspInfo | null {
      const x = files.get(path);
      if (!x) return null;
      const c = x.conn;
      return {
        name: c.server.name,
        server: c.server.id,
        state: c.state,
        message: c.message,
        progress: [...c.progress.values()][0],
        ...c.count(path),
      };
    },
    /** Installs the server a file needs, and starts it. */
    async install(path: string) {
      const x = files.get(path);
      if (!x) return;
      x.conn.state = "installing";
      host.changed();
      try {
        await post(`/api/code/lsp/${x.conn.server.id}/install`, {});
      } catch (e) {
        x.conn.fail((e as Error).message);
        return;
      }
      for (const c of conns.values()) await lspList(c.root, true).catch(() => {});
      for (const c of conns.values())
        if (c.state === "missing" || c.state === "installing" || c.server.id === x.conn.server.id) void c.restart();
    },
    restart(path?: string) {
      const x = path ? files.get(path) : undefined;
      void Promise.all([...conns.values()].map((c) => lspList(c.root, true).catch(() => {}))).then(() => {
        for (const c of conns.values()) if (!x || c === x.conn) c.restart();
      });
    },
    destroy() {
      for (const c of conns.values()) c.stop();
      conns.clear();
      files.clear();
    },
    /** The problems the servers found: in the open files (as they are in the editor), and in files that aren't open. */
    problems(): Problem[] {
      const out: Problem[] = [];
      for (const [path, x] of files)
        for (const d of x.conn.problems.get(keyOf(x.file.uri))?.list || []) out.push(problemOf(path, d, true));
      for (const c of conns.values())
        for (const o of c.others.values())
          if (!files.has(o.path)) for (const d of o.list) out.push(problemOf(o.path, d, false));
      return out;
    },
    /** Files changed (on disk, or an open one that isn't shown): the servers hear of it and look again. `changes`:
     *  which files changed on disk (as the view names them), for the servers that watch through the editor. */
    touched(changes?: { path: string; kind: "add" | "change" | "remove" }[]) {
      for (const c of conns.values()) {
        if (changes?.length)
          c.filesChanged(
            changes.flatMap((x) => {
              const at = host.locate(x.path);
              return at && at.root.toLowerCase() === c.root.toLowerCase() ? [{ uri: uriOf(at), kind: x.kind }] : [];
            }),
          );
        c.touched();
      }
    },
    /** The names a file defines, nested as its server says (the breadcrumbs, Breadcrumbs.tsx); null: no server is
     *  running for it, or it can't say. Lines and columns from 1. */
    async symbols(path: string): Promise<Sym[] | null> {
      const x = files.get(path);
      if (!x || x.conn.state !== "ready" || !x.conn.client.connected) return null;
      const caps = x.conn.client.serverCapabilities;
      if (caps && !caps.documentSymbolProvider) return null;
      x.conn.client.sync();
      const r = await x.conn.client
        .request<lsp.DocumentSymbolParams, (lsp.DocumentSymbol | lsp.SymbolInformation)[] | null>(
          "textDocument/documentSymbol",
          { textDocument: { uri: x.file.uri } },
        )
        .catch(() => null);
      if (!r) return null;
      const at = (p: lsp.Position) => ({ line: p.line + 1, col: p.character + 1 });
      const make = (s: lsp.DocumentSymbol | lsp.SymbolInformation): Sym =>
        "location" in s
          ? {
              name: s.name,
              kind: s.kind,
              from: at(s.location.range.start),
              to: at(s.location.range.end),
              at: at(s.location.range.start),
              kids: [],
            }
          : {
              name: s.name,
              detail: s.detail,
              kind: s.kind,
              from: at(s.range.start),
              to: at(s.range.end),
              at: at(s.selectionRange.start),
              kids: (s.children || []).map(make),
            };
      return r.map(make);
    },
    /** The file's server, ready (for the commands below). */
    ready(view: EditorView) {
      const p = LSPPlugin.get(view);
      return p && p.client.connected ? p : null;
    },
  };

  // ---- Changes the server asks for, to any file: open ones in their editors, others on disk ----
  const owner = {
    open: () => [...files.values()].map((x) => x.file),
    async applyEdit(edit: lsp.WorkspaceEdit | undefined): Promise<number> {
      if (!edit) return 0;
      const byUri = new Map<string, lsp.TextEdit[]>();
      for (const [uri, list] of Object.entries(edit.changes || {})) byUri.set(uri, list);
      for (const dc of edit.documentChanges || [])
        if ("edits" in dc)
          byUri.set(dc.textDocument.uri, [...(byUri.get(dc.textDocument.uri) || []), ...(dc.edits as lsp.TextEdit[])]);
      let n = 0,
        onDisk = 0;
      const skipped: string[] = [];
      for (const [uri, edits] of byUri) {
        const path = edits.length ? await nameFor(uri, host, owner.open()) : null;
        if (!path || !edits.length) {
          if (edits.length) skipped.push(fromUri(uri));
          continue;
        }
        const doc = host.doc(path);
        if (doc) {
          host.apply(path, {
            changes: edits.map((e) => ({
              from: posIn(doc, e.range.start),
              to: posIn(doc, e.range.end),
              insert: e.newText,
            })),
            userEvent: "rename",
          });
        } else {
          const at = host.locate(path);
          if (!at) {
            skipped.push(path);
            continue;
          }
          const f = await getFile(at.root, at.rel);
          if (f.text == null) {
            skipped.push(path);
            continue;
          }
          const eol = /\r\n/.test(f.text) ? "\r\n" : "\n",
            lines = f.text.split(/\r?\n/);
          const off = (p: lsp.Position) => {
            let o = 0;
            for (let i = 0; i < Math.min(p.line, lines.length); i++) o += lines[i].length + 1;
            return o + Math.min(p.character, (lines[p.line] ?? "").length);
          };
          let text = lines.join("\n");
          for (const e of [...edits].sort((a, b) => off(b.range.start) - off(a.range.start)))
            text = text.slice(0, off(e.range.start)) + e.newText + text.slice(off(e.range.end));
          await saveFile(at.root, at.rel, eol === "\n" ? text : text.replace(/\n/g, eol), f.mtime);
          onDisk++;
        }
        n += edits.length;
      }
      if (skipped.length) host.say(i18n.t("code:lsp.edit.skipped", { count: skipped.length }));
      else if (onDisk)
        host.say(
          `${i18n.t("code:lsp.edit.changed", { count: byUri.size })} ${i18n.t("code:lsp.edit.saved", { count: onDisk })}`,
        );
      return n;
    },
  };

  // ---- The commands that go to other files ----
  /** Goes to a place in a file (its tab opened when it's another file). */
  async function goTo(from: EditorView, loc: lsp.Location) {
    const plugin = LSPPlugin.get(from);
    const same = plugin && keyOf(plugin.uri) === keyOf(loc.uri);
    const view = same ? from : ((await (plugin?.client.workspace as Files | undefined)?.displayFile(loc.uri)) ?? null);
    if (!view) return;
    const pos = posIn(view.state.doc, loc.range.start);
    view.dispatch({
      selection: { anchor: pos },
      effects: EditorView.scrollIntoView(pos, { y: "center" }),
      userEvent: "select.definition",
    });
    view.focus();
  }
  /** Shows places (references, several definitions) in a peek under the cursor's line (ext/peek.tsx): the code
   *  around each, an open file's as it is in its tab, any other's from the disk. */
  async function choose(from: EditorView, locs: lsp.Location[], what: string, fill: PeekFill = peekOpen(from, what)) {
    const texts = new Map<string, string | null>(),
      names = new Map<string, string | null>();
    const places: PeekPlace[] = [];
    for (const loc of locs.slice(0, 400)) {
      const k = keyOf(loc.uri),
        path = names.get(k) ?? (names.set(k, await nameFor(loc.uri, host, owner.open())), names.get(k)!);
      if (!texts.has(k)) {
        const doc = path ? host.doc(path) : null;
        if (doc) texts.set(k, doc.toString());
        else {
          const at = path ? host.locate(path) : null;
          texts.set(
            k,
            at
              ? await getFile(at.root, at.rel).then(
                  (f) => f.text ?? null,
                  () => null,
                )
              : null,
          );
        }
      }
      places.push({
        path: path || fromUri(loc.uri),
        text: texts.get(k) ?? null,
        from: loc.range.start,
        to: loc.range.end,
        go: (at) => void goTo(from, at ? { uri: loc.uri, range: { start: at, end: at } } : loc),
      });
    }
    fill(places);
  }
  /** What a note calls the thing at the cursor, and why there's nothing for it (`what`: "definition"). */
  /** `off`: there's no name at the cursor (a comment, a word of the language, blank space), so the server isn't asked
   *  (some answer for a keyword with the name it introduces); `nothing`: what's said when there's nothing to go to. */
  function about(view: EditorView, what: string) {
    const s = spotAt(view.state, view.state.selection.main.head),
      n = s.text;
    void what;
    const nothing =
      s.kind === "blank"
        ? i18n.t("code:lsp.spot.blank")
        : s.kind === "comment"
          ? i18n.t("code:lsp.spot.comment")
          : s.kind === "keyword"
            ? i18n.t("code:lsp.spot.keyword", { word: n })
            : s.kind === "string"
              ? i18n.t("code:lsp.spot.string")
              : null;
    return { name: n, nothing, off: s.kind !== "name" && s.kind !== "string" };
  }
  const CAP = {
    definition: "definitionProvider",
    typeDefinition: "typeDefinitionProvider",
    implementation: "implementationProvider",
  } as const;
  /** Where the name at the cursor leads (definition, type definition, implementations): gone to when it's one place,
   *  else shown in a peek (`peek`: in a peek even when it's one). It never does nothing: when there's nowhere to go,
   *  a note (or the peek) says why. On a name's own definition, "definition" shows where it's used instead, as VS
   *  Code does (Ctrl+click and F12 there). */
  async function jump(view: EditorView, kind: "definition" | "typeDefinition" | "implementation", peek = false) {
    const p = self.ready(view);
    if (!p) return noServer(view);
    const what = kind === "typeDefinition" ? "type definition" : kind;
    if (p.client.serverCapabilities && !p.client.serverCapabilities[CAP[kind]])
      return host.say(
        kind === "definition"
          ? i18n.t("code:lsp.cant.definition")
          : kind === "typeDefinition"
            ? i18n.t("code:lsp.cant.typeDefinition")
            : i18n.t("code:lsp.cant.implementation"),
      );
    const head = view.state.selection.main.head,
      uri = p.uri,
      pos = p.toPosition(head),
      { name, nothing, off } = about(view, what);
    if (off && nothing) return host.say(nothing);
    p.client.sync();
    const fill = peek ? peekOpen(view, what) : null;
    const tell = (text: string) => (fill ? fill(text) : host.say(text));
    try {
      const all = locsOf(
        await p.client.request<
          lsp.TextDocumentPositionParams,
          lsp.Location | lsp.Location[] | lsp.LocationLink[] | null
        >(`textDocument/${kind}`, { textDocument: { uri }, position: pos }),
      );
      if (kind === "definition" && judge.atDefinition(all, uri, pos)) return references(view, true);
      // (A class's or a function's own name is among its implementations, and a type is its own type definition:
      // the place the cursor is on isn't somewhere to go.)
      const locs = kind === "definition" ? all : all.filter((l) => !covers(l, uri, pos));
      if (!locs.length) {
        if (all.length)
          return tell(
            kind === "implementation"
              ? i18n.t("code:lsp.found.onlyImplementation", { name })
              : i18n.t("code:lsp.found.ownType", { name }),
          );
        return tell(
          nothing ||
            (kind === "definition"
              ? i18n.t("code:lsp.found.noDefinition", { name })
              : kind === "typeDefinition"
                ? i18n.t("code:lsp.found.noTypeDefinition", { name })
                : i18n.t("code:lsp.found.noImplementation", { name })),
        );
      }
      if (locs.length === 1 && !fill) await goTo(view, locs[0]);
      else await choose(view, locs, what, fill || undefined);
    } catch (e) {
      tell(i18n.t("code:lsp.found.error", { error: (e as Error)?.message || e }));
    }
  }
  /** Where the name at the cursor is used, in a peek (`fromDefinition`: asked for its definition while on it). */
  function references(view: EditorView, fromDefinition = false) {
    const p = self.ready(view);
    if (!p) return noServer(view);
    if (p.client.serverCapabilities && !p.client.serverCapabilities.referencesProvider)
      return host.say(i18n.t("code:lsp.cant.references"));
    const uri = p.uri,
      pos = p.toPosition(view.state.selection.main.head),
      { name, nothing, off } = about(view, "references");
    if (off && nothing) return host.say(nothing);
    p.client.sync();
    const fill = peekOpen(view, "reference");
    p.client
      .request<lsp.ReferenceParams, lsp.Location[] | null>("textDocument/references", {
        textDocument: { uri },
        position: pos,
        context: { includeDeclaration: true },
      })
      .then(
        (r) =>
          !r?.length
            ? fill(nothing || i18n.t("code:lsp.found.noReferences", { name }))
            : // (A string's "references" are the string itself.)
              r.length === 1 && covers(r[0], uri, pos)
              ? fill(
                  nothing ||
                    (fromDefinition
                      ? i18n.t("code:lsp.found.unused", { name })
                      : i18n.t("code:lsp.found.onlyHere", { name })),
                )
              : choose(view, r, "reference", fill),
        (e) => fill(i18n.t("code:lsp.found.referencesError", { error: e?.message || e })),
      );
  }
  const noServer = (view: EditorView) => {
    const path = [...files.entries()].find(([, x]) => x.file.getView() === view)?.[0],
      info = path ? self.info(path) : null;
    host.say(
      !info
        ? i18n.t("code:lsp.none")
        : info.state === "missing"
          ? i18n.t("code:lsp.missing", { name: info.name })
          : info.state === "starting"
            ? i18n.t("code:lsp.starting", { name: info.name })
            : info.message || i18n.t("code:lsp.notRunning", { name: info.name }),
    );
  };
  async function rename(view: EditorView) {
    const p = self.ready(view);
    if (!p) return noServer(view);
    const head = view.state.selection.main.head,
      spot = spotAt(view.state, head);
    let word = spot.word;
    if (!word || (spot.kind !== "name" && spot.kind !== "string"))
      return host.say(
        spot.kind === "comment"
          ? i18n.t("code:lsp.rename.comment")
          : spot.kind === "keyword"
            ? i18n.t("code:lsp.rename.keyword", { word: spot.text })
            : i18n.t("code:lsp.rename.blank"),
      );
    // (When the server can say beforehand whether it can be renamed, and what the name is, it's asked.)
    const rp = p.client.serverCapabilities?.renameProvider;
    if (rp && typeof rp === "object" && rp.prepareProvider) {
      p.client.sync();
      let why = "";
      const r = await ask<lsp.PrepareRenameResult | null>(
        p.client,
        "textDocument/prepareRename",
        { textDocument: { uri: p.uri }, position: p.toPosition(head) },
        3000,
        (m) => (why = m),
      );
      if (r === null || why)
        return host.say(
          spot.kind === "string"
            ? why
              ? i18n.t("code:lsp.rename.stringWhy", { reason: why })
              : i18n.t("code:lsp.rename.string")
            : why
              ? i18n.t("code:lsp.rename.cantWhy", { name: spot.text, reason: why })
              : i18n.t("code:lsp.rename.cant", { name: spot.text }),
        );
      const range = r && ("range" in r ? r.range : "start" in r ? r : null);
      if (range && view.state.doc === p.syncedDoc) {
        const from = p.fromPosition(range.start),
          to = p.fromPosition(range.end);
        if (from < to) word = { from, to };
      }
    }
    const old = view.state.sliceDoc(word.from, word.to);
    const { close, result } = showDialog(view, {
      label: i18n.t("code:lsp.rename.label", { name: old }),
      input: { name: "name", value: old },
      focus: true,
      submitLabel: i18n.t("common:actions.rename"),
      class: "cs-rename",
      top: true,
    });
    const form = await result;
    view.dispatch({ effects: close });
    const name = (form?.elements.namedItem("name") as HTMLInputElement | null)?.value.trim();
    if (!name || name === old) return;
    p.client.sync();
    try {
      const edit = await p.client.request<lsp.RenameParams, lsp.WorkspaceEdit | null>("textDocument/rename", {
        textDocument: { uri: p.uri },
        position: p.toPosition(word.from),
        newName: name,
      });
      if (!edit) return host.say(i18n.t("code:lsp.rename.cant", { name: old }));
      const n = await owner.applyEdit(edit);
      if (
        n > 0 &&
        !(edit.changes && Object.keys(edit.changes).length > 1) &&
        !(edit.documentChanges && edit.documentChanges.length > 1)
      )
        host.say(i18n.t("code:lsp.rename.done", { count: n }));
    } catch (e) {
      host.say(i18n.t("code:lsp.rename.error", { error: (e as Error)?.message || e }));
    }
    view.focus();
  }

  return Object.assign(self, {
    commands: {
      definition: (v: EditorView) => {
        void jump(v, "definition");
        return true;
      },
      typeDefinition: (v: EditorView) => {
        void jump(v, "typeDefinition");
        return true;
      },
      implementation: (v: EditorView) => {
        void jump(v, "implementation");
        return true;
      },
      peekDefinition: (v: EditorView) => {
        void jump(v, "definition", true);
        return true;
      },
      peekImplementation: (v: EditorView) => {
        void jump(v, "implementation", true);
        return true;
      },
      references: (v: EditorView) => {
        references(v);
        return true;
      },
      rename: (v: EditorView) => {
        void rename(v);
        return true;
      },
      // (Prettier first: ext/format.ts. When neither it nor the server can, what is up with the server is said, if this kind of file has one.)
      format: (v: EditorView) => {
        void formatView(v, {
          noServer: [...files.values()].some((x) => x.file.getView() === v) ? () => noServer(v) : undefined,
        });
        return true;
      },
    },
  });
}
export type Lsp = ReturnType<typeof createLsp>;

/** A protocol position in a text (UTF-16 columns, which is what the editor counts too). */
function posIn(doc: Text, p: lsp.Position) {
  if (p.line >= doc.lines) return doc.length;
  const line = doc.line(p.line + 1);
  return Math.min(line.to, line.from + p.character);
}
