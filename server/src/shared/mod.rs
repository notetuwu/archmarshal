// What the server and the page share (the TypeScript's shared/): the types they say to each other, and the small
// rules both sides follow (cutting steps, where a server is, a theme as CSS, cleaning what apps send). The page keeps
// its own copy in TypeScript; these must say the same.
#[macro_use]
pub mod macros;
pub mod num;

pub mod activity;
pub mod automations;
pub mod code;
pub mod drive;
pub mod drive_share;
pub mod editor;
pub mod languages;
pub mod live;
pub mod loops;
pub mod mail_desk;
pub mod manner;
pub mod maps;
pub mod network;
pub mod office;
pub mod own_settings;
pub mod program_update;
pub mod projects;
pub mod protocol;
pub mod runs;
pub mod sayable;
pub mod step_cut;
pub mod strata;
pub mod term;
pub mod tests;
pub mod theme;
pub mod types;
pub mod update;
pub mod voice_names;
pub mod voicetext;

#[cfg(test)]
mod from_ts_tests;
