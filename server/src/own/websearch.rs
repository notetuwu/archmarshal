// Archmarshal's own tools: its web search engine (SearXNG in Docker, crate::searxng; Settings → Web search). How it
// stands, starting it, setting it up, stopping it. Setting up and starting are begun through searxng as Settings
// begins them; this file only looks (and stops the container).
//
// One container, archmarshal-searxng, is shared by every copy of Archmarshal on this computer (and the apps that search
// through them). It is never remade from here: a container that is there, but that this copy didn't set up or that
// reads another folder's settings, is left as it is, and the answer says so (Settings → Web search is where the person
// deals with that). Docker itself is only ever installed by a set-up the person said yes to.
use super::Kind;
use super::tools::*;
use super::websearch_look::{Docker, NAME, describe, engine, look, shared, wait_job};
use crate::base::*;
use crate::refuse;

pub fn tools() -> Vec<OwnTool> {
    vec![status(), start(), setup(), stop()]
}

fn tool(name: &'static str, label: [&'static str; 3], risk: Risk, description: &str, f: Run) -> OwnTool {
    OwnTool {
        name,
        label,
        about: None,
        saying: None,
        description: description.into(),
        parameters: json!({ "type": "object", "properties": {} }),
        kinds: ALL,
        risk,
        run: f,
    }
}

fn status() -> OwnTool {
    tool(
        "search_engine_status",
        ["Look at web search", "Looking at web search", "Looked at web search"],
        Risk::Reads,
        "How Archmarshal's web search engine stands (SearXNG in Docker, Settings → Web search): whether Docker is installed and running, whether SearXNG is set up here, running and answering searches, and what's under way.",
        run(|_, _| async { done(describe(&look().await)) }),
    )
}

fn start() -> OwnTool {
    tool(
        "search_engine_start",
        ["Start web search", "Starting web search", "Started web search"],
        Risk::ChangesTheComputer,
        "Starts the web search engine that is set up here and isn't running: Docker if it isn't running, then SearXNG's container. Nothing is downloaded or installed. The user is asked first.",
        run(|_, ctx| async move {
            let l = look().await;
            if !l.busy.is_empty() {
                return done(format!("Under way already: {}", l.busy));
            }
            if !l.container.is_empty() && !l.mine {
                return Err(refused(shared(&l)));
            }
            if !l.here {
                return Err(refused(if l.container.is_empty() {
                    "Web search isn't set up here: search_engine_setup sets it up (the user is asked).".into()
                } else {
                    shared(&l)
                }));
            }
            if l.docker == Docker::Missing {
                refuse!(
                    "Docker isn't installed (any more), so SearXNG can't run: search_engine_setup sets it up again (the user is asked)."
                );
            }
            if l.docker == Docker::Ok && l.container.is_empty() {
                refuse!(
                    "SearXNG's container ({NAME}) is gone: search_engine_setup makes it again, which downloads SearXNG (the user is asked)."
                );
            }
            if l.answering {
                return done("Web search is running and answers searches already.");
            }
            let first = if l.docker == Docker::Stopped {
                "Archmarshal starts Docker Desktop first (in the background), then"
            } else {
                "Archmarshal starts"
            };
            let ask =
                format!("Start web search? {first} SearXNG's container {NAME}. Nothing is downloaded or installed.");
            Ok(Proposal::new(ask, async move {
                let now = look().await;
                if !now.container.is_empty() && !now.mine {
                    return Err(refused(shared(&now)));
                }
                if !now.here || (now.docker == Docker::Ok && now.container.is_empty()) {
                    refuse!("Things changed since the user was asked: nothing was started. Ask again.");
                }
                (engine().begin)("start");
                let how = wait_job(ctx.signal.as_ref()).await;
                Ok(OwnResult::text(format!("{how} {}", describe(&look().await))))
            })
            .into())
        }),
    )
}

fn setup() -> OwnTool {
    tool(
        "search_engine_setup",
        ["Set up web search", "Setting up web search", "Set up web search"],
        Risk::ChangesTheComputer,
        "Sets up Archmarshal's web search engine as Settings → Web search does: installs Docker Desktop if it's missing (Windows asks for permission), downloads SearXNG (about 200 MB) and runs it in Docker where only this computer reaches it. It runs in the background for a few minutes. The user is asked first, with what it would install and download. A SearXNG container that is there already is never made again.",
        run(|_, _| async move {
            let l = look().await;
            if !l.busy.is_empty() {
                return done(format!("Under way already: {}", l.busy));
            }
            if !l.container.is_empty() && (!l.mine || !l.here) {
                return Err(refused(shared(&l)));
            }
            if l.here && !l.container.is_empty() {
                return done(if l.answering {
                    "Web search is set up and answers searches."
                } else {
                    "Web search is set up here; search_engine_start starts it."
                });
            }
            if l.docker == Docker::Missing && !cfg!(windows) {
                refuse!("Docker isn't installed: the user installs it (docker.com), then web search can be set up.");
            }
            let first = match l.docker {
                Docker::Missing => {
                    "installs Docker Desktop (with winget: Windows asks for permission, it takes a few minutes, and the computer may need a restart before Docker runs), then "
                }
                Docker::Stopped => "starts Docker, then ",
                Docker::Ok => "",
            };
            let ask = format!(
                "Set up web search on this computer? Archmarshal {first}downloads SearXNG (about 200 MB) and runs it in Docker as the container {NAME}, where only this computer reaches it; it starts again with Archmarshal."
            );
            let was = l.docker;
            Ok(Proposal::new(ask, async move {
                let now = look().await;
                if !now.container.is_empty() {
                    return Err(refused(if now.mine && now.here {
                        "It's set up already: nothing more was done.".into()
                    } else {
                        shared(&now)
                    }));
                }
                if now.docker != was {
                    refuse!("Docker changed since the user was asked: nothing was done. Ask again.");
                }
                (engine().begin)("install");
                Ok(OwnResult::text(
                    "Setting up web search has begun, in the background (it takes a few minutes; Docker Desktop may ask for permission). search_engine_status shows how far it is, and so does Settings → Web search. Tell the user.",
                ))
            })
            .into())
        }),
    )
}

fn stop() -> OwnTool {
    tool(
        "search_engine_stop",
        ["Stop web search", "Stopping web search", "Stopped web search"],
        Risk::ChangesTheComputer,
        "Stops the web search engine's container (SearXNG in Docker). Docker keeps running; nothing is removed. Searches through it stop until it's started again (an app that searches starts it again by itself). The user is asked first.",
        run(|_, _| async move {
            let l = look().await;
            if !l.busy.is_empty() {
                refuse!("Not now: something is under way ({}).", l.busy);
            }
            if l.docker != Docker::Ok || l.container.is_empty() || l.container != "running" {
                return done("SearXNG isn't running: nothing to stop.");
            }
            if !l.mine || !l.here {
                return Err(refused(shared(&l)));
            }
            let ask = format!(
                "Stop web search (SearXNG's container {NAME} in Docker)? Searches through it stop working until it's started again: the chat's, the apps', and those of any other copy of Archmarshal on this computer that uses it. Docker keeps running, and nothing is removed."
            );
            Ok(Proposal::new(ask, async move {
                if let Err(e) = (engine().docker)(vec!["stop".into(), NAME.into()], 60_000).await {
                    refuse!("It couldn't be stopped: {}", e.message);
                }
                Ok(OwnResult::text(
                    "Web search is stopped (its container is, Docker keeps running). search_engine_start starts it again; an app that searches through it starts it again by itself.",
                ))
            })
            .into())
        }),
    )
}

pub fn web_search_guide(_kind: Kind) -> String {
    "Its web search engine (SearXNG in Docker): how it stands (search_engine_status), start, set up or stop it (search_engine_start, search_engine_setup, search_engine_stop).".into()
}
