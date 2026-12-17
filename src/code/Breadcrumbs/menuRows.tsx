// The rows of a breadcrumb's menu: the names at one level, or a folder's entries with their icons.
import { Folder } from "lucide-react";
import type { TreeEntry } from "../../../shared/code";
import type { Sym } from "../lsp";
import { fileKind } from "../files";
import type { Menu } from "./symbols";

export type Row = {
  key: string;
  label: string;
  small?: string;
  icon: React.ReactNode;
  on: boolean;
  go: () => void;
  dim?: boolean;
};
export function rowsOf(
  menu: Menu,
  entries: TreeEntry[] | null,
  glyph: (s: Sym) => React.ReactNode,
  on: { onSym: (s: Sym) => void; onDir: (dir: string) => void; onFile: (rel: string) => void },
): Row[] {
  const { onSym, onDir, onFile } = on;
  return menu.kind === "sym"
    ? menu.list.map((s) => ({
        key: `${s.name}:${s.from.line}:${s.from.col}`,
        label: s.name,
        small: s.detail,
        icon: glyph(s),
        on: s === menu.mark,
        go: () => onSym(s),
      }))
    : (entries || []).map((e) => {
        const k = fileKind(e.name);
        return {
          key: e.path,
          label: e.name,
          icon: e.dir ? (
            <Folder className="cs-ico dir" />
          ) : (
            <k.Icon className={`cs-ico${k.tint ? ` t-${k.tint}` : ""}`} />
          ),
          on: e.path === menu.mark,
          dim: e.ignored,
          go: () => (e.dir ? onDir(e.path) : onFile(e.path)),
        };
      });
}
