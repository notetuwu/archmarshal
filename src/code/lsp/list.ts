// The server list (what's installed; for a folder, as its own TypeScript counts), asked once and after an install.
import type { LspList } from "../../../shared/editor";
import { api } from "../../api";

const lists = new Map<string, Promise<LspList>>();
export function lspList(root: string, again = false) {
  let p = lists.get(root);
  if (again || !p) {
    p = api<LspList>(`/api/code/lsp?${new URLSearchParams({ root })}`).catch((e) => {
      lists.delete(root);
      throw e;
    });
    lists.set(root, p);
  }
  return p;
}
