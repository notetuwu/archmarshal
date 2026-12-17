// Downloading a model with Ollama in the background, keeping its progress in plain words.
import { lines } from "../ai";
import { errMsg, ollama } from "./common";

export interface Pull {
  name: string;
  status: string;
  total: number;
  completed: number;
  error?: string;
  done: boolean;
  started: number;
  abort: AbortController;
}
export const pulls = new Map<string, Pull>();
/** Ollama's steps in plain words ("pulling 797b70c4edf8" is a download). */
const friendly = (status = "") =>
  /^pulling manifest/.test(status)
    ? "Getting ready…"
    : /^pulling /.test(status)
      ? "Downloading…"
      : /^verifying/.test(status)
        ? "Checking the download…"
        : /^(writing|removing)/.test(status)
          ? "Finishing…"
          : status === "success"
            ? "Installed"
            : status;
export const pullView = (p: Pull) => ({
  name: p.name,
  status: p.status,
  total: p.total,
  completed: p.completed,
  error: p.error,
  done: p.done,
  started: p.started,
});

/** Downloads a model with Ollama, keeping its progress; it carries on when the settings are closed. */
export async function pull(name: string) {
  const p: Pull = {
    name,
    status: "Starting…",
    total: 0,
    completed: 0,
    done: false,
    started: Date.now(),
    abort: new AbortController(),
  };
  pulls.set(name, p);
  try {
    const res = await ollama("/api/pull", {
      method: "POST",
      body: JSON.stringify({ model: name, stream: true }),
      signal: p.abort.signal,
    });
    for await (const line of lines(res)) {
      const ev = JSON.parse(line);
      if (ev.error) throw new Error(ev.error);
      p.status = friendly(ev.status) || p.status;
      if (ev.total) {
        p.total = ev.total;
        p.completed = ev.completed || 0;
      }
    }
    p.status = "Installed";
    p.completed = p.total;
  } catch (e) {
    p.error = p.abort.signal.aborted ? "Cancelled" : errMsg(e).replace(/^Ollama: /, "");
  } finally {
    p.done = true;
    setTimeout(() => {
      if (pulls.get(name) === p) pulls.delete(name);
    }, 10 * 60_000).unref();
  }
}
