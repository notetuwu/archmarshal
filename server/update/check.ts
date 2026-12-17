// Is there a newer release on GitHub: asked hourly when the automatic check is on, on Check now at most once a minute,
// and the state Settings → Updates shows.
import fs from "node:fs";
import { compareVersions, type UpdateInfo, type UpdateState, type UpdateStatus } from "../../shared/update";
import { PACKAGED, VERSION } from "../desktop";
import { auto, FAILED, REPO, suffix, UA, updatedFrom, updateMode } from "./kept";

const EVERY = 3600e3,
  MANUAL_GAP = 60e3;
let info: UpdateInfo | null = null,
  error = "",
  asked = 0,
  etag = "",
  lastBody: any = null,
  waitUntil = 0;
let inFlight: Promise<UpdateInfo | null> | null = null;
export const status: UpdateStatus = { phase: "idle", received: 0, total: 0 };
// (The last update didn't go in: this is the version before, started again. Said once, in Settings → Updates.)
try {
  const why = fs
    .readFileSync(FAILED, "utf8")
    .replace(/^\uFEFF/, "")
    .trim();
  fs.rmSync(FAILED, { force: true });
  Object.assign(status, {
    phase: "error",
    error: `it couldn't be put in place (${why.slice(0, 300)}), so this version was started again. See logs/update.log.`,
  });
} catch {
  /* none */
}

export const updateState = (): UpdateState => ({
  version: VERSION,
  packaged: PACKAGED,
  mode: updateMode(),
  info,
  error,
  auto: auto(),
  status,
  waitUntil,
  ...(updatedFrom ? { updatedFrom } : {}),
});

/** The latest release; `force` (Check now) asks unless it did a minute ago, otherwise the answer of the last hour is kept. */
export function checkForUpdate(force = false): Promise<UpdateInfo | null> {
  if (!PACKAGED) return Promise.resolve(null);
  const now = Date.now();
  if (now < waitUntil || (force ? now - asked < MANUAL_GAP : (info && now - info.checkedAt < EVERY) || !auto()))
    return Promise.resolve(info);
  return (inFlight ??= ask().finally(() => {
    inFlight = null;
  }));
}

async function ask(): Promise<UpdateInfo | null> {
  asked = Date.now();
  try {
    // ("Nothing changed" answers to the ETag aren't counted against GitHub's limit for this connection.)
    // (ARCHMARSHAL_UPDATE_URL: somewhere else to ask, for trying an update against a release made up on this computer.)
    const res = await fetch(
      process.env.ARCHMARSHAL_UPDATE_URL || `https://api.github.com/repos/${REPO}/releases/latest`,
      {
        headers: {
          "User-Agent": UA,
          Accept: "application/vnd.github+json",
          ...(etag && lastBody ? { "If-None-Match": etag } : {}),
        },
        signal: AbortSignal.timeout(10000),
      },
    );
    if (res.status === 403 || res.status === 429) {
      const reset = Number(res.headers.get("x-ratelimit-reset")) * 1000;
      waitUntil = reset > Date.now() ? reset : Date.now() + 3600e3;
      throw new Error("GitHub asked to wait (too many requests from this connection). It's asked again later.");
    }
    if (res.status === 404) throw new Error("There's no release on GitHub yet.");
    let rel = lastBody;
    if (res.status !== 304) {
      if (!res.ok) throw new Error(`GitHub answered HTTP ${res.status}.`);
      rel = await res.json();
      etag = res.headers.get("etag") || "";
      lastBody = rel;
    }
    const latest = String(rel.tag_name || "").replace(/^v/, ""),
      mode = updateMode(),
      end = suffix(mode);
    const a = end ? (rel.assets || []).find((x: any) => String(x.name).endsWith(end)) : null;
    info = {
      current: VERSION,
      latest,
      newer: !!latest && compareVersions(latest, VERSION) > 0,
      notesUrl: rel.html_url,
      mode: a ? mode : "manual",
      ...(a
        ? {
            asset: {
              name: a.name,
              url: a.browser_download_url,
              size: a.size,
              sha256: String(a.digest || "").replace(/^sha256:/, "") || undefined,
            },
          }
        : {}),
      checkedAt: Date.now(),
    };
    error = "";
    return info;
  } catch (e) {
    error = (e as Error).name === "TimeoutError" ? "GitHub didn't answer. Are you online?" : (e as Error).message;
    return info;
  }
}
