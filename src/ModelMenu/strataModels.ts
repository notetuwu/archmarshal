// Which of Strata's models in the model menu run, sleep (picking one starts it) or are being got or started now.
import type { ModelInfo } from "../../shared/types";
import type { StrataNow } from "../StrataStart";

export function strataModels(strata: StrataNow | null) {
  const served = strata ? strata.serving.map((s) => s.toLowerCase()) : null;
  /** The model being got or started now. */
  const coming =
    strata && (strata.state === "starting" || strata.state === "downloading" || strata.state === "paused")
      ? strata.model.toLowerCase()
      : "";
  const nameIn = (m: ModelInfo) => m.id.slice(m.id.indexOf("::") + 2).toLowerCase();
  /** One of Strata's installed models that isn't the one running: picking it starts it. */
  const asleep = (m: ModelInfo) =>
    m.providerId === "strata" && (m.starts || m.running) && (served ? !served.includes(nameIn(m)) : !!m.starts);
  const runs = (m: ModelInfo) => m.providerId === "strata" && (m.starts || m.running) && !asleep(m);
  return { coming, nameIn, asleep, runs };
}
