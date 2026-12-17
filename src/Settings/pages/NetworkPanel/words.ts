// Settings → Other computers, the shapes and words its parts share: a test of an address, a server being written,
// which servers are on the network, and how a test's answer is said.
import type { TFunction } from "i18next";
import { placeOfServer, type ServerKind } from "../../../../shared/network";
import type { ServerView } from "../../../../shared/types";
import { formatNumber } from "../../../i18n/format";

export interface MachineModel {
  name: string;
  size?: number;
  params?: string;
  loaded?: boolean;
}
export interface Test {
  ok: boolean;
  kind?: ServerKind;
  baseUrl?: string;
  ms?: number;
  models: MachineModel[];
  error?: string;
  keyInTheOpen?: boolean;
}
/** A server being added or changed: what it speaks (or "auto": as a test finds), and whether it counts as on the network. */
export type Draft = ServerView & { apiKey?: string; speaks: ServerKind | "auto"; mine: boolean };

/** The servers on the person's network, as Settings lists them here (the rest stay under Online models). */
export const onNetwork = (s: ServerView) => placeOfServer(s) === "network";

/** A size in bytes, as GB. */
export const gb = (bytes: number) => formatNumber(bytes / 1024 ** 3, { maximumFractionDigits: 1 });

/** What a test (or a look at a computer's models) found, said in a line. */
export const testLine = (t: TFunction<"settings">, r: Test, name: string) =>
  r.ok
    ? t("network.test.ok", {
        count: r.models.length,
        kind: r.kind === "ollama" ? "Ollama" : t("network.speaks.openai"),
        ms: formatNumber(r.ms || 0),
      })
    : r.error === "the key was refused"
      ? t("network.test.keyRefused")
      : r.error === "something answered, but not a model server"
        ? t("network.test.notModels")
        : r.error === "That isn't an address."
          ? t("network.test.badAddress")
          : t("network.notAnswering", { name });
