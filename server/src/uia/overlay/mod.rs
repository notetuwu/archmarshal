// What Archmarshal shows over the person's other windows: a speech bubble that writes out the answer as it comes, with
// an X to close it, and a line from it that grows over to what it's about (the tool is uia/point.rs). It's there
// for the turn the person last asked for, whenever Archmarshal's own window isn't in front (minimised, or behind
// another): the window shows the answer itself.
//
// It has an island at the bottom too, a dark capsule: what's being done now, and buttons to mute the conversation,
// stop the answer and end it (island.rs, acts.rs).
//
// Parts: scene.rs (what is to be shown, set from any thread), window.rs and frame.rs (the windows and the one thread they need,
// like the stop key's: windows want a message loop), place.rs (where the bubble goes), draw.rs (how it looks, in the
// theme's colours), ink.rs (the line to what it's about, and other
// marks), canvas.rs (GDI+, on a picture with transparency), plain.rs (an answer's Markdown as plain words), typing.rs (the words
// coming one after another), words.rs (single words of a text, for that),
// surface.rs (what the bubble and the island are made of).
mod acts;
mod canvas;
mod draw;
mod frame;
mod ink;
mod island;
mod place;
mod plain;
mod scene;
mod surface;
mod types;
mod typing;
mod window;
mod words;

pub use acts::talk_said;
#[cfg(test)]
pub use scene::change;
pub use scene::{
    How, Mark, aside, begin, brand, close_at, closed, finish, guide, join, leave, round, status, unmark, write,
};
