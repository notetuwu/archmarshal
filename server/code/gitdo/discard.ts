// Throwing away changes: tracked files go back to what was staged or committed, new files to the Recycle Bin.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Bad, WIN, lstat, at, git } from "./run";
import { why } from "./said";
import { repoOf } from "./repo";
import { status } from "./status";
import { pathsOf, nul, FROM } from "./stage";

/** Moves files to the Recycle Bin (Windows), without a window or a question; false when that didn't work. */
function recycle(full: string[]): Promise<boolean> {
  const script = `$ErrorActionPreference = 'Stop'
Add-Type -Namespace Am -Name Bin -MemberDefinition @'
[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct Op { public IntPtr hwnd; public uint func; public string from; public string to; public ushort flags; public bool aborted; public IntPtr names; public string title; }
[DllImport("shell32.dll", CharSet = CharSet.Unicode)] public static extern int SHFileOperation(ref Op op);
'@
$op = New-Object 'Am.Bin+Op'
$op.func = 3; $op.from = (($env:AM_RECYCLE -split "\`n") -join [char]0) + [char]0; $op.flags = 0x454
$r = [Am.Bin]::SHFileOperation([ref]$op)
if ($r -ne 0 -or $op.aborted) { exit 1 }`;
  return new Promise((done) => {
    const child = spawn(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-NoLogo",
        "-ExecutionPolicy",
        "Bypass",
        "-EncodedCommand",
        Buffer.from(script, "utf16le").toString("base64"),
      ],
      { windowsHide: true, timeout: 60_000, stdio: "ignore", env: { ...process.env, AM_RECYCLE: full.join("\n") } },
    );
    child.on("error", () => done(false));
    child.on("close", (code) => done(code === 0 && full.every((f) => !lstat(f))));
  });
}

/** Throws away what changed in files since they were staged (or since the last commit, when they weren't): as VS Code's
 *  Discard. A file git doesn't track is deleted (to the Recycle Bin on Windows), which the page must have said it
 *  knows (`untracked` names it): a file that became untracked only since the page looked is left alone. */
export async function discard(root: string, b: any) {
  await repoOf(root);
  const known = new Set<string>(
    Array.isArray(b?.untracked)
      ? b.untracked.filter((p: unknown) => typeof p === "string").map((p: string) => p.replace(/[\\/]+$/, ""))
      : [],
  );
  const s = await status(root);
  const wanted = b?.all ? null : new Set(pathsOf(root, b?.paths));
  if (wanted && s.conflicts.some((c) => wanted.has(c.path)))
    throw new Bad(400, "That file is in the middle of a merge. Settle it (or stage it as it is), or abort the merge.");
  const pick = s.changes.filter((c) => !wanted || wanted.has(c.path));
  if (!pick.length) throw new Bad(400, "Nothing of that differs anymore.");
  const tracked = pick.filter((c) => c.x !== "U").map((c) => c.path),
    fresh = pick.filter((c) => c.x === "U").map((c) => c.path);
  if (fresh.some((p) => !known.has(p)))
    throw new Bad(
      409,
      "A file changed meanwhile: git doesn't track it now, so throwing its changes away would delete it. Look again.",
    );
  if (tracked.length) {
    const r = await git(root, ["checkout", "--quiet", ...FROM], { input: nul(tracked), timeout: 60_000 });
    if (!r.ok) throw why(r, "Throwing the changes away");
  }
  let deleted = 0,
    recycled = false;
  if (fresh.length) {
    const full = fresh
      .map((p) => at(root, p).full)
      .filter((f) => {
        const st = lstat(f);
        return st && (!st.isDirectory() || st.isSymbolicLink());
      });
    const links = full.filter((f) => lstat(f)?.isSymbolicLink()),
      files = full.filter((f) => !links.includes(f));
    for (const f of links) {
      try {
        fs.unlinkSync(f);
      } catch {
        try {
          fs.rmdirSync(f);
        } catch {
          /* left */
        }
      }
    }
    recycled = WIN && files.length > 0 && (await recycle(files));
    for (const f of files) {
      if (!lstat(f)) continue;
      try {
        fs.rmSync(f, { force: true, maxRetries: 2 });
      } catch (e: any) {
        throw new Bad(
          400,
          e?.code === "EBUSY" || e?.code === "EPERM" || e?.code === "EACCES"
            ? `"${path.basename(f)}" can't be deleted: another program has it open, or it isn't allowed.`
            : String(e?.message || e),
        );
      }
    }
    deleted = full.length;
  }
  return { ok: true, restored: tracked.length, deleted, recycled };
}
