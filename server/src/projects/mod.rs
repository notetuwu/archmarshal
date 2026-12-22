// Projects: a folder with several chats that work at the same time (shared/projects). Each project is one file in
// data/projects/. A chat of a project works in the project's folder itself, or in a git worktree of its own (a copy
// on a branch of its own, in data/worktrees/<project>/<chat>), whose work is later merged back or thrown away.
//
//   GET    /api/projects                   every project with its chats, as the left bar lists them
//   GET    /api/projects/:id               one, with what it keeps
//   POST   /api/projects {folder, name?, fromChat?}      PATCH /api/projects/:id {name?, defaults?, instructions?, folders?, hide?, office?,
//                                                               icon?, color?, pinned?}
//   DELETE /api/projects/:id               (its chats stay; worktrees are left as they are)
//   POST   /api/projects/:id/chats {model?, allow?, place?, title?, text?}   a new chat; with `text` its first turn starts
//   GET    /api/projects/:id/chats/:chatId/diff          what a worktree chat changed since it started
//   POST   /api/projects/:id/chats/:chatId/merge         its work into the project's folder; the worktree goes
//   POST   /api/projects/:id/chats/:chatId/discard       the worktree and its work go
//   GET    /api/projects/:id/view   PUT (ProjectLayout)  how the person left the project's page
//   /api/projects/:id/tests…                             the project's tests (code/tests_run, shared/tests)
//   /api/projects/:id/automations…                       what runs by itself in it (automations, shared/automations)
//   POST   /api/projects/:id/office/suggest {model}      rooms for its office, as a model would divide it (office)
//
// Git is only ever run in the project's folder and in data/worktrees, and nothing outside those is changed.
//
// The parts: store, summary, layout, edit (the projects themselves), chats, git, worktrees and merge (their chats and
// their work), and routes.
mod chats;
mod common;
mod delete;
mod edit;
mod git;
mod kept;
mod layout;
mod merge;
mod routes;
mod store;
mod summary;
#[cfg(test)]
mod tests;
mod worktrees;

pub use chats::{NewChat, new_project_chat};
pub use delete::delete_chat_fully;
pub use edit::{chat_to_project, make_project, project_list, rename_project};
pub use git::{Git, git, who};
pub use routes::handle_projects;
pub use store::{read_project, write_project};
