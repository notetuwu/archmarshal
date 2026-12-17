// Which icon a file gets in code mode, and which of the code colours (the --code-* data colours) tints it.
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
export function fileKind(name: string): { Icon: LucideIcon; tint: string } {
  for (const [re, Icon, tint] of KINDS) if (re.test(name)) return { Icon, tint };
  return { Icon: File, tint: "" };
}
