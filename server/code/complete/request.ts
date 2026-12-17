// What every way of asking shares: one suggestion asked for (a Job), the request itself, and the prompt for a chat.
import type { Provider } from "../../../shared/types";
import { MARK, SIZES, type Size } from "./settings";

// ---- Asking ----
export const auth = (p: Provider): Record<string, string> => (p.apiKey ? { Authorization: `Bearer ${p.apiKey}` } : {});
export async function failed(res: Response): Promise<string> {
  const body = await res.text().catch(() => "");
  try {
    const j = JSON.parse(body);
    const e = Array.isArray(j) ? j[0]?.error : j.error;
    return String(typeof e === "string" ? e : e?.message || body).slice(0, 300);
  } catch {
    return body.slice(0, 300) || `${res.status} ${res.statusText}`;
  }
}
export const post = (url: string, p: Provider, body: object, signal: AbortSignal) =>
  fetch(url, {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json", ...auth(p) },
    body: JSON.stringify(body),
  });

export interface Job {
  provider: Provider;
  model: string;
  name: string;
  language: string;
  before: string;
  after: string;
  size: Size;
  wake: boolean;
  signal: AbortSignal;
}

export function chatMessages(j: Job) {
  const system = `You are the code completion of an editor. The user sends a file with the marker ${MARK} where the cursor is. Answer with exactly the text that belongs at the marker, and nothing else: no explanation, no markdown fences, and nothing that already stands before or after the marker. ${SIZES[j.size].words} Keep the file's indentation and style. If nothing belongs there, answer with an empty message.`;
  return [
    { role: "system" as const, content: system },
    {
      role: "user" as const,
      content: `File: ${j.name}${j.language ? ` (${j.language})` : ""}\n\n${j.before}${MARK}${j.after}`,
    },
  ];
}
