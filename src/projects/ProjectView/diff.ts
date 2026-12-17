// What a chat changed in its separate copy, as the server tells it (Diff), and its patch read into files and lines.
import i18n from "i18next";

export interface Diff {
  files: { path: string; git: "M" | "A" | "D"; added: number; removed: number }[];
  patch: string;
}

/** A patch (git's unified diff) as its files, each with its lines: kept, added, removed, numbered as in the new file
 *  (removed lines as in the old). */
export function filesOf(patch: string) {
  const files: { path: string; rows: { kind: "same" | "add" | "del" | "skip"; text: string; no: string }[] }[] = [];
  let cur: (typeof files)[number] | null = null,
    o = 0,
    n = 0;
  for (const line of patch.split("\n")) {
    if (line.startsWith("diff --git ")) {
      cur = { path: (/ b\/(.+)$/.exec(line)?.[1] || line.slice(11)).trim(), rows: [] };
      files.push(cur);
      continue;
    }
    if (!cur) continue;
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(line);
    if (hunk) {
      o = +hunk[1];
      n = +hunk[2];
      if (cur.rows.length) cur.rows.push({ kind: "skip", text: hunk[3].trim(), no: "" });
      continue;
    }
    if (/^(---|\+\+\+|index |new file|deleted file|similarity|rename |old mode|new mode|Binary |\\ )/.test(line)) {
      if (line.startsWith("Binary ")) cur.rows.push({ kind: "skip", text: i18n.t("projects:changes.binary"), no: "" });
      continue;
    }
    if (line.startsWith("+")) cur.rows.push({ kind: "add", text: line.slice(1), no: String(n++) });
    else if (line.startsWith("-")) cur.rows.push({ kind: "del", text: line.slice(1), no: String(o++) });
    else if (line.startsWith(" ")) {
      cur.rows.push({ kind: "same", text: line.slice(1), no: String(n++) });
      o++;
    }
  }
  return files;
}
