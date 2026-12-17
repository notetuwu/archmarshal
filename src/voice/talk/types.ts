// The shapes conversation mode's parts share: what the island shows (Conversation), a task (Task), the microphone part
// it's given (VoiceLike), a turn about a task's news (News), and what useTalk is given (TalkProps).
import type { ChatMessage, ModelList } from "../../../shared/types";
import type { ChatRun } from "../../../shared/projects";

/** What the island shows of the conversation that holds the microphone (ChatIsland.tsx). */
export interface Conversation {
  chatId: string | null;
  /** The model talked with, by name. */
  talker: string;
  kind:
    "opening" | "listening" | "hearing" | "getting" | "thinking" | "speaking" | "muted" | "warn" | "push" | "paused";
  /** What the bar says ("Listening", "Hearing you: …"). */
  words: string;
  /** What's being heard so far. */
  heard: string;
  tasks: Task[];
  muted: boolean;
  /** It listens all the time (so it can be muted). */
  always: boolean;
  /** A reply is being written or said (so it can be stopped). */
  replying: boolean;
}
/** What a task the conversation started is doing (GET /api/talk/:chat/tasks). */
export interface Task {
  chatId: string;
  title: string;
  state: ChatRun["state"];
  doing: string;
}
/** What the microphone part (voice/Voice.tsx) gives. */
export interface VoiceLike {
  state: string;
  start: (held?: boolean) => void;
  stop: () => void;
  cancel: () => void;
}
/** A turn about a task's news: which task, and its title (the message is shown as coming from it). */
export interface News {
  taskId: string;
  title: string;
}

export interface TalkProps {
  /** It may use tools and start tasks (the Agent switch); off: it only talks. */
  agent: boolean;
  chatId: string | null;
  model: string;
  models: ModelList;
  busy: boolean;
  messages: (ChatMessage & { live?: boolean; error?: string; says?: string })[];
  voice: VoiceLike;
  /** What the view knows its answers by: the answer at `i` is drawn paced under `${paceKey}:${i}` (pace.ts). */
  paceKey: string;
  /** Sends it; why not, when it can't be sent now (no model picked, or still answering). */
  send: (text: string, news?: News) => "noModel" | "busy" | void;
  /** Says the message at `at` again, as `text` (what follows it goes): false when that can't be done now. */
  redo: (at: number, text: string) => boolean;
  /** Stops the turn being written (this chat's only). */
  stopReply: () => void;
  onOpenSettings: () => void;
}
