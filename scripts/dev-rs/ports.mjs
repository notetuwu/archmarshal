// What scripts/dev-rs.mjs sets up before starting anything, as scripts/dev.mjs does: free ports (on 127.0.0.1 and ::1
// both, see dev.mjs for why), Vite's notes of dev servers that are gone, and the dev copy's own data folder.
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

export const root = path.resolve(import.meta.dirname, "..", "..");

const canListen = (port, host) =>
  new Promise((resolve) => {
    const s = net.createServer();
    // (No IPv6 on this computer: nothing can hold the port there either.)
    s.once("error", (e) => resolve(e.code === "EADDRNOTAVAIL" || e.code === "EAFNOSUPPORT"));
    s.listen(port, host, () => s.close(() => resolve(true)));
  });
export async function free(from, taken = []) {
  for (let port = from; port < from + 500; port++) {
    if (!taken.includes(port) && (await canListen(port, "127.0.0.1")) && (await canListen(port, "::1"))) return port;
  }
  throw new Error(`No free port from ${from} on.`);
}

/** Vite refuses to start beside a dev server it has a note of (node_modules/.vite/lock): notes whose address doesn't
 *  answer are old, left by one ended without its say, and are removed. */
export async function clearViteLocks() {
  const locks = path.join(root, "node_modules", ".vite", "lock");
  for (const name of fs.existsSync(locks) ? fs.readdirSync(locks) : []) {
    const file = path.join(locks, name);
    try {
      const url = JSON.parse(fs.readFileSync(file, "utf8")).urls?.local?.[0];
      const alive = url
        ? await fetch(url, { signal: AbortSignal.timeout(1500) }).then(
            () => true,
            () => false,
          )
        : true;
      if (!alive) fs.rmSync(file, { force: true });
    } catch {
      /* not a note of Vite's: left as it is */
    }
  }
}

/** The dev copy's data (data-dev/, or PORTAL_DATA=…), started from data/'s settings without starting model servers. */
export function devData() {
  const dataDev = process.env.PORTAL_DATA || path.join(root, "data-dev");
  if (!fs.existsSync(path.join(dataDev, "settings.json")) && fs.existsSync(path.join(root, "data", "settings.json"))) {
    fs.mkdirSync(dataDev, { recursive: true });
    const settings = JSON.parse(fs.readFileSync(path.join(root, "data", "settings.json"), "utf8"));
    settings.ai = { ...settings.ai, autoStart: { ollama: false, strata: false }, strataIdle: 0 };
    fs.writeFileSync(path.join(dataDev, "settings.json"), JSON.stringify(settings, null, 2));
    for (const file of ["google.json"])
      if (fs.existsSync(path.join(root, "data", file)))
        fs.copyFileSync(path.join(root, "data", file), path.join(dataDev, file));
    console.log(`Data for this dev copy: ${dataDev} (started from data/'s settings)`);
  }
  return dataDev;
}
