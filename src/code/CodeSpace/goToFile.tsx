// Go to a file (Ctrl+P): the files opened lately first, then the folder's, found by the letters of their names in
// order; "name:12" (or "name:12:5") goes to that line, ":12" to a line of the file in front. In the palette's box, and
// among what the finder finds (../../finder/).
import { baseName, dirName, fileKind, kept } from "../files";
import { findFiles } from "../FileTree";
import { activeOf } from "../space";
import { pick, type PickItem } from "../../commands";
import type { FileSource } from "../../finder/files";
import { ownFile } from "./common";
import type { WithFollow } from "./stages";

export function fileSource(c: WithFollow): FileSource {
  const { folder, setIndexed, t, now, filesNow, quickOpen, openAt, rootEl } = c;
  let line = 0,
    col = 0;
  const item = (p: string, recent: boolean): PickItem => {
    const { Icon, tint } = fileKind(baseName(p));
    return {
      value: p,
      label: baseName(p),
      description: dirName(p) || undefined,
      note: recent ? t("codeSpace.goTo.recent") : undefined,
      icon: <Icon className={`cs-ico${tint ? ` t-${tint}` : ""}`} />,
    };
  };
  const find = (query: string): PickItem[] => {
    const m = /^(.*?)(?::(\d+))?(?::(\d+))?$/.exec(query.trim())!;
    const name = m[1].trim();
    line = Number(m[2]) || 0;
    col = Number(m[3]) || 0;
    const cur = activeOf(now.current.space),
      recent = kept.get<string[]>(`code-recent:${folder}`, []).filter((p) => p !== cur),
      files = filesNow.current;
    if (!name) {
      if (line && ownFile(cur))
        return [
          {
            value: cur,
            label: col ? t("codeSpace.goTo.lineColumn", { line, col }) : t("codeSpace.goTo.line", { line }),
            description: baseName(cur),
          },
        ];
      const seen = new Set(recent);
      return [
        ...recent.map((p) => item(p, true)),
        ...files
          .filter((p) => !seen.has(p) && p !== cur)
          .slice(0, Math.max(0, 40 - recent.length))
          .map((p) => item(p, false)),
      ];
    }
    const found = findFiles(name, [...new Set([...recent, ...files])]),
      lately = new Set(recent);
    return [
      ...found.filter((p) => lately.has(p)).map((p) => item(p, true)),
      ...found.filter((p) => !lately.has(p)).map((p) => item(p, false)),
    ];
  };
  return {
    el: () => (folder ? rootEl.current : null),
    find,
    open: (it) => it.value && openAt(it.value, line ? { line, col: col || undefined } : undefined),
    looking: (on) => {
      if (on) setIndexed(true);
      quickOpen.current = on;
    },
  };
}

export function goToFile(c: WithFollow) {
  if (!c.folder) return;
  const files = fileSource(c);
  files.looking(true);
  pick(c.t("codeSpace.goTo.placeholder"), [], files.find).then((it) => {
    files.looking(false);
    if (it) files.open(it);
  });
}
