// What a part of the chat uses before it's made further down (useChat.ts makes the parts in order): put here when
// it's made, and read when it's called. One such object is made for each drawing of the chat, so a function reads
// what was made in the same drawing, as when all of the chat was one function.
import type { ChatEvent } from "../../shared/types";
import type { ChatRun } from "../../shared/projects";
import type { useStepsMode } from "../code/StepsMode";
import type { useSlash } from "../slash";
import type { News } from "../voice/Talk";
import type { Attached } from "./types";

export interface Late {
  send: (what?: string, files?: Attached[], retryAt?: number, redo?: boolean, news?: News) => Promise<void>;
  canEdit: (i: number) => boolean;
  catchUp: () => Promise<void>;
  join: (r: ChatRun, tries?: number) => Promise<void>;
  onEvent: (ev: ChatEvent) => void;
  ended: () => void;
  code: ReturnType<typeof useStepsMode>;
  slash: ReturnType<typeof useSlash>;
}
