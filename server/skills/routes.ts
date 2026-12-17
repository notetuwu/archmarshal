// /api/skills and below: the skills here, the places and the directory, reading, getting, removing, switching.
import fs from "node:fs";
import { browse, describe, lookup } from "./directory";
import { catalog } from "./find";
import { HEADERS, raw, tree } from "./github";
import { install, installListed } from "./install";
import { installedSkills, skillDir, skillText, skillFile } from "./installed";
import { DEFAULT_SOURCE, readState, writeState, parseSource } from "./state";

type Send = (status: number, body: unknown) => void;
export async function handleSkills(method: string, p: string, query: URLSearchParams, body: any, send: Send) {
  const view = () => ({ skills: installedSkills(), sources: readState().sources, defaultSource: DEFAULT_SOURCE });
  try {
    if (method === "GET" && p === "/api/skills") return send(200, view());
    if (method === "GET" && p === "/api/skills/catalog")
      return send(200, await catalog(query.get("source") || DEFAULT_SOURCE, query.has("fresh")));
    // The directory: its skills for some words (none: the most installed), and what one says it is for.
    if (method === "GET" && p === "/api/skills/browse")
      return send(200, { skills: await browse(query.get("q") || "") });
    // Reading one, before or after getting it: an installed skill's SKILL.md or another of its files (?id=, ?file=);
    // a listed one's SKILL.md, from its repository (?source= with ?skillId= or ?path=).
    if (method === "GET" && p === "/api/skills/read") {
      const id = query.get("id") || "",
        file = query.get("file") || "SKILL.md";
      if (id) {
        const got = skillText(id),
          text = skillFile(id, file);
        if (!got || text === null)
          return send(404, { error: "That file can't be read here (it may be a picture or a font)." });
        return send(200, { text: text.slice(0, 400_000), file, files: ["SKILL.md", ...got.files] });
      }
      const source = query.get("source") || "",
        src = parseSource(source);
      if (!src) return send(400, { error: "No such place." });
      let text = "",
        dir = query.get("path");
      if (dir !== null) {
        const res = await fetch(raw(src, "HEAD", dir ? `${dir}/SKILL.md` : "SKILL.md"), {
          headers: { "User-Agent": HEADERS["User-Agent"] },
          signal: AbortSignal.timeout(15_000),
        });
        text = res.ok ? await res.text() : "";
      } else {
        const found = await lookup(source, query.get("skillId") || "");
        text = found.text;
        dir = found.dir;
      }
      if (!text)
        return send(404, { error: "Its SKILL.md couldn't be read from its repository right now. Its page shows it." });
      return send(200, {
        text: text.slice(0, 400_000),
        file: "SKILL.md",
        files: ["SKILL.md"],
        link: `https://github.com/${src.owner}/${src.repo}/tree/HEAD/${dir}`,
      });
    }
    if (method === "GET" && p === "/api/skills/describe")
      return send(200, { description: await describe(query.get("source") || "", query.get("id") || "") });
    if (method === "POST" && p === "/api/skills/install") {
      // (From the directory: by its name there. From a repository's own list: by its folder.)
      if (typeof body?.skillId === "string") await installListed(String(body?.source || ""), body.skillId);
      else await install(String(body?.source || ""), String(body?.path || ""));
      return send(200, view());
    }
    if (method === "POST" && p === "/api/skills/remove") {
      const dir = skillDir(String(body?.id || ""));
      if (!dir) return send(404, { error: "No such skill." });
      fs.rmSync(dir, { recursive: true, force: true });
      return send(200, view());
    }
    if (method === "POST" && p === "/api/skills/enable") {
      const id = String(body?.id || ""),
        s = readState();
      if (!skillDir(id)) return send(404, { error: "No such skill." });
      writeState({ ...s, off: body?.on === false ? [...new Set([...s.off, id])] : s.off.filter((x) => x !== id) });
      return send(200, view());
    }
    if (method === "POST" && p === "/api/skills/sources") {
      const s = readState();
      if (typeof body?.add === "string") {
        const src = parseSource(body.add);
        if (!src) return send(400, { error: "Give a GitHub repository: owner/name, or its address." });
        const key = `${src.owner}/${src.repo}`;
        // (Asked now, so a place with no skills, or that doesn't exist, isn't added.)
        const found = await tree(key, true);
        if (!found.skills.length) return send(400, { error: `${key} has no skills (no folder with a SKILL.md).` });
        writeState({ ...s, sources: [...new Set([...s.sources, key])] });
      } else if (typeof body?.remove === "string" && body.remove !== DEFAULT_SOURCE)
        writeState({ ...s, sources: s.sources.filter((x) => x !== body.remove) });
      return send(200, view());
    }
    send(404, { error: "Not found" });
  } catch (e) {
    send(502, { error: (e as Error).message });
  }
}
