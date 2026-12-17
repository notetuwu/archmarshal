// What's too private to hand out: the disk the system is on, which is never a drive (Drive's store.ts), and the files
// and folders programs keep sign-ins in, which no guest gets whatever is shared (server/share/store.ts's neverShared).
// It can't know every private folder: the share dialog says so too.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const WIN = process.platform === "win32";

/** The disk the system is on: "C:\" as a rule on Windows (wherever Windows is), "/" on a Mac and on Linux. */
export const SYSTEM_DISK = WIN ? path.parse(process.env.SystemRoot || "C:\\Windows").root : "/";
/** A Mac shows the same disk at these as well. */
const ALSO = process.platform === "darwin" ? ["/System", "/System/Volumes", "/System/Volumes/Data"] : [];
const number = (p: string) => {
  try {
    const st = fs.statSync(p, { bigint: true });
    return st.ino ? `${st.dev}:${st.ino}` : "";
  } catch {
    return "";
  }
};

/** Whether a path is the system's whole disk, by whatever name it's reached (a link to it, "\\?\C:\"). */
export function isSystemDisk(p: string): boolean {
  const full = path.resolve(p),
    same = (a: string, b: string) => (WIN ? a.toLowerCase() === b.toLowerCase() : a === b);
  if ([SYSTEM_DISK, ...ALSO].some((d) => same(full, d))) return true;
  const n = number(full);
  return !!n && [SYSTEM_DISK, ...ALSO].some((d) => number(d) === n);
}

/** Names programs keep keys, passwords and sign-ins under, wherever they are: a drive isn't shared from inside one. (Inside
 *  what's shared, isPrivate goes further.) */
const SECRETS =
  /^(\.(ssh|aws|azure|gnupg|kube|docker|claude|codex|gemini|config|local|password-store|mozilla|thunderbird)|\.(npmrc|pypirc|netrc|git-credentials|pgpass)|_netrc|\.\w+_history|\.env(\.(?!example$|sample$|template$).+)?|id_(rsa|dsa|ecdsa|ed25519)(\.pub)?)$/i;
const library = process.platform === "darwin" ? path.join(os.homedir(), "Library") : "";

/** Files that hold a key, passwords or a sign-in, by their name or ending ("server.key", "prod.env", "id_ed25519_work"). */
const KEYS =
  /^(id_(rsa|dsa|ecdsa|ed25519)(_sk)?([._ -].*)?|_netrc|wallet\.dat|credentials(\.(json|ya?ml|toml|ini|csv))?|secrets?\.(json|ya?ml|toml|ini|txt)|(client_secret|service[_-]?account).*\.json|.*\.tfstate(\.backup)?|.*\.(env|pem|ppk|pfx|p12|jks|keystore|bks|kdbx?|ovpn|agekey|keytab|mobileprovision|key))$/i;
/** A presentation of Apple's Keynote ends in ".key" as well: it's a zip (or a folder), which no key is. */
function isKeynote(full: string): boolean {
  if (!/\.key$/i.test(full)) return false;
  let fd = -1;
  try {
    if (fs.statSync(full).isDirectory()) return true;
    fd = fs.openSync(full, "r");
    const b = Buffer.alloc(4);
    return fs.readSync(fd, b, 0, 4, 0) === 4 && b.readUInt32LE(0) === 0x04034b50;
  } catch {
    return false;
  } finally {
    if (fd >= 0) fs.closeSync(fd);
  }
}

/** Whether a name on the way to something shared is a private one; `full`: the folder or file itself. Every name that
 *  starts with a dot is: that's where programs keep their own things (.ssh, .git with all a project ever held, .env,
 *  .cargo, .vault-token…), and no list of them is ever complete. */
export const isPrivate = (name: string, full: string): boolean =>
  name.startsWith(".") ||
  SECRETS.test(name) ||
  /^appdata$/i.test(name) ||
  (KEYS.test(name) && !isKeynote(full)) ||
  (!!library && full === library);
/** Whether a drive's own folder is, or lies in, a private one. (AppData isn't looked for there: programs keep ordinary
 *  folders in it too, and a drive is a folder the owner chose.) */
export const isPrivateRoot = (root: string): boolean => root.split(/[\\/]+/).some((x) => SECRETS.test(x));
