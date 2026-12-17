// The REST half of /api/term: the shells, the saved terminals (with a password kept for one), and the sessions.
import crypto from "node:crypto";
import { readSaved, savedFrom, writeSaved } from "./saved";
import { passwordIn, readSecrets, secretCache, storeSecret, writeSecrets } from "./secrets";
import { info, kill, sessions, start } from "./sessions";
import { Bad, shells } from "./shells";

export async function handleTerm(
  method: string,
  p: string,
  url: URL,
  b: any,
  reply: (status: number, body: unknown) => void,
): Promise<boolean> {
  try {
    if (p === "/api/term/shells" && method === "GET") {
      reply(200, { shells: shells().map(({ id, label }) => ({ id, label })) });
      return true;
    }
    if (p === "/api/term/secrets" && method === "GET") {
      reply(200, { ids: Object.keys(readSecrets()) });
      return true;
    }
    const secret = p.match(/^\/api\/term\/secrets\/([\w-]+)$/);
    if (secret && method === "DELETE") {
      const map = readSecrets();
      if (!map[secret[1]]) throw new Bad("No password is kept for that terminal.");
      delete map[secret[1]];
      secretCache.delete(secret[1]);
      writeSecrets(map);
      reply(200, { ok: true, ids: Object.keys(map) });
      return true;
    }
    if (p === "/api/term/saved" && method === "GET") {
      reply(200, { saved: readSaved() });
      return true;
    }
    if (p === "/api/term/saved" && method === "POST") {
      const list = readSaved(),
        s = savedFrom(b, crypto.randomUUID());
      if (list.some((e) => e.name === s.name)) throw new Bad(`A terminal is already saved as "${s.name}".`);
      const enc = await passwordIn(b);
      list.push(s);
      writeSaved(list);
      if (enc) storeSecret(s.id, enc, String(b.password));
      reply(200, { saved: list, ids: Object.keys(readSecrets()) });
      return true;
    }
    const one = p.match(/^\/api\/term\/saved\/([\w-]+)$/);
    if (one) {
      const list = readSaved(),
        i = list.findIndex((e) => e.id === one[1]);
      if (i < 0) throw new Bad("That saved terminal is gone.");
      if (method === "PATCH") {
        const next = savedFrom(b, list[i].id);
        if (list.some((e, j) => j !== i && e.name === next.name))
          throw new Bad(`A terminal is already saved as "${next.name}".`);
        const enc = await passwordIn(b);
        list[i] = next;
        writeSaved(list);
        if (enc) storeSecret(next.id, enc, String(b.password));
        reply(200, { saved: list, ids: Object.keys(readSecrets()) });
        return true;
      }
      if (method === "DELETE") {
        list.splice(i, 1);
        writeSaved(list);
        const map = readSecrets();
        if (map[one[1]]) {
          delete map[one[1]];
          secretCache.delete(one[1]);
          writeSecrets(map);
        }
        reply(200, { ok: true, ids: Object.keys(map) });
        return true;
      }
      return true;
    }
    if (p === "/api/term" && method === "GET") {
      reply(200, { sessions: [...sessions.values()].map(info) });
      return true;
    }
    if (p === "/api/term" && method === "POST") {
      reply(200, { session: info(start(b)) });
      return true;
    }
    const sess = p.match(/^\/api\/term\/([\w-]+)$/);
    // (A tab renamed: the session's title, which a chat names it by too.)
    if (sess && method === "PATCH") {
      const s = sessions.get(sess[1]);
      if (!s) throw new Bad("That terminal is gone.");
      const title =
        typeof b?.title === "string"
          ? b.title
              .replace(/[\u0000-\u001f]+/g, " ")
              .trim()
              .slice(0, 60)
          : "";
      if (!title) throw new Bad("Give the terminal a name.");
      s.title = title;
      reply(200, { session: info(s) });
      return true;
    }
    if (sess && method === "DELETE") {
      const s = sessions.get(sess[1]);
      if (!s) throw new Bad("That terminal is gone.");
      kill(s);
      reply(200, { ok: true });
      return true;
    }
    return false;
  } catch (e) {
    if (e instanceof Bad) {
      reply(400, { error: e.message });
      return true;
    }
    throw e;
  }
}
