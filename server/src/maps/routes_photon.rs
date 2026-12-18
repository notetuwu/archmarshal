// Search's routes:
//   POST   /api/maps/photon { java? }   set up search (Photon): Java (found, or java: "portable" / "install"), its jar, then
//                                      started; without a fitting Java and none asked for, nothing
//   POST   /api/maps/photon/start, /stop
//   DELETE /api/maps/photon             removes Photon and a portable Java, not the data
use super::photon::*;
use super::plan::queue_first;
use super::queue::poke;
use super::search::{refresh_java, run_photon};
use super::state::{How, KeptPhoton, ME, Queued, dir_of, has_data, k, save, set_job, stop_job};
use super::view::state;
use crate::base::*;
use crate::shared::maps::*;

fn no(message: &str) -> Handled {
    reply::reply(400, &json!({ "error": message }))
}

pub async fn handle(req: &Rc<Req>, m: &str, p: &str) -> Handled {
    if p == "/api/maps/photon" && m == "POST" {
        let b = req.json().await?;
        let dir = dir_of(MapPlace::Search);
        let Some(dir) = dir.filter(|d| has_data(MapPlace::Search, Some(d))) else {
            return no("Download search first.");
        };
        let how = match b["java"].as_str() {
            Some("portable") => How::Portable,
            Some("install") => How::Install,
            _ => How::Found,
        };
        // (Without a fitting Java and no way chosen, nothing starts: the page offers Portable Java and Install Java.)
        if how == How::Found && refresh_java(Some(&dir)).await.found.is_none() {
            return reply::reply(200, &state());
        }
        photon_clear();
        queue_first(Queued::Photon(how));
        save()?;
        poke();
        return reply::reply(200, &state());
    }
    if p == "/api/maps/photon" && m == "DELETE" {
        let dir = dir_of(MapPlace::Search);
        if ME.with_borrow(|me| me.job.as_ref().is_some_and(|j| j.photon.is_some())) {
            stop_job();
            set_job(None);
        }
        k(|k| {
            k.queue.retain(|q| !matches!(q, Queued::Photon(_)));
            k.photon = KeptPhoton::default();
        });
        stop_photon().await;
        photon_clear();
        if let Some(d) = dir {
            let d = photon_dirs(&d);
            let _ = std::fs::remove_dir_all(&d.jar);
            let _ = std::fs::remove_dir_all(&d.java);
        }
        ME.with_borrow_mut(|me| me.java = None);
        save()?;
        poke();
        return reply::reply(200, &state());
    }
    if let Some(c) = re!(r"^/api/maps/photon/(start|stop)$").captures(p).filter(|_| m == "POST") {
        if &c[1] == "stop" {
            k(|k| k.photon.on = false);
            stop_photon().await;
            photon_clear();
        } else {
            let dir = dir_of(MapPlace::Search);
            if dir.as_deref().and_then(jar_in).is_none() {
                return no("Set up search first.");
            }
            k(|k| k.photon.on = true);
            photon_clear();
            run_photon().await;
        }
        save()?;
        return reply::reply(200, &state());
    }
    Ok(None)
}
