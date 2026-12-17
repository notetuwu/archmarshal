// A failure after a turn, sent back to the chat by itself (a few times per message the person sent).
import { AUTO_SENT, failureText, SEND_BACK_MOST, type TestRun } from "../../../shared/tests";
import { readChat } from "../../store";
import { readProject } from "../../projects";
import { runDone, runStates, startRun } from "../../runs";
import { keep, runsOf } from "./kept";

/** A failure after a turn goes back to the chat by itself, when the project says so and the times for the person's
 *  last message aren't used up. It waits until the chat's turn is wholly through, and not when anything else came
 *  since (a newer run, a new turn). */
export async function sendBack(run: TestRun) {
  const p = readProject(run.project),
    most = Math.min(SEND_BACK_MOST, p?.tests?.sendBack || 0),
    chatId = run.chatId;
  if (!most || !chatId) return;
  await runDone(chatId);
  const list = runsOf(run.project);
  if (list.findLast((r) => r.chatId === chatId) !== run) return;
  if (runStates().some((s) => s.chatId === chatId && (s.state === "working" || s.state === "waiting"))) return;
  const chat = readChat(chatId);
  // (Not in a chat that keeps going by itself: Keep going has its own rounds.)
  if (!chat?.code || chat.loop) return;
  // How many went back by themselves since the person last wrote.
  let n = 0;
  for (let i = chat.messages.length - 1; i >= 0; i--) {
    const m = chat.messages[i];
    if (m.role !== "user") continue;
    if ((m.text || "").startsWith(AUTO_SENT)) n++;
    else break;
  }
  if (n >= most) {
    run.limit = most;
    keep(run.project);
    return;
  }
  const model = chat.messages.findLast((m) => m.role === "assistant" && m.model)?.model;
  if (!model) return;
  run.auto = { n: n + 1, of: most };
  keep(run.project);
  try {
    await startRun({
      chatId,
      text: failureText(run, run.auto),
      images: [],
      model,
      tools: true,
      code: { folder: chat.code.folder, allow: chat.code.allow },
    });
  } catch (e) {
    delete run.auto;
    run.note = `It couldn't be sent back: ${(e as Error).message}`;
    keep(run.project);
  }
}
