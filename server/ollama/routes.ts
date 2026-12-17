// /api/ollama…: installed and running, installing and updating it, the library, downloads, deleting a model.
import { url, remote, errMsg, ollama, INSTALL_COMMAND, install } from "./common";
import { installOllama } from "./install";
import { ollamaInstalled, running, type GpuInfo, gpuInfo } from "./program";
import { pulls, pullView, pull } from "./pulls";
import { searchLibrary, libraryTags, recommend } from "./recommend";
import { ensureOllama, ollamaUpdate } from "./update";

type Send = (status: number, body: unknown) => void;
/** /api/ollama…: see the top of the file. `body` is the request's JSON (null for a GET). */
export async function handleOllama(method: string, p: string, query: URLSearchParams, body: any, send: Send) {
  const name = String(body?.name || "").trim();
  if (method === "GET" && p === "/api/ollama/update") return send(200, await ollamaUpdate.status());
  if (method === "POST" && p === "/api/ollama/update/check") return send(200, await ollamaUpdate.status(true));
  if (method === "POST" && p === "/api/ollama/update") {
    const why = await ollamaUpdate.start();
    return why ? send(409, { error: why }) : send(202, { ok: true });
  }
  if (method !== "GET" && ollamaUpdate.running()) return send(409, { error: "Ollama is being updated." });
  if (method === "GET" && p === "/api/ollama") {
    const far = remote();
    // (The page doesn't wait for an update: it only looks.)
    const up = far
      ? await fetch(`${url()}/api/tags`, { signal: AbortSignal.timeout(6000) }).then(
          (r) => r.ok,
          () => false,
        )
      : ollamaUpdate.running()
        ? await running()
        : await ensureOllama();
    const [version, tags, ps, gpu] = (await Promise.all([
      up
        ? ollama("/api/version")
            .then((r) => r.json())
            .then((j: any) => String(j.version || ""))
            .catch(() => "")
        : "",
      up
        ? ollama("/api/tags")
            .then((r) => r.json())
            .catch(() => ({ models: [] }))
        : { models: [] },
      up
        ? ollama("/api/ps")
            .then((r) => r.json())
            .catch(() => ({ models: [] }))
        : { models: [] },
      far ? null : gpuInfo(),
    ])) as [string, any, any, GpuInfo | null];
    const loaded = new Set((ps.models || []).map((m: any) => m.name));
    return send(200, {
      installed: far ? up : ollamaInstalled() || up,
      running: up,
      version,
      gpu,
      url: url(),
      remote: far,
      models: (tags.models || [])
        .map((m: any) => ({
          name: m.name,
          size: m.size,
          params: m.details?.parameter_size || "",
          quant: m.details?.quantization_level || "",
          loaded: loaded.has(m.name),
        }))
        .sort((a: any, b: any) => a.name.localeCompare(b.name)),
      pulls: [...pulls.values()].map(pullView),
      install: { ...install, command: INSTALL_COMMAND, canRun: process.platform === "win32" },
    });
  }
  if (p === "/api/ollama/install" && method === "POST") {
    if (remote()) return send(409, { error: "Ollama's address is another computer. Install Ollama there." });
    if (process.platform !== "win32") return send(400, { error: `Run this in a terminal: ${INSTALL_COMMAND}` });
    installOllama();
    return send(200, { ...install, command: INSTALL_COMMAND, canRun: true });
  }
  // Started by hand (for when Settings says it doesn't start by itself).
  if (p === "/api/ollama/start" && method === "POST") {
    if (remote()) return send(409, { error: "Ollama's address is another computer. Start Ollama there." });
    return (await ensureOllama(true))
      ? send(200, { ok: true })
      : send(409, {
          error: ollamaInstalled()
            ? "Ollama didn't answer after it was started. Try again in a moment."
            : "Ollama isn't installed here.",
        });
  }
  if (method === "GET" && p === "/api/ollama/library") {
    try {
      return send(
        200,
        await searchLibrary(
          String(query.get("q") || "").slice(0, 60),
          String(query.get("cap") || "").replace(/[^a-z]/g, ""),
        ),
      );
    } catch (e) {
      return send(502, { error: errMsg(e) });
    }
  }
  if (method === "GET" && p === "/api/ollama/tags") {
    const model = String(query.get("model") || "");
    if (!/^[\w.\-/]{1,80}$/.test(model)) return send(400, { error: "That isn't a model name." });
    try {
      return send(200, await libraryTags(model));
    } catch (e) {
      return send(502, { error: errMsg(e) });
    }
  }
  if (method === "GET" && p === "/api/ollama/recommend") {
    const gpu = remote() ? null : await gpuInfo();
    if (!gpu) return send(200, { gpu: null, models: [] });
    try {
      return send(200, { gpu, models: await recommend(gpu.memGb, gpu.unified) });
    } catch (e) {
      return send(502, { error: errMsg(e) });
    }
  }
  // Model names as Ollama writes them: "qwen3.5:9b", "library/model:tag", "hf.co/user/repo:Q4_K_M".
  if (!/^[\w.\-/:]{1,120}$/.test(name)) return send(400, { error: "That isn't a model name." });
  if (method === "POST" && p === "/api/ollama/pull") {
    if (!(await ensureOllama(true))) return send(409, { error: "Ollama isn't running. Install or start it first." });
    const now = pulls.get(name);
    if (!now || now.done) pull(name);
    return send(202, pullView(pulls.get(name)!));
  }
  if (method === "POST" && p === "/api/ollama/cancel") {
    pulls.get(name)?.abort.abort();
    return send(200, { ok: true });
  }
  if (method === "DELETE" && p === "/api/ollama/model") {
    try {
      await ollama("/api/delete", { method: "DELETE", body: JSON.stringify({ model: name }) }, 20000);
      return send(200, { ok: true });
    } catch (e) {
      return send(500, { error: errMsg(e) });
    }
  }
  send(404, { error: "Not found" });
}
