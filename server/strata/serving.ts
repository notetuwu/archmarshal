// What Strata serves and has: whether it answers, the model it serves, its version, the models set up here, and
// whether it's in use.
import { runStates } from "../runs";
import { jsonOf, strata, strataBin, strataUrl } from "./cli";
import { cache } from "./state";

// ---- What it serves, and what it has ----------------------------------------------------------------------------------

export const up = () =>
  fetch(`${strataUrl()}/health`, { signal: AbortSignal.timeout(800) }).then(
    (r) => r.ok,
    () => false,
  );
/** What Strata's /health says: it answers as soon as its server is up, while the model is still being read onto the
 *  card, and says so (`loaded` false; its /v1/models lists the model only once it's loaded). null: nothing answers. */
export const health = () =>
  fetch(`${strataUrl()}/health`, { signal: AbortSignal.timeout(800) })
    .then(
      (r) => (r.ok ? r.json() : null),
      () => null,
    )
    .then(
      (d: any) => (d && typeof d === "object" ? { model: String(d.model || ""), loaded: d.loaded !== false } : null),
      () => null,
    );
/** Whether Strata is installed here, and whether it serves a model now. */
export const strataState = async () => ({ installed: !!strataBin(), running: await up() });
/** The names of the model being served (its /v1/models). */
export const serving = (ms = 1500) =>
  fetch(`${strataUrl()}/v1/models`, { signal: AbortSignal.timeout(ms) })
    .then((r) => r.json())
    .then(
      (d: any) => (Array.isArray(d?.data) ? d.data.map((m: any) => String(m.id)) : []),
      () => [] as string[],
    );

export async function strataVersion(): Promise<string> {
  // ("strata 0.2.29 (build 0.1.78; python 3.12.15 at …)": the first number is Strata's own.)
  if (cache.version === null && strataBin())
    cache.version = (await strata(["--version"], 15_000)).out.match(/\d+\.\d+\.\d+/)?.[0] || "";
  return cache.version || "";
}

export interface Installed {
  id: string;
  problem: string;
  /** The folder its run config is in (Strata's list says where each model was set up). */ dir: string;
}

/** The models set up on this computer (Strata is asked at most every 20 seconds: its command takes a moment to start). */
export async function installedModels(): Promise<Installed[]> {
  if (!strataBin()) return [];
  if (cache.installed && Date.now() - cache.installed.at < 20_000) return cache.installed.models;
  const d = jsonOf((await strata(["models", "list", "--installed", "--output", "json"])).out);
  const list: any[] = Array.isArray(d?.models) ? d.models : Array.isArray(d?.result?.models) ? d.result.models : [];
  const models = list
    .filter((m) => m?.id && m.component_status !== "retired")
    .map((m) => ({
      id: String(m.id),
      problem: m.component_status === "invalid" ? String(m.error || "its settings can't be read").slice(0, 200) : "",
      dir: String(m.install_dir || d?.install_dir || ""),
    }));
  cache.installed = { at: Date.now(), models };
  return models;
}

/** What Strata says it's doing (its /metrics): whether it's answering or has something waiting, and when it last
 *  answered anybody, whoever asked (this app's chats, code mode, the trip planner). null: it doesn't answer. */
export async function strataUse(): Promise<{ busy: boolean; last: number } | null> {
  const m: any = await fetch(`${strataUrl()}/metrics`, { signal: AbortSignal.timeout(1500) }).then(
    (r) => (r.ok ? r.json() : null),
    () => null,
  );
  if (!m || typeof m !== "object") return null;
  return {
    busy: String(m.live?.state || "idle") !== "idle" || Number(m.live?.queued) > 0,
    last: Math.round(Number(m.requests?.[0]?.time) * 1000) || 0,
  };
}
/** A turn of one of this app's chats is under way with a Strata model (it may be between two requests). */
export const chatsAtWork = () =>
  runStates().some(
    (r) => (r.state === "working" || r.state === "waiting") && (!r.model || r.model.startsWith("strata::")),
  );
