// Projects: a folder with several chats that work at the same time (shared/projects.ts). Each project is one file in
// data/projects/. A chat of a project works in the project's folder itself, or in a git worktree of its own (a copy
// on a branch of its own, in data/worktrees/<project>/<chat>), whose work is later merged back or thrown away.
//
//   GET    /api/projects                   every project with its chats, as the left bar lists them
//   GET    /api/projects/:id               one, with what it keeps
//   POST   /api/projects {folder, name?, fromChat?}      PATCH /api/projects/:id {name?, defaults?, instructions?, folders?, hide?, office?}
//   DELETE /api/projects/:id               (its chats stay; worktrees are left as they are)
//   POST   /api/projects/:id/chats {model?, allow?, place?, title?, text?}   a new chat; with `text` its first turn starts
//   GET    /api/projects/:id/chats/:chatId/diff          what a worktree chat changed since it started
//   POST   /api/projects/:id/chats/:chatId/merge         its work into the project's folder; the worktree goes
//   POST   /api/projects/:id/chats/:chatId/discard       the worktree and its work go
//   GET    /api/projects/:id/view   PUT (ProjectLayout)  how the person left the project's page
//   /api/projects/:id/tests…                             the project's tests (code/tests.ts, shared/tests.ts)
//   POST   /api/projects/:id/office/suggest {model}      rooms for its office, as a model would divide it (office.ts)
//
// Git is only ever run in the project's folder and in data/worktrees, and nothing outside those is changed.
//
// The parts: store.ts, summary.ts, layout.ts, edit.ts (the projects themselves), chats.ts, git.ts, worktrees.ts and
// merge.ts (their chats and their work), and routes.ts.
export { readProject } from "./store";
export { git, who } from "./git";
export { deleteChatFully } from "./merge";
export { newProjectChat } from "./chats";
export { chatToProject, makeProject, projectList, renameProject } from "./edit";
export { handleProjects } from "./routes";
