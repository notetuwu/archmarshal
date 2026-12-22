// Picking one of Strata's models that isn't running: Strata is started with it, then it's the chat's.
import type { ModelInfo } from "../../shared/types";
import { strataLook } from "../StrataStart";
import type { Ask } from "./MenuAsk";

export function useStrataStart(
  choose: (id: string) => void,
  setAsk: (ask: Ask | null) => void,
  setNote: (note: string) => void,
) {
  return async (m: ModelInfo, force: boolean) => {
    setNote("");
    try {
      const res = await fetch("/api/strata/use", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: m.id.slice(m.id.indexOf("::") + 2), force }),
      });
      const d = await res.json().catch(() => null);
      if (res.status === 409 && d?.busy) {
        setAsk({ kind: "switch", m });
        return;
      }
      if (!res.ok) throw new Error(d?.error || `${res.status} ${res.statusText}`);
      strataLook();
      choose(m.id);
    } catch (e) {
      setAsk(null);
      setNote((e as Error).message);
    }
  };
}
