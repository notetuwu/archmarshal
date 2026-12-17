// Updates of the installed app: is there a newer release on GitHub (asked hourly when the automatic check is on, and on
// Check now at most once a minute), and installing it: the Windows installer is run silently; the portable copy, Linux
// and macOS get the new files swapped in by a small script that waits for this one to exit, then starts the new
// version without a window (the open window reloads itself once it answers). Only the packaged app does any of this.
import { checkForUpdate, status, updateState } from "./check";
import { install } from "./install";
import { keep, seenUpdate } from "./kept";

export { REPO, updateMode } from "./kept";
export { checkForUpdate, status, updateState } from "./check";

/** POST /api/update/install: starts the update in the background; the page follows along through GET /api/update. */
async function startUpdate() {
  if (status.phase === "downloading" || status.phase === "installing") return;
  const i = await checkForUpdate();
  if (!i?.newer || !i.asset || i.mode === "manual")
    throw new Error("There's no update this copy can install by itself.");
  install(i).catch((e) => {
    status.phase = "error";
    status.error = (e as Error).message;
    console.error("Update failed:", (e as Error).message);
  });
}

export async function handleUpdate(
  method: string,
  p: string,
  body: () => Promise<any>,
  reply: (status: number, body: unknown) => void,
): Promise<boolean> {
  if (p === "/api/update" && method === "GET") {
    await checkForUpdate();
    reply(200, updateState());
    return true;
  }
  if (p === "/api/update/check" && method === "POST") {
    await checkForUpdate(true);
    reply(200, updateState());
    return true;
  }
  if (p === "/api/update/auto" && method === "PUT") {
    keep({ auto: !!(await body()).auto });
    reply(200, updateState());
    return true;
  }
  // What's new after an update was shown: not again.
  if (p === "/api/update/seen" && method === "POST") {
    seenUpdate();
    reply(200, updateState());
    return true;
  }
  if (p === "/api/update/install" && method === "POST") {
    try {
      await startUpdate();
      reply(200, updateState());
    } catch (e) {
      reply(400, { error: (e as Error).message });
    }
    return true;
  }
  return false;
}
