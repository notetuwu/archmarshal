// The chat's own state: what it was given, its messages, what's typed, what's attached, whether it's at work and
// which turn it follows, the elements it keeps hold of, and its loop.
import { useContext, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ContextUse, Focus } from "../../shared/types";
import { useLoop, useLoud, loopOpts } from "../loop/loop";
import { usePhone } from "../phone/Phone";
import { Projects } from "../projects/runs";
import { noticesDone } from "../SkillNotice";
import type { useTalk } from "../voice/Talk";
import type { Attached, Props, Shown } from "./types";
import { useDraft } from "./useDraft";

export function useChatState(props: Props) {
  const { project: inProject, run: runSaid, ...given } = props;
  const { chatId, side, apps, models, model } = given;
  const { t } = useTranslation("chat");
  const [messages, setMessages] = useState<Shown[]>([]);
  const id = useRef(chatId);
  const { text, setText, textNow } = useDraft(chatId, inProject, side, id);
  const [attached, setAttached] = useState<Attached[]>([]);
  const [fileNote, setFileNote] = useState("");
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  /** How full the model's context is with this chat (the ring in the message box), and whether it's being summarized. */
  const [context, setContext] = useState<ContextUse | null>(null);
  const [squeezing, setSqueezing] = useState(false);
  /** The same of a chat in code mode, as Claude Code counts it itself; the ring's box is open; why summarizing failed. */
  const [codeContext, setCodeContext] = useState<ContextUse | null>(null);
  const [ringOpen, setRingOpen] = useState(false);
  /** What the chat is about for now ("Ask about this trip" on a trip in the list): the trip tools take it as the one meant. */
  const [focus, setFocus] = useState<Focus | null>(side?.focus || null);
  const [agent, setAgent] = useState(() => localStorage.getItem("portal-agent") !== "off");
  /** Deep research, for the next message only: it's researched on the web and answered with a report and its sources. */
  const [deep, setDeep] = useState(false);
  /** The turn being written runs on the server by itself (it's watched, not streamed); nothing more can be sent
   *  meanwhile; the chat's saved messages are here; the project it belongs to ("": none). */
  const viaRun = useRef(false),
    busyNow = useRef(false),
    lockedNow = useRef(false);
  /** The turn whose events this page follows right now: when it started (0: started here, not said yet), the loop's
   *  round it belongs to, and the way to let go of it. */
  const following = useRef<{ since: number; round: number; ctrl: AbortController } | null>(null);
  /** Lets go of the turn that's followed (its stream is taken for dead, or for an older turn's): once it has ended
   *  here, the chat is looked at anew, whatever the runs' watch last said. */
  const letGo = useRef(false);
  const drop = () => {
    const f = following.current;
    if (f) {
      letGo.current = true;
      f.ctrl.abort();
    }
  };
  const [loaded, setLoaded] = useState(!chatId);
  const [ofProject, setOfProject] = useState(inProject?.id || "");
  const allRuns = useContext(Projects).runs;
  const stop = useRef<AbortController | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const formEl = useRef<HTMLFormElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  /** The chat's name, for the download of all its files and the export. */
  const title = useRef("");
  /** The suggestions of a skill (the notice above the message box) that were dismissed or acted on. */
  const [noticed, setNoticed] = useState(noticesDone);
  /** Keep going (loop/*): this chat's loop when it has one; for a new chat in that mode, the limits chosen, why the
   *  project can't have one, and that it's being started. Quiet: what it says between its steps is folded away, unless
   *  the person wants to see everything in this chat. */
  const loop = useLoop(id.current);
  const [loopOpt, setLoopOpt] = useState(loopOpts);
  const [cant, setCant] = useState<string | null>(null),
    [starting, setStarting] = useState(false);
  const [quietChat, setQuietChat] = useState(false),
    [loud, toggleLoud] = useLoud(id.current);
  const hush = (quietChat || !!loop?.quiet) && !loud;
  const usable = apps.filter((a) => a.enabled && a.running);
  const picked = models.models.find((m) => m.id === model);
  /** A new chat of a project: in the project's folder, or in a separate copy of it (so it can't disturb the others). */
  const [apart, setApart] = useState(!!inProject?.apart);
  /** A code chat that has worked in its folder and isn't in a project yet can become one: its first chat. */
  const [making, setMaking] = useState(false);
  const run = runSaid || (id.current ? allRuns[id.current] : undefined);
  const runNow = useRef(run);
  runNow.current = run;
  /** Reading aloud (voice/ReadAloud.tsx): answers are known by this view and their place in it; with "by themselves"
   *  on, the answer being written is read as it comes. */
  const [readKey] = useState(() => Math.random().toString(36).slice(2));
  /** Conversation mode (voice/Talk.tsx): what was said is sent as it is, once it has all been heard. */
  const talkNow = useRef<ReturnType<typeof useTalk> | null>(null);
  /** Web search is set up (Settings → Web search): what deep research, and looking things up, go through. */
  const web = !!apps.find((a) => a.id === "web" && a.builtIn)?.running;
  /** (For "Continue in a new chat from here": the page's projects as they are when it's done.) */
  const projectsHere = useContext(Projects),
    projectsNow = useRef(projectsHere);
  projectsNow.current = projectsHere;
  const phone = usePhone() && !side;
  return {
    ...given,
    inProject,
    runSaid,
    t,
    messages,
    setMessages,
    id,
    text,
    setText,
    textNow,
    attached,
    setAttached,
    fileNote,
    setFileNote,
    over,
    setOver,
    busy,
    setBusy,
    context,
    setContext,
    squeezing,
    setSqueezing,
    codeContext,
    setCodeContext,
    ringOpen,
    setRingOpen,
    focus,
    setFocus,
    agent,
    setAgent,
    deep,
    setDeep,
    viaRun,
    busyNow,
    lockedNow,
    following,
    letGo,
    drop,
    loaded,
    setLoaded,
    ofProject,
    setOfProject,
    stop,
    box,
    formEl,
    log,
    stick,
    title,
    noticed,
    setNoticed,
    loop,
    loopOpt,
    setLoopOpt,
    cant,
    setCant,
    starting,
    setStarting,
    quietChat,
    setQuietChat,
    loud,
    toggleLoud,
    hush,
    usable,
    picked,
    apart,
    setApart,
    making,
    setMaking,
    run,
    runNow,
    readKey,
    talkNow,
    web,
    projectsNow,
    phone,
  };
}
