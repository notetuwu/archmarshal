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
  ts: ["typescript", "typescript"], mts: ["typescript", "typescript"], cts: ["typescript", "typescript"], tsx: ["typescript", "typescriptreact"],
  js: ["typescript", "javascript"], mjs: ["typescript", "javascript"], cjs: ["typescript", "javascript"], jsx: ["typescript", "javascriptreact"],
  py: ["python", "python"], pyi: ["python", "python"],
  css: ["css", "css"], scss: ["css", "scss"], less: ["css", "less"], html: ["html", "html"], htm: ["html", "html"], json: ["json", "json"], jsonc: ["json", "jsonc"],
  rs: ["rust", "rust"], go: ["go", "go"], c: ["c", "c"], h: ["c", "c"], cpp: ["c", "cpp"], cc: ["c", "cpp"], cxx: ["c", "cpp"], hpp: ["c", "cpp"], hh: ["c", "cpp"], hxx: ["c", "cpp"],
};
const extOf = (path: string) => (/\.([^./\\]+)$/.exec(path)?.[1] || "").toLowerCase();
/** A connection with no files left is ended after this long. */
const IDLE_MS = 120_000;

// ---- Files as the protocol names them ----
export function toUri(abs: string): string {
  const p = abs.replace(/\\/g, "/").replace(/^\/+/, "");
  return `file:///${p.split("/").map((s, i) => (i === 0 && /^[a-z]:$/i.test(s) ? s : encodeURIComponent(s))).join("/")}`;
}
export function fromUri(uri: string): string {
  let p = decodeURIComponent(uri.replace(/^file:\/\//i, ""));
  if (/^\/[a-z]:/i.test(p)) p = p.slice(1).replace(/\//g, "\\");
  return p;
}
/** One spelling of a file's URI (servers write the drive letter and the colon in different ways). */
const keyOf = (uri: string) => { const p = fromUri(uri); return /^[a-z]:/i.test(p) ? p.toLowerCase() : p; };
/** A file a server names, as the code view names it: an open one's own name, else the path as the disk spells it
 *  (TypeScript 7 writes paths in small letters), in the view's folders; null when it isn't in them. */
async function nameFor(uri: string, host: LspHost, open: Iterable<{ uri: string; path: string }>): Promise<string | null> {
  const k = keyOf(uri);
  for (const f of open) if (keyOf(f.uri) === k) return f.path;
  const abs = fromUri(uri);
  const real = await api<{ path: string }>(`/api/code/lsp/real?${new URLSearchParams({ path: abs })}`).then((r) => r.path, () => abs);
  return host.nameOf(real);
}

/** A problem a language server found in an open file (line and columns from 1). */
export interface Problem { path: string; line: number; col: number; endCol: number; severity: "error" | "warning" | "info" | "hint"; message: string; source?: string }
/** How the status bar shows a file's server. */
export interface LspInfo { name: string; state: "missing" | "installing" | "starting" | "ready" | "failed" | "off"; message?: string; progress?: string; errors: number; warnings: number; server: string }

// ---- The server list (what's installed; for a folder, as its own TypeScript counts), asked once and after an install ----
const lists = new Map<string, Promise<LspList>>();
export function lspList(root: string, again = false) {
  let p = lists.get(root);
  if (again || !p) { p = api<LspList>(`/api/code/lsp?${new URLSearchParams({ root })}`).catch((e) => { lists.delete(root); throw e; }); lists.set(root, p); }
  return p;
}

class File implements WorkspaceFile {
  version = 0;
  constructor(public uri: string, public languageId: string, public doc: Text, public path: string, private host: LspHost) {}
  getView() { return this.host.view(this.path); }
}

/** The files of one connection: those whose tabs are open, whether shown or not. */
class Files extends Workspace {
  files: File[] = [];
  constructor(client: LSPClient, private conn: Conn) { super(client); }
  getFile(uri: string) { const k = keyOf(uri); return this.files.find((f) => keyOf(f.uri) === k) ?? null; }
  syncFiles() {
    const out = [];
    for (const f of this.files) {
      const cur = this.conn.host.doc(f.path);
      if (!cur || cur === f.doc) continue;
      const view = this.conn.host.view(f.path), plugin = view && LSPPlugin.get(view);
      // (What the editor collected since the last sync when it began from what the server has; else the whole text.)
      let changes = plugin && plugin.syncedDoc === f.doc && plugin.view.state.doc === cur ? plugin.unsyncedChanges : null;
      if (!changes || (changes.empty && !cur.eq(f.doc))) changes = ChangeSet.of({ from: 0, to: f.doc.length, insert: cur }, f.doc.length);
      out.push({ file: f, prevDoc: f.doc, changes });
      f.doc = cur; f.version++;
      plugin?.clear();
    }
    return out;
  }
  openFile(uri: string, _lang: string, view: EditorView) {
    // A view shows the file (it's open to the server already): the problems the server sent meanwhile go in.
    const f = this.getFile(uri);
    if (f) queueMicrotask(() => this.conn.showProblems(f, view));
  }
  closeFile() { /* the file stays open while its tab does (see `drop`) */ }
  add(f: File) { this.files.push(f); if (this.client.connected) { this.client.didOpen(f); this.conn.touched(); } }
  drop(f: File) { this.files = this.files.filter((x) => x !== f); if (this.client.connected) this.client.didClose(f.uri); }
  updateFile(uri: string, update: TransactionSpec) { const f = this.getFile(uri); if (f) this.conn.host.apply(f.path, update); }
  async displayFile(uri: string) {
    const path = await nameFor(uri, this.conn.host, this.conn.owner.open());
    if (!path) { this.conn.host.say(`That's in ${fromUri(uri)}, which isn't one of this view's folders.`); return null; }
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
  idle = 0;
  private handlers = new Set<(m: string) => void>();
  constructor(public server: LspServerInfo, public root: string, public host: LspHost, public owner: { applyEdit(edit: lsp.WorkspaceEdit | undefined): Promise<number>; open(): Iterable<{ uri: string; path: string }> }) {
    this.client = new LSPClient({
      rootUri: toUri(root),
      timeout: 20000,
      workspace: (c) => (this.workspace = new Files(c, this)),
      extensions: [
        // (Completion and the hover, with the parameters of a call, are parts of their own: ext/completion.ts, ext/hover.ts.)
        lspCompletion, lspHover,
        { clientCapabilities: { window: { workDoneProgress: true }, workspace: { configuration: true, workspaceFolders: true, applyEdit: true, workspaceEdit: { documentChanges: true } }, textDocument: { publishDiagnostics: { versionSupport: false }, diagnostic: { dynamicRegistration: false, relatedDocumentSupport: false } } } },
        // Problems a server sends by itself: by file, and into its editor when it's shown (or when it's shown next).
        { notificationHandlers: { "textDocument/publishDiagnostics": (_c, p: lsp.PublishDiagnosticsParams) => { const f = this.workspace.getFile(p.uri); this.gotProblems(p.uri, p.diagnostics, f?.doc); return true; } } },
        // What's typed reaches the server a moment after typing stops (and the problems are asked for again then).
        EditorView.updateListener.of((u) => { if (u.docChanged) this.touched(); }),
      ],
      notificationHandlers: {
        "$/progress": (_c, p: { token: string | number; value: { kind: string; title?: string; message?: string; percentage?: number } }) => {
          if (p.value.kind === "end") this.progress.delete(p.token);
          else { const was = this.progress.get(p.token) || ""; this.progress.set(p.token, [p.value.title || was.split(" · ")[0], p.value.message, p.value.percentage != null ? `${Math.round(p.value.percentage)}%` : ""].filter(Boolean).join(" · ")); }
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
  }
  private pulling = false;
  private again = false;
  async pull() {
    if (this.state !== "ready" || !this.client.connected) return;
    if (this.pulling) { this.again = true; return; }
    this.pulling = true;
    try {
      this.client.sync();
      if (!this.client.serverCapabilities?.diagnosticProvider) return;
      const list = [...this.workspace.files].sort((a, b) => Number(!!b.getView()) - Number(!!a.getView()));
      for (const f of list) {
        const doc = f.doc;
        const r = await this.client.request<lsp.DocumentDiagnosticParams, lsp.DocumentDiagnosticReport>("textDocument/diagnostic", { textDocument: { uri: f.uri } }).catch(() => null);
        if (r?.kind === "full" && this.workspace.files.includes(f)) this.gotProblems(f.uri, r.items, doc);
      }
    } finally {
      this.pulling = false;
      if (this.again) { this.again = false; this.touched(); }
    }
  }
  private gotProblems(uri: string, list: lsp.Diagnostic[], doc: Text | undefined) {
    const f = this.workspace.getFile(uri);
    if (!f || !doc) return;
    this.problems.set(keyOf(uri), { list, doc });
    const v = f.getView();
    if (v) this.showProblems(f, v);
    this.host.changed();
  }
  showProblems(f: File, view: EditorView) {
    const p = this.problems.get(keyOf(f.uri)), plugin = LSPPlugin.get(view);
    // (Problems about an older text than the server has now: newer ones are on their way.)
    if (!p || !plugin || p.doc !== f.doc) return;
    const doc = view.state.doc, synced = plugin.syncedDoc === f.doc ? plugin : null;
    const at = (pos: lsp.Position) => { try { const n = plugin.fromPosition(pos, f.doc); return synced ? synced.unsyncedChanges.mapPos(n) : Math.min(n, doc.length); } catch { return 0; } };
    const list: Diagnostic[] = p.list.map((d) => ({
      from: at(d.range.start), to: Math.max(at(d.range.start), at(d.range.end)),
      severity: d.severity === 2 ? "warning" : d.severity === 3 ? "info" : d.severity === 4 ? "hint" : "error",
      message: typeof d.message === "string" ? d.message : d.message.value, source: d.source ? `${d.source}${d.code != null ? ` ${d.code}` : ""}` : undefined,
    }));
    view.dispatch(setDiagnostics(view.state, list));
  }
  count(path: string) {
    const f = this.workspace?.files.find((x) => x.path === path), p = f && this.problems.get(keyOf(f.uri));
    let errors = 0, warnings = 0;
    for (const d of p?.list || []) { if (d.severity == null || d.severity === 1) errors++; else if (d.severity === 2) warnings++; }
    return { errors, warnings };
  }
  async start() {
    this.state = "starting"; this.message = ""; this.host.changed();
    let info: LspServerInfo | undefined;
    try { info = (await lspList(this.root)).servers.find((s) => s.id === this.server.id); } catch (e) { return this.fail(`The server isn't answering: ${(e as Error).message}`); }
    if (info) this.server = info;
    if (!info?.ready) { this.state = info?.installing ? "installing" : "missing"; this.message = info?.error || ""; this.host.changed(); return; }
    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/code/lsp/ws?${new URLSearchParams({ server: this.server.id, root: this.root })}`);
    this.ws = ws;
    const transport: Transport = {
      send: (m) => { if (ws.readyState !== WebSocket.OPEN) throw new Error("The language server isn't connected."); ws.send(m); },
      subscribe: (h) => { this.handlers.add(h); },
      unsubscribe: (h) => { this.handlers.delete(h); },
    };
    ws.onmessage = (ev) => this.heard(String(ev.data));
    ws.onclose = () => { if (this.ws === ws && this.state !== "off") this.fail(this.message || `The ${this.server.name} language server stopped.`); };
    ws.onopen = () => {
      this.client.connect(transport);
      this.client.initializing.then(() => {
        if (this.ws !== ws) return;
        this.state = "ready"; this.host.changed();
        for (const f of this.workspace.files) this.host.attach(f.path, this.client.plugin(f.uri, f.languageId));
        this.touched();
      }, (e) => this.fail(`It didn't start: ${e?.message || e}`));
    };
  }
  /** What the server sends: its own requests to the client are answered here (the client only takes replies and
   *  notifications); the rest goes to the client. */
  private heard(text: string) {
    let m: { id?: number | string; method?: string; params?: any };
    try { m = JSON.parse(text); } catch { return; }
    if (m.method === "archmarshal/exit") { this.message = m.params?.message || ""; return; }
    if (m.method && m.id != null) {
      const reply = (result: unknown, error?: { code: number; message: string }) => this.ws?.readyState === WebSocket.OPEN && this.ws.send(JSON.stringify({ jsonrpc: "2.0", id: m.id, ...(error ? { error } : { result }) }));
      switch (m.method) {
        case "workspace/configuration": return reply((m.params?.items || []).map(() => null));
        case "workspace/workspaceFolders": return reply([{ uri: toUri(this.root), name: baseName(this.root) }]);
        case "workspace/applyEdit": this.owner.applyEdit(m.params?.edit).then((n) => reply({ applied: n >= 0 }), () => reply({ applied: false })); return;
        case "workspace/diagnostic/refresh": this.touched(); return reply(null);
        case "client/registerCapability": case "client/unregisterCapability": case "window/workDoneProgress/create": case "window/showMessageRequest":
        case "workspace/semanticTokens/refresh": case "workspace/inlayHint/refresh": case "workspace/codeLens/refresh": return reply(null);
        default: return reply(null, { code: -32601, message: "Not handled" });
      }
    }
    for (const h of this.handlers) h(text);
  }
  fail(message: string) {
    this.state = "failed"; this.message = message; this.progress.clear();
    try { this.client.disconnect(); } catch { /* not connected */ }
    for (const f of this.workspace?.files || []) this.host.attach(f.path, []);
    this.host.changed();
  }
  stop() {
    this.state = "off";
    const ws = this.ws;
    this.ws = null;
    try { this.client.disconnect(); } catch { /* not connected */ }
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
  const self = {
    /** A file's tab opened (or its text was read again): it's opened to its server, if there's one for its kind. */
    open(path: string, readOnly: boolean) {
      self.close(path);
      const kind = KINDS[extOf(path)], at = host.locate(path), doc = host.doc(path);
      if (!kind || !at || readOnly || !doc) return;
      const key = `${kind[0]}|${at.root.toLowerCase()}`;
      let conn = conns.get(key);
      if (!conn) {
        conn = new Conn({ id: kind[0], name: kind[0], exts: [], source: "download", ready: false, what: "" }, at.root, host, owner);
        conns.set(key, conn);
        void conn.start();
      }
      clearTimeout(conn.idle);
      const abs = `${at.root.replace(/[\\/]+$/, "")}/${at.rel}`;
      const file = new File(toUri(abs), kind[1], doc, path, host);
      files.set(path, { conn, file });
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
      if (![...files.values()].some((y) => y.conn === x.conn)) {
        const conn = x.conn;
        conn.idle = window.setTimeout(() => { if (![...files.values()].some((y) => y.conn === conn)) { conn.stop(); for (const [k, c] of conns) if (c === conn) conns.delete(k); } }, IDLE_MS);
      }
    },
    info(path: string): LspInfo | null {
      const x = files.get(path);
      if (!x) return null;
      const c = x.conn;
      return { name: c.server.name, server: c.server.id, state: c.state, message: c.message, progress: [...c.progress.values()][0], ...c.count(path) };
    },
    /** Installs the server a file needs, and starts it. */
    async install(path: string) {
      const x = files.get(path);
      if (!x) return;
      x.conn.state = "installing"; host.changed();
      try { await post(`/api/code/lsp/${x.conn.server.id}/install`, {}); } catch (e) { x.conn.fail((e as Error).message); return; }
      for (const c of conns.values()) await lspList(c.root, true).catch(() => {});
      for (const c of conns.values()) if (c.state === "missing" || c.state === "installing" || c.server.id === x.conn.server.id) void c.restart();
    },
    restart(path?: string) {
      const x = path ? files.get(path) : undefined;
      void Promise.all([...conns.values()].map((c) => lspList(c.root, true).catch(() => {}))).then(() => { for (const c of conns.values()) if (!x || c === x.conn) c.restart(); });
    },
    destroy() { for (const c of conns.values()) c.stop(); conns.clear(); files.clear(); },
    problems(): Problem[] {
      const out: Problem[] = [];
      for (const [path, x] of files) for (const d of x.conn.problems.get(keyOf(x.file.uri))?.list || []) out.push({
        path, line: d.range.start.line + 1, col: d.range.start.character + 1, endCol: d.range.end.line === d.range.start.line ? d.range.end.character + 1 : d.range.start.character + 1,
        severity: d.severity === 2 ? "warning" : d.severity === 3 ? "info" : d.severity === 4 ? "hint" : "error", message: typeof d.message === "string" ? d.message : d.message.value, source: d.source,
      });
      return out;
    },
    /** Files changed (on disk, or an open one that isn't shown): the servers hear of it and look again. */
    touched() { for (const c of conns.values()) c.touched(); },
    /** The file's server, ready (for the commands below). */
    ready(view: EditorView) { const p = LSPPlugin.get(view); return p && p.client.connected ? p : null; },
  };

  // ---- Changes the server asks for, to any file: open ones in their editors, others on disk ----
  const owner = {
    open: () => [...files.values()].map((x) => x.file),
    async applyEdit(edit: lsp.WorkspaceEdit | undefined): Promise<number> {
      if (!edit) return 0;
      const byUri = new Map<string, lsp.TextEdit[]>();
      for (const [uri, list] of Object.entries(edit.changes || {})) byUri.set(uri, list);
      for (const dc of edit.documentChanges || []) if ("edits" in dc) byUri.set(dc.textDocument.uri, [...(byUri.get(dc.textDocument.uri) || []), ...(dc.edits as lsp.TextEdit[])]);
      let n = 0, onDisk = 0;
      const skipped: string[] = [];
      for (const [uri, edits] of byUri) {
        const path = edits.length ? await nameFor(uri, host, owner.open()) : null;
        if (!path || !edits.length) { if (edits.length) skipped.push(fromUri(uri)); continue; }
        const doc = host.doc(path);
        if (doc) {
          host.apply(path, { changes: edits.map((e) => ({ from: posIn(doc, e.range.start), to: posIn(doc, e.range.end), insert: e.newText })), userEvent: "rename" });
        } else {
          const at = host.locate(path);
          if (!at) { skipped.push(path); continue; }
          const f = await getFile(at.root, at.rel);
          if (f.text == null) { skipped.push(path); continue; }
          const eol = /\r\n/.test(f.text) ? "\r\n" : "\n", lines = f.text.split(/\r?\n/);
          const off = (p: lsp.Position) => { let o = 0; for (let i = 0; i < Math.min(p.line, lines.length); i++) o += lines[i].length + 1; return o + Math.min(p.character, (lines[p.line] ?? "").length); };
          let text = lines.join("\n");
          for (const e of [...edits].sort((a, b) => off(b.range.start) - off(a.range.start))) text = text.slice(0, off(e.range.start)) + e.newText + text.slice(off(e.range.end));
          await saveFile(at.root, at.rel, eol === "\n" ? text : text.replace(/\n/g, eol), f.mtime);
          onDisk++;
        }
        n += edits.length;
      }
      if (skipped.length) host.say(`${skipped.length === 1 ? "One file" : `${skipped.length} files`} weren't changed, because they're outside this view's folders: ${skipped.slice(0, 3).map(baseName).join(", ")}${skipped.length > 3 ? "…" : ""}`);
      else if (onDisk) host.say(`Changed ${n} ${n === 1 ? "place" : "places"} in ${byUri.size} ${byUri.size === 1 ? "file" : "files"}. ${onDisk === 1 ? "One of them wasn't open, so it was" : `${onDisk} of them weren't open, so they were`} saved straight away.`);
      return n;
    },
  };

  // ---- The commands that go to other files ----
  /** Goes to a place in a file (its tab opened when it's another file). */
  async function goTo(from: EditorView, loc: lsp.Location) {
    const plugin = LSPPlugin.get(from);
    const same = plugin && keyOf(plugin.uri) === keyOf(loc.uri);
    const view = same ? from : await (plugin?.client.workspace as Files | undefined)?.displayFile(loc.uri) ?? null;
    if (!view) return;
    const pos = posIn(view.state.doc, loc.range.start);
    view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: "center" }), userEvent: "select.definition" });
    view.focus();
  }
  /** Shows places (references, several definitions) in a peek under the cursor's line (ext/peek.tsx): the code
   *  around each, an open file's as it is in its tab, any other's from the disk. */
  async function choose(from: EditorView, locs: lsp.Location[], what: string, fill: PeekFill = peekOpen(from, what)) {
    const texts = new Map<string, string | null>(), names = new Map<string, string | null>();
    const places: PeekPlace[] = [];
    for (const loc of locs.slice(0, 400)) {
      const k = keyOf(loc.uri), path = names.get(k) ?? (names.set(k, await nameFor(loc.uri, host, owner.open())), names.get(k)!);
      if (!texts.has(k)) {
        const doc = path ? host.doc(path) : null;
        if (doc) texts.set(k, doc.toString());
        else { const at = path ? host.locate(path) : null; texts.set(k, at ? await getFile(at.root, at.rel).then((f) => f.text ?? null, () => null) : null); }
      }
      places.push({ path: path || fromUri(loc.uri), text: texts.get(k) ?? null, from: loc.range.start, to: loc.range.end, go: (at) => void goTo(from, at ? { uri: loc.uri, range: { start: at, end: at } } : loc) });
    }
    fill(places);
  }
  /** What a note calls the thing at the cursor, and why there's nothing for it (`what`: "definition"). */
  /** `off`: there's no name at the cursor (a comment, a word of the language, blank space), so the server isn't asked
   *  (some answer for a keyword with the name it introduces); `nothing`: what's said when there's nothing to go to. */
  function about(view: EditorView, what: string) {
    const s = spotAt(view.state, view.state.selection.main.head), n = s.text;
    const nothing =
      s.kind === "blank" ? `There's no name at the cursor: put it on one to find its ${what}.`
        : s.kind === "comment" ? `That's in a comment: put the cursor on a name in the code to find its ${what}.`
          : s.kind === "keyword" ? `"${n}" is a word of the language, not a name: it has no ${what}.`
            : s.kind === "string" ? `That's in a string: it has no ${what}.`
              : null;
    return { name: s.kind === "name" ? n : "this", nothing, off: s.kind !== "name" && s.kind !== "string" };
  }
  const CAP = { definition: "definitionProvider", typeDefinition: "typeDefinitionProvider", implementation: "implementationProvider" } as const;
  /** Where the name at the cursor leads (definition, type definition, implementations): gone to when it's one place,
   *  else shown in a peek (`peek`: in a peek even when it's one). It never does nothing: when there's nowhere to go,
   *  a note (or the peek) says why. On a name's own definition, "definition" shows where it's used instead, as VS
   *  Code does (Ctrl+click and F12 there). */
  async function jump(view: EditorView, kind: "definition" | "typeDefinition" | "implementation", peek = false) {
    const p = self.ready(view);
    if (!p) return noServer(view);
    const what = kind === "typeDefinition" ? "type definition" : kind;
    if (p.client.serverCapabilities && !p.client.serverCapabilities[CAP[kind]]) return host.say(`This file's language server can't find ${what}s.`);
    const head = view.state.selection.main.head, uri = p.uri, pos = p.toPosition(head), { name, nothing, off } = about(view, what);
    if (off && nothing) return host.say(nothing);
    p.client.sync();
    const fill = peek ? peekOpen(view, what) : null;
    const tell = (text: string) => (fill ? fill(text) : host.say(text));
    try {
      const all = locsOf(await p.client.request<lsp.TextDocumentPositionParams, lsp.Location | lsp.Location[] | lsp.LocationLink[] | null>(`textDocument/${kind}`, { textDocument: { uri }, position: pos }));
      if (kind === "definition" && judge.atDefinition(all, uri, pos)) return references(view, true);
      // (A class's or a function's own name is among its implementations, and a type is its own type definition:
      // the place the cursor is on isn't somewhere to go.)
      const locs = kind === "definition" ? all : all.filter((l) => !covers(l, uri, pos));
      if (!locs.length) {
        if (all.length) return tell(kind === "implementation" ? `${name} has no other implementations: this is it.` : `This is ${name}'s type: it's defined right here.`);
        return tell(nothing || (
          kind === "definition" ? `No definition of ${name} found: it may be built in, or the language server doesn't know it.`
            : kind === "typeDefinition" ? `No type definition of ${name} found: its type is built in (a number, a string, …) or written out where it's used, or ${name} is a type itself (Go to definition leads to it).`
              : `No implementations of ${name} found: only interfaces, abstract members and classes that others extend have them.`));
      }
      if (locs.length === 1 && !fill) await goTo(view, locs[0]); else await choose(view, locs, what, fill || undefined);
    } catch (e) { tell(`The ${what} couldn't be found: ${(e as Error)?.message || e}`); }
  }
  /** Where the name at the cursor is used, in a peek (`fromDefinition`: asked for its definition while on it). */
  function references(view: EditorView, fromDefinition = false) {
    const p = self.ready(view);
    if (!p) return noServer(view);
    if (p.client.serverCapabilities && !p.client.serverCapabilities.referencesProvider) return host.say("This file's language server can't find references.");
    const uri = p.uri, pos = p.toPosition(view.state.selection.main.head), { name, nothing, off } = about(view, "references");
    if (off && nothing) return host.say(nothing);
    p.client.sync();
    const fill = peekOpen(view, "reference");
    p.client.request<lsp.ReferenceParams, lsp.Location[] | null>("textDocument/references", { textDocument: { uri }, position: pos, context: { includeDeclaration: true } }).then(
      (r) => !r?.length ? fill(nothing || `No references to ${name} found.`)
        // (A string's "references" are the string itself.)
        : r.length === 1 && covers(r[0], uri, pos) ? fill(nothing || (fromDefinition ? `This is where ${name} is defined, and it isn't used anywhere.` : `This is the only place ${name} is named: it isn't used anywhere else.`))
          : choose(view, r, "reference", fill),
      (e) => fill(`The references couldn't be found: ${e?.message || e}`));
  }
  const noServer = (view: EditorView) => {
    const path = [...files.entries()].find(([, x]) => x.file.getView() === view)?.[0], info = path ? self.info(path) : null;
    host.say(!info ? "There's no language server for this kind of file." : info.state === "missing" ? `${info.name} isn't understood yet: install its language server (in the status bar, or Settings → Language servers).` : info.state === "starting" ? `The ${info.name} language server is still starting.` : info.message || `The ${info.name} language server isn't running.`);
  };
  async function rename(view: EditorView) {
    const p = self.ready(view);
    if (!p) return noServer(view);
    const head = view.state.selection.main.head, spot = spotAt(view.state, head);
    let word = spot.word;
    if (!word || (spot.kind !== "name" && spot.kind !== "string")) return host.say(spot.kind === "comment" ? "That's in a comment: put the cursor on a name in the code to rename it." : spot.kind === "keyword" ? `"${spot.text}" is a word of the language: it can't be renamed.` : "Put the cursor on a name to rename it.");
    // (When the server can say beforehand whether it can be renamed, and what the name is, it's asked.)
    const rp = p.client.serverCapabilities?.renameProvider;
    if (rp && typeof rp === "object" && rp.prepareProvider) {
      p.client.sync();
      let why = "";
      const r = await ask<lsp.PrepareRenameResult | null>(p.client, "textDocument/prepareRename", { textDocument: { uri: p.uri }, position: p.toPosition(head) }, 3000, (m) => (why = m));
      if (r === null || why) return host.say(`${spot.kind === "string" ? "This string" : spot.text} can't be renamed${why ? `: ${why.replace(/\.$/, "")}` : ""}.`);
      const range = r && ("range" in r ? r.range : "start" in r ? r : null);
      if (range && view.state.doc === p.syncedDoc) { const from = p.fromPosition(range.start), to = p.fromPosition(range.end); if (from < to) word = { from, to }; }
    }
    const old = view.state.sliceDoc(word.from, word.to);
    const { close, result } = showDialog(view, { label: `Rename ${old} to`, input: { name: "name", value: old }, focus: true, submitLabel: "Rename", class: "cs-rename", top: true });
    const form = await result;
    view.dispatch({ effects: close });
    const name = (form?.elements.namedItem("name") as HTMLInputElement | null)?.value.trim();
    if (!name || name === old) return;
    p.client.sync();
    try {
      const edit = await p.client.request<lsp.RenameParams, lsp.WorkspaceEdit | null>("textDocument/rename", { textDocument: { uri: p.uri }, position: p.toPosition(word.from), newName: name });
      if (!edit) return host.say(`${old} can't be renamed.`);
      const n = await owner.applyEdit(edit);
      if (n > 0 && !(edit.changes && Object.keys(edit.changes).length > 1) && !(edit.documentChanges && edit.documentChanges.length > 1)) host.say(`Renamed ${n} ${n === 1 ? "place" : "places"}.`);
    } catch (e) { host.say(`It couldn't be renamed: ${(e as Error)?.message || e}`); }
    view.focus();
  }

  return Object.assign(self, {
    commands: {
      definition: (v: EditorView) => { void jump(v, "definition"); return true; },
      typeDefinition: (v: EditorView) => { void jump(v, "typeDefinition"); return true; },
      implementation: (v: EditorView) => { void jump(v, "implementation"); return true; },
      peekDefinition: (v: EditorView) => { void jump(v, "definition", true); return true; },
      peekImplementation: (v: EditorView) => { void jump(v, "implementation", true); return true; },
      references: (v: EditorView) => { references(v); return true; },
      rename: (v: EditorView) => { void rename(v); return true; },
      // (Prettier first: ext/format.ts. When neither it nor the server can, what is up with the server is said, if this kind of file has one.)
      format: (v: EditorView) => { void formatView(v, { noServer: [...files.values()].some((x) => x.file.getView() === v) ? () => noServer(v) : undefined }); return true; },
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
