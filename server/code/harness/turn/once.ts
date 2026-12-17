// One start of the harness for a turn (run.ts): started (launch.ts), told the person's message, and followed until
// it's through: what it writes (lines.ts, pipes.ts), its questions (ask.ts), its hooks (hooks.ts).
import type { Queued } from "../../../../shared/projects";
import { readSettings } from "../../../store";
import { circles } from "../../circles";
import { asksSwarm } from "../../swarm-words";
import { askers, keyOf, modes, waiting } from "../asking";
import type { CodeRun } from "../common";
import { earlier, folderMap } from "../first-message";
import { killTree, running } from "../processes";
import { attendedLocal, RESEARCH, swarm } from "../prompts";
import { launch } from "./launch";
import { end, finish, remode } from "./life";
import { listen } from "./pipes";
import { startRate } from "./rate";
import { newTurn, type Turn } from "./state";
import { askOwn } from "./steps";
import { control, pictures, say } from "./talk";

/** One start of the harness: resolves when it's through with the turn. */
export function once(
  r: CodeRun,
  bin: string,
  resume: string | undefined,
  pickedUp: (q: Queued) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let turn: Turn | undefined;
    // (The browser's pictures, for a model that isn't given them with the tool's answer: see launch.ts.)
    const started = launch(r, bin, resume, (p) => {
      if (turn && !turn.closing && !turn.settled)
        say(
          turn,
          [
            { type: "image", source: { type: "base64", media_type: p.type, data: p.data } },
            {
              type: "text",
              text: `(From the app, not from the person: this is the picture browser_screenshot just took, ${p.name}. Look at it and go on with what you were doing.)`,
            },
          ],
          null,
        );
    });
    if (started instanceof Error) return reject(started);
    const { child, local } = started;
    const t = newTurn(
      { r, resume, pickedUp, ...started, resolve, reject },
      local ? circles(r.text, attendedLocal(r.chat, r.allow, local)) : null,
    );
    turn = t;
    t.rateTimer = startRate(t);
    t.remode = (a) => remode(t, a);
    modes.set(r.chat.id, t.remode);
    t.askOwn = (name, useId, question) => askOwn(t, name, useId, question);
    askers.set(r.chat.id, t.askOwn);
    r.inbox?.open(
      (q) => {
        if (t.closing || t.settled) return false;
        say(t, [...pictures(q.images), { type: "text", text: q.text }], q);
        return true;
      },
      async (id) => {
        const uuid = [...t.untaken].find((u) => t.sent.get(u)?.id === id);
        if (!uuid) return false;
        const said = await control(t, { subtype: "cancel_async_message", message_uuid: uuid });
        if (said?.cancelled !== true || !t.untaken.has(uuid)) return false;
        t.untaken.delete(uuid);
        // (It was all that kept the run open.)
        if (t.idle && !t.untaken.size && !t.bg.length) end(t);
        return true;
      },
      () => {
        // "Send now": what the model is writing or running is cut off (the harness's own interrupt, which leaves its
        // session whole), and it goes on with what waits. A step that was asking is no longer asked.
        t.interrupted = true;
        for (const id of t.asked) waiting.get(keyOf(r.chat.id, id))?.(null);
        void control(t, { subtype: "interrupt" });
      },
    );
    running.add(child);
    child.once("close", () => running.delete(child));
    t.stop = () => {
      killTree(child);
      finish(t, new Error("Cancelled"));
    };
    if (r.signal.aborted) return t.stop();
    r.signal.addEventListener("abort", t.stop);
    listen(t);

    // The message: the person's words (after what was said before, for a session that starts fresh), and their pictures.
    const mine = r.chat.history.at(-1),
      images = mine?.role === "user" ? mine.images || [] : [];
    // (A model on this computer, in a session that starts: the folder's files go before it, folderMap.)
    const fresh = !resume && !/^\/[\w:.-]+(\s|$)/.test(r.text);
    const begin = () =>
      say(
        t,
        [
          ...pictures(images),
          {
            type: "text",
            text:
              (fresh && local ? folderMap(r.folder) : "") +
              (fresh ? earlier(r.chat) : "") +
              r.text +
              (r.research ? RESEARCH : "") +
              (r.allow !== "plan" && asksSwarm(r.text) ? swarm(local, readSettings().ai.localHelpers) : ""),
          },
        ],
        null,
      );
    // (A model on this computer: the hooks that watch it are set up first, as the editor extensions set theirs up. A
    // harness that doesn't answer gets the message all the same, unwatched.)
    if (t.watch) {
      const all = [{ matcher: "*", hookCallbackIds: ["circles"] }];
      void control(
        t,
        { subtype: "initialize", hooks: { PreToolUse: all, PostToolUse: all, PostToolUseFailure: all } },
        15_000,
      ).then(() => {
        if (!t.settled) begin();
      });
    } else if (t.planHooks) {
      // (Another model in plan mode: only its commands are looked at.)
      void control(
        t,
        { subtype: "initialize", hooks: { PreToolUse: [{ matcher: "Bash|PowerShell", hookCallbackIds: ["plan"] }] } },
        15_000,
      ).then(() => {
        if (!t.settled) begin();
      });
    } else begin();
  });
}
