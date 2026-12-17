// What the chat does (talk, use the apps, work in a folder, research): code mode (code/StepsMode.tsx) with its row,
// the references to code, improving what's typed (loop/Sharpen.tsx), and Keep going following its loop's rounds.
import { useEffect, useRef } from "react";
import { post } from "../api";
import { useCommands } from "../commands";
import { useChatRefs } from "../code/chatRef";
import { useChatMode, useStepsMode } from "../code/StepsMode";
import { roundOf } from "../loop/loop";
import { useSharpen } from "../loop/Sharpen";
import type { C3 } from "./ctx";
import type { Late } from "./late";
import { MOST_TYPED } from "./helpers";
import { PlaceRow } from "./PlaceRow";
import type { Does } from "./types";

export function useModes(c: C3, late: Late) {
  const { t, id, making, setMaking, setOfProject, onProject, setFileNote, side, formEl, talk, box, picked } = c;
  const { messages, busy, text, setText, log, stopTurn, inProject, apart, setApart, ofProject, lockedNow } = c;
  const { model, setCant, loop, loaded, following, busyNow, drop, onCanBeProject, coding, agent, web } = c;
  const { setDeep, onOpenSettings, setAgent, codeOn } = c;
  const makeProject = async () => {
    if (!id.current || making) return;
    setMaking(true);
    try {
      const p = await post<{ id: string }>("/api/projects", { fromChat: id.current, folder: code.folder });
      setOfProject(p.id);
      onProject?.(p.id);
    } catch (e) {
      setFileNote(t("project.makeError", { error: (e as Error).message }));
    }
    setMaking(false);
  };
  useCommands(side ? null : formEl, side ? {} : { "chat.talk": () => talk.toggle() });
  /** The file or lines open in the editor beside this chat, and those added on purpose, as references (code/chatRef.tsx).
   *  In code mode they sit on the folder's row, after the folder; otherwise with the attachments. */
  const refs = useChatRefs({ form: formEl, box, on: !side, onNote: setFileNote });
  const chatMode = useChatMode();
  const code = useStepsMode({
    side: !!side,
    picked,
    messages,
    busy,
    chatId: id.current,
    text,
    setText,
    box,
    log,
    onOn: () => {},
    onStop: stopTurn,
    embed: inProject ? { ...inProject, loopable: !!inProject.create && !!inProject.started && !id.current } : undefined,
    rowEnd: (looping) => (
      <PlaceRow
        looping={looping}
        inProject={inProject}
        id={id.current}
        apart={apart}
        setApart={setApart}
        ofProject={ofProject}
        onProject={onProject}
        locked={lockedNow.current}
        making={making}
        makeProject={makeProject}
        chips={refs.chips}
      />
    ),
  });
  late.code = code;
  useEffect(() => {
    codeOn.current = code.on;
  });
  const sharp = useSharpen({
    text,
    setText,
    model,
    folder: code.on ? code.folder : undefined,
    project: inProject?.id || ofProject || undefined,
    box,
    onNote: setFileNote,
    most: MOST_TYPED,
  });
  // (The mode changed: what was said about Keep going no longer stands.)
  useEffect(() => {
    if (!code.loop) setCant(null);
  }, [code.loop]);
  // Between two rounds nothing is being written, and the loop goes on all the same. Whenever it says it moved on (a
  // new round, another step of one) while this page follows no turn, the chat is read again and, when a turn runs,
  // that turn is joined: the loop's own word is a second way to learn of a new round, beside the run's state. And when
  // it says it's a round further than the turn this page still follows, that turn is over: it's let go of, and the
  // one that runs is joined.
  const loopAt = loop ? `${loop.status}|${loop.rounds.length}` : "",
    loopRound = loop ? roundOf(loop) : 0;
  const roundNow = useRef(loopRound);
  roundNow.current = loopRound;
  useEffect(() => {
    if (!loopAt || !loaded || !id.current) return;
    const f = following.current;
    if (!busyNow.current) void late.catchUp();
    else if (f && loopRound > f.round) drop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loopAt]);
  lockedNow.current = code.locked;
  const could = !inProject && !ofProject && code.on && code.locked && id.current ? id.current : null;
  useEffect(() => {
    onCanBeProject?.(could);
  }, [could]); // eslint-disable-line react-hooks/exhaustive-deps
  coding.current = code.on;
  /** What the chat does: only talks, uses the apps and tools, or works in a folder. And deep research, for the next message. */
  const does: Does = code.on ? "code" : agent ? "agent" : "chat";
  const pickDoes = (d: Does) => {
    if (d === "research") {
      if (web) setDeep((on) => !on);
      else onOpenSettings({ place: "search" });
      return;
    }
    code.turn(d === "code");
    if (d !== "code") {
      localStorage.setItem("portal-agent", d === "agent" ? "on" : "off");
      setAgent(d === "agent");
    }
  };
  return { makeProject, refs, chatMode, code, sharp, roundNow, does, pickDoes };
}
