// The shapes the language servers' part of the editor works with: what the editor gives it (LspHost), and what it
// gives back (problems, what they cover, a file's names, what the status bar shows).
import type { EditorView } from "@codemirror/view";
import type { Extension, Text, TransactionSpec } from "@codemirror/state";
import type { LSPPlugin } from "@codemirror/lsp-client";
import type * as lsp from "vscode-languageserver-protocol";
import type { Conn } from "./conn";
import type { File } from "./workspace";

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
/** How the status bar shows a file's server. */
export interface LspInfo {
  name: string;
  state: "missing" | "installing" | "starting" | "ready" | "failed" | "off";
  message?: string;
  progress?: string;
  errors: number;
  warnings: number;
  server: string;
}

/** What a connection asks of the editor's servers as a whole: to make changes to any file, and the open files. */
export interface LspOwner {
  applyEdit(edit: lsp.WorkspaceEdit | undefined): Promise<number>;
  open(): Iterable<{ uri: string; path: string }>;
}

/** The servers of one editor: the connections (by kind of server and folder), the open files with theirs, and the
 *  view's files the Problems tab wants (null: none), each with its kind's connection, if there's one. */
export interface LspState {
  conns: Map<string, Conn>;
  files: Map<string, { conn: Conn; file: File }>;
  wanted: { path: string; conn: Conn | null }[] | null;
}

/** What the commands that go to other files (navigate.ts, rename.ts, commands.ts) take from the editor's servers. */
export interface LspCtx {
  host: LspHost;
  /** The view's file's server, ready (null: none, or not connected). */
  ready(view: EditorView): LSPPlugin | null;
  open(): Iterable<{ uri: string; path: string }>;
  applyEdit(edit: lsp.WorkspaceEdit | undefined): Promise<number>;
  /** Says what is up with the view's file's server (there's none, it's missing, starting…). */
  noServer(view: EditorView): void;
  /** Whether the view shows a file that's open to a server. */
  shows(view: EditorView): boolean;
}
