// Under an answer of a project's code chat: one quiet line that says how the tests went after it (TestRunLine).
import { useContext } from "react";
import { Projects } from "../runs";
import { useTests } from "./store";
import { TestRunLine } from "./TestRunLine";

/** Under an answer of a project's code chat: how the tests went after it (nothing when they didn't run). `at`: the
 *  answer's time (a run is the answer's whose time is the same, or within a few seconds: an answer written on this page
 *  has the page's time until the chat is read again). */
export function TestsLine({ chatId, at, onSay }: { chatId: string; at: number; onSay?: (text: string) => void }) {
  const { byChat, runs } = useContext(Projects);
  const project = byChat.get(chatId)?.project,
    run = runs[chatId];
  const s = useTests(project, chatId, `${run?.state}|${run?.since}`);
  // (The nearest answer's time: two answers can be only seconds apart, a failure sent back right after the one before.)
  const near = (s?.runs || []).filter((r) => r.answerAt != null && Math.abs(r.answerAt - at) <= 5000);
  const best = Math.min(...near.map((r) => Math.abs(r.answerAt! - at)));
  const mine = near.filter((r) => Math.abs(r.answerAt! - at) === best).at(-1);
  if (!mine) return null;
  return <TestRunLine run={mine} onSend={onSay} />;
}
