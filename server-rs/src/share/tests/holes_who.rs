// tests/drive-share-holes.test.ts, "who gets in": an invite opened from webmail works and another site's request
// doesn't, a share taken away ends its sign-ins and links, and only a device that had access may ask for a code.
use super::holes::*;
use super::kit::*;
use crate::base::*;
use crate::share::mail::send_invite;
use crate::share::store::remove_share;
use crate::share::tries::reset_tries;

fn headers(h: &[(&str, &str)]) -> Opts {
    Opts { headers: h.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect(), ..Default::default() }
}

#[test]
fn an_invite_opened_from_webmail_works_another_sites_request_doesnt() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("mail/a.txt", "a");
        let id = share("d1", "mail", "mail@example.org", "").unwrap().id;
        let inv = send_invite(&id).await.unwrap().unwrap();
        let at = format!("/inv/{}", inv.token);
        let open = |p: &str, mode: &str, dest: &str| {
            let o = headers(&[("sec-fetch-site", "cross-site"), ("sec-fetch-mode", mode), ("sec-fetch-dest", dest)]);
            let (k, p) = (&k, p.to_string());
            async move { k.call("GET", &p, o).await.status }
        };
        assert_eq!(open(&at, "no-cors", "image").await, 403, "as a picture on another page");
        assert_eq!(open(&at, "navigate", "iframe").await, 403, "in a frame of another page");
        assert_eq!(open("/api/me", "navigate", "document").await, 403, "only the page and invites");
        for i in 0..10 {
            k.call("POST", &format!("/inv/wrong{i}"), Opts::default()).await;
        }
        assert_eq!(open(&at, "navigate", "document").await, 200, "clicked");
        for ua in ["Discordbot/2.0", "WhatsApp/2", "Mozilla/5.0"] {
            let seen = k.call("GET", &at, headers(&[("user-agent", ua)])).await;
            assert_eq!(seen.header("set-cookie"), "", "a preview of the link signs nobody in");
        }
        let evil = k.call("POST", &at, headers(&[("origin", "https://evil.example")])).await;
        assert_eq!(evil.status, 403, "nor does another site press the button");
        let pressed = k.call("POST", &at, Opts::default()).await;
        assert_eq!(pressed.status, 200, "and the link still works after all that, wrong tries of others included");
        assert!(pressed.header("set-cookie").contains("am_share="));
        reset_tries();
        assert_eq!(k.call("POST", &at, Opts::default()).await.status, 403, "once");
        for e in std::fs::read_dir(k.data.path()).unwrap() {
            let e = e.unwrap();
            let name = e.file_name().to_string_lossy().to_string();
            if name.contains(".log") {
                let text = std::fs::read_to_string(e.path()).unwrap_or_default();
                assert!(!text.contains(&inv.token), "{name} doesn't hold the token");
            }
        }
        k.stop().await;
    });
}

#[test]
fn a_share_taken_away_ends_the_sign_in_and_its_links_sharing_again_later_starts_anew() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("again/a.txt", "a");
        let g = guest(&k, "again@example.org", "again", "view");
        let inv = send_invite(&g.id).await.unwrap().unwrap();
        remove_share(&g.id).unwrap();
        share("d1", "again", "again@example.org", "").unwrap();
        assert_eq!(k.get("/api/me", &g.cookie).await.status, 401);
        assert_eq!(k.call("POST", &format!("/inv/{}", inv.token), Opts::default()).await.status, 403);
        k.stop().await;
    });
}

#[test]
fn a_device_that_never_had_access_cant_ask_for_a_code_and_one_whose_shares_are_gone_neither() {
    task::run(async {
        let k = Kit::start(false).await;
        k.put("time/a.txt", "a");
        let g = guest(&k, "time@example.org", "time", "view");
        let c = format!("am_share_device={}", crate::share::tokens::remember_device("time@example.org"));
        let asked = k.call(
            "POST",
            "/request-code",
            Opts { body: Some(br#"{"email":"time@example.org"}"#.to_vec()), ..Default::default() },
        );
        assert_eq!(asked.await.status, 403);
        let mails = k.mails.clone();
        crate::share::mail::set_send_mail(Some(Rc::new(move |m| {
            let mails = mails.clone();
            Box::pin(async move {
                sleep(600).await;
                mails.borrow_mut().push(m);
                Ok(())
            })
        })));
        let began = js::now();
        assert_eq!(k.call("POST", "/request-code", cookie(&c)).await.status, 200);
        assert!(js::now() - began < 300, "it doesn't wait for the mail");
        sleep(700).await;
        assert_eq!(
            k.mails.borrow().last().map(|m| m.to.clone()).as_deref(),
            Some("time@example.org"),
            "which goes all the same"
        );
        remove_share(&g.id).unwrap();
        reset_tries();
        assert_eq!(k.get("/api/known", &c).await.json["email"], Value::Null);
        assert_eq!(k.call("POST", "/request-code", cookie(&c)).await.status, 403);
        k.stop().await;
    });
}
