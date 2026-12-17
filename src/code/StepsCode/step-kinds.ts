// Code mode's steps by kind: each kind's mark, and what a step is (code, a change, one that must stay in sight).
import {
  Bot,
  Map as MapIcon,
  CircleHelp,
  FilePlus,
  FileText,
  Globe,
  ListChecks,
  Pencil,
  Search,
  Terminal,
  Wrench,
} from "lucide-react";
import type { CodeStep } from "../../../shared/code";
import type { Part } from "../../../shared/types";

/** The picture a browser step took of the page (its name; see loop/LoopParts.tsx), when it took one. */
export const shotOf = (s: CodeStep) => (s as { shot?: string }).shot || "";

export const ICONS: Record<CodeStep["kind"], typeof Terminal> = {
  run: Terminal,
  read: FileText,
  edit: Pencil,
  write: FilePlus,
  search: Search,
  todo: ListChecks,
  web: Globe,
  agent: Bot,
  question: CircleHelp,
  plan: MapIcon,
  other: Wrench,
};
export const isCode = (p: Part): p is CodeStep => p.type === "code";
export const changed = (s: CodeStep) => (s.kind === "edit" || s.kind === "write") && !!s.changes?.length;
/** A step that must stay in sight however the trail is folded: it waits for the person, or it didn't work. */
export const stepStays = (s: CodeStep) => s.status === "asking" || s.status === "error" || s.status === "denied";
