// Starting an update: marked as running at once, refused when it may not run now, then carried out in the background.
use super::{ProgramUpdate, idle, with};
use crate::base::*;
use crate::shared::program_update::*;

impl ProgramUpdate {
    /// Starts the update in the background. Why it can't be started ("": it has, or already runs).
    pub async fn start(&self) -> String {
        if self.running() {
            return String::new();
        }
        let it = self.0.clone();
        if !(it.managed)() {
            return "It isn't installed on this computer.".into();
        }
        if !it.can_run {
            return format!("Run this in a terminal: {}", it.command);
        }
        // (Marked as running before looking whether it may: whatever asks meanwhile already waits.)
        let over = Signal::new();
        with(self.key(), |l| {
            l.over = over.clone();
            l.job = UpdateJob { phase: JobPhase::Running, step: "Checking…".into(), ..idle() };
        });
        let why = self.blocked().await;
        if !why.is_empty() {
            with(self.key(), |l| l.job = idle());
            over.abort("over");
            return why;
        }
        let key = self.key();
        let told = Signal::new();
        let t = told.clone();
        let tell: Rc<dyn Fn(&str)> = Rc::new(move |line: &str| {
            t.abort("told");
            let (step, pct) = match re!(r"^(.*?)\s*(\d{1,3}(?:\.\d+)?)\s?%$").captures(line) {
                Some(c) => (c[1].to_string(), c[2].parse::<f64>().ok().map(|p| p.min(100.0))),
                None => (line.to_string(), None),
            };
            with(key, |l| {
                if !step.is_empty() {
                    l.job.step = js::cut(&step, 300).to_string();
                }
                l.job.pct = pct;
            });
        });
        let work = go(async move {
            let r = (it.run)(tell).await;
            let blocked = r.as_ref().err().filter(|e| e.is("Blocked")).map(|e| e.message.clone());
            with(key, |l| {
                l.job = match (&r, &blocked) {
                    (_, Some(_)) => idle(),
                    (Ok(()), _) => UpdateJob { phase: JobPhase::Done, ..idle() },
                    (Err(e), _) => {
                        UpdateJob { phase: JobPhase::Error, error: js::cut(&e.message, 600).into(), ..idle() }
                    }
                };
                l.cache = None;
            });
            over.abort("over");
            blocked
        });
        // (An update that says it may not run says so here, before it tells anything.)
        tokio::select! {
            biased;
            r = work => r.ok().and_then(Result::ok).flatten().unwrap_or_default(),
            () = told.wait() => String::new(),
        }
    }
}
