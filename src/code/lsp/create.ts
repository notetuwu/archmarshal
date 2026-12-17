// The language servers of one editor (one code view): a connection per kind of server and folder, made when the
// first file of that kind opens and let go a while after the last one closes; the files open to them; the files the
// Problems tab wants checked. What's asked of them is in queries.ts, their commands in commands.ts.
import i18n from "i18next";
import type { EditorView } from "@codemirror/view";
import type * as lsp from "vscode-languageserver-protocol";
import type { LspCtx, LspHost, LspState } from "./types";
import { IDLE_MS, KINDS, SWEEP, SWEEP_MAX, extOf } from "./kinds";
import { Conn } from "./conn";
import { File } from "./workspace";
import { keyOf, uriOf } from "./uri";
import { applyEdit } from "./apply-edit";
import { lspQueries } from "./queries";
import { lspCommands } from "./commands";

export function createLsp(host: LspHost) {
  const st: LspState = { conns: new Map(), files: new Map(), wanted: null };
  const { conns, files } = st;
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
      if (st.wanted && conns.size > had) {
        const paths = st.wanted.map((w) => w.path);
        queueMicrotask(() => st.wanted && self.project(paths));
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
      st.wanted = paths && [];
      for (const path of paths || []) {
        const kind = KINDS[extOf(path)],
          at = kind && host.locate(path);
        if (!kind || !at) continue;
        const key = `${kind[0]}|${at.root.toLowerCase()}`,
          conn = conns.get(key) ?? (SWEEP.has(kind[0]) ? connFor(kind[0], at.root) : null);
        st.wanted?.push({ path, conn });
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
    ...lspQueries(st, host),
  };

  // ---- Changes the server asks for, to any file: open ones in their editors, others on disk ----
  const owner = {
    open: () => [...files.values()].map((x) => x.file),
    applyEdit: (edit: lsp.WorkspaceEdit | undefined) => applyEdit(host, owner.open, edit),
  };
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
  const ctx: LspCtx = {
    host,
    ready: (view) => self.ready(view),
    open: owner.open,
    applyEdit: owner.applyEdit,
    noServer,
    shows: (view) => [...files.values()].some((x) => x.file.getView() === view),
  };
  return Object.assign(self, { commands: lspCommands(ctx) });
}
export type Lsp = ReturnType<typeof createLsp>;
