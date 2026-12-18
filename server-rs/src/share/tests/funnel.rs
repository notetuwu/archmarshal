// tests/drive-share-mail.test.ts, "funnel setup": Tailscale Funnel set up from one button, brought back after a restart,
// paused and stopped — with Tailscale and winget faked (tests/fixtures/fake-tailscale.mjs, as the TypeScript tests had
// them): nothing reaches the real one. One test, as they run one after another on the same stand-in.
use super::kit::*;
use crate::base::*;
use crate::share::funnel::tailscale::Step;
use crate::share::funnel::*;
use crate::share::mail::base_for;
use crate::share::server::share_port;
use crate::share::state::{Change, set_sharing_state, sharing_state};

fn state(f: &std::path::Path) -> Value {
    serde_json::from_str(&std::fs::read_to_string(f).unwrap_or_default()).unwrap_or(Value::Null)
}
async fn until_set_up(k: &Kit, ms: u64) -> Value {
    let mut r = json!({});
    for _ in 0..ms / 100 {
        r = k.owner("GET", "/api/drive-shares", json!({})).await.json;
        let step = js::text(&r["funnel"]["setup"]["step"]);
        if step == "done" || step == "failed" {
            break;
        }
        sleep(100).await;
    }
    r
}

#[test]
fn funnel_setup() {
    let _turn = crate::store::testing::fake_ts_turn();
    task::run(async {
        let k = Kit::start(false).await;
        crate::share::server::set_public_base("");
        let port = k.port;

        // Sets Tailscale Funnel up from one button.
        let ts = k.data_file("fake-ts.json");
        let (tailscale, winget) = fake_tailscale(&ts);
        let opened: Rc<std::cell::RefCell<Vec<String>>> = Rc::default();
        let reached: Rc<std::cell::RefCell<Vec<String>>> = Rc::default();
        let (o, r2, t2) = (opened.clone(), reached.clone(), ts.clone());
        use_funnel_tools(|t| {
            t.tailscale = tailscale.clone();
            t.winget = winget.clone();
            t.open = Rc::new(move |u| {
                o.borrow_mut().push(u);
                Box::pin(async { Ok(()) })
            });
            t.reaches = Rc::new(move |origin| {
                r2.borrow_mut().push(origin);
                let t2 = t2.clone();
                Box::pin(async move {
                    sleep(500).await;
                    js::truthy(&state(&t2)["reaches"])
                })
            });
            t.patience = 3000;
        });
        let made = k.owner("POST", "/api/drive-shares/setup", json!({})).await;
        assert_eq!(made.status, 200);
        assert!(!made.json["funnel"]["setup"].is_null(), "answers with its state at once, while it goes on");
        let mut seen = std::collections::HashSet::new();
        let mut r = json!({});
        for _ in 0..200 {
            r = k.owner("GET", "/api/drive-shares", json!({})).await.json;
            let step = js::text(&r["funnel"]["setup"]["step"]);
            seen.insert(step.clone());
            if step == "done" || step == "failed" {
                break;
            }
            sleep(200).await;
        }
        assert_eq!(r["funnel"]["setup"]["step"], "done", "{}", r["funnel"]["setup"]["error"]);
        for s in ["install", "signin", "enable", "verify"] {
            assert!(seen.contains(s), "{seen:?}");
        }
        assert_eq!(
            *opened.borrow(),
            ["https://login.tailscale.com/a/fake1", "https://login.tailscale.com/f/funnel?node=fake2"],
            "the sign-in page, then Tailscale's own page that allows Funnel"
        );
        let st = state(&ts);
        assert!(js::truthy(&st["funnel"]), "funnel is on");
        assert!(js::text(&st["funnelCmd"]).contains("--https=8443"));
        assert!(js::text(&st["funnelCmd"]).contains(&format!("http://127.0.0.1:{port}")), "{}", st["funnelCmd"]);
        assert!(
            reached.borrow().contains(&"https://pc.tail1.ts.net:8443".to_string()),
            "through the funnel's own port"
        );
        assert_eq!(r["funnel"]["address"], "https://pc.tail1.ts.net:8443");
        assert_eq!(r["funnel"]["port"], port);
        assert_eq!(r["funnel"]["running"], true);
        assert_eq!(base_for(), "https://pc.tail1.ts.net:8443", "invite links and the Origin check use it from here on");

        // Switches Funnel on even when the phone's serve is on 443 already, and leaves that serve alone.
        teardown_funnel().await;
        let ts = k.data_file("fake-ts-phone.json");
        std::fs::write(
            &ts,
            json!({ "installed": true, "state": "Running", "https": true, "serving": true, "servePort": 5180 })
                .to_string(),
        )
        .unwrap();
        let (tailscale, winget) = fake_tailscale(&ts);
        reached.borrow_mut().clear();
        let (r2, t2) = (reached.clone(), ts.clone());
        use_funnel_tools(|t| {
            t.tailscale = tailscale;
            t.winget = winget;
            t.open = Rc::new(|_| Box::pin(async { Ok(()) }));
            t.reaches = Rc::new(move |o: String| {
                r2.borrow_mut().push(o.clone());
                let s = state(&t2);
                Box::pin(async move { s["funnel"] == true && s["funnelPort"] == port && o.ends_with(":8443") })
            });
            t.patience = 3000;
        });
        assert!(!tailscale_status().await.funnel, "the phone's serve isn't Funnel");
        k.owner("POST", "/api/drive-shares/setup", json!({})).await;
        let r = until_set_up(&k, 10_000).await;
        assert_eq!(r["funnel"]["setup"]["step"], "done", "{}", r["funnel"]["setup"]["error"]);
        let st = state(&ts);
        assert!(st["funnel"] == true && st["funnelPort"] == port, "Funnel switched on for the share server");
        assert_eq!(r["funnel"]["address"], "https://pc.tail1.ts.net:8443");
        assert_eq!(*reached.borrow(), ["https://pc.tail1.ts.net:8443"]);
        teardown_funnel().await;
        let st = state(&ts);
        assert_eq!(st["funnel"], false);
        assert_eq!(st["serving"], true, "the phone's serve on 443 is untouched");

        // Comes back after a restart only where sharing was on, and leaves another copy's Funnel alone.
        let ts = k.data_file("fake-ts-restore.json");
        let write = |o: Value| {
            let mut v = json!({ "installed": true, "state": "Running", "https": true });
            v.as_object_mut().unwrap().extend(o.as_object().unwrap().clone());
            std::fs::write(&ts, v.to_string()).unwrap();
        };
        let (tailscale, _) = fake_tailscale(&ts);
        use_funnel_tools(|t| t.tailscale = tailscale);
        write(json!({ "funnel": false }));
        set_sharing_state(Change { on: Some(false), paused: Some(false), ..Default::default() }).unwrap();
        restore_funnel().await;
        assert_eq!(funnel_state().address, "", "never set up: nothing is opened");
        set_sharing_state(Change { on: Some(true), ..Default::default() }).unwrap();
        restore_funnel().await;
        assert_eq!(funnel_state().address, "https://pc.tail1.ts.net:8443");
        assert_eq!(base_for(), "https://pc.tail1.ts.net:8443");
        assert_eq!(state(&ts)["funnelPort"], port, "Funnel switched on again for it");
        close_funnel().await;
        assert_eq!(state(&ts)["funnel"], false, "and off when Archmarshal quits");
        // (A share server of another copy answers there.)
        let (l, at) = crate::base::serve::listen_free(0, 0).await.unwrap();
        let other = crate::base::serve::Server::start(
            l,
            Rc::new(|_| Box::pin(async { crate::base::reply::whole(200, &[("X-Archmarshal-Share", "1")], "") })),
        );
        teardown_funnel().await;
        write(json!({ "funnel": true, "funnelPort": at }));
        restore_funnel().await;
        assert_eq!(funnel_state().address, "", "another copy's Funnel isn't taken over");
        assert_eq!(state(&ts)["funnelPort"], at, "nor pointed elsewhere");
        other.close();
        teardown_funnel().await;

        // Stays closed when what it keeps can't be read.
        let file = k.data_file("drive-sharing.json");
        let kept = std::fs::read_to_string(&file).unwrap();
        std::fs::write(&file, "{ half").unwrap();
        assert!(sharing_state().paused);
        std::fs::write(&file, kept).unwrap();

        // Reports Tailscale missing without breaking, and tears down cleanly.
        no_tailscale(&k.data);
        if share_port() == 0 {
            crate::share::server::start_share_server_here(Some(0)).await.unwrap();
        }
        let port = share_port();
        let made = k.owner("POST", "/api/drive-shares/setup", json!({})).await;
        assert_eq!(made.status, 200);
        let r = until_set_up(&k, 10_000).await;
        assert_eq!(r["funnel"]["setup"]["step"], "failed");
        assert!(
            re!(r"(?i)install Tailscale").is_match(&js::text(&r["funnel"]["setup"]["error"])),
            "it says what's missing"
        );
        assert_eq!(r["funnel"]["running"], true, "the share server still answers this computer");
        assert_eq!(r["tailscale"]["installed"], false);
        teardown_funnel().await;
        assert!(funnel_state().setup.is_none(), "back to not set up");
        assert_eq!(funnel_state().address, "");
        assert_eq!(base_for(), format!("http://127.0.0.1:{port}"), "invite links fall back to this computer's address");
        k.stop().await;
    });
}

// (Resumed, the share server starts as it does for the person: the real locked program, ARCHMARSHAL_EXE.)
#[test]
#[ignore = "needs ARCHMARSHAL_EXE"]
fn funnel_pauses_until_resumed_over_a_restart_too_and_stops_for_good() {
    let _turn = crate::store::testing::fake_ts_turn();
    task::run(async {
        let k = Kit::start(false).await;
        let exe = std::env::var("ARCHMARSHAL_EXE").expect("ARCHMARSHAL_EXE: a built archmarshal.exe");
        crate::locked::TEST_EXE.set(Some(exe.into()));
        crate::share::server::set_public_base("");
        let ts = k.data_file("fake-ts-pause.json");
        std::fs::write(
            &ts,
            json!({ "installed": true, "state": "Running", "https": true, "serving": true, "servePort": 5180 })
                .to_string(),
        )
        .unwrap();
        let (tailscale, _) = fake_tailscale(&ts);
        let t2 = ts.clone();
        use_funnel_tools(|t| {
            t.tailscale = tailscale;
            t.open = Rc::new(|_| Box::pin(async { Ok(()) }));
            t.reaches = Rc::new(move |_| {
                let on = state(&t2)["funnel"] == true;
                Box::pin(async move { on })
            });
            t.patience = 3000;
        });
        let set_up = || async {
            assert_eq!(k.owner("POST", "/api/drive-shares/setup", json!({})).await.status, 200);
            for _ in 0..100 {
                let step = funnel_state().setup.map(|s| s.step);
                if matches!(step, Some(Step::Done | Step::Failed)) {
                    break;
                }
                sleep(50).await;
            }
            assert_eq!(funnel_state().setup.map(|s| (s.step, s.error)), Some((Step::Done, None)));
        };
        set_up().await;
        std::fs::create_dir_all(k.at("sub")).unwrap();
        let s = crate::share::store::create_share(
            &json!("d1"),
            &json!("sub"),
            &json!("pia@example.org"),
            &json!("view"),
            &Value::Null,
        )
        .unwrap();
        k.put("a.txt", "hi");
        let inv = crate::share::mail::send_invite(&s.id).await.unwrap().unwrap();
        let signed = k.call("POST", &format!("/inv/{}", inv.token), Opts::default()).await;
        let cookie_ = signed.header("set-cookie").split(';').next().unwrap().to_string();
        let was = share_port();
        let paused = k.phone("POST", "/api/drive-shares/pause", json!({})).await; // (From a paired phone too.)
        assert_eq!(paused.status, 200);
        assert_eq!(paused.json["funnel"]["paused"], true);
        assert_eq!(paused.json["funnel"]["closing"], false, "Tailscale says it's gone");
        assert_eq!(paused.json["funnel"]["address"], "");
        assert_eq!(state(&ts)["funnel"], false);
        assert_eq!(state(&ts)["serving"], true, "the phone's own address stays");
        assert!(tokio::net::TcpStream::connect(("127.0.0.1", was)).await.is_err(), "the share server is down");
        let e = crate::share::server::start_share_server(None).await.unwrap_err();
        assert!(e.message.contains("paused"), "and nothing starts it");
        let r =
            k.owner("POST", "/api/drive-shares", json!({ "drive": "d1", "rel": "", "email": "new@example.org" })).await;
        assert_eq!(r.status, 409, "nobody is invited meanwhile");
        restore_funnel().await;
        assert_eq!(share_port(), 0, "a restart doesn't bring it back");
        assert_eq!(state(&ts)["funnel"], false);
        // Resumed: the same guest is still in.
        set_up().await;
        let me = reqwest::Client::new()
            .get(format!("http://127.0.0.1:{}/api/me", share_port()))
            .header("cookie", &cookie_)
            .send()
            .await
            .unwrap();
        assert_eq!(me.status().as_u16(), 200);
        // A pause while it's being set up wins over it.
        k.owner("POST", "/api/drive-shares/pause", json!({})).await;
        k.owner("POST", "/api/drive-shares/setup", json!({})).await;
        k.owner("POST", "/api/drive-shares/pause", json!({})).await;
        sleep(1500).await;
        assert_eq!(state(&ts)["funnel"], false, "the setup under way opened nothing after the pause");
        assert_eq!(share_port(), 0);
        assert!(funnel_state().paused);
        // Stopped: everything shared is gone.
        assert!(!crate::share::store::list_shares().unwrap().is_empty());
        let stopped = k.owner("POST", "/api/drive-shares/stop", json!({})).await;
        assert_eq!(stopped.status, 200);
        assert_eq!(
            [stopped.json["funnel"]["on"].clone(), stopped.json["funnel"]["paused"].clone()],
            [json!(false), json!(false)]
        );
        assert!(crate::share::store::list_shares().unwrap().is_empty());
        assert_eq!(state(&ts)["funnel"], false);
        let n = |f: &str| state(&k.data_file(f)).as_array().map_or(0, Vec::len);
        assert_eq!(n("drive-share-sessions.json"), 0, "no sign-in left");
        assert_eq!(n("drive-share-invites.json"), 0, "no link left");
        assert!(k.exists("a.txt"), "the files stay");
        assert!(!sharing_state().on);
        k.stop().await;
    });
}
