// Code mode's modes and its few constants, the question whether code mode can be used (asked once for the page),
// and what the chat hands useStepsMode.
import type { ReactNode, RefObject } from "react";
import { Hand, Map as MapIcon, Repeat, ShieldCheck, ShieldOff } from "lucide-react";
import { api } from "../../api";
import type { CodeAllow, CodeInfo, CodeStep } from "../../../shared/code";
import type { ChatMessage, ModelInfo, Part } from "../../../shared/types";
import type { CodeSpaceProps } from "../CodeSpace";

export const ALLOW = "portal-code-allow",
  ON = "portal-code";
/** The modes (how much it may do without asking), in the order Shift+Tab goes through them: Claude Code's own, by its
 *  names, in a menu like the trip planner's. */
/** `label` and `tip` are keys of the code namespace. */
export const MODES: Record<CodeAllow, { label: string; icon: typeof Hand; tip: string }> = {
  ask: { label: "stepsMode.modes.ask.label", icon: Hand, tip: "stepsMode.modes.ask.tip" },
  edits: { label: "stepsMode.modes.edits.label", icon: ShieldCheck, tip: "stepsMode.modes.edits.tip" },
  plan: { label: "stepsMode.modes.plan.label", icon: MapIcon, tip: "stepsMode.modes.plan.tip" },
  all: { label: "stepsMode.modes.all.label", icon: ShieldOff, tip: "stepsMode.modes.all.tip" },
  loop: { label: "stepsMode.modes.loop.label", icon: Repeat, tip: "stepsMode.modes.loop.tip" },
};
export const ORDER: CodeAllow[] = ["ask", "edits", "plan", "all"];
/** A new chat of a project can also be one that keeps going (loop/LoopStart.tsx). */
export const ORDER_NEW: CodeAllow[] = [...ORDER, "loop"];
export const isCode = (p: Part): p is CodeStep => p.type === "code";

/** Whether code mode can be used at all (Claude Code is on this computer): asked once for the page. */
let asked: Promise<CodeInfo> | null = null,
  known: CodeInfo | null = null;
export const codeInfo = () =>
  (asked ||= api<CodeInfo>("/api/code").then(
    (i) => (known = i),
    (e) => {
      asked = null;
      throw e;
    },
  ));

/** What's known of code mode so far (null until asked). */
export const knownInfo = () => known;

export type Shown = ChatMessage & { live?: boolean };
export interface Args {
  /** The small chat beside something else: no code mode there. */
  side: boolean;
  picked?: ModelInfo;
  messages: Shown[];
  busy: boolean;
  chatId: string | null;
  text: string;
  setText: (t: string) => void;
  box: RefObject<HTMLTextAreaElement | null>;
  /** The conversation's scrolling part: it keeps its place when the chat moves into or out of the folder's place. */
  log: RefObject<HTMLDivElement | null>;
  /** Code was switched on (deep research goes off: the two exclude each other). */
  onOn: () => void;
  /** Stops the answer being written (Esc in the message box). */
  onStop: () => void;
  /** The chat is one of a project's (projects/ProjectView.tsx): Code is on, in this folder, for good, and the folder's
   *  place is the project's, shared by its chats: it's told what this chat does to a file, and which file to open. */
  embed?: {
    /** The project. */ id?: string;
    folder: string;
    /** The mode a new chat starts in. */ allow?: CodeAllow;
    /** A new chat that isn't made yet: it can be one that keeps going. */ loopable?: boolean;
    onActivity: (a: CodeSpaceProps["activity"]) => void;
    onOpen: (o: NonNullable<CodeSpaceProps["open"]>) => void;
  };
  /** Something more at the end of the folder's row (a chat that can become a project says so there). */
  rowEnd?: ReactNode | ((loop: boolean) => ReactNode);
}
