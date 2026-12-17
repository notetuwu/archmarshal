// Stub: the functions of server/http_api other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug)]
pub struct WallFile {
    pub file: std::path::PathBuf,
    pub kind: String,
    pub size: u64,
}
/// What the server does with a request (`prod`: it serves the built page too).
pub fn handler(prod: bool) -> crate::base::serve::Handler {
    todo!()
}
/// The person's wallpaper for dark or light, as it was given.
pub async fn wallpaper_file(dark: bool, ext: &str) -> Option<WallFile> {
    todo!()
}
