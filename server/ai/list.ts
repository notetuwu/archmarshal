// The models of every source together, for the model menu: services' lists kept a few minutes, other computers not
// waited for long, and each source with a note of how it stands.
import type { CloudId, ModelInfo, ModelList, Provider, Source } from "../../shared/types";
import { readSettings } from "../store";
import { modelsOf } from "./models";
import { CLOUD, KNOWN_LOCAL, providers } from "./providers";

// The services' lists change rarely and cost a request each: kept a few minutes (per key). Local servers are asked
// every time, so a model just installed or a server just started shows at once. Other computers are asked every time
// too, but the menu doesn't wait long for one: what it listed last is used meanwhile (marked stale), and the answer,
// when it comes, is kept for next time.
const listed = new Map<string, { at: number; models: ModelInfo[]; ms?: number }>();
const asking = new Map<string, Promise<ModelInfo[]>>();
const failed = new Map<string, { at: number; error: string }>();
/** How long the list waits for another computer before it goes on with what that one listed last. */
export const NETWORK_MENU_MS = 2500;

/** One computer's models, asked once at a time; kept when they come, whoever is still waiting. */
function askNetwork(p: Provider, key: string): Promise<ModelInfo[]> {
  const now = asking.get(key);
  if (now) return now;
  const started = Date.now();
  const job = modelsOf(p)
    .then(
      (models) => {
        listed.set(key, { at: Date.now(), models, ms: Date.now() - started });
        failed.delete(key);
        return models;
      },
      (e) => {
        failed.set(key, { at: Date.now(), error: String((e as Error)?.message || e) });
        throw e;
      },
    )
    .finally(() => asking.delete(key));
  asking.set(key, job);
  return job;
}

const UNREACHABLE = /abort|timeout|fetch failed|ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|ENETUNREACH|ECONNRESET/i;
function noteOf(p: Provider, msg: string): string {
  if (UNREACHABLE.test(msg))
    return p.place === "here" ? "not running" : p.place === "network" ? "not answering" : "not reachable";
  return /^40[13]/.test(msg) ? "the key was refused" : msg.slice(0, 140);
}

export async function listModels(): Promise<ModelList> {
  const out: ModelList = { models: [], sources: [] };
  const ai = readSettings().ai;
  await Promise.all(
    providers().map(async (p) => {
      const group: Source["group"] =
        p.cloud || p.kind === "claude"
          ? "cloud"
          : p.id === "ollama" || p.id === "strata" || KNOWN_LOCAL.some(([id]) => id === p.id)
            ? "local"
            : p.place === "network"
              ? "network"
              : "server";
      const source: Source = { id: p.id, name: p.name, group, url: p.baseUrl, models: 0, note: "" };
      const key = `${p.id}|${p.baseUrl}|${(p.apiKey || "").slice(-8)}`,
        hit = listed.get(key);
      try {
        let models: ModelInfo[];
        if (p.place === "network") {
          const job = askNetwork(p, key);
          const got = await Promise.race([
            job.then(
              (m) => ({ m }),
              (e) => ({ e }),
            ),
            new Promise<null>((r) => setTimeout(r, NETWORK_MENU_MS, null)),
          ]);
          if (got && "m" in got) {
            models = got.m;
            source.ms = listed.get(key)?.ms;
          } else if (got) throw got.e;
          else if (hit) {
            models = hit.models;
            source.stale = true;
          } else {
            const last = failed.get(key);
            throw new Error(last ? last.error : "timeout");
          }
        } else {
          models = !p.local && hit && Date.now() - hit.at < 5 * 60_000 ? hit.models : await modelsOf(p);
          if (!p.local) listed.set(key, { at: Date.now(), models });
        }
        out.models.push(...models);
        // (Strata's installed models are listed while it serves none: it's "not running" all the same.)
        const asleep = p.id === "strata" && models.length > 0 && models.every((m) => m.starts);
        source.models = asleep ? 0 : models.length;
        if (!models.length) source.note = "running, no models yet";
        if (asleep) source.note = "not running";
      } catch (e) {
        source.note = noteOf(p, String((e as Error)?.message || e));
      }
      out.sources.push(source);
    }),
  );
  // Services without a key are listed too, so the page can say what's there to set up.
  for (const id of Object.keys(CLOUD) as CloudId[])
    if (!ai.keys[id])
      out.sources.push({ id, name: CLOUD[id].name, group: "cloud", url: CLOUD[id].baseUrl, models: 0, note: "no key" });
  // The person's own come first (this computer, then their other ones), then Claude's, then the other services, Google last.
  const rank = (p: Provider) =>
    p.place === "here"
      ? 0
      : p.place === "network"
        ? 1
        : p.kind === "claude"
          ? 2
          : p.cloud === "anthropic"
            ? 3
            : p.cloud === "gemini"
              ? 5
              : 4;
  const order = providers()
    .sort((a, b) => rank(a) - rank(b))
    .map((p) => p.id);
  // (Claude Code's models stay in the order it lists them: its default and newest first.)
  out.models.sort(
    (a, b) =>
      order.indexOf(a.providerId) - order.indexOf(b.providerId) ||
      (a.providerId === "claude-code" ? 0 : a.name.localeCompare(b.name)),
  );
  // (The full order built once, not twice for every comparison.)
  const sourceOrder = [...order, ...Object.keys(CLOUD)];
  out.sources.sort((a, b) => sourceOrder.indexOf(a.id) - sourceOrder.indexOf(b.id));
  return out;
}
