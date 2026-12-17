// What was dropped in from the computer's file manager: its files and folders read, within the limits.
import i18n from "i18next";
import { joinPath } from "../files";

/** What can be dropped in from outside at once: a file's size, how many, and all of them together. */
export const MAX_DROP_FILE = 25 * 1024 * 1024,
  MAX_DROP_FILES = 2000,
  MAX_DROP_ALL = 200 * 1024 * 1024,
  BATCH = 10 * 1024 * 1024;
export const base64 = (file: File) =>
  new Promise<string>((done, fail) => {
    const r = new FileReader();
    r.onload = () => {
      const s = String(r.result);
      done(s.slice(s.indexOf(",") + 1));
    };
    r.onerror = () => fail(new Error(i18n.t("code:fileTree.drop.readFileError", { name: file.name })));
    r.readAsDataURL(file);
  });
export interface Dropped {
  files: { path: string; file: File }[];
  dirs: string[];
}
/** The handles of what was dropped from outside (folders too, where the browser gives them). Must be asked for while
 *  the drop is still happening; `filesOf` then reads them. */
export function grab(dt: DataTransfer): { entries: any[]; plain: File[] } {
  const entries: any[] = [];
  for (const it of [...dt.items]) {
    if (it.kind !== "file") continue;
    const en = (it as any).webkitGetAsEntry?.();
    if (en) entries.push(en);
  }
  return { entries, plain: entries.length ? [] : [...dt.files] };
}
export async function filesOf(got: { entries: any[]; plain: File[] }): Promise<Dropped> {
  const out: Dropped = { files: got.plain.map((file) => ({ path: file.name, file })), dirs: [] };
  const walk = async (en: any, at: string): Promise<void> => {
    if (out.files.length > MAX_DROP_FILES) return;
    const path = joinPath(at, en.name);
    if (en.isFile) {
      out.files.push({ path, file: await new Promise<File>((ok, no) => en.file(ok, no)) });
      return;
    }
    out.dirs.push(path);
    const reader = en.createReader();
    // (A folder's entries come a hundred at a time, until an empty answer.)
    for (;;) {
      const some: any[] = await new Promise((ok, no) => reader.readEntries(ok, no));
      if (!some.length) break;
      for (const s of some) await walk(s, path);
    }
  };
  for (const en of got.entries) await walk(en, "");
  return out;
}
