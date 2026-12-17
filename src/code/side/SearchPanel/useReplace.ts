// The Search tab's replacing: the given matches are replaced in the editor for files open there (to be undone there,
// and not saved yet), on disk for the others, a few files at a time; then one line says what was done. "Replace
// all" asks first.
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { askConfirm } from "../../../Ask";
import { formatNumber } from "../../../i18n/format";
import { baseName, getFile, saveFile } from "../../files";
import { changesFor, withChanges, type Ask, type Match } from "../search-core";
import type { SideProps } from "../types";
import type { Group, Result } from "./search-shared";

export function useReplace({
  editors,
  say,
  ask,
  to,
  found,
  searchNow,
}: Pick<SideProps, "editors" | "say"> & {
  ask: Ask;
  to: string;
  found: Result | null;
  searchNow: () => void;
}) {
  const { t } = useTranslation("codeTools");
  const results = (n: number) => t("search.results", { count: n, n: formatNumber(n) });
  const filesN = (n: number) => t("search.files", { count: n, n: formatNumber(n) });
  const [replacing, setReplacing] = useState(false);
  const now = useRef({ editors });
  now.current = { editors };
  /** Replaces the given matches: in the editor for files open there, on disk for the others. */
  const replace = async (what: { g: Group; matches: Match[] }[]) => {
    if (replacing || !what.length) return;
    setReplacing(true);
    let done = 0,
      files = 0,
      missed = 0,
      unsaved = 0;
    const failed: string[] = [];
    const one = async ({ g, matches }: { g: Group; matches: Match[] }) => {
      try {
        const ed = now.current.editors,
          inEditor = ed?.has(g.key) ? ed.docText(g.key) : null;
        if (ed && inEditor != null) {
          const c = changesFor(inEditor, ask, to, matches);
          missed += c.missed;
          if (!c.changes.length) return;
          if (!ed.edit(g.key, c.changes)) {
            failed.push(g.key);
            return;
          }
          done += c.changes.length;
          files++;
          unsaved++;
          return;
        }
        const f = await getFile(g.root, g.rel);
        if (f.text == null) {
          failed.push(g.key);
          return;
        }
        const c = changesFor(f.text, ask, to, matches);
        missed += c.missed;
        if (!c.changes.length) return;
        const saved = await saveFile(g.root, g.rel, withChanges(f.text, c.changes), f.mtime);
        if ("conflict" in saved) {
          failed.push(g.key);
          return;
        }
        done += c.changes.length;
        files++;
      } catch {
        failed.push(g.key);
      }
    };
    // A few files at a time.
    const queue = [...what];
    await Promise.all(
      Array.from({ length: Math.min(4, queue.length) }, async () => {
        for (let w = queue.shift(); w; w = queue.shift()) await one(w);
      }),
    );
    setReplacing(false);
    const parts = [
      done ? t("search.replacedToast", { results: results(done), files: filesN(files) }) : t("search.nothingReplaced"),
    ];
    if (unsaved) parts.push(t("search.unsaved", { count: unsaved }));
    if (missed) parts.push(t("search.missed", { count: missed }));
    if (failed.length)
      parts.push(
        failed.length === 1
          ? t("search.failedOne", { file: baseName(failed[0]) })
          : t("search.failedMany", { count: failed.length }),
      );
    say(parts.join(" "));
    searchNow();
  };
  const replaceAll = async () => {
    if (!found?.count || replacing) return;
    const ask = to
      ? found.more
        ? t("search.replaceFirstConfirm", { count: found.count, to })
        : t("search.replaceConfirm", { count: found.count, to })
      : found.more
        ? t("search.removeFirstConfirm", { count: found.count })
        : t("search.removeConfirm", { count: found.count });
    if (
      !(await askConfirm({
        ask,
        text: t("search.onDisk"),
        ok: to ? t("search.replaceOk") : t("common:actions.remove"),
        danger: true,
      }))
    )
      return;
    replace(found.groups.map((g) => ({ g, matches: g.matches })));
  };
  return { replacing, replace, replaceAll };
}
