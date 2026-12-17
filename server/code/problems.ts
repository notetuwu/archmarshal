// The Problems tab of the code view's side bar (src/code/side/ProblemsPanel.tsx), from the server's side: which of a
// folder's files a language server could be asked about. The problems themselves come from the language servers,
// through the page (src/code/lsp.ts); this only lists the files, as the To-dos tab's reading does (what git ignores
// and the folders that hold what was fetched or built are left out).
//
//   GET /api/code/x/problems/files?root=&exts=ts,tsx,py   → {files: string[], more}: the files with those extensions
import path from "node:path";
import { listFiles, rootOf } from "./todos";

type Reply = (status: number, body: unknown) => void;
/** More files than this aren't listed (`more`). */
const MAX = 5000;

export async function handle(
  method: string,
  rest: string,
  query: URLSearchParams,
  _body: any,
  reply: Reply,
): Promise<boolean> {
  if (method !== "GET" || rest !== "/files") return false;
  const root = rootOf(query.get("root"));
  const exts = new Set(
    (query.get("exts") || "")
      .toLowerCase()
      .split(",")
      .map((e) => e.trim())
      .filter((e) => /^[a-z0-9]{1,8}$/.test(e)),
  );
  const all = await listFiles(root);
  const files = all.files.filter((f) => exts.has(path.extname(f).slice(1).toLowerCase()));
  reply(200, { files: files.slice(0, MAX), more: all.more || files.length > MAX });
  return true;
}
