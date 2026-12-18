// An update's life with a stand-in program: refused, failed, held back meanwhile, done.
use super::*;
use std::cell::Cell;

thread_local! {
    static INSTALLED: RefCell<String> = RefCell::new("1.0.0".into());
    static FINISH: RefCell<Option<tokio::sync::oneshot::Sender<Res>>> = const { RefCell::new(None) };
    static BLOCK: RefCell<String> = const { RefCell::new(String::new()) };
    static CHECKS: Cell<u32> = const { Cell::new(0) };
}
fn fake(key: &'static str, can_run: bool) -> ProgramUpdate {
    program_update(Updatable {
        key,
        managed: Rc::new(|| true),
        can_run,
        command: "fake update".into(),
        installed: Rc::new(|| Box::pin(async { Ok(INSTALLED.with_borrow(Clone::clone)) })),
        check: Rc::new(|| {
            Box::pin(async {
                CHECKS.set(CHECKS.get() + 1);
                let installed = INSTALLED.with_borrow(Clone::clone);
                Ok(json!({ "installed": installed, "latest": "1.1.0", "newer": installed != "1.1.0" }))
            })
        }),
        run: Rc::new(|tell| {
            Box::pin(async move {
                let why = BLOCK.with_borrow(Clone::clone);
                if !why.is_empty() {
                    return Err(Fail::kind("Blocked", why));
                }
                tell("Downloading 42%");
                let (tx, rx) = tokio::sync::oneshot::channel();
                FINISH.set(Some(tx));
                rx.await.unwrap_or(Ok(()))?;
                INSTALLED.set("1.1.0".into());
                Ok(())
            })
        }),
    })
}

#[test]
fn an_update_from_start_to_end() {
    task::run(async {
        let u = fake("fake", true);
        let s = u.status(false).await.unwrap();
        assert_eq!((s.installed.as_str(), s.latest.as_str(), s.newer), ("1.0.0", "1.1.0", Some(true)));
        u.status(false).await.unwrap();
        assert_eq!(CHECKS.get(), 1, "kept");

        BLOCK.set("A chat is working.".into());
        assert_eq!(u.start().await, "A chat is working.");
        assert!(!u.running());
        BLOCK.set(String::new());
        u.blocked_by(Rc::new(|| Box::pin(async { "Not now.".to_string() })));
        assert_eq!(u.start().await, "Not now.");
        assert_eq!(u.status(false).await.unwrap().blocked, "Not now.");
        u.blocked_by(Rc::new(|| Box::pin(async { String::new() })));

        assert_eq!(u.start().await, "");
        assert!(u.running());
        let s = u.status(false).await.unwrap();
        assert_eq!((s.job.step.as_str(), s.job.pct), ("Downloading", Some(42.0)));
        let stop = Signal::new();
        stop.abort("x");
        assert_eq!(u.settled(Some(&stop)).await.unwrap_err().message, "Stopped");
        let waiting = go({
            let u = u.clone();
            async move { u.settled(None).await }
        });
        sleep(20).await;
        assert!(!waiting.is_finished(), "held back while it runs");
        FINISH.take().unwrap().send(Err(Fail::new("The installer failed."))).unwrap();
        waiting.await.unwrap().unwrap().unwrap();
        let s = u.status(false).await.unwrap();
        assert_eq!((s.job.phase, s.job.error.as_str()), (JobPhase::Error, "The installer failed."));

        assert_eq!(u.start().await, "");
        FINISH.take().unwrap().send(Ok(())).unwrap();
        u.settled(None).await.unwrap();
        let s = u.status(false).await.unwrap();
        assert_eq!((s.job.phase, s.installed.as_str(), s.newer), (JobPhase::Done, "1.1.0", Some(false)));

        assert_eq!(fake("fake2", false).start().await, "Run this in a terminal: fake update");
    });
}
