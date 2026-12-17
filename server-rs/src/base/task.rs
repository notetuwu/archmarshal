// The server's one thread, and work on it. All of the server's own state is `thread_local!` there, as it was in the
// TypeScript: between two awaits nothing else runs, so state read and then changed without an await in between is safe.
// What takes long (big files, searches, pictures) goes to `heavy`, a few threads that come when needed and go again.
use super::{Fail, Res};
use futures_util::FutureExt;
use std::future::Future;
use std::panic::AssertUnwindSafe;
use std::rc::Rc;
use std::time::Duration;
use tokio::task::{AbortHandle, JoinHandle, LocalSet, spawn_local};

/// Runs the program's work on this thread until `main` is through.
pub fn run<T>(main: impl Future<Output = T>) -> T {
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .max_blocking_threads(16)
        .thread_keep_alive(Duration::from_secs(5))
        .build()
        .expect("a runtime");
    LocalSet::new().block_on(&rt, main)
}

/// Work that goes on by itself (`void f()`). A panic in it is said in the log and ends only that work.
pub fn go<T: 'static>(work: impl Future<Output = T> + 'static) -> JoinHandle<Res<T>> {
    spawn_local(async move {
        AssertUnwindSafe(work).catch_unwind().await.map_err(|p| {
            let why = p
                .downcast_ref::<String>()
                .cloned()
                .or_else(|| p.downcast_ref::<&str>().map(|s| (*s).to_string()))
                .unwrap_or_default();
            eprintln!("[panic] {why}");
            Fail::kind("Panic", "Something went wrong inside Archmarshal.")
        })
    })
}
/// Work that would hold the thread up, on another one.
pub async fn heavy<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> Res<T> {
    tokio::task::spawn_blocking(work).await.map_err(|e| Fail::kind("Panic", e.to_string()))
}
pub async fn sleep(ms: u64) {
    tokio::time::sleep(Duration::from_millis(ms)).await;
}

/// setTimeout / setInterval's answer. Dropping it doesn't stop it; `stop` does.
#[derive(Clone, Debug)]
pub struct Timer(AbortHandle);
impl Timer {
    pub fn stop(&self) {
        self.0.abort();
    }
}
/// setTimeout(f, ms)
pub fn after(ms: u64, f: impl FnOnce() + 'static) -> Timer {
    let t = go(async move {
        sleep(ms).await;
        f();
    });
    Timer(t.abort_handle())
}
/// setInterval(f, ms)
pub fn every(ms: u64, f: impl Fn() + 'static) -> Timer {
    let t = go(async move {
        loop {
            sleep(ms).await;
            f();
        }
    });
    Timer(t.abort_handle())
}

/// A promise several can wait for (`let job: Promise | null`, asked again while it runs): clones give the same result.
pub type Shared<T> = futures_util::future::Shared<super::Soon<T>>;
pub fn shared<T: Clone + 'static>(work: impl Future<Output = T> + 'static) -> Shared<T> {
    let s = work.boxed_local().shared();
    // (It goes on even when nobody waits any more, as a promise does.)
    go(s.clone().map(|_| ()));
    s
}
/// One after another: `line = line.then(work)`.
#[derive(Clone, Default)]
pub struct Line(Rc<tokio::sync::Mutex<()>>);
impl Line {
    pub async fn run<T>(&self, work: impl Future<Output = T>) -> T {
        let _turn = self.0.lock().await;
        work.await
    }
}
