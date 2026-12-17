// Keep going, started from a new chat of a project: the server makes the chat (in a separate copy) and works on
// the ask by itself from there.
import type { Picture } from "../../shared/types";
import { askAlerts, judgeOf, loopStart } from "../loop/loop";
import type { C5 } from "./ctx";
import type { Props } from "./types";

export async function startLoop(
  c: C5,
  inProject: NonNullable<Props["project"]>,
  { what, q, images, fromBox }: { what: string; q: string; images: Picture[]; fromBox: boolean },
) {
  const { t, busyNow, setStarting, setCant, setFileNote, model, loopOpt, models, id, viaRun, stick } = c;
  const { setText, setAttached, refs, setReading, setMessages } = c;
  if (!what.trim() || busyNow.current) return;
  busyNow.current = true;
  setStarting(true);
  setCant(null);
  setFileNote("");
  void askAlerts(); // (asked the first time one is started: it tells them when it's done or needs them)
  try {
    const r = await loopStart({
      project: inProject.id,
      text: q,
      model,
      ...(images.length ? { images } : {}),
      ...(loopOpt.maxRounds ? { maxRounds: loopOpt.maxRounds } : {}),
      maxMinutes: loopOpt.maxMinutes,
      judge: "",
      finalJudge: judgeOf(loopOpt, models, model),
      quiet: loopOpt.quiet,
    });
    if ("cant" in r) setCant(r.cant);
    else {
      id.current = r.chatId;
      viaRun.current = true;
      stick.current = true;
      setText("");
      setAttached([]);
      if (fromBox) refs.clear();
      setReading(null);
      setMessages([{ role: "user", text: q, ...(images.length ? { images } : {}), at: Date.now() }]);
      inProject.started?.(r.chatId);
    }
  } catch (e) {
    setFileNote(t("loop.startError", { error: (e as Error).message }));
  }
  busyNow.current = false;
  setStarting(false);
  return;
}
