// What the Source control tab reads and does in a repository, as VS Code's Source Control view does it (the older
// reading endpoints, a file's history and a commit's files, are in server/code/workspace/history.ts). Reached as
// /api/code/x/gitdo/<what> (server/code/extras.ts); every POST takes { root, … }:
//   GET  status?root=                 the branch, its upstream and ahead/behind, staged / changed / conflicted files
//   GET  branches?root=               local and remote branches, tags
//   GET  graph?root=&all=&skip=&limit= commits with their parents and refs, for the graph
//   GET  files?root=&rev=             the files a commit changed (a merge: against its first parent)
//   POST stage, unstage {paths | all} POST discard {paths, untracked} | {all, untracked}
//   POST commit {message, amend}      what's staged; with nothing staged, every change (smart commit)
//   POST push, pull, fetch, sync      with the person's own credentials; git never asks (it can't be answered here)
//   POST message {model}              a message for what would be committed, written by that model → {message}
//   POST review {id, model}, review-stop {id}   that model reviews what would be committed → GitReview
//   POST blame {path, text}           who last changed each line of the file, whose text is `text` now → GitBlame
//   POST stagechange {path, head, text} stages one change of a file: `text` is `head` (the last commit's) with it
//   POST stash, pop                   POST checkout {branch | commit}, branch {name, from}, rename {name},
//   POST delete {name, force}, merge {name}, abort, revert {id}
// A chat's tools (server/own/git/) reach the same functions through `gitForOwn`, and only the safe ones.
// Git runs hidden, in the folder, with no shell, and every path is checked to stay inside the folder (also through
// links). Nothing here force-pushes, and the only thing that rewrites a commit is commit with `amend`.
// ---- The routes -------------------------------------------------------------------------------------------------------
import { type Reply, Bad, WIN, rootOf, busy } from "./run";
import { repoOf } from "./repo";
import { status, branches } from "./status";
import { graph, files } from "./history";
import { blame } from "./blame";
import { stage, unstage, stageChange, commit } from "./stage";
import { discard } from "./discard";
import { push, pull, fetchAll, sync } from "./remotes";
import { checkout, newBranch, rename, remove, merge, abort, revert, stash, pop } from "./branches";
import { message } from "./message";
import { reviews, review } from "./review";

const DOES: Record<string, (root: string, b: any) => Promise<unknown>> = {
  stage,
  unstage,
  stagechange: stageChange,
  discard,
  commit,
  checkout,
  branch: newBranch,
  rename,
  delete: remove,
  merge,
  revert,
  stash,
  pop: (root) => pop(root),
  abort: (root) => abort(root),
  fetch: (root) => fetchAll(root),
  sync: (root) => sync(root),
  push: async (root) => {
    await repoOf(root);
    return push(root);
  },
  pull: async (root) => {
    await repoOf(root);
    return pull(root);
  },
};

export async function handle(
  method: string,
  rest: string,
  query: URLSearchParams,
  body: any,
  reply: Reply,
): Promise<boolean> {
  const what = rest.replace(/^\//, "");
  if (method === "GET") {
    const root = rootOf(query.get("root"));
    if (what === "status") reply(200, await status(root));
    else if (what === "branches") reply(200, await branches(root));
    else if (what === "graph") reply(200, await graph(root, query));
    else if (what === "files") reply(200, await files(root, query));
    else return false;
    return true;
  }
  // (It only reads: it doesn't hold up git's doings in the repository, and those don't hold it up.)
  if (method === "POST" && (what === "message" || what === "review" || what === "blame")) {
    try {
      reply(200, await (what === "message" ? message : what === "review" ? review : blame)(rootOf(body?.root), body));
    } catch (e) {
      reply(e instanceof Bad ? e.status : 502, { error: (e as Error).message });
    }
    return true;
  }
  if (method === "POST" && what === "review-stop") {
    const id = typeof body?.id === "string" ? body.id : "";
    reviews.get(id)?.abort();
    reply(200, { ok: true });
    return true;
  }
  if (method !== "POST" || !DOES[what]) return false;
  const root = rootOf(body?.root),
    key = WIN ? root.toLowerCase() : root;
  if (busy.has(key))
    throw new Bad(409, "Git is still doing something else in this repository. Try again when it's done.");
  busy.add(key);
  try {
    reply(200, await DOES[what](root, body));
  } catch (e) {
    if (e instanceof Bad) {
      reply(e.status, { error: e.message, ...(e.code ? { code: e.code } : {}) });
    } else throw e;
  } finally {
    busy.delete(key);
  }
  return true;
}
export { gitForOwn } from "./own";
