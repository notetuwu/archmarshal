// What Basalt is doing and what there is to run, as the server says it (GET /api/basalt): looked at while somebody
// shows it (Basalt's settings page, the model menu).
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";

export interface BasaltStatus {
  state: "off" | "starting" | "running" | "stopping" | "failed";
  /** The pack served or being started, by its name. */
  model: string;
  error: string;
  /** How far a load is, when Basalt says. */
  percent: number | null;
  /** The context the running one was started with. */
  context: number;
  busy: boolean;
  /** Its address is this computer: it's started and stopped from here. */
  managed: boolean;
  /** Why it can't be started ("" when it can). */
  problem: "" | "elsewhere" | "noFolder" | "noProgram" | "noPacks";
  packs: { name: string; path: string; size: number }[];
  stopsAt: number;
}

/** The status, looked at every second and a half while `on`; and a way to look at once. */
export function useBasalt(on: boolean) {
  const [status, setStatus] = useState<BasaltStatus | null>(null);
  const look = useCallback(
    () =>
      api<BasaltStatus>("/api/basalt")
        .then(setStatus)
        .catch(() => {}),
    [],
  );
  useEffect(() => {
    if (!on) return;
    void look();
    const timer = setInterval(look, 1500);
    return () => clearInterval(timer);
  }, [on, look]);
  return { status, look };
}

/** Start, stop or restart. `busy`: a model is answering, so it's asked first (again with force). */
export async function basaltAct(path: "start" | "stop", body: object = {}): Promise<{ busy: boolean }> {
  const res = await fetch(`/api/basalt/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const d = await res.json().catch(() => null);
  if (res.status === 409 && d?.busy) return { busy: true };
  if (!res.ok) throw new Error(d?.error || `${res.status} ${res.statusText}`);
  return { busy: false };
}
