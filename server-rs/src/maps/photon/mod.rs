// Search on the downloaded database (Settings → Map data → Set up search): Photon (https://github.com/komoot/photon),
// a Java program, answering on 127.0.0.1 only. The queue asks for the steps, and the routes proxy the answers.
//
// - Java: Photon 1.x needs Java 21 or newer (its README: "photon requires Java, version 21+"). One that's here is used
//   (the portable one in <search folder>/java first, then JAVA_HOME, PATH, and the usual folders of Temurin, Microsoft
//   and Oracle); else a portable Temurin JRE (a zip from Adoptium, unpacked into <search folder>/java) or one installed
//   with winget.
// - Photon: the newest 1.x release's jar from GitHub, into <search folder>/photon, checked by the SHA-256 GitHub lists.
//   (The database is "photon-db-planet-1.0": graphhopper's page says it fits Photon's major release 1.)
// - Running it: `java -jar photon-1.x.jar serve -data-dir <search folder>/search -listen-ip 127.0.0.1 -listen-port N`
//   (the folder that holds photon_data), kept running while Archmarshal runs: started again if it ends by itself, up to
//   3 times in 10 minutes, and ended with Archmarshal.
mod jar;
mod java;
mod leftover;
mod now;
mod run;

pub use jar::{get_jar, jar_in};
pub use java::{find_java, install_java, java_major, portable_java, tar};
pub use now::{end_all, photon_clear, photon_error, photon_now, stop_photon};
pub use run::{PhotonStart, start_photon};
use std::path::{Path, PathBuf};

/// The Java Photon 1.x needs at least.
pub const JAVA_NEEDED: u32 = 21;
/// Photon's major version the downloaded database is for.
const PHOTON_MAJOR: u32 = 1;
pub const DEFAULT_PORT: u16 = 2322;

/// Where Photon's parts are, within the search piece's folder (the one holding search/photon_data).
pub struct Dirs {
    pub data: PathBuf,
    pub java: PathBuf,
    pub jar: PathBuf,
}
pub fn photon_dirs(folder: &str) -> Dirs {
    let data = Path::new(folder).join("search");
    Dirs { java: data.join("java"), jar: data.join("photon"), data }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct JavaFound {
    pub found: Option<String>,
    pub version: Option<String>,
    pub portable: bool,
}
