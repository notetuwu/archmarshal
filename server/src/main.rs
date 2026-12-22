// Archmarshal's server. What starts lies in start/; each feature has a folder, as listed in docs/code.md.
// (No console window for the installed program; a copy started from a terminal prints there, start/console.rs.)
#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]
#![allow(dead_code, unused_imports)]
#[macro_use]
mod base;
mod activity;
mod ai;
mod app_share;
mod apps;
mod automations;
mod basalt;
mod browser_open;
mod chat;
mod claude;
mod code;
mod desktop;
mod drive;
mod events_socket;
mod games;
mod gamestate;
mod google;
mod http_api;
mod kokoro;
mod limits;
mod live;
mod local;
mod locked;
mod loops;
mod machines;
mod mail_ai;
mod mail_desk;
mod maps;
mod office;
mod ollama;
mod own;
mod phonemes;
mod place;
mod program_update;
mod projects;
mod proxy;
mod remote;
mod research;
mod runs;
mod searxng;
mod share;
mod shared;
mod sharpen;
mod skills;
mod speech;
mod start;
mod store;
mod strata;
mod subscriptions;
mod suggest;
mod talk;
mod term;
#[cfg(windows)]
mod uia;
#[cfg(not(windows))]
#[path = "uia/none.rs"]
mod uia;
mod update;
mod usage;
mod voice;
mod web;

fn main() {
    start::main();
}
