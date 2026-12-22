// The portal's server (main.ts): its API, and for each added app a themed proxy its page is shown through, each on the
// first free port from where it starts looking. While developing (`npm run dev`, scripts/dev.mjs) Vite serves the
// page and passes /api on to this; `--prod` serves the built page as well. What answers lies in http_api; this starts it
// and what goes with it, and runs the shutdown work on Ctrl+C or when the session ends.
use crate::base::serve::{Server, listen_free};
use crate::base::{Rc, after, go, sleep};
use crate::{desktop, share};

fn env_port(name: &str) -> Option<u16> {
    std::env::var(name).ok().and_then(|p| p.trim().parse().ok()).filter(|p| *p > 0)
}

pub async fn serve(prod: bool) {
    let (listener, port) = match listen_free(env_port("PORT").unwrap_or(8787), 200).await {
        Ok(l) => l,
        Err(e) => {
            eprintln!("Could not start: {}", e.message);
            desktop::exit(1);
        }
    };
    share::set_api_port(port);
    crate::live::note_start();
    crate::update::init();
    let server = Server::start(listener, crate::http_api::handler(prod));
    // An update stops the server so the new version can take the port; the installed app notes where it runs and opens
    // its window. (And the public address of shared folders goes with it: share's funnel.)
    desktop::on_shutdown(Rc::new(move || {
        let server = server.clone();
        Box::pin(async move {
            let closed = async {
                server.cut();
                while server.open() > 0 {
                    sleep(10).await;
                }
            };
            futures_util::join!(share::close_funnel(), share::stop_share_server(), closed);
        })
    }));
    desktop::started(port);
    // The apps' pages are shown through ports after the API's (or from APP_PORT), each started when first needed.
    crate::proxy::start_proxies(env_port("APP_PORT").unwrap_or(port.saturating_add(1)));
    // Apps marked to start with the portal, if they aren't running.
    crate::apps::start_apps_marked();
    // Sharing Drive folders: invites and sign-in codes go through Gmail when an account that can send is connected
    // (the share server itself is started when a share is made or set up).
    share::wire_share_mail();
    // Sharing was on before: the share server and its public address back, for guests. (A test copy has no such state
    // of its own and does nothing; paused, nothing is started.)
    after(3000, || {
        go(share::restore_funnel());
    });
    // Mail asks a page that comes (back) what it shows.
    crate::mail_desk::listen();
    // Loops that a restart cut off go on from where they were.
    crate::loops::take_up_soon();
    // A start of Strata's that's under way is taken up, and its model stopped once nobody has asked it for a while.
    crate::strata::start_strata();
    crate::basalt::start_basalt();
    // The local model programs Settings says start by themselves (Ollama; Strata with the model it ran last).
    // (Not onto the card while a game runs: Strata's comes after it, games.)
    crate::games::start_games();
    after(2500, || {
        go(async {
            let settings = crate::store::read_settings();
            // (Without AI, nothing of it is started.)
            if !settings.side.ai {
                return;
            }
            let auto = settings.ai.auto_start;
            if auto.ollama {
                go(crate::ollama::ensure_ollama(false));
            }
            if auto.strata || auto.basalt {
                crate::games::first_look().await;
                if auto.strata && crate::gamestate::card_held() {
                    crate::games::after_game();
                } else {
                    // (One after the other: only one of them is loaded, Strata's first when both are set.)
                    go(async move {
                        if auto.strata {
                            crate::strata::ensure_strata().await;
                        }
                        if auto.basalt {
                            crate::basalt::ensure_basalt().await;
                        }
                    });
                }
            }
        });
    });
    // The projects' automations: watching what they watch, and the clock.
    crate::automations::start_automations();
    // Newer versions of the apps that came from a drive.
    crate::apps::start_looking();
    // SearXNG set up here: have Docker and it running by the time an app searches.
    after(4000, crate::searxng::start_searxng_if_set_up);
    after(5000, crate::maps::start_maps);
    let data = crate::base::files::text(crate::store::data());
    if prod {
        println!("Running at http://localhost:{port} (data in {data})");
    } else {
        println!("API on port {port} (data in {data})");
    }
    ended().await;
    desktop::stop_server().await;
    desktop::exit(0);
}

/// Until Ctrl+C, or the session ends (the person signs out, the computer shuts down), or the terminal closes.
async fn ended() {
    #[cfg(windows)]
    {
        use tokio::signal::windows::{ctrl_break, ctrl_c, ctrl_close, ctrl_logoff, ctrl_shutdown};
        let (Ok(mut a), Ok(mut b), Ok(mut c), Ok(mut d), Ok(mut e)) =
            (ctrl_c(), ctrl_break(), ctrl_close(), ctrl_logoff(), ctrl_shutdown())
        else {
            return std::future::pending().await;
        };
        tokio::select! {
            _ = a.recv() => {}
            _ = b.recv() => {}
            _ = c.recv() => {}
            _ = d.recv() => {}
            _ = e.recv() => {}
        }
    }
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        let (Ok(mut a), Ok(mut b), Ok(mut c)) =
            (signal(SignalKind::interrupt()), signal(SignalKind::terminate()), signal(SignalKind::hangup()))
        else {
            return std::future::pending().await;
        };
        tokio::select! {
            _ = a.recv() => {}
            _ = b.recv() => {}
            _ = c.recv() => {}
        }
    }
}
