// Basalt's part of the model menu: which of its packs run, start when picked or are loading, and starting and stopping
// one (asked first when a model is answering somebody).
import { useEffect, useState } from "react";
import type { ModelInfo, ModelList } from "../../shared/types";
import { basaltAct, useBasalt } from "../basalt";

export interface BasaltAsk {
  path: "start" | "stop";
  body: object;
  /** The model the chat takes once it's done. */
  then?: string;
}

const nameOf = (m: ModelInfo) => m.id.slice(m.id.indexOf("::") + 2);

export function useBasaltMenu(open: boolean, models: ModelList, choose: (id: string) => void) {
  const has = models.models.some((m) => m.providerId === "basalt");
  const { status, look } = useBasalt(open && has);
  const [ask, setAsk] = useState<BasaltAsk | null>(null);
  const [note, setNote] = useState("");
  useEffect(() => {
    if (open) return;
    setAsk(null);
    setNote("");
  }, [open]);

  const mine = (m: ModelInfo) => m.providerId === "basalt";
  const served = (m: ModelInfo) =>
    status ? status.state === "running" && status.model === nameOf(m) : !!m.running && mine(m);
  const coming = (m: ModelInfo) => mine(m) && status?.state === "starting" && status.model === nameOf(m);
  /** One of its packs that isn't loaded: picking it starts it. */
  const asleep = (m: ModelInfo) => mine(m) && !served(m) && !coming(m);
  const run = async (a: BasaltAsk, force = false) => {
    setNote("");
    setAsk(null);
    try {
      const { busy } = await basaltAct(a.path, { ...a.body, force });
      if (busy) setAsk(a);
      else if (a.then) choose(a.then);
    } catch (e) {
      setNote((e as Error).message);
    }
    void look();
  };
  return {
    status,
    ask,
    note,
    run,
    cancel: () => setAsk(null),
    asleep,
    runs: (m: ModelInfo) => mine(m) && served(m),
    coming,
    start: (m: ModelInfo) => run({ path: "start", body: { model: nameOf(m) }, then: m.id }),
  };
}
export type BasaltMenu = ReturnType<typeof useBasaltMenu>;
