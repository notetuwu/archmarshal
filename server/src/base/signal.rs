// AbortSignal and its controller in one: a thing that can be stopped, once, with why. Clones are the same signal.
use super::{Fail, Res};
use std::future::Future;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio_util::sync::CancellationToken;

#[derive(Clone, Debug, Default)]
pub struct Signal {
    token: CancellationToken,
    why: Arc<Mutex<Option<Fail>>>,
}
impl Signal {
    pub fn new() -> Signal {
        Signal::default()
    }
    /// Stops it, with why (the first one counts).
    pub fn abort(&self, why: &str) {
        self.abort_with(Fail::kind("AbortError", why));
    }
    pub fn abort_with(&self, why: Fail) {
        self.why.lock().unwrap().get_or_insert(why);
        self.token.cancel();
    }
    pub fn aborted(&self) -> bool {
        self.token.is_cancelled()
    }
    /// Why it was stopped.
    pub fn reason(&self) -> Fail {
        self.why.lock().unwrap().clone().unwrap_or_else(|| Fail::kind("AbortError", "This operation was aborted"))
    }
    /// signal.throwIfAborted()
    pub fn check(&self) -> Res {
        if self.aborted() { Err(self.reason()) } else { Ok(()) }
    }
    /// Until it's stopped.
    pub async fn wait(&self) {
        self.token.cancelled().await;
    }
    /// The work's result, or why it was stopped (the work is dropped then).
    pub async fn race<T>(&self, work: impl Future<Output = T>) -> Res<T> {
        tokio::select! {
            biased;
            () = self.token.cancelled() => Err(self.reason()),
            v = work => Ok(v),
        }
    }
    /// AbortSignal.timeout(ms)
    pub fn timeout(ms: u64) -> Signal {
        let s = Signal::new();
        let t = s.clone();
        super::go(async move {
            tokio::select! {
                () = tokio::time::sleep(Duration::from_millis(ms)) => {
                    t.abort_with(Fail::kind("TimeoutError", "The operation was aborted due to timeout"));
                }
                () = t.token.cancelled() => {}
            }
        });
        s
    }
    /// AbortSignal.any([…]): stopped when one of them is.
    pub fn any(of: &[&Signal]) -> Signal {
        let one = Signal::new();
        if let Some(s) = of.iter().find(|s| s.aborted()) {
            one.abort_with(s.reason());
            return one;
        }
        for s in of {
            let (s, one) = ((*s).clone(), one.clone());
            super::go(async move {
                tokio::select! {
                    () = s.token.cancelled() => one.abort_with(s.reason()),
                    () = one.token.cancelled() => {}
                }
            });
        }
        one
    }
    /// Stopped when this one is, or by itself.
    pub fn child(&self) -> Signal {
        Signal::any(&[self])
    }
    /// This one, but for no longer than that.
    pub fn within(&self, ms: u64) -> Signal {
        Signal::any(&[self, &Signal::timeout(ms)])
    }
}
/// Stops a signal when it's dropped (whoever waited has gone).
pub struct StopOnDrop(pub Signal);
impl Drop for StopOnDrop {
    fn drop(&mut self) {
        self.0.abort("The connection was closed.");
    }
}
