// Search (Photon) set up through the queue: Java (one here that fits, a portable one, or installed with winget), then
// Photon's jar, then Photon started; and started again when the server starts, when it was running.
use super::fetch::Got;
use super::photon::*;
use super::state::{How, ME, dir_of, has_data, k, save, set_job};
use crate::base::*;
use crate::shared::maps::*;

fn java_job(phase: MapPhase, g: Got) {
    set_job(Some(MapJob {
        photon: Some(PhotonPart::Java),
        phase,
        done: g.done,
        total: g.total,
        rate: g.rate,
        ..MapJob::default()
    }));
}
fn fetching(g: &Got) -> MapPhase {
    if g.rate == 0.0 && g.done >= g.total { MapPhase::Checking } else { MapPhase::Downloading }
}

/// Setting up search: Java, then Photon's jar, then Photon started.
pub async fn set_up_search(how: How, signal: &Signal) -> Res {
    let dir = dir_of(MapPlace::Search);
    let Some(dir) = dir.filter(|d| has_data(MapPlace::Search, Some(d))) else { bail!("Download search first.") };
    photon_clear();
    let mut java = refresh_java(Some(&dir)).await.found;
    if java.is_none() && how == How::Portable {
        java_job(MapPhase::Downloading, Got::default());
        portable_java(&dir, signal, &|g| java_job(fetching(&g), g)).await?;
        java_job(MapPhase::Unpacking, Got::default());
        java = refresh_java(Some(&dir)).await.found;
        if java.is_none() {
            bail!("The portable Java doesn't run. Try Install Java.");
        }
    }
    if java.is_none() && how == How::Install {
        java_job(MapPhase::Installing, Got::default());
        let said = install_java(signal).await?;
        java = refresh_java(Some(&dir)).await.found;
        if java.is_none() {
            bail!("{}", format!("Java wasn't installed. {said}").trim());
        }
    }
    let Some(java) = java else { bail!("Search needs Java {JAVA_NEEDED} or newer, and none was found.") };
    let jar_job = |phase: MapPhase, g: Got| {
        let j = MapJob {
            photon: Some(PhotonPart::Jar),
            phase,
            done: g.done,
            total: g.total,
            rate: g.rate,
            ..MapJob::default()
        };
        set_job(Some(j));
    };
    jar_job(MapPhase::Looking, Got::default());
    get_jar(&dir, signal, &|g| jar_job(fetching(&g), g)).await?;
    k(|k| {
        k.photon.java = Some(java);
        k.photon.on = true;
    });
    save()?;
    set_job(None);
    run_photon().await;
    Ok(())
}

pub async fn refresh_java(dir: Option<&str>) -> JavaFound {
    let found = find_java(dir).await;
    ME.with_borrow_mut(|me| me.java = Some((found.clone(), js::now())));
    found
}

/// Starts search (Photon) with what was set up, kept running from then on.
pub async fn run_photon() {
    let Some(dir) = dir_of(MapPlace::Search) else { return };
    let Some(jar) = jar_in(&dir) else {
        photon_error("Photon isn't downloaded. Set up search again.");
        k(|k| k.photon.on = false);
        let _ = save();
        return;
    };
    let mut java = k(|k| k.photon.java.clone()).filter(|j| std::path::Path::new(j).exists());
    if java.is_none() {
        java = refresh_java(Some(&dir)).await.found;
    }
    // (A test's stand-in for Photon needs no Java.)
    if java.is_none() && std::env::var("MAPS_PHOTON_TEST_CMD").is_ok_and(|s| !s.is_empty()) {
        java = std::env::current_exe().ok().map(files::text);
    }
    let Some(java) = java else {
        photon_error(&format!("No Java {JAVA_NEEDED} or newer was found. Set up search again."));
        return;
    };
    k(|k| k.photon.java = Some(java.clone()));
    let (port, leftover) = k(|k| (k.photon.port, k.photon.pid));
    let on_started = Rc::new(|port: u16, pid: u32| {
        k(|k| {
            k.photon.port = Some(port as i64);
            k.photon.pid = Some(pid as i64);
        });
        let _ = save(); // (Next time.)
    });
    start_photon(PhotonStart { java, jar, folder: dir, port, leftover, on_started }).await;
}

/// Starts the queue when the server starts (what was under way goes on), and search if it was running.
pub fn start_maps() {
    let (queued, on) = k(|k| (!k.queue.is_empty(), k.photon.on));
    // (The tiles the map fetched lately are counted in the file now and then. A file that can't be written now is
    // tried again.)
    every(60_000, || {
        let due = super::terrain_source::KEPT_LATELY.get().0 > 0 && ME.with_borrow(|me| me.kept.is_some());
        if due {
            super::state::save_or_say();
        }
    });
    if queued {
        go(super::queue::run());
    }
    if on {
        go(run_photon());
    }
}
