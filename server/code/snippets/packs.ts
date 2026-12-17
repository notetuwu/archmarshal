// Installing a snippet pack, switching one on or off, and removing one.
import fs from "node:fs";
import { Bad, writeJson } from "./common";
import { lookAt } from "./look";
import { MAX_SNIPPET_BYTES } from "./registry";
import { extra, packPath, readState, STATE, type PackMeta } from "./state";

export async function install(id: string) {
  const { look, files } = await lookAt(id);
  if (!files.length)
    throw new Bad(
      400,
      `${look.title} has no snippets in it that can be read: it's listed under Snippets, but it's something else. Nothing was installed.`,
    );
  writeJson(packPath(id), files, MAX_SNIPPET_BYTES * 2);
  const state = readState();
  const meta: PackMeta = {
    id,
    title: look.title,
    publisher: look.publisher,
    version: look.version,
    description: look.description,
    on: true,
    installedAt: Date.now(),
    files: look.files,
  };
  state.packs = [...state.packs.filter((p) => p.id !== id), meta];
  writeJson(STATE, state);
  return extra(state);
}
export function switchPack(body: any) {
  const state = readState(),
    p = state.packs.find((x) => x.id === body?.id);
  if (!p) throw new Bad(404, "That snippet pack isn't installed.");
  p.on = !!body.on;
  writeJson(STATE, state);
  return extra(state);
}
export function remove(id: string | null) {
  const state = readState();
  if (!id || !state.packs.some((p) => p.id === id)) throw new Bad(404, "That snippet pack isn't installed.");
  state.packs = state.packs.filter((p) => p.id !== id);
  writeJson(STATE, state);
  try {
    fs.rmSync(packPath(id), { force: true });
  } catch {
    /* it's no longer listed, which is what counts */
  }
  return extra(state);
}
