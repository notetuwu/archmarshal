// A gate for work that costs the computer real work (limits.rs): at most so many at once, a line behind them.
use crate::base::*;
use std::cell::Cell;

/// At most `max` of these at once; more wait in line, and past `line` waiting they're refused (429). For what costs the
/// computer real work (thumbnails, previews, folders read), which a guest could otherwise ask for hundreds of times at once.
pub struct Gate {
    turns: tokio::sync::Semaphore,
    waiting: Cell<usize>,
    line: usize,
}
impl Gate {
    pub const fn new(max: usize, line: usize) -> Gate {
        Gate { turns: tokio::sync::Semaphore::const_new(max), waiting: Cell::new(0), line }
    }
    pub async fn run<T>(&self, work: impl Future<Output = Res<T>>) -> Res<T> {
        let turn = match self.turns.try_acquire() {
            Ok(t) => t,
            Err(_) => {
                if self.waiting.get() >= self.line {
                    return Err(fail!(429; "Too many requests. Wait a minute."));
                }
                self.waiting.set(self.waiting.get() + 1);
                let t = self.turns.acquire().await;
                self.waiting.set(self.waiting.get() - 1);
                t.map_err(|_| fail!("closed"))?
            }
        };
        let out = work.await;
        drop(turn);
        out
    }
}
