// Game mode: what leaves the graphics card and when it comes back, with a stand-in for the models; and on Windows the
// real look at the running programs.
use super::card::{Card, set_card};
use super::*;
use crate::gamestate::{card_held, change};
use crate::local::Loaded;
use crate::shared::network::ModelPlace;
use crate::shared::types::{Provider, ProviderKind};
use std::cell::{Cell, RefCell};

fn strata(model: &str) -> Loaded {
    Loaded { provider_id: "strata".into(), provider: "Strata".into(), model: model.into() }
}

#[test]
fn a_game_has_the_card() {
    task::run(async {
        let _data = crate::store::testing::folder();
        let ai = json!({ "strataUrl": "http://127.0.0.1:9", "ollamaUrl": "http://127.0.0.1:9", "findLocal": false });
        crate::store::write_settings(&json!({ "ai": ai })).unwrap();
        let loaded = Rc::new(RefCell::new(vec![strata("qwen")]));
        let busy = Rc::new(RefCell::new(String::new()));
        let stopped = Rc::new(Cell::new(0));
        let log = Rc::new(RefCell::new(Vec::<String>::new()));
        let (l1, l2, l3, b1, b2, g1, g2) =
            (loaded.clone(), loaded.clone(), loaded.clone(), busy.clone(), busy.clone(), log.clone(), log.clone());
        let st = stopped.clone();
        set_card(Card {
            loaded: Rc::new(move || {
                let v = l1.borrow().clone();
                Box::pin(async move { v })
            }),
            in_use: Rc::new(move |_| {
                let v = b1.borrow().clone();
                Box::pin(async move { v })
            }),
            stop_chats: Rc::new(move |_| {
                st.set(st.get() + 1);
                b2.borrow_mut().clear();
            }),
            unload: Rc::new(move |l| {
                g1.borrow_mut().push(format!("out {}", l.model));
                l2.borrow_mut().retain(|x| *x != l);
                Box::pin(async { Ok(()) })
            }),
            load: Rc::new(move |m| {
                g2.borrow_mut().push(format!("in {m}"));
                *l3.borrow_mut() = vec![strata(&m)];
                Box::pin(async { Ok(()) })
            }),
        });
        let log_is = |want: &[&str]| assert_eq!(*log.borrow(), want);
        let game = Some(Game { key: r"C:\g\a.exe".into(), name: "A".into() });
        let t = 1_000_000;
        seen(None, t).await;
        log_is(&[]);
        // An answer is let finish first.
        *busy.borrow_mut() = "is answering something".into();
        seen(game.clone(), t).await;
        log_is(&[]);
        assert!(card_held());
        busy.borrow_mut().clear();
        seen(game.clone(), t + 4000).await;
        log_is(&["out qwen"]);
        let ollama = Provider {
            id: "ollama".into(),
            kind: ProviderKind::Ollama,
            name: "Ollama".into(),
            base_url: "http://127.0.0.1:9".into(),
            local: true,
            place: ModelPlace::Here,
            ..Default::default()
        };
        let e = crate::local::room_for(&ollama, "m", false).await.unwrap_err();
        assert!(e.message.contains("Game mode is on (A)"), "{}", e.message);
        // Gone for a moment only: nothing is loaded. Gone for good: it comes back, once.
        seen(None, t + 8000).await;
        seen(game.clone(), t + 12000).await;
        seen(None, t + 16000).await;
        seen(None, t + 16000 + AFTER_MS - 1).await;
        log_is(&["out qwen"]);
        seen(None, t + 16000 + AFTER_MS).await;
        seen(None, t + 99000).await;
        log_is(&["out qwen", "in qwen"]);
        assert!(!crate::gamestate::game_mode().on);
        // Load anyway: it stays for that game, and the next game takes it again.
        log.borrow_mut().clear();
        seen(game.clone(), t + 200000).await;
        anyway().await;
        seen(game.clone(), t + 204000).await;
        log_is(&["out qwen", "in qwen"]);
        seen(None, t + 210000).await;
        seen(None, t + 250000).await;
        seen(game.clone(), t + 260000).await;
        log_is(&["out qwen", "in qwen", "out qwen"]);
        // Another model was loaded meanwhile: left alone.
        *loaded.borrow_mut() =
            vec![Loaded { provider_id: "ollama".into(), provider: "Ollama".into(), model: "x".into() }];
        change(|m| m.anyway = true);
        seen(None, t + 270000).await;
        seen(None, t + 310000).await;
        log_is(&["out qwen", "in qwen", "out qwen"]);
        // By hand, with answers stopped.
        crate::store::write_settings(&json!({ "games": { "stop": true } })).unwrap();
        log.borrow_mut().clear();
        *loaded.borrow_mut() = vec![strata("qwen")];
        *busy.borrow_mut() = "is answering something".into();
        by_hand(true).await;
        assert_eq!(stopped.get(), 1);
        seen(None, t + 400000).await;
        log_is(&["out qwen"]);
        by_hand(false).await;
        log_is(&["out qwen", "in qwen"]);
    });
}

#[test]
fn lines_of_a_look() {
    assert_eq!(line_of("-"), None);
    assert_eq!(line_of("  "), None);
    assert_eq!(line_of("steam:5\tPortal\r\n"), Some(Game { key: "steam:5".into(), name: "Portal".into() }));
    assert_eq!(line_of(r"C:\x\y.exe").map(|g| g.name), Some("y.exe".into()));
}

#[cfg(windows)]
#[test]
fn the_look_at_the_programs() {
    task::run(async {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("Spiel ä.exe");
        let root = std::env::var("SystemRoot").unwrap();
        std::fs::copy(std::path::Path::new(&root).join(r"System32\PING.EXE"), &exe).unwrap();
        use std::os::windows::process::CommandExt;
        let mut child = std::process::Command::new(&exe)
            .args(["-n", "60", "127.0.0.1"])
            .creation_flags(0x0800_0000)
            .spawn()
            .unwrap();
        let exe_s = exe.to_string_lossy().to_string();
        async fn first(extra: Vec<String>, not: Vec<String>) -> Option<Game> {
            let got = Rc::new(RefCell::new(None::<Option<Game>>));
            let g = got.clone();
            let end = watch(extra, not, Rc::new(move |x| *g.borrow_mut() = Some(x)), Rc::new(|| panic!("it ended")));
            for _ in 0..200 {
                if let Some(x) = got.borrow_mut().take() {
                    end();
                    return x;
                }
                sleep(100).await;
            }
            panic!("no look in 20 s")
        }
        let key = |g: Option<Game>| g.map(|g| g.key.to_lowercase());
        let low = Some(exe_s.to_lowercase());
        // (A real game may be running on this computer: it would be found before this one.)
        let mut real = vec![];
        while let Some(g) = first(vec![], real.clone()).await {
            real.push(g.key);
        }
        assert_eq!(key(first(vec![exe_s.clone()], real.clone()).await), low);
        assert_eq!(key(first(vec!["spiel ä.exe".into()], real).await), low, "by its name alone");
        assert_ne!(key(first(vec![exe_s.clone()], vec![exe_s.clone()]).await), low, "said not to be a game");
        let shown = running().await;
        assert!(shown.iter().all(|p| !p.path.is_empty() && !p.name.is_empty()));
        let _ = child.kill();
        let _ = child.wait();
    });
}
