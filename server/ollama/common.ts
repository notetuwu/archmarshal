// What the parts of the Ollama manager share: its address, asking it, its install command and how an install goes.
import { readSettings } from "../store";

export const url = () => readSettings().ai.ollamaUrl;
/** The address was pointed at another computer: nothing here installs, starts or sizes it for this graphics card. */
export const remote = () => !/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(url());
export const UA = "portal (local model manager)";
export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const ollama = async (p: string, init?: RequestInit, ms = 4000) => {
  const res = await fetch(`${url()}${p}`, { ...init, signal: init?.signal || AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`Ollama: ${(await res.text()).slice(0, 200)}`);
  return res;
};

/** The install command ollama.com shows for this system. */
export const INSTALL_COMMAND =
  process.platform === "win32"
    ? "irm https://ollama.com/install.ps1 | iex"
    : "curl -fsSL https://ollama.com/install.sh | sh";
export const install = {
  phase: "idle" as "idle" | "running" | "done" | "error",
  log: [] as string[],
  error: "",
  started: 0,
};
