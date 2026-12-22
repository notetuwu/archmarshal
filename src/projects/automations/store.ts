// What the server says of a project's automations, shared by everything on the page that shows them: asked again now
// and then while someone shows it (they start by themselves), more often while one runs. And changing them.
import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { Automation, AutomationDraft, AutomationsState } from "../../../shared/automations";
import { api, post, put } from "../../api";

const entries = new Map<string, { state: AutomationsState | null; subs: Set<() => void>; timer: number }>();

async function load(project: string) {
  const e = entries.get(project);
  if (!e) return;
  clearTimeout(e.timer);
  if (!document.hidden) {
    try {
      const s = await api<AutomationsState>(`/api/projects/${project}/automations`);
      if (JSON.stringify(s) !== JSON.stringify(e.state)) {
        e.state = s;
        for (const f of e.subs) f();
      }
    } catch {
      /* asked again in a moment */
    }
  }
  clearTimeout(e.timer);
  const busy = e.state?.last.some((r) => r.state === "running");
  if (e.subs.size) e.timer = window.setTimeout(() => load(project), busy ? 1000 : 5000);
}

/** A project's automations as the server has them (null: not known yet). */
export function useAutomationsState(project: string): AutomationsState | null {
  const subscribe = useCallback(
    (f: () => void) => {
      let e = entries.get(project);
      if (!e) entries.set(project, (e = { state: null, subs: new Set(), timer: 0 }));
      e.subs.add(f);
      return () => {
        e.subs.delete(f);
        if (!e.subs.size) clearTimeout(e.timer);
      };
    },
    [project],
  );
  const state = useSyncExternalStore(subscribe, () => entries.get(project)?.state ?? null);
  useEffect(() => void load(project), [project]);
  return state;
}

const at = (project: string, id = "") => `/api/projects/${project}/automations${id && `/${id}`}`;
/** Changes something, then asks what's there now. */
async function change<T>(project: string, what: Promise<T>) {
  try {
    return await what;
  } finally {
    await load(project);
  }
}
export const saveAutomation = (project: string, { id, ...a }: AutomationDraft) =>
  change(project, id ? put<Automation>(at(project, id), a) : post<Automation>(at(project), a));
export const switchAutomation = (project: string, id: string, on: boolean) =>
  change(project, api<Automation>(at(project, id), { method: "PATCH", body: JSON.stringify({ on }) }));
export const deleteAutomation = (project: string, id: string) =>
  change(project, api(at(project, id), { method: "DELETE" }));
export const runAutomation = (project: string, id: string) => change(project, post(`${at(project, id)}/run`, {}));
export const stopAutomation = (project: string, id: string) => change(project, post(`${at(project, id)}/stop`, {}));
