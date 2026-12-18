// What the share server's two processes say to each other over the child's pipes (its input and output): the bytes of
// the visitors' connections, the bytes of files the desk lets the front have, and questions and answers as JSON. Each
// goes in frames of their own, many at once, so a film being watched doesn't hold up a page being opened:
//
//   kind (1 byte)  channel (4, little-endian)  length (4)  what it carries
//
//   DATA    the next bytes of a channel: a connection (its id given by Archmarshal, below 2^31), or a file being read
//           (its id the front's, from 2^31 up)
//   SHUT    that side of a channel has ended (a connection's visitor stopped sending; a file is all there)
//   RESET   a channel is cut, at once
//   CREDIT  4 bytes: so much more may be sent on that channel. Each side may have at most WINDOW bytes of a channel on
//           its way, so a slow visitor can't fill memory: what isn't taken yet isn't asked for
//   OPEN    Archmarshal to the front: a new connection; carries the visitor's address
//   MSG     a JSON message, and bytes after it (calls.rs)
//
// Archmarshal takes nothing the front sends on trust: a frame too large, bytes past a channel's credit, or anything it
// can't read, and the front's process is ended (the front's side is in guest/, Archmarshal's in front.rs and desk/).
pub mod calls;
mod frames;
pub mod mux;
pub mod pump;

pub use calls::{Calls, Msg};
pub use mux::{Chan, Mux};

pub const DATA: u8 = 1;
pub const SHUT: u8 = 2;
pub const RESET: u8 = 3;
pub const CREDIT: u8 = 4;
pub const OPEN: u8 = 5;
pub const MSG: u8 = 6;

/// Bytes of one channel that may be on their way at once, each way.
pub const WINDOW: u64 = 1 << 20;
/// The most a DATA frame carries.
pub const CHUNK: usize = 256 << 10;
/// Channels the front numbers itself (files it reads) start here.
pub const FRONT_CHANS: u32 = 1 << 31;
