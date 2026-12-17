// Strata's page, the words of its numbers: context sizes as people say them, and how a model suits this computer.
import i18n from "i18next";
import type { Model } from "./types";

/** A context size as people say it: 131072 is "128k". */
export const kTokens = (n: number) =>
  n >= 1048576 && n % 1048576 === 0 ? `${n / 1048576}M` : `${Math.round(n / 1024)}k`;

/** Two model names are the same, whatever their case. */
export const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
// (The patterns, built once: "12 to 16 GB graphics card", "20+ GiB cards"; and "card of 32 GB or more".)
const noun = "(?:graphics cards?|cards?|GPUs?)",
  gb = "\\s*Gi?B";
const SIZE_FIRST = new RegExp(`(\\d+)(\\+)?(?:\\s*(?:to|-|–)\\s*(\\d+))?${gb}\\s+${noun}(\\s+or more)?`, "i"),
  CARD_FIRST = new RegExp(`${noun} (?:of|with) (\\d+)()()${gb}(\\s+or more)?`, "i");
/** The graphics card a model's description says it is made for, in GB: "for a 12 to 16 GB graphics card", "for a card
 *  of 32 GB or more", "on 20+ GiB cards", "an NVIDIA card with 16 GB or more". max is Infinity for "or more". null
 *  when the description names none. */
function madeFor(about: string): { min: number; max: number } | null {
  const m = about.match(SIZE_FIRST) || about.match(CARD_FIRST);
  // ("16% slower than Q2_0 on 12 GB cards" compares; it doesn't say what the model is made for.)
  if (!m || /\bthan\b[^;.]*$/i.test(about.slice(0, m.index))) return null;
  const min = Number(m[1]);
  return { min, max: m[2] || m[4] ? Infinity : Number(m[3]) || min };
}
/** How a model suits this computer, and whether that's a warning. Strata's own "fits" only means the model runs here,
 *  with whatever the graphics card can't hold kept in RAM (slower): so this goes by the card the model was made for,
 *  and without one says only that it runs. */
export function fitOf(m: Model, cardGb: number): [text: string, warn: boolean] {
  if (m.fit === "disk") return [i18n.t("settings:strata.fit.disk"), true];
  const card = madeFor(m.about);
  if (card && cardGb && card.min > cardGb) return [i18n.t("settings:strata.fit.bigger", { size: card.min }), true];
  if (m.fit === "tight") return [i18n.t("settings:strata.fit.tight"), true];
  if (m.fit === "slower") return [i18n.t("settings:strata.fit.slower"), true];
  if (m.fit !== "fits") return [m.fitWords, !!m.fitWords];
  return [
    card && cardGb
      ? card.max >= cardGb
        ? i18n.t("settings:strata.fit.madeFor")
        : i18n.t("settings:strata.fit.fits")
      : i18n.t("settings:strata.fit.runs"),
    false,
  ];
}
