// Ollama's page, what its parts share: the models it has, the downloads going on, whether a size fits the card, and
// the actions (each says what went wrong in the page's note).
import i18n from "i18next";
import { post } from "../../../api";
import { formatNumber } from "../../../i18n/format";
import type { Info } from "./types";

/** A size in bytes, as the page says it (GB, whole above 10). */
export const gb = (bytes: number) =>
  i18n.t("settings:strata.gb", {
    size: formatNumber(bytes / 1024 ** 3, {
      minimumFractionDigits: bytes > 10 * 1024 ** 3 ? 0 : 1,
      maximumFractionDigits: bytes > 10 * 1024 ** 3 ? 0 : 1,
    }),
  });

/** Runs one of the page's actions: the note cleared, the work done, the lists read again. */
export type Act = (work: () => Promise<unknown>) => Promise<void>;

export function ollamaState(info: Info, act: Act) {
  const have = new Set(info.models.map((m) => m.name));
  const pullOf = (name: string) => info.pulls.find((p) => p.name === name);
  const pull = (name: string) => act(() => post("/api/ollama/pull", { name }));
  const fits = (sizeGb: number) =>
    !info.gpu || sizeGb + Math.max(2.5, sizeGb * 0.15) <= (info.gpu.unified ? info.gpu.memGb * 0.65 : info.gpu.memGb);
  return { info, have, pullOf, act, pull, fits };
}
/** What the page's parts are given: the state, and what can be done. */
export type Ollama = ReturnType<typeof ollamaState>;
