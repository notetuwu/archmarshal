// What may never be a project's folder, for where.ts: a name Windows can't give a folder, and the system's folders.
import path from "node:path";

const WIN = process.platform === "win32";

/** A name Windows (and so this app, on any computer) can't give a folder; "" when it can. */
export function badName(name: string): string {
  if (!name.trim()) return "Give the folder a name.";
  if (name === "." || name === "..") return `"${name}" isn't a folder's name.`;
  if (name.length > 120) return "That name is too long for a folder (120 characters at most).";
  if (/[<>:"/\\|?*\u0000-\u001f]/.test(name))
    return `"${name}" can't be a folder's name: it has one of < > : " / \\ | ? * in it.`;
  if (/[. ]$/.test(name)) return `"${name}" can't be a folder's name on Windows: it ends in a dot or a space.`;
  if (/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i.test(name))
    return `"${name}" is a name Windows keeps for itself.`;
  return "";
}

/** The folders of the system and its programs (never a project, nor anything in them). */
export function systemFolders(): string[] {
  const env = process.env;
  const list = WIN
    ? [
        env.SystemRoot || env.windir || "C:\\Windows",
        env.ProgramFiles,
        env["ProgramFiles(x86)"],
        env.ProgramW6432,
        env.ProgramData,
        env.CommonProgramFiles,
        env["CommonProgramFiles(x86)"],
      ]
    : [
        "/bin",
        "/boot",
        "/dev",
        "/etc",
        "/lib",
        "/lib64",
        "/proc",
        "/sbin",
        "/sys",
        "/usr",
        "/var",
        "/opt",
        "/System",
        "/Library",
        "/Applications",
        "/private",
      ];
  return [...new Set(list.filter((p): p is string => !!p && path.isAbsolute(p)).map((p) => path.resolve(p)))];
}
