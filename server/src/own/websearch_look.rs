// How the web search engine stands, for its tools (websearch.rs): Docker and the container looked at, said in plain
// words, and waiting for a set-up or start under way.
use super::paths::resolve;
use crate::base::*;
use crate::searxng::Job;
use std::cell::RefCell;

pub const NAME: &str = crate::searxng::NAME;

/// Docker as the web search runs it, and the rest of searxng this needs; tests put their own in (`set_engine`).
#[derive(Clone)]
pub struct Engine {
    pub docker: Rc<dyn Fn(Vec<String>, u64) -> Soon<Res<String>>>,
    /// "install" or "start"
    pub begin: Rc<dyn Fn(&str)>,
    pub job: Rc<dyn Fn() -> Option<Job>>,
    pub answers: Rc<dyn Fn() -> Soon<bool>>,
    pub installed: Rc<dyn Fn() -> bool>,
    pub url: Rc<dyn Fn() -> String>,
    pub dir: Rc<dyn Fn() -> String>,
}
thread_local! {
    static ENGINE: RefCell<Option<Engine>> = const { RefCell::new(None) };
}
pub fn engine() -> Engine {
    if let Some(e) = ENGINE.with_borrow(Clone::clone) {
        return e;
    }
    let e = Engine {
        docker: Rc::new(|args, ms| {
            Box::pin(async move {
                let a: Vec<&str> = args.iter().map(String::as_str).collect();
                crate::searxng::docker(&a, Some(ms)).await
            })
        }),
        begin: Rc::new(|action| crate::searxng::begin(action == "start")),
        job: Rc::new(crate::searxng::job),
        answers: Rc::new(|| Box::pin(crate::searxng::answers())),
        installed: Rc::new(crate::searxng::searxng_installed),
        url: Rc::new(crate::searxng::searxng_url),
        dir: Rc::new(|| files::text(crate::searxng::folder())),
    };
    ENGINE.set(Some(e.clone()));
    e
}
#[cfg(test)]
pub fn set_engine(e: Engine) {
    ENGINE.set(Some(e));
}
async fn docker(args: &[&str], ms: u64) -> Res<String> {
    (engine().docker)(args.iter().map(|s| s.to_string()).collect(), ms).await
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Docker {
    Missing,
    Stopped,
    Ok,
}
pub struct Look {
    pub docker: Docker,
    /// The container's state as Docker says it ("running", "exited"…), "" when there's none.
    pub container: String,
    /// The folder it reads its settings from.
    pub mount: String,
    /// It's this copy's: it reads this copy's settings folder.
    pub mine: bool,
    /// Set up by this copy (its port is known here).
    pub here: bool,
    pub answering: bool,
    pub busy: String,
}

pub async fn look() -> Look {
    let docker_now = match docker(&["version", "--format", "{{.Server.Version}}"], 8000).await {
        Ok(_) => Docker::Ok,
        Err(e) if re!(r"(?i)not recognized|ENOENT|not found").is_match(&e.message) => Docker::Missing,
        Err(_) => Docker::Stopped,
    };
    let (mut container, mut mount) = (String::new(), String::new());
    if docker_now == Docker::Ok {
        if let Ok(c) = docker(&["inspect", "-f", "{{.State.Status}}", NAME], 8000).await {
            container = js::trim(&c).to_string();
        }
        if !container.is_empty() {
            let f = r#"{{range .Mounts}}{{if eq .Destination "/etc/searxng"}}{{.Source}}{{end}}{{end}}"#;
            if let Ok(m) = docker(&["inspect", "-f", f, NAME], 8000).await {
                mount = js::trim(&m).to_string();
            }
        }
    }
    let e = engine();
    let mine = mount.is_empty() || resolve(&mount).to_lowercase() == resolve(&(e.dir)()).to_lowercase();
    let here = (e.installed)();
    let j = (e.job)();
    let answering = container == "running" && here && (e.answers)().await;
    let busy = match j {
        Some(j) if !j.done => j.step,
        _ => String::new(),
    };
    Look { docker: docker_now, container, mount, mine, here, answering, busy }
}

/// Said when the container is there but isn't this copy's to change.
pub fn shared(l: &Look) -> String {
    format!(
        "SearXNG's container ({NAME}) is on this computer already{}, but this copy of Archmarshal didn't set it up{}. It's shared and isn't made again or changed from a chat: nothing was done. If the user wants this copy to search through it, they look at it in Settings → Web search.",
        if l.mount.is_empty() { String::new() } else { format!(", reading its settings from {}", l.mount) },
        if !l.mount.is_empty() && !l.mine {
            " (another copy of Archmarshal did, or it's from before Archmarshal's folder moved)"
        } else {
            ""
        }
    )
}

pub fn describe(l: &Look) -> String {
    let docker = match l.docker {
        Docker::Missing => "Docker isn't installed.",
        Docker::Stopped => "Docker is installed but not running.",
        Docker::Ok => "Docker is running.",
    };
    let bx = if l.docker != Docker::Ok {
        String::new()
    } else if l.container.is_empty() {
        format!(" There is no SearXNG container ({NAME}).")
    } else {
        let other = if l.mine {
            String::new()
        } else {
            format!(
                ", reading another folder's settings ({}): it's shared with another copy of Archmarshal, or from before Archmarshal's folder moved",
                l.mount
            )
        };
        format!(" SearXNG's container {NAME} is {}{other}.", l.container)
    };
    let set = if l.here {
        let how = if l.answering {
            " and answers searches"
        } else if l.container == "running" {
            ", running but not answering yet"
        } else {
            ""
        };
        format!(" It's set up for this Archmarshal at {}{how}.", (engine().url)())
    } else {
        " It isn't set up for this Archmarshal.".into()
    };
    let busy = if l.busy.is_empty() { String::new() } else { format!(" Under way: {}", l.busy) };
    format!("Web search (SearXNG): {docker}{bx}{set}{busy}")
}

/// Waits for the set-up or start under way to finish (three minutes at most): how it ended.
pub async fn wait_job(signal: Option<&Signal>) -> String {
    let t0 = js::now();
    while js::now() - t0 < 180_000 && !signal.is_some_and(Signal::aborted) {
        match (engine().job)() {
            None => return "Done.".into(),
            Some(j) if j.done => {
                return match j.error {
                    Some(e) if !e.is_empty() => format!("It didn't work: {e}"),
                    _ if !j.step.is_empty() => j.step,
                    _ => "Done.".into(),
                };
            }
            _ => sleep(1000).await,
        }
    }
    let step = (engine().job)().map(|j| j.step).filter(|s| !s.is_empty()).unwrap_or_else(|| "…".into());
    format!("Still under way: {step} Settings → Web search shows how far it is.")
}
