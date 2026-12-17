// What the editor asks of its language servers as a whole: what the problems cover, what a file's server is doing
// (the status bar), its problems and names, installing and restarting servers, and files that changed on disk.
import type { EditorView } from "@codemirror/view";
import { LSPPlugin } from "@codemirror/lsp-client";
import { post } from "../../api";
import type { LspHost, LspInfo, LspReach, LspState, Problem, Sym } from "./types";
import { KINDS, extOf } from "./kinds";
import { lspList } from "./list";
import { keyOf, uriOf } from "./uri";
import { problemOf } from "./conn-problems";
import { fileSymbols } from "./symbols";

export function lspQueries(st: LspState, host: LspHost) {
  return {
    /** What the problems cover, per server; and the extensions of the view's files that are only checked while they're
     *  open (no server that answers for any file), with how many there are. */
    reach(): { servers: LspReach[]; rest: { n: number; exts: string[] } } {
      const live = new Set(st.conns.values());
      const rest = (st.wanted || []).filter(
        (w) =>
          !w.conn ||
          !live.has(w.conn) ||
          ((w.conn.state === "ready" || w.conn.state === "failed" || w.conn.state === "off") && !w.conn.sweeps),
      );
      return {
        servers: [...st.conns.values()].map((c) => ({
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
      const x = st.files.get(path);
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
      const x = st.files.get(path);
      if (!x) return;
      x.conn.state = "installing";
      host.changed();
      try {
        await post(`/api/code/lsp/${x.conn.server.id}/install`, {});
      } catch (e) {
        x.conn.fail((e as Error).message);
        return;
      }
      for (const c of st.conns.values()) await lspList(c.root, true).catch(() => {});
      for (const c of st.conns.values())
        if (c.state === "missing" || c.state === "installing" || c.server.id === x.conn.server.id) void c.restart();
    },
    restart(path?: string) {
      const x = path ? st.files.get(path) : undefined;
      void Promise.all([...st.conns.values()].map((c) => lspList(c.root, true).catch(() => {}))).then(() => {
        for (const c of st.conns.values()) if (!x || c === x.conn) c.restart();
      });
    },
    destroy() {
      for (const c of st.conns.values()) c.stop();
      st.conns.clear();
      st.files.clear();
    },
    /** The problems the servers found: in the open files (as they are in the editor), and in files that aren't open. */
    problems(): Problem[] {
      const out: Problem[] = [];
      for (const [path, x] of st.files)
        for (const d of x.conn.problems.get(keyOf(x.file.uri))?.list || []) out.push(problemOf(path, d, true));
      for (const c of st.conns.values())
        for (const o of c.others.values())
          if (!st.files.has(o.path)) for (const d of o.list) out.push(problemOf(o.path, d, false));
      return out;
    },
    /** Files changed (on disk, or an open one that isn't shown): the servers hear of it and look again. `changes`:
     *  which files changed on disk (as the view names them), for the servers that watch through the editor. */
    touched(changes?: { path: string; kind: "add" | "change" | "remove" }[]) {
      for (const c of st.conns.values()) {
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
      const x = st.files.get(path);
      return x ? fileSymbols(x.conn, x.file) : null;
    },
    /** The file's server, ready (for the commands below). */
    ready(view: EditorView) {
      const p = LSPPlugin.get(view);
      return p && p.client.connected ? p : null;
    },
  };
}
