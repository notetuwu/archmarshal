// Addresses and paths: whether an address is this computer's, where a path a command names lies (the chat's copy,
// its other folders, outside), and where keys and sign-ins are kept.
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ask, type PolicyCtx, short, type St, type Verdict, WIN } from "./types";

/** Whether an address is this computer's own. */
export function isLocalUrl(url: string): boolean {
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `http://${url}`);
    if (u.username || u.password) return false;
    const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    return (
      h === "localhost" || h.endsWith(".localhost") || /^127(\.\d{1,3}){3}$/.test(h) || h === "::1" || h === "0.0.0.0"
    );
  } catch {
    return false;
  }
}
export const isUrl = (t: string) => /^[a-z][a-z0-9+.-]*:\/\//i.test(t);
const DEVICES = new Set([
  "/dev/null",
  "/dev/stdout",
  "/dev/stderr",
  "/dev/stdin",
  "/dev/tty",
  "nul",
  "con",
  "$null",
  "-",
]);

/** A word of a command as a full path (null: not a file, an address or a device). */
export function toPath(t: string, st: St): string | null {
  if (DEVICES.has(t.toLowerCase())) return null;
  if (/^file:/i.test(t)) {
    try {
      return path.resolve(fileURLToPath(t));
    } catch {
      return path.resolve("/", "not-a-path");
    }
  }
  if (isUrl(t)) return null;
  const home = st.ctx.home || os.homedir();
  if (t === "~") return home;
  if (/^~[\\/]/.test(t)) return path.resolve(home, t.slice(2));
  if (t.startsWith("~")) return path.resolve(home, "..", t.slice(1));
  // (Git Bash writes a drive as /c/…, and the temporary folder as /tmp.)
  if (WIN && st.shell === "bash" && /^\/tmp(\/|$)/.test(t)) return path.resolve(st.ctx.temp || os.tmpdir(), t.slice(5));
  if (WIN && st.shell === "bash") t = t.replace(/^\/([a-zA-Z])(\/|$)/, "$1:/");
  // ("C:file" is relative to that drive's own current folder: read as its top.)
  if (WIN && /^[a-zA-Z]:(?![\\/])/.test(t)) t = `${t.slice(0, 2)}/${t.slice(2)}`;
  return path.resolve(st.cwd, t);
}
export const inside = (root: string, full: string) => {
  const rel = path.relative(path.resolve(root), full);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};
/** Where a path is: in the chat's copy, in another of its folders (to read), or outside them. */
function region(full: string, ctx: PolicyCtx): "copy" | "roots" | "outside" {
  if (inside(ctx.cwd, full)) return "copy";
  return ctx.roots.some((r) => inside(r, full)) ? "roots" : "outside";
}
/** The output of a background command the harness itself started for the chat (it keeps those as
 *  <temp>/claude/…/tasks/<id>.output, and the model reads them to see whether its server is up). Reading only. */
function taskOutput(full: string, ctx: PolicyCtx): boolean {
  const rel = path.relative(path.resolve(ctx.temp || os.tmpdir(), "claude"), full);
  return (
    !!rel &&
    rel !== ".." &&
    !rel.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(rel) &&
    /(^|[\\/])tasks[\\/][\w.-]+\.output$/.test(rel)
  );
}
/** One path given to a program: may it be read ("read": anywhere in the chat's folders) or changed ("write": the copy only)? */
export function checkPath(t: string, mode: "read" | "write", st: St): Verdict | null {
  if (!t) return null;
  if (st.ctx.hidden?.(t)) return ask("It names a file that's kept from the model (the project's settings).");
  const full = toPath(t, st);
  if (!full) return null;
  if (st.ctx.hidden?.(full)) return ask("It names a file that's kept from the model (the project's settings).");
  // (Braces are spread out by the shell before the program sees them: "{..,x}" is two paths, one of them outside.)
  if (/[{},;]/.test(t) && t.includes(".."))
    return ask(`It names a path that can't be read with certainty: ${short(t)}`);
  const at = region(full, st.ctx);
  if (at === "outside" && mode === "read" && taskOutput(full, st.ctx)) return null;
  if (st.ctx.attended) {
    if (mode === "read")
      return at === "outside" && isPrivate(full)
        ? ask(`It reads a place where keys and sign-ins are kept: ${short(full)}`)
        : null;
    if ((st.ctx.writable || [st.ctx.cwd]).some((r) => inside(r, full)) || inside(st.ctx.temp || os.tmpdir(), full))
      return null;
    return ask(`It would change something outside this chat's folders: ${short(full)}`);
  }
  if (at === "outside") return ask(`It names a path outside this chat's folders: ${short(full)}`);
  if (at === "roots" && mode === "write" && !st.ctx.writable?.some((r) => inside(r, full)))
    return ask(`It would change something outside its own copy: ${short(full)}`);
  return null;
}
/** Where keys and sign-ins are kept on a computer (by the path's own words). */
const PRIVATE =
  /(^|\/)(\.ssh|\.aws|\.azure|\.gnupg|\.kube|\.docker|\.config\/(gh|gcloud|op)|\.npmrc|\.netrc|\.pypirc|\.git-credentials|\.env(\.[\w.-]+)?|id_(rsa|ed25519|ecdsa|dsa)[^/]*|[^/]*\.(pem|key|pfx|p12|kdbx|ppk)|\.?credentials(\.\w+)?|secrets?(\.\w+)?|login data|cookies|microsoft\/(credentials|protect|vault)|etc\/(shadow|sudoers)|keychains?)(\/|$)/i;
export const isPrivate = (p: string) => PRIVATE.test(p.replace(/\\/g, "/"));
/** A setting's name that tells it holds a key. */
export const SECRET_NAME = /key|token|secret|passw|credential|auth|cookie|session/i;
