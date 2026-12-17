// Updates as the whole page sees them, the trip planner's way: one state for the bar at the top (UpdateBar.tsx) and
// Settings → Updates (UpdatesPage.tsx). It asks the server a little after the page opens, every 30 minutes and when the
// window comes back after a while (the server asks GitHub at most once an hour). Installing is followed here, not in a
// view: the download's progress, then the wait for the new version, and the reload into it, wherever the person is.
import { useSyncExternalStore } from "react";
import type { UpdateState } from "../shared/update";
import { api, post, put } from "./api";

/** "idle"; installing it ("busy", the server's status says how far); the server is gone and the new version is awaited
 *  ("restarting"); it didn't come back ("slow"). */
export type Follow = "idle" | "busy" | "restarting" | "slow";
interface Now {
  state: UpdateState | null;
  follow: Follow;
  checking: boolean;
  error: string;
  dismissed: string;
}

const DISMISSED = "archmarshal-update-dismissed";
let now: Now = {
  state: null,
  follow: "idle",
  checking: false,
  error: "",
  dismissed: localStorage.getItem(DISMISSED) || "",
};
const listeners = new Set<() => void>();
const set = (change: Partial<Now>) => {
  now = { ...now, ...change };
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useUpdates = () => useSyncExternalStore(subscribe, () => now);

const busyPhase = (s: UpdateState | null) => s?.status.phase === "downloading" || s?.status.phase === "installing";

/** Asks the server where things stand (it asks GitHub when an hour has gone by). */
export async function refreshUpdates() {
  try {
    const s = await api<UpdateState>("/api/update");
    set({ state: s, error: "" });
    // (An update started elsewhere, or before the page was reloaded: followed here too.)
    if (busyPhase(s) && now.follow === "idle") void follow();
  } catch (e) {
    set({ error: (e as Error).message });
  }
}

/** Check now (Settings → Updates). */
export async function checkNow() {
  set({ checking: true });
  try {
    set({ state: await post<UpdateState>("/api/update/check", {}), error: "" });
  } catch (e) {
    set({ error: (e as Error).message });
  } finally {
    set({ checking: false });
  }
}

export async function setAuto(auto: boolean) {
  try {
    set({ state: await put<UpdateState>("/api/update/auto", { auto }) });
  } catch (e) {
    set({ error: (e as Error).message });
  }
}

/** Later: this version's bar stays away; the next version's comes. */
export function dismiss(version: string) {
  localStorage.setItem(DISMISSED, version);
  set({ dismissed: version });
}

/** What's new after an update was shown. */
export function seenNews() {
  if (!now.state?.updatedFrom) return;
  set({ state: { ...now.state, updatedFrom: undefined } });
  post("/api/update/seen", {}).catch(() => {});
}

/** Update now: downloads and installs it, then waits for the new version and reloads into it. */
export async function installUpdate() {
  if (now.follow !== "idle") return;
  set({ error: "" });
  try {
    set({ state: await post<UpdateState>("/api/update/install", {}) });
  } catch (e) {
    set({ error: (e as Error).message });
    return;
  }
  await follow();
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The download's progress while the server is there; then (the server gone, or already back as the new version) the
 *  wait for the new version, four minutes at most. */
async function follow() {
  const from = now.state?.version || "";
  set({ follow: "busy" });
  for (;;) {
    let s: UpdateState | null = null;
    try {
      s = await api<UpdateState>("/api/update");
    } catch {
      /* restarting */
    }
    if (s && s.version !== from) {
      location.reload();
      return;
    }
    if (!s || s.status.phase === "installing") break;
    set({ state: s });
    if (s.status.phase === "error" || s.status.phase === "idle") {
      set({ follow: "idle" });
      return;
    }
    await sleep(600);
  }
  set({ follow: "restarting" });
  for (let i = 0; i < 240; i++) {
    await sleep(1000);
    try {
      const s = await api<UpdateState>("/api/update");
      if (s.version !== from) {
        location.reload();
        return;
      }
      // (The version before, started again because the new one couldn't be put in place: it says why.)
      if (s.status.phase === "error") {
        set({ state: s, follow: "idle" });
        return;
      }
    } catch {
      /* not back yet */
    }
  }
  set({ follow: "slow" });
}

// A little after the page opens (so it doesn't compete with loading it), every 30 minutes, and when the window comes back.
let lastCheck = 0;
const checkSoon = () => {
  lastCheck = Date.now();
  void refreshUpdates();
};
setTimeout(checkSoon, 3000);
setInterval(() => {
  if (now.follow === "idle") checkSoon();
}, 30 * 60e3);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && now.follow === "idle" && Date.now() - lastCheck > 30 * 60e3)
    checkSoon();
});
