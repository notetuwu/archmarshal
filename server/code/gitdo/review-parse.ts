// For a model's review: the diff numbered as the new version is, and the findings read back from its answer.
import type { ReviewFinding } from "../../../src/code/git-types";

/** A unified diff with every line numbered as it is in the new version (removed lines unnumbered), per file. */
export function numbered(diff: string): { file: string; text: string }[] {
  const out: { file: string; text: string }[] = [];
  let cur: { file: string; lines: string[] } | null = null,
    n = 0;
  const done = () => {
    if (cur) out.push({ file: cur.file, text: cur.lines.join("\n") });
  };
  for (const raw of diff.split("\n")) {
    const l = raw.replace(/\r$/, "");
    if (l.startsWith("diff --git ")) {
      done();
      cur = { file: "", lines: [] };
      continue;
    }
    if (!cur) continue;
    if (l.startsWith("+++ ")) {
      const p = l.slice(4).replace(/\t$/, "");
      if (p !== "/dev/null") cur.file = p.replace(/^b\//, "");
      cur.lines.unshift(`File: ${cur.file}`);
      continue;
    }
    if (l.startsWith("--- ")) {
      const p = l.slice(4).replace(/\t$/, "");
      if (p === "/dev/null") cur.lines.push("(a new file)");
      else cur.file ||= p.replace(/^a\//, "");
      continue;
    }
    if (/^(index |new file mode|deleted file mode|old mode|new mode|similarity index|rename from|rename to)/.test(l)) {
      if (l.startsWith("deleted file")) cur.lines.push("(the file is deleted)");
      continue;
    }
    if (l.startsWith("Binary files")) {
      cur.lines.push("(a binary file: not shown)");
      continue;
    }
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(l);
    if (h) {
      n = Number(h[1]);
      cur.lines.push(`@@${h[2] ? ` ${h[2].trim()}` : ""}`);
      continue;
    }
    if (l.startsWith("+")) cur.lines.push(`${String(n++).padStart(5)} +${l.slice(1)}`);
    else if (l.startsWith("-")) cur.lines.push(`      -${l.slice(1)}`);
    else if (l.startsWith(" ")) cur.lines.push(`${String(n++).padStart(5)}  ${l.slice(1)}`);
    else if (l.startsWith("\\")) continue;
  }
  done();
  // (A file whose head named no "+++" line, deleted or binary, takes its name from the "diff --git" line's.)
  return out.filter((f) => f.file);
}

const SEVERITY: Record<string, ReviewFinding["severity"]> = {
  high: "high",
  critical: "high",
  blocker: "high",
  error: "high",
  major: "high",
  bug: "high",
  medium: "medium",
  moderate: "medium",
  warning: "medium",
  low: "low",
  minor: "low",
  info: "low",
  nit: "low",
  suggestion: "low",
  note: "low",
};
/** The findings in a model's answer, when it gave the JSON asked for (in a fence, or with words around it, it's still
 *  found); null when there's none to read. */
export function findingsOf(answer: string): ReviewFinding[] | null {
  const t = answer.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const tries = [t, t.replace(/^```[\w-]*\s*\n?/, "").replace(/\n?```\s*$/, "")];
  const a = t.indexOf("{"),
    z = t.lastIndexOf("}");
  if (a >= 0 && z > a) tries.push(t.slice(a, z + 1));
  const a2 = t.indexOf("["),
    z2 = t.lastIndexOf("]");
  if (a2 >= 0 && z2 > a2) tries.push(t.slice(a2, z2 + 1));
  for (const s of tries) {
    let v: any;
    try {
      v = JSON.parse(s);
    } catch {
      continue;
    }
    const list = Array.isArray(v)
      ? v
      : Array.isArray(v?.findings)
        ? v.findings
        : Array.isArray(v?.issues)
          ? v.issues
          : null;
    if (!list) continue;
    const out: ReviewFinding[] = [];
    for (const f of list.slice(0, 50)) {
      if (!f || typeof f !== "object") continue;
      const issue = String(f.issue ?? f.message ?? f.problem ?? f.description ?? "").trim();
      if (!issue) continue;
      const line = Math.floor(Number(f.line ?? f.lineNumber ?? 0));
      out.push({
        file: String(f.file ?? f.path ?? "")
          .trim()
          .replace(/^[ab]\//, "")
          .replace(/^\.\//, ""),
        line: Number.isFinite(line) && line > 0 ? line : 0,
        severity:
          SEVERITY[
            String(f.severity ?? "")
              .toLowerCase()
              .trim()
          ] || "medium",
        issue: issue.slice(0, 800),
      });
    }
    const rank = { high: 0, medium: 1, low: 2 };
    return out.sort((x, y) => rank[x.severity] - rank[y.severity]);
  }
  return null;
}
