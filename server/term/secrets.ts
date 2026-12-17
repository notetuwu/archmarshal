// The passwords kept for saved terminals: encrypted with DPAPI before they touch the disk, decrypted when asked for.
import * as cp from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DATA } from "../store";
import { Bad, WIN } from "./shells";

// ---- The stored passwords: ----
// A password is encrypted with Windows' own DPAPI (this user on this computer) before it touches the disk, kept apart
// from the list it belongs to (data/term-secrets.json). It never goes to the page: when a session asks for one, the
// page sends {t:"auth"} over that session's WebSocket and the password is typed into the terminal here. Decrypted
// passwords live in memory only, until the server restarts. (Off Windows there is no DPAPI: kept as it is, in the
// 0600 file.)
const SECRET_FILE = path.join(DATA, "term-secrets.json");
export const readSecrets = (): Record<string, string> => {
  try {
    return JSON.parse(fs.readFileSync(SECRET_FILE, "utf8"));
  } catch {
    return {};
  }
};
export function writeSecrets(map: Record<string, string>) {
  fs.mkdirSync(DATA, { recursive: true });
  const tmp = `${SECRET_FILE}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(map), { mode: 0o600 });
  fs.renameSync(tmp, SECRET_FILE);
}

const PS = path.join(
  process.env.SystemRoot || "C:\\Windows",
  "System32",
  "WindowsPowerShell",
  "v1.0",
  "powershell.exe",
);
const DPAPI = {
  protect:
    "Add-Type -AssemblyName System.Security; $s = [Console]::In.ReadToEnd(); [Console]::Out.Write([Convert]::ToBase64String([System.Security.Cryptography.ProtectedData]::Protect([System.Text.Encoding]::UTF8.GetBytes($s), $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)))",
  unprotect:
    "Add-Type -AssemblyName System.Security; $s = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); [Console]::Out.Write([System.Text.Encoding]::UTF8.GetString([System.Security.Cryptography.ProtectedData]::Unprotect($s, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)))",
};
/** Runs a (static) PowerShell command with `input` on its standard input — the password never rides the command line. */
function ps(script: string, input: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = cp.spawn(PS, ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true });
    let out = "",
      err = "";
    p.stdout?.on("data", (d) => {
      out += d;
    });
    p.stderr?.on("data", (d) => {
      err += d;
    });
    p.on("error", reject);
    p.on("close", (code) =>
      code === 0 ? resolve(out) : reject(new Error(err.trim() || `powershell exited with ${code}`)),
    );
    p.stdin?.end(input);
  });
}
const encrypt = (pw: string) => (WIN ? ps(DPAPI.protect, pw) : Promise.resolve(pw));
const decrypt = (stored: string) => (WIN ? ps(DPAPI.unprotect, stored) : Promise.resolve(stored));

/** The passwords decrypted this run, so a session that asks twice doesn't ask PowerShell twice. */
export const secretCache = new Map<string, string>();
export async function secretOf(savedId: string): Promise<string | undefined> {
  const hit = secretCache.get(savedId);
  if (hit !== undefined) return hit;
  const stored = readSecrets()[savedId];
  if (!stored) return undefined;
  const pw = await decrypt(stored);
  secretCache.set(savedId, pw);
  return pw;
}

/** The password a save asked for, encrypted (undefined: none given, or an empty one). Throws before anything is
 *  written if it can't be encrypted, so a bad one keeps the entry out too. */
export async function passwordIn(b: any): Promise<string | undefined> {
  const pw = b?.password === undefined ? undefined : String(b.password);
  if (!pw) return undefined;
  if (pw.length > 1000) throw new Bad("That password is too long.");
  return encrypt(pw);
}
export function storeSecret(id: string, enc: string, pw: string) {
  const map = readSecrets();
  map[id] = enc;
  secretCache.set(id, pw);
  writeSecrets(map);
}
