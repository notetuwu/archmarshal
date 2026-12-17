// What the server says of a project's tests, shared by everything on the page that shows it: one entry per project and
// chat, asked again while something runs and only while someone shows it; and starting a run by hand.
import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { TestRun, TestsState } from "../../../shared/tests";
import { api, post } from "../../api";

type Entry = { state: TestsState | null; subs: Set<() => void>; timer: number; asking: boolean; again: boolean };
const entries = new Map<string, Entry>();
const keyOf = (project: string, chat = "") => `${project}|${chat}`;
const busy = (s: TestsState | null, chat?: string) =>
  !!s?.running || !!(chat && s?.runs.some((r) => r.state === "running"));

/** Asks again; while something runs, again in a moment. */
function load(project: string, chat = "") {
  const k = keyOf(project, chat),
    e = entries.get(k);
  if (!e) return;
  if (e.asking) {
    e.again = true;
    return;
  }
  e.asking = true;
  clearTimeout(e.timer);
  api<TestsState>(`/api/projects/${project}/tests${chat ? `?chat=${encodeURIComponent(chat)}` : ""}`)
    .then(
      (s) => {
        e.state = s;
        for (const f of e.subs) f();
      },
      () => {},
    )
    .finally(() => {
      e.asking = false;
      if (e.again) {
        e.again = false;
        load(project, chat);
        return;
      }
      if (e.subs.size && busy(e.state, chat)) e.timer = window.setTimeout(() => load(project, chat), 1200);
    });
}
/** Every view of a project's tests asks again (a run was started or stopped here). */
export function reloadTests(project: string) {
  for (const k of entries.keys()) if (k.startsWith(`${project}|`)) load(project, k.slice(project.length + 1));
}

/** A project's tests as the server has them (`chat`: with that chat's runs). `nudge`: asked again when it changes. */
export function useTests(project: string | undefined, chat?: string, nudge?: unknown): TestsState | null {
  const k = project ? keyOf(project, chat) : "";
  // (Asking again in a moment stops by itself once nobody shows it: see load.)
  const subscribe = useCallback(
    (f: () => void) => {
      if (!k) return () => {};
      let e = entries.get(k);
      if (!e) {
        e = { state: null, subs: new Set(), timer: 0, asking: false, again: false };
        entries.set(k, e);
      }
      e.subs.add(f);
      return () => {
        e!.subs.delete(f);
      };
    },
    [k],
  );
  const state = useSyncExternalStore(subscribe, () => (k ? (entries.get(k)?.state ?? null) : null));
  useEffect(() => {
    if (project) load(project, chat);
  }, [project, chat, nudge]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

/** Starts the project's tests by hand (one still running is replaced). */
export async function runTests(project: string) {
  try {
    await post<TestRun>(`/api/projects/${project}/tests`, {});
  } finally {
    reloadTests(project);
  }
}
