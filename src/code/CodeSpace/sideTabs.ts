// The tabs at the top of code mode's side bar. A tab whose panel is a file of its own in ../side/ names it here.
import type { ReactNode } from "react";
import {
  Building2,
  ChartColumn,
  CircleX,
  Files,
  FileType,
  GitBranch,
  ListTodo,
  MessageSquare,
  Search,
} from "lucide-react";
import type { SideProps } from "../side/types";
import { SearchPanel } from "../side/SearchPanel";
import { TodoPanel } from "../side/TodoPanel";
import { ProblemsPanel } from "../side/ProblemsPanel";
import { StatsPanel } from "../side/StatsPanel";
import { TypesPanel } from "../side/TypesPanel";

/** The tabs at the top of the side bar: the files, and what else is done with the folder. `Panel`: a tab that is a
 *  file of its own in side/ (the files and source control are drawn here). */
export const SIDE_TABS: {
  id: string;
  name: string;
  icon: typeof Files;
  command: string;
  Panel?: (p: SideProps) => ReactNode;
}[] = [
  // (Only in a project's own side bar: its page draws it, CodeSpaceProps.inside.)
  { id: "chats", name: "codeSpace.side.chats", icon: MessageSquare, command: "side.chats" },
  { id: "files", name: "codeSpace.side.files", icon: Files, command: "side.files" },
  { id: "search", name: "codeSpace.side.search", icon: Search, command: "side.search", Panel: SearchPanel },
  { id: "git", name: "codeSpace.side.git", icon: GitBranch, command: "side.git" },
  { id: "problems", name: "codeSpace.side.problems", icon: CircleX, command: "side.problems", Panel: ProblemsPanel },
  { id: "todos", name: "codeSpace.side.todos", icon: ListTodo, command: "side.todos", Panel: TodoPanel },
  { id: "stats", name: "codeSpace.side.stats", icon: ChartColumn, command: "side.stats", Panel: StatsPanel },
  { id: "types", name: "codeSpace.side.types", icon: FileType, command: "side.types", Panel: TypesPanel },
  // (Only in a project: the project's page draws it, CodeSpaceProps.office.)
  { id: "office", name: "codeSpace.side.office", icon: Building2, command: "side.office" },
];
