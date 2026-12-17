// The files a connection has open: each open tab's file, whether it's shown or not (CodeMirror's LSP client asks its
// workspace for them, for their changes, and to show a file it names).
import { ChangeSet, type Text, type TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { LSPClient, LSPPlugin, Workspace, type WorkspaceFile } from "@codemirror/lsp-client";
import i18n from "i18next";
import type { LspHost } from "./types";
import type { Conn } from "./conn";
import { fromUri, keyOf, nameFor } from "./uri";

export class File implements WorkspaceFile {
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
export class Files extends Workspace {
  files: File[] = [];
  constructor(
    client: LSPClient,
    private conn: Conn,
  ) {
    super(client);
  }
  /** The files by keyOf(uri) (the first one of a key): getFile is asked for every request and notice of the server. */
  private byKey = new Map<string, File>();
  getFile(uri: string) {
    return this.byKey.get(keyOf(uri)) ?? null;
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
    const k = keyOf(f.uri);
    if (!this.byKey.has(k)) this.byKey.set(k, f);
    if (this.client.connected) {
      this.client.didOpen(f);
      this.conn.touched();
    }
  }
  drop(f: File) {
    this.files = this.files.filter((x) => x !== f);
    const k = keyOf(f.uri);
    if (this.byKey.get(k) === f) {
      const next = this.files.find((x) => keyOf(x.uri) === k);
      if (next) this.byKey.set(k, next);
      else this.byKey.delete(k);
    }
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
