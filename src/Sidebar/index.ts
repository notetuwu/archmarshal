// The left bar (Sidebar.tsx): a new chat, search, the projects, the chats of no project, the terminals kept, the apps,
// and settings and theme at the bottom.
//   props.ts             — what the App gives it
//   ProjectsSection.tsx, ProjectRow.tsx, ProjectMenu.tsx — the projects, one line each, and a project's menu
//   ChatsSection.tsx, ChatRow.tsx — the chats of no project, one line each
//   AppsList.tsx         — the apps with a page
//   SideFoot.tsx         — the bottom: rebuild, terminal, games, settings, theme
//   useSeen.ts           — the dot of a chat that finished since it was looked at
//   parts.tsx            — small shared things
export { Sidebar } from "./Sidebar";
