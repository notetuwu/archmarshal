// The language servers there are: what npm installs for the downloaded ones (the kits), and how each server is
// started; with the limits and the error with a status the other parts use.
import path from "node:path";
import { DATA } from "../../store";

export const WIN = process.platform === "win32";
export const LSP_DIR = path.join(DATA, "lsp");
/** How many language servers may run at once (each is a program, some of them big). */
export const MOST = 12;

export class Bad extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** What npm installs: one folder each under data/lsp, which may hold several servers (the web one has three). */
export const KITS: Record<string, { pkgs: string[]; size: number }> = {
  typescript: { pkgs: ["typescript"], size: 30 },
  pyright: { pkgs: ["pyright"], size: 20 },
  web: { pkgs: ["vscode-langservers-extracted"], size: 12 },
};

export interface Server {
  id: string;
  name: string;
  exts: string[];
  /** A downloaded one: its kit, and the script run with Node from the kit's folder, or a program of its own in it
   *  (`exe`, given the kit's folder, or a folder with its own copy); and what it's told as it starts. */
  kit?: string;
  main?: string;
  exe?: (dir: string) => string;
  init?: (dir: string) => object;
  /** One on the PATH: the program's name. */
  cmd?: string;
  args: string[];
}
export const SERVERS: Server[] = [
  // (TypeScript 7 is a program of its own, in a package for each system, which npm picks.)
  {
    id: "typescript",
    name: "TypeScript and JavaScript",
    exts: ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"],
    kit: "typescript",
    args: ["--lsp", "--stdio"],
    exe: (dir) =>
      path.join(
        dir,
        "node_modules",
        "@typescript",
        `typescript-${process.platform}-${process.arch}`,
        "lib",
        WIN ? "tsc.exe" : "tsc",
      ),
  },
  {
    id: "python",
    name: "Python (Pyright)",
    exts: ["py", "pyi"],
    kit: "pyright",
    main: "node_modules/pyright/langserver.index.js",
    args: ["--stdio"],
  },
  {
    id: "css",
    name: "CSS, SCSS and Less",
    exts: ["css", "scss", "less"],
    kit: "web",
    main: "node_modules/vscode-langservers-extracted/bin/vscode-css-language-server",
    args: ["--stdio"],
  },
  {
    id: "html",
    name: "HTML",
    exts: ["html", "htm"],
    kit: "web",
    main: "node_modules/vscode-langservers-extracted/bin/vscode-html-language-server",
    args: ["--stdio"],
    init: () => ({ provideFormatter: true, embeddedLanguages: { css: true, javascript: true } }),
  },
  {
    id: "json",
    name: "JSON",
    exts: ["json", "jsonc"],
    kit: "web",
    main: "node_modules/vscode-langservers-extracted/bin/vscode-json-language-server",
    args: ["--stdio"],
    init: () => ({ provideFormatter: true }),
  },
  { id: "rust", name: "Rust (rust-analyzer)", exts: ["rs"], cmd: "rust-analyzer", args: [] },
  { id: "go", name: "Go (gopls)", exts: ["go"], cmd: "gopls", args: [] },
  {
    id: "c",
    name: "C and C++ (clangd)",
    exts: ["c", "h", "cpp", "cc", "cxx", "hpp", "hh", "hxx"],
    cmd: "clangd",
    args: [],
  },
];
