// Which icon a file gets in code mode: Drive's (the Material Icon Theme's glyph, src/fileGlyphs.tsx) for the kinds that
// have one, else Lucide's, with which of the code colours (the --code-* data colours) tints it.
import { createElement, type ComponentType } from "react";
import { GlyphSvg, glyphOf } from "../fileGlyphs";
import {
  Database,
  File,
  FileArchive,
  FileCode,
  FileCog,
  FileJson,
  FileLock,
  FileSpreadsheet,
  FileTerminal,
  FileText,
  FileType,
  Image,
  type LucideIcon,
} from "lucide-react";

const KINDS: [RegExp, LucideIcon, string][] = [
  [/(^|[-.])lock(\.json|\.yaml|file)?$|\.lock$/i, FileLock, ""],
  [/\.(tsx?|mts|cts)$/i, FileCode, "fn"],
  [/\.(jsx?|mjs|cjs)$/i, FileCode, "num"],
  [/\.(json|jsonc|json5|webmanifest)$/i, FileJson, "num"],
  [/\.(html?|vue|svelte|astro|xml)$/i, FileCode, "kw"],
  [/\.(css|scss|sass|less)$/i, FileCode, "type"],
  [/\.(md|markdown|mdx|txt|rst|log)$|^(readme|license|licence|changelog|notice)$/i, FileText, ""],
  [/\.(py|rb|go|rs|java|kt|swift|c|h|cc|cpp|hpp|cs|php|lua|dart|zig|ex|exs)$/i, FileCode, "str"],
  [/\.(sh|bash|zsh|fish|ps1|bat|cmd)$|^(makefile|dockerfile)$/i, FileTerminal, "str"],
  [/\.(ya?ml|toml|ini|conf|cfg|env|editorconfig|properties)$|^\.[a-z]+(rc|ignore|attributes)$|^\.env/i, FileCog, ""],
  [/\.(png|jpe?g|gif|webp|svg|ico|bmp|avif)$/i, Image, "kw"],
  [/\.(csv|tsv|xlsx?)$/i, FileSpreadsheet, "str"],
  [/\.(sql|db|sqlite3?)$/i, Database, "type"],
  [/\.(zip|gz|tgz|tar|7z|rar)$/i, FileArchive, ""],
  [/\.(ttf|otf|woff2?)$/i, FileType, ""],
];
type Icon = ComponentType<{ className?: string }>;
const drawn = new Map<object, Icon>();
/** The glyph as an icon like Lucide's (one component for each glyph, so React keeps it from draw to draw). */
function glyphIcon(g: NonNullable<ReturnType<typeof glyphOf>>): Icon {
  let I = drawn.get(g);
  if (!I) {
    I = ({ className }) => createElement(GlyphSvg, { g, className: `${className || ""} glyph` });
    drawn.set(g, I);
  }
  return I;
}

export function fileKind(name: string): { Icon: Icon; tint: string } {
  const g = glyphOf(name);
  if (g?.body) return { Icon: glyphIcon(g), tint: "" };
  for (const [re, Icon, tint] of KINDS) if (re.test(name)) return { Icon, tint };
  return { Icon: File, tint: "" };
}
