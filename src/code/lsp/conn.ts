// One language server for one folder: its connection (a WebSocket to server/code/editor/, which runs the server),
// its state for the status bar, and the problems it found. Asking for problems is in conn-problems.ts, answering the
// server's own requests in server-requests.ts.
import type { Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { LSPClient, type Transport } from "@codemirror/lsp-client";
import type * as lsp from "vscode-languageserver-protocol";
import i18n from "i18next";
import type { LspServerInfo } from "../../../shared/editor";
import type { LspHost, LspInfo, LspOwner } from "./types";
import type { File, Files } from "./workspace";
import { clientOptions } from "./client-options";
import { countProblems, gotProblems, pullProblems, showProblems, sweepFiles } from "./conn-problems";
import { answerServer } from "./server-requests";
import { lspList } from "./list";
import { keyOf } from "./uri";

/** One server for one folder. */
export class Conn {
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
  handlers = new Set<(m: string) => void>();
  constructor(
    public server: LspServerInfo,
    public root: string,
    public host: LspHost,
    public owner: LspOwner,
  ) {
    this.client = new LSPClient(clientOptions(this));
  }
  syncT = 0;
  /** Something changed (typed, or on disk): the server gets the open files' changes, and, when it's one that's asked
   *  for its problems (TypeScript 7), it's asked for those of every open file, the shown ones first. */
  touched() {
    clearTimeout(this.syncT);
    this.syncT = window.setTimeout(() => void this.pull(), 350);
    // (The files that aren't open are asked about a while after the last change: one may change what's wrong in another.)
    clearTimeout(this.sweepT);
    if (this.project) this.sweepT = window.setTimeout(() => void this.sweep(), 1200);
  }
  sweepT = 0;
  sweeping = false;
  sweepAgain = false;
  /** Whether the files that aren't open are asked about (the server answers for any file, and they're wanted). */
  get sweeps() {
    return !!this.project && this.state === "ready" && !!this.client.serverCapabilities?.diagnosticProvider;
  }
  /** Asks the server about each of the folder's files of its kinds that isn't open, one after the other. */
  sweep() {
    return sweepFiles(this);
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
  pulling = false;
  again = false;
  pull() {
    return pullProblems(this);
  }
  gotProblems(uri: string, list: lsp.Diagnostic[], doc: Text | undefined) {
    gotProblems(this, uri, list, doc);
  }
  showProblems(f: File, view: EditorView) {
    showProblems(this, f, view);
  }
  count(path: string) {
    return countProblems(this, path);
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
    answerServer(this, text);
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
