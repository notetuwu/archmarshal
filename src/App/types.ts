// The places the frame shows: a chat, search, an app, Mail, Drive or a project.
export type View =
  | { kind: "chat"; id: string | null }
  | { kind: "search" }
  | { kind: "app"; id: string }
  | { kind: "mail" }
  | { kind: "drive" }
  | { kind: "project"; id: string };
