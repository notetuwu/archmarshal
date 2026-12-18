// The queue of map data that runs in the background, one job at a time (it's one hard drive): downloads wait for their
// folder, no pause and the night hours; moves and setting up search go at once. A job that fails is tried again later.
use super::jobs::{do_move, get_area, get_piece};
use super::photon::photon_error;
use super::plan::{may_run, next_start};
use super::search::set_up_search;
use super::state::{ME, Queued, WAKE, dir_of, k, save_or_say, set_job};
use crate::base::*;
use crate::shared::maps::*;

/// Waits, unless something changed meanwhile (`poke`).
async fn nap(ms: i64) {
    let wake = WAKE.with(|w| w.clone());
    tokio::select! {
        () = sleep(ms.max(0) as u64) => {}
        () = wake.notified() => {}
    }
}
/// Something changed (a piece queued, the limit, the hours): the queue looks again at once.
pub fn poke() {
    WAKE.with(|w| w.notify_waiters());
    if !ME.with_borrow(|me| me.running) {
        // (As in JavaScript, its first steps are taken now, up to its first wait: the job a move begins is in the
        // answer to the request that queued it. The rest goes on by itself.)
        use futures_util::FutureExt;
        let mut f = Box::pin(std::panic::AssertUnwindSafe(run()).catch_unwind());
        let w = futures_util::task::noop_waker();
        match f.as_mut().poll(&mut std::task::Context::from_waker(&w)) {
            std::task::Poll::Pending => drop(go(f)),
            std::task::Poll::Ready(Err(_)) => eprintln!("[panic] the map data queue"),
            std::task::Poll::Ready(Ok(())) => {}
        }
    }
}

fn folder_for(q: &Queued) -> Option<String> {
    match q {
        Queued::Piece(p) => dir_of(MapPlace::parse(p.as_str()).unwrap_or_default()),
        Queued::Area(_) => dir_of(MapPlace::Terrain),
        _ => None,
    }
}

pub async fn run() {
    if ME.with_borrow(|me| me.running) {
        return;
    }
    ME.with_borrow_mut(|me| me.running = true);
    struct Done;
    impl Drop for Done {
        fn drop(&mut self) {
            ME.with_borrow_mut(|me| me.running = false);
        }
    }
    let _done = Done;
    let mut fails = 0u32;
    loop {
        let (queue, paused) = k(|k| (k.queue.clone(), k.paused));
        let next =
            queue.iter().find(|q| !q.is_download() || (!paused && folder_for(q).is_some() && may_run())).cloned();
        let Some(next) = next else {
            let later = if paused { None } else { queue.iter().find(|q| q.is_download() && folder_for(q).is_some()) };
            let Some(later) = later else {
                set_job(None);
                return;
            };
            let until = next_start();
            let (piece, area) = match later {
                Queued::Piece(p) => (Some(*p), None),
                Queued::Area(a) => (None, Some(a.clone())),
                _ => (None, None),
            };
            let j = MapJob {
                piece,
                area,
                phase: MapPhase::Waiting,
                note: "night".into(),
                until: Some(until),
                ..MapJob::default()
            };
            set_job(Some(j));
            nap((until - js::now()).min(600_000)).await;
            continue;
        };
        let ctrl = Signal::new();
        ME.with_borrow_mut(|me| me.ctrl = Some(ctrl.clone()));
        // (Out of the night hours while it runs: stopped, to go on from there when they come again.)
        let (c2, download) = (ctrl.clone(), next.is_download());
        let watch = every(30_000, move || {
            if download && !may_run() {
                c2.abort("This operation was aborted");
            }
        });
        let got = match &next {
            Queued::Piece(p) => get_piece(*p, &folder_for(&next).unwrap_or_default(), &ctrl).await,
            Queued::Area(a) => get_area(a, &folder_for(&next).unwrap_or_default(), &ctrl).await,
            Queued::Move(place, to) => do_move(*place, to.clone(), &ctrl).await,
            Queued::Photon(how) => set_up_search(*how, &ctrl).await,
        };
        watch.stop();
        ME.with_borrow_mut(|me| me.ctrl = None);
        let e = match got {
            Ok(()) => {
                k(|k| k.queue.retain(|q| !q.same(&next)));
                save_or_say();
                fails = 0;
                continue;
            }
            Err(e) => e,
        };
        if ctrl.aborted() {
            continue;
        }
        // (Setting up search isn't tried again by itself: Windows' question may have been answered no. It says why.)
        if matches!(next, Queued::Photon(_)) {
            k(|k| k.queue.retain(|q| !q.same(&next)));
            save_or_say();
            set_job(None);
            photon_error(&e.message);
            eprintln!("[maps] {}", e.message);
            continue;
        }
        fails += 1;
        // (Damaged: the same file again would be as bad, and it's up to 140 GB. Tomorrow there may be another.)
        let wait = if e.is("Damaged") { 86_400_000 } else { (30 * 60_000).min(30_000 * 2i64.pow((fails - 1).min(6))) };
        let was = ME.with_borrow(|me| me.job.clone());
        let mut j = MapJob {
            done: was.as_ref().map_or(0, |j| j.done),
            total: was.as_ref().map_or(0, |j| j.total),
            ..MapJob::default()
        };
        match &next {
            Queued::Piece(p) => j.piece = Some(*p),
            Queued::Area(a) => j.area = Some(a.clone()),
            Queued::Move(p, _) => j.moving = Some(*p),
            Queued::Photon(_) => {}
        }
        j.phase = MapPhase::Error;
        j.note = e.message.clone();
        j.until = Some(js::now() + wait);
        set_job(Some(j));
        eprintln!("[maps] {}", e.message);
        nap(wait).await;
    }
}
