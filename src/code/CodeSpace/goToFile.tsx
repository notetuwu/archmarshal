// Go to a file (Ctrl+P): the files opened lately first, then the folder's, found by the letters of their names in
//  order; "name:12" (or "name:12:5") goes to that line, ":12" to a line of the file in front. In the palette's box.
import { baseName, dirName, fileKind, kept } from "../files";
import { findFiles } from "../FileTree";
import { activeOf } from "../space";
import { pick, type PickItem } from "../../commands";
import { ownFile } from "./common";
import type { WithFollow } from "./stages";

export function goToFile({ folder, setIndexed, t, now, filesNow, quickOpen, openAt }: WithFollow) {
  if (!folder) return;
  setIndexed(true);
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
  quickOpen.current = true;
  pick(t("codeSpace.goTo.placeholder"), [], find).then((it) => {
    quickOpen.current = false;
    if (it?.value) openAt(it.value, line ? { line, col: col || undefined } : undefined);
  });
}
