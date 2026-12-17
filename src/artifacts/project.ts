// The chat's project, read out of the answers' Markdown: every named code block is a file, every edit block changes
// one. Nothing is stored: it is read again each time (only the text part being written, thanks to `seen`).
import { linesOf } from "../CodeBlock";
import type { EditDone, Project, ProjectFile } from "./host";
import { baseOf, edited, endOf, fileId, isPage, named, FENCE_START } from "./names";

/** What a piece of Markdown does to the project, in the order it's written: a named code block is a file, an edit
 *  block changes one. (The Markdown reader gives the same blocks as they are drawn; this goes over the text once
 *  more, so the whole chat's files are known at once.) */
export type Op = { file: ProjectFile } | { edit: string; text: string; writing: boolean };
function opsIn(source: string, live: boolean): Op[] {
  const lines = source.split("\n"),
    found: Op[] = [];
  for (let i = 0; i < lines.length; i++) {
    const start = FENCE_START.exec(lines[i]);
    if (!start || (start[2][0] === "`" && start[3].includes("`"))) continue;
    const mark = start[2],
      body: string[] = [];
    let at = i + 1,
      closed = false;
    for (; at < lines.length; at++) {
      const end = /^[ \t>]*(`{3,}|~{3,})\s*$/.exec(lines[at]);
      if (end && end[1][0] === mark[0] && end[1].length >= mark.length) {
        closed = true;
        break;
      }
      body.push(lines[at].startsWith(start[1]) ? lines[at].slice(start[1].length) : lines[at].trimStart());
    }
    const info = start[3].trim(),
      word = info.split(/\s+/)[0] || "",
      meta = info.slice(word.length).trim(),
      text = body.join("\n"),
      writing = live && !closed;
    const edit = edited(word, meta);
    if (edit) found.push({ edit, text, writing });
    else {
      const { lang, file } = named(word, meta, () => {
        let b = i - 1;
        while (b >= 0 && !lines[b].trim()) b--;
        return b >= 0 ? lines[b] : "";
      });
      if (file) found.push({ file: { id: fileId(file), name: file, lang: lang || endOf(file), text, writing } });
    }
    i = at;
  }
  return found;
}

/** The changes of an edit block: each a text to find and what to put in its place. Only whole ones (a change that
 *  is still being written isn't made yet). */
function changesIn(text: string) {
  const changes: { find: string; put: string }[] = [];
  let find: string[] | null = null,
    put: string[] | null = null;
  for (const line of text.split("\n")) {
    if (/^<{5,9} ?SEARCH\s*$/.test(line)) {
      find = [];
      put = null;
    } else if (find && !put && /^={5,9}\s*$/.test(line)) put = [];
    else if (find && put && /^>{5,9} ?REPLACE\s*$/.test(line)) {
      changes.push({ find: find.join("\n"), put: put.join("\n") });
      find = put = null;
    } else if (put) put.push(line);
    else if (find) find.push(line);
  }
  return changes;
}

/** One change made to a file's text (undefined: there's no such file): the first place the text to find is at,
 *  exactly, or else with the ends of lines not counting. Nothing to find: the text is added at the end, or makes
 *  the file. Null when the text to find isn't there. */
function changed(
  text: string | undefined,
  c: { find: string; put: string },
): { text: string; from: number; lines: number } | null {
  if (!c.find.trim()) {
    const before = text ? (text.endsWith("\n") ? text : `${text}\n`) : "";
    return { text: before + c.put, from: before ? before.split("\n").length - 1 : 0, lines: linesOf(c.put) };
  }
  if (text === undefined) return null;
  const at = text.indexOf(c.find);
  if (at >= 0) {
    // (Lines taken away leave no empty line behind.)
    const after = text.slice(at + c.find.length);
    return {
      text: text.slice(0, at) + c.put + (!c.put && after.startsWith("\n") ? after.slice(1) : after),
      from: text.slice(0, at).split("\n").length - 1,
      lines: linesOf(c.put),
    };
  }
  const lines = text.split(/\r?\n/),
    want = c.find.split(/\r?\n/).map((l) => l.trimEnd());
  for (let i = 0; i + want.length <= lines.length; i++) {
    if (!want.every((w, j) => lines[i + j].trimEnd() === w)) continue;
    const put = c.put ? c.put.split(/\r?\n/) : [];
    lines.splice(i, want.length, ...put);
    return { text: lines.join("\n"), from: i, lines: put.length };
  }
  return null;
}

const rank = (f: ProjectFile) =>
  baseOf(f.id) === "index.html" || baseOf(f.id) === "index.htm" ? (f.id.includes("/") ? 1 : 0) : isPage(f) ? 2 : 3;

/** The chat's project: every named code block of every answer, the latest block of a name being the file, and every
 *  edit made to it after. `seen` keeps what each text part gave, so only the part being written is read again. */
export function projectOf(
  messages: { role: string; live?: boolean; parts?: { type: string; text?: string }[] }[],
  seen: Map<string, { text: string; live: boolean; ops: Op[] }>,
): Project {
  const byId = new Map<string, ProjectFile>(),
    count: number[] = [],
    edits: EditDone[] = [];
  messages.forEach((m, i) => {
    if (m.role !== "assistant") return;
    const here = new Set<string>(),
      parts = m.parts || [];
    parts.forEach((p, j) => {
      if (p.type !== "text" || typeof p.text !== "string") return;
      const key = `${i}.${j}`,
        live = !!m.live && j === parts.length - 1;
      let had = seen.get(key);
      if (!had || had.text !== p.text || had.live !== live)
        seen.set(key, (had = { text: p.text, live, ops: opsIn(p.text, live) }));
      for (const op of had.ops) {
        if ("file" in op) {
          byId.set(op.file.id, op.file);
          here.add(op.file.id);
          continue;
        }
        const id = fileId(op.edit),
          was = byId.get(id),
          changes = changesIn(op.text),
          marks: [number, number][] = [];
        let text = was?.text,
          failed = 0;
        for (const c of changes) {
          const now = changed(text, c);
          if (now) {
            text = now.text;
            marks.push([now.from, now.lines]);
          } else failed++;
        }
        if (text !== undefined && text !== was?.text)
          byId.set(id, { id, name: was?.name || op.edit, lang: was?.lang || endOf(op.edit), text, writing: false });
        edits.push({ part: key, text: op.text, id, total: changes.length, failed, marks, writing: op.writing });
      }
    });
    count[i] = here.size;
  });
  return {
    files: [...byId.values()].sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id)),
    edits,
    named: count,
  };
}
