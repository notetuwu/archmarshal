// Changing the tree: a new file or folder, renaming, deleting (to the Recycle Bin on Windows), showing it in the
// operating system's file manager.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { WIN, Bad, lstat, fold, within } from "./common";
import { at } from "./inside";

/** A new, empty file (or folder), with the folders above it. */
export function create(root: string, b: any) {
  const f = at(root, b?.path);
  if (lstat(f.full)) throw new Bad(409, "There's already something with that name.");
  if (b?.dir) fs.mkdirSync(f.full, { recursive: true });
  else {
    fs.mkdirSync(path.dirname(f.full), { recursive: true });
    fs.writeFileSync(f.full, "", { flag: "wx" });
  }
  return { ok: true, path: f.rel };
}

/** Renames or moves something within the folder. */
export function rename(root: string, b: any) {
  const from = at(root, b?.from, { link: true }),
    to = at(root, b?.to, { link: true });
  if (!lstat(from.full)) throw new Bad(404, "That isn't there (anymore).");
  if (from.full === to.full) return { ok: true, path: to.rel };
  // (Only the capitals changed: on Windows the "other" name is the thing itself.)
  if (lstat(to.full) && !(WIN && fold(from.full) === fold(to.full)))
    throw new Bad(409, "There's already something with that name.");
  if (fold(from.full) !== fold(to.full) && within(from.full, to.full))
    throw new Bad(400, "A folder can't be moved into itself.");
  fs.mkdirSync(path.dirname(to.full), { recursive: true });
  fs.renameSync(from.full, to.full);
  return { ok: true, path: to.rel };
}

/** Shows a file or folder in the operating system's file manager (Windows Explorer, macOS Finder, Linux's file
 *  manager): the file is selected, or a folder itself is opened. Only what's inside the folder is asked for. */
export async function reveal(root: string, b: any) {
  const f = at(root, b?.path);
  let st: fs.Stats;
  try {
    st = fs.statSync(f.full);
  } catch {
    throw new Bad(404, "That isn't there (anymore).");
  }
  if (WIN) {
    // (Started through PowerShell so the window shows even when the server has no console of its own: explorer
    // "select,<path>" selects a file and shows its folder; a folder is opened whole. The path goes through an
    // environment variable, so nothing in it can end the script.)
    const script = `$p = $env:AM_REVEAL
Start-Process explorer.exe -ArgumentList $(if (Test-Path -LiteralPath $p -PathType Container) { $p } else { "/select,$p" })`;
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
      { windowsHide: true, stdio: "ignore", env: { ...process.env, AM_REVEAL: f.full } },
    );
    child.on("error", () => {
      /* explorer isn't there: nothing more to do */
    });
    child.unref();
  } else if (process.platform === "darwin") {
    // (Finder has no select flag: `open -R` shows the folder the item is in and selects it; a folder opens itself.)
    const child = spawn("open", st.isDirectory() ? [f.full] : ["-R", f.full], { stdio: "ignore" });
    child.on("error", () => {
      /* no Finder: nothing more to do */
    });
    child.unref();
  } else {
    // (Linux and the rest: xdg-open opens the file's folder and selects the file where the file manager can.)
    const child = spawn("xdg-open", [st.isDirectory() ? f.full : path.dirname(f.full)], { stdio: "ignore" });
    child.on("error", () => {
      /* no file manager: nothing more to do */
    });
    child.unref();
  }
  return { ok: true, path: f.rel };
}

/** Moves a file or folder to the Recycle Bin (Windows), without a window or a question; false when that didn't work. */
function recycle(full: string): Promise<boolean> {
  const script = `$ErrorActionPreference = 'Stop'
Add-Type -Namespace Am -Name Bin -MemberDefinition @'
[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct Op { public IntPtr hwnd; public uint func; public string from; public string to; public ushort flags; public bool aborted; public IntPtr names; public string title; }
[DllImport("shell32.dll", CharSet = CharSet.Unicode)] public static extern int SHFileOperation(ref Op op);
'@
$op = New-Object 'Am.Bin+Op'
$op.func = 3; $op.from = $env:AM_RECYCLE + [char]0; $op.flags = 0x454
$r = [Am.Bin]::SHFileOperation([ref]$op)
if ($r -ne 0 -or $op.aborted) { exit 1 }`;
  return new Promise((done) => {
    // (0x454: to the bin, no questions, no progress window, no error window.)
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
      { windowsHide: true, timeout: 20_000, stdio: "ignore", env: { ...process.env, AM_RECYCLE: full } },
    );
    child.on("error", () => done(false));
    child.on("close", (code) => done(code === 0 && !lstat(full)));
  });
}

/** Removes a file or folder: to the Recycle Bin on Windows, for good elsewhere (and when the bin won't take it). A link
 *  or junction is only itself removed, never what it points to. */
export async function remove(root: string, b: any) {
  const f = at(root, b?.path, { link: true });
  const st = lstat(f.full);
  if (!st) throw new Bad(404, "That isn't there (anymore).");
  if (st.isSymbolicLink()) {
    try {
      fs.unlinkSync(f.full);
    } catch {
      fs.rmdirSync(f.full);
    }
    return { ok: true, recycled: false };
  }
  if (WIN && (await recycle(f.full))) return { ok: true, recycled: true };
  if (lstat(f.full)) fs.rmSync(f.full, { recursive: true, force: true, maxRetries: 2 });
  return { ok: true, recycled: false };
}
