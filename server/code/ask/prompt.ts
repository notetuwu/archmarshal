// What the model is told: the code a question is about, the file around it, and the turns so far.
import type { ModelMessage } from "../../../shared/types";
import { Bad, MAX } from "./common";

export const SYSTEM = `You answer quick questions about code, inline in the user's code editor, right under the code they asked about. Be brief and to the point: a few sentences or a short list. No preamble, don't repeat the question, no summary at the end. Use Markdown, and fenced code blocks with the language for code. When the user asks you to change, fix or rewrite the code they asked about, give the complete new version of exactly that code in one fenced block, with its indentation as in the file and nothing left out, so it can replace that code as it is; then at most two sentences on what changed. Don't rewrite the code when the question doesn't ask for a change.`;

export const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").slice(0, max) : "");
export const num = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) >= 1 ? Math.floor(Number(v)) : 1);
/** A fence that the text in it can't end early. */
export const fence = (s: string) => {
  let f = "```";
  while (s.includes(f)) f += "`";
  return f;
};
export const block = (lang: string, s: string) => {
  const f = fence(s);
  return `${f}${lang}\n${s}\n${f}`;
};
export const linesOf = (from: number, to: number) => (from === to ? `line ${from}` : `lines ${from}–${to}`);

export interface About {
  path: string;
  root?: string;
  rel?: string;
  language: string;
  from: number;
  to: number;
  kind: string;
  name: string;
  code: string;
}
export function aboutOf(b: any): About {
  if (typeof b?.path !== "string" || !b.path || typeof b?.code !== "string")
    throw new Bad(400, "A question needs the code it's about and its file's name.");
  const from = num(b.lines?.from),
    to = Math.max(from, num(b.lines?.to));
  return {
    path: b.path.slice(0, 400),
    root: typeof b.root === "string" ? b.root : undefined,
    rel: typeof b.rel === "string" ? b.rel : undefined,
    language: str(b.language, 40).replace(/[^\w+#.-]/g, ""),
    from,
    to,
    kind: b.kind === "function" || b.kind === "line" ? b.kind : "selection",
    name: str(b.name, 80).replace(/\s+/g, " "),
    code: str(b.code, MAX.code),
  };
}

/** The first message: the file, the code the questions are about, the file around it, then the first question. */
export function contextOf(a: About, b: any, question: string): string {
  const lang = a.language.toLowerCase(),
    where = linesOf(a.from, a.to);
  const what =
    a.kind === "function"
      ? `the function ${a.name ? `${a.name} ` : ""}(${where})`
      : a.kind === "line"
        ? where
        : `the code I selected (${where})`;
  const before = str(b.before, MAX.before * 2).slice(-MAX.before),
    after = str(b.after, MAX.after * 2).slice(0, MAX.after);
  const beforeFrom = num(b.beforeFrom),
    afterFrom = num(b.afterFrom);
  return [
    `I'm looking at ${a.rel || a.path}${a.language ? ` (${a.language})` : ""}. My question is about ${what}:`,
    block(lang, a.code),
    before.trim() ? `For context, the file before it (lines ${beforeFrom}–${a.from - 1}):\n${block(lang, before)}` : "",
    after.trim()
      ? `And after it (lines ${afterFrom}–${afterFrom + after.split("\n").length - 1}):\n${block(lang, after)}`
      : "",
    `My question: ${question}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}
export function messagesOf(a: About, b: any): ModelMessage[] {
  const question = str(b?.question, MAX.q).trim();
  if (!question) throw new Bad(400, "Type a question first.");
  const turns: { q: string; a: string }[] = (Array.isArray(b?.turns) ? b.turns : [])
    .slice(-MAX.turns)
    .map((t: any) => ({ q: str(t?.q, MAX.q).trim(), a: str(t?.a, MAX.a).trim() }))
    .filter((t: { q: string; a: string }) => t.q && t.a);
  const out: ModelMessage[] = [{ role: "system", content: SYSTEM }];
  // (The code goes with the first question, as it is now: it may have changed since, by an answer put in.)
  turns.forEach((t, i) => {
    out.push({ role: "user", content: i === 0 ? contextOf(a, b, t.q) : t.q }, { role: "assistant", content: t.a });
  });
  out.push({ role: "user", content: turns.length ? question : contextOf(a, b, question) });
  return out;
}
