// What the share server's front asks of Archmarshal: who a visitor is, what they may reach, and everything that reads or
// writes something. (Being ported: the overview comes with open.rs.)
pub mod answer;
pub mod drive;
pub mod open;
pub mod own_links;
pub mod replace;
pub mod reply;
pub mod targets;
pub mod visitor;
pub use reply::{Ask, Reply, json, json_with, no, refusal};
