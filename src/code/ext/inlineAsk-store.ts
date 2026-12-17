// The small question box in the text (inlineAsk.tsx): talking to the server's side of it (server/code/ask.ts), the
// model it asks (remembered in the browser), and the list of models. Nothing of the editor is loaded by this file.
import type { ModelList } from "../../../shared/types";
import { api, post } from "../../api";

const AT = "/api/code/x/ask";
const KEY = "portal-ask-model";

/** The model the box asks: the one picked last in it ("" for none yet). */
export function askModelId(): string {
  try {
    return localStorage.getItem(KEY) || "";
  } catch {
    return "";
  }
}
export function setAskModelId(id: string) {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* storage blocked */
  }
}

/** The models there are, read again each time a box opens (a server may have started meanwhile). */
let models: ModelList | null = null;
export const modelsNow = () => models;
export async function loadModels(): Promise<ModelList> {
  models = await api<ModelList>("/api/models");
  return models;
}

/** What the server is told about the code and the conversation. */
export interface AskReq {
  model: string;
  /** The file as the code view names it; its folder and its path there (none for a file that isn't in one). */
  path: string;
  root?: string;
  rel?: string;
  language: string;
  /** What it's about: its lines (from 1), how it was chosen, a function's name, and its text. */
  lines: { from: number; to: number };
  kind: "selection" | "line" | "function";
  name?: string;
  code: string;
  /** Some of the file before and after it, and the line each starts at. */
  before: string;
  beforeFrom: number;
  after: string;
  afterFrom: number;
  /** The questions asked so far and their answers, then the new question. */
  turns: { q: string; a: string }[];
  question: string;
}
/** Starts an answer; says its id. Throws with the reason in plain words. */
export async function startAsk(req: AskReq): Promise<string> {
  return (await post<{ id: string }>(AT, req)).id;
}
/** What came of the answer since `at` characters: waits a while on the server for more. */
export function pollAsk(id: string, at: number, signal: AbortSignal) {
  return api<{ text: string; at: number; done: boolean; thinking?: boolean; error?: string }>(
    `${AT}/${encodeURIComponent(id)}?at=${at}`,
    { signal },
  );
}
/** Stops an answer (the box was closed, or Stop pressed). */
export function stopAsk(id: string) {
  fetch(`${AT}/${encodeURIComponent(id)}/stop`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
    keepalive: true,
  }).catch(() => {});
}
/** The conversation becomes a chat (of the project the folder is, else an ordinary one): its id, and its project. */
export function toChat(
  req: Omit<AskReq, "question" | "before" | "after" | "beforeFrom" | "afterFrom"> & {
    turns: { q: string; a: string; model: string }[];
  },
) {
  return post<{ chatId: string; project?: string }>(`${AT}/chat`, req);
}
