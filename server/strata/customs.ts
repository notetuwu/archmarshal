// Builds of a model that others made, got from Hugging Face (strata-hf.ts) and kept in Archmarshal's data folder;
// and what to launch for any installed model's id.
import fs from "node:fs";
import path from "node:path";
import { DATA } from "../store";
import { catalog, FAMILY_TAGS } from "./catalog";

// ---- Builds others made (uncensored ones, say), got from Hugging Face (strata-hf.ts) -------------------------------------
/** A build of a model Strata runs that isn't in its catalog: its file here, and where it came from. Started with
 *  `--model-path` every time, so it doesn't matter how Strata itself lists it. Kept in Archmarshal's data folder. */
export interface Custom {
  label: string;
  repo: string;
  file: string;
  path: string;
  size: number;
}
const CUSTOM_FILE = path.join(DATA, "strata-custom.json");
export const customs = (): Custom[] => {
  try {
    const l = JSON.parse(fs.readFileSync(CUSTOM_FILE, "utf8"));
    return Array.isArray(l) ? l : [];
  } catch {
    return [];
  }
};
export const saveCustoms = (l: Custom[]) => fs.writeFileSync(CUSTOM_FILE, JSON.stringify(l, null, 1));
export const customOf = (id: string) => customs().find((c) => c.label.toLowerCase() === id.toLowerCase());
/** The name a build goes by: its repository's model name and its size ("qwen4-35b-a3b-heretic-iq3_m"). */
export const customLabel = (repo: string, quant: string) =>
  `${repo.split("/")[1].replace(/-gguf$/i, "")}-${quant}`
    .toLowerCase()
    .replace(/[^\w.-]+/g, "-")
    .slice(0, 60);

/** What to launch for an installed model's id: the catalog's family and size; without the catalog, the id taken
 *  apart by its family's tag (a size can have dashes of its own, "ud-q4_k_xl", so not just the id's last part). */

export async function specOf(id: string): Promise<{ family: string; model: string }> {
  const own = customOf(id);
  if (own) return { family: "", model: own.label };
  const low = id.toLowerCase(),
    m = (await catalog()).models.find((x) => x.id.toLowerCase() === low);
  if (m) return { family: m.family, model: m.model };
  const known = FAMILY_TAGS.find(([tag]) => low.startsWith(tag));
  return known ? { family: known[1], model: id.slice(known[0].length) } : { family: "qwen", model: id };
}
