// Rooms for a project's office (shared/office), suggested by a model: it's shown the project's name, its folders'
// names and its chats' titles, and says which departments this very project has, or that it needs none. Nothing is
// kept here: the person sees the suggestion in the office's settings and saves it, or doesn't.
mod suggest;
#[cfg(test)]
mod tests;

pub use suggest::{rooms_in, suggest_rooms};
