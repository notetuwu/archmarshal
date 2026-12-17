// Settings → Local models → Other computers: model servers on the person's other computers (a Raspberry Pi with
// Ollama, a desktop with llama.cpp's server or LM Studio). They're kept in ai.servers like any server added by hand,
// with what they speak (`kind`); this finds out what answers at an address typed loosely ("raspberrypi.local",
// "192.168.1.50:11434"), how fast, and which models it has (an Ollama's sizes and which are loaded, when it says).
// Nothing here starts, installs or downloads anything on that computer. Keys stay on this server: the page sends one
// it typed, or the id of a saved server whose key is used; none is ever sent back.
import { baseFor, keyInTheOpen, looseAddress, placeOfUrl, type ServerKind } from "../shared/network";
import { readSettings } from "./store";

/** How long a computer on the network may take to answer a test: a Raspberry Pi can be slow. */
export const TEST_MS = 8000;

export interface MachineModel {
  name: string;
  size?: number;
  params?: string;
  loaded?: boolean;
}
export interface TestResult {
  ok: boolean;
  kind?: ServerKind;
  baseUrl?: string;
  place?: ReturnType<typeof placeOfUrl>;
  ms?: number;
  models: MachineModel[];
  error?: string;
  keyInTheOpen?: boolean;
}

const auth = (key?: string): Record<string, string> => (key ? { Authorization: `Bearer ${key}` } : {});
async function getJson(url: string, key: string | undefined, ms: number): Promise<any> {
  const res = await fetch(url, { headers: auth(key), signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

const ollamaModels = (tags: any, ps: any): MachineModel[] => {
  const loaded = new Set(
    (Array.isArray(ps?.models) ? ps.models : []).map((m: any) => String(m?.name || m?.model || "")),
  );
  return (Array.isArray(tags?.models) ? tags.models : [])
    .filter((m: any) => m?.name && !/embed/i.test(m.name))
    .map((m: any) => ({
      name: String(m.name),
      ...(m.size ? { size: Number(m.size) } : {}),
      ...(m.details?.parameter_size ? { params: String(m.details.parameter_size) } : {}),
      loaded: loaded.has(String(m.name)),
    }));
};
const openAiModels = (d: any): MachineModel[] =>
  (Array.isArray(d?.data) ? d.data : [])
    .map((m: any) => ({ name: String(m?.id || "") }))
    .filter((m: MachineModel) => m.name);

/** What answers at an address: Ollama (its /api/tags) or the OpenAI API (/v1/models), how fast, and its models.
 *  `kind` given: only that is tried. */
export async function testMachine(
  typed: string,
  kind: ServerKind | "auto",
  key?: string,
  ms = TEST_MS,
): Promise<TestResult> {
  const at = looseAddress(typed);
  if (!at) return { ok: false, models: [], error: "That isn't an address." };
  const ollamaBase = baseFor("ollama", at),
    openBase = baseFor("openai", at);
  const started = Date.now();
  const tryOllama =
    kind === "openai" ? Promise.reject(new Error("skipped")) : getJson(`${ollamaBase}/api/tags`, key, ms);
  const tryOpen = kind === "ollama" ? Promise.reject(new Error("skipped")) : getJson(`${openBase}/models`, key, ms);
  const [o, a] = await Promise.allSettled([
    tryOllama.then((d) => ({ d, ms: Date.now() - started })),
    tryOpen.then((d) => ({ d, ms: Date.now() - started })),
  ]);
  // (Ollama answers the OpenAI API too: when its own does, it's Ollama.)
  if (o.status === "fulfilled" && Array.isArray(o.value.d?.models)) {
    const ps = await getJson(`${ollamaBase}/api/ps`, key, ms).catch(() => null);
    return {
      ok: true,
      kind: "ollama",
      baseUrl: ollamaBase,
      place: placeOfUrl(ollamaBase),
      ms: o.value.ms,
      models: ollamaModels(o.value.d, ps),
      keyInTheOpen: keyInTheOpen(ollamaBase, !!key),
    };
  }
  if (a.status === "fulfilled" && Array.isArray(a.value.d?.data)) {
    return {
      ok: true,
      kind: "openai",
      baseUrl: openBase,
      place: placeOfUrl(openBase),
      ms: a.value.ms,
      models: openAiModels(a.value.d),
      keyInTheOpen: keyInTheOpen(openBase, !!key),
    };
  }
  const why = [o, a]
    .map((r) => (r.status === "rejected" ? String((r.reason as Error)?.message || r.reason) : ""))
    .filter((m) => m && m !== "skipped");
  const refused = why.some((m) => /^40[13]/.test(m));
  return {
    ok: false,
    models: [],
    error: refused
      ? "the key was refused"
      : why.some((m) => /^\d{3}$/.test(m))
        ? "something answered, but not a model server"
        : "not answering",
    keyInTheOpen: keyInTheOpen(openBase, !!key),
  };
}

type Send = (status: number, body: unknown) => void;
/** /api/machines/test: what answers at an address (POST { address, kind, apiKey?, id? }). /api/machines/<id>: a
 *  saved one's models now. */
export async function handleMachines(method: string, p: string, body: any, send: Send) {
  const servers = readSettings().ai.servers;
  if (method === "POST" && p === "/api/machines/test") {
    const kind: ServerKind | "auto" = body?.kind === "ollama" || body?.kind === "openai" ? body.kind : "auto";
    const typedKey =
      typeof body?.apiKey === "string" && body.apiKey.trim() ? body.apiKey.trim().slice(0, 400) : undefined;
    const saved = servers.find((s) => s.id === body?.id);
    return send(200, await testMachine(String(body?.address || "").slice(0, 300), kind, typedKey ?? saved?.apiKey));
  }
  const id = p.slice("/api/machines/".length);
  const s = servers.find((x) => x.id === id);
  if (method === "GET" && s) {
    const r = await testMachine(s.baseUrl, s.kind || "openai", s.apiKey);
    return send(200, r);
  }
  send(404, { error: "Not found" });
}
