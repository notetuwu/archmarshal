// The programs behind an address on this computer, for stopping an app: found by the port, ended by process id.
use super::helpers::{local, port_of};
use super::procs;
use crate::apps::{LiveApp, forget, manifest_of};
use crate::base::*;
use crate::proxy::proxy_ports;
use crate::refuse;
use std::cell::RefCell;

/// How the programs on this computer are looked at and ended; tests put their own in.
#[derive(Clone)]
pub struct System {
    /// The processes that listen on a port of this computer (by id).
    pub listeners: Rc<dyn Fn(u16) -> Soon<Vec<u32>>>,
    /// A process's program ("node.exe"), or "" when it can't be told.
    pub name_of: Rc<dyn Fn(u32) -> Soon<String>>,
    /// Ends a process and what it started, by its id.
    pub end: Rc<dyn Fn(u32) -> Soon<Res>>,
}
thread_local! {
    static SYSTEM: RefCell<Option<System>> = const { RefCell::new(None) };
}
pub fn system() -> System {
    SYSTEM.with_borrow(Clone::clone).unwrap_or_else(|| System {
        listeners: Rc::new(|p| Box::pin(procs::listeners(p))),
        name_of: Rc::new(|p| Box::pin(procs::name_of(p))),
        end: Rc::new(|p| Box::pin(procs::end(p))),
    })
}
/// For tests: their own in its place (None: the real one again).
#[cfg(test)]
pub fn set_system(s: Option<System>) {
    SYSTEM.set(s);
}

/// The one program that answers at an app's address on this computer: its id and name. Refused when it can't be told
/// for sure, or is Archmarshal itself.
pub async fn program_at(a: &LiveApp) -> Res<Option<(u32, String)>> {
    if !local(&a.url) {
        refuse!("{} runs at {}, not on this computer: it can't be stopped from here.", a.name, a.url);
    }
    let port = port_of(&a.url);
    if port == 0 || port == crate::share::api_port() || proxy_ports().contains(&port) {
        refuse!("{} is Archmarshal's own address: nothing is stopped there.", a.url);
    }
    let sys = system();
    let pids = (sys.listeners)(port).await;
    if pids.is_empty() {
        return Ok(None);
    }
    if pids.len() > 1 {
        let l: Vec<String> = pids.iter().map(u32::to_string).collect();
        refuse!(
            "More than one program listens at {} (processes {}), so which one is {} can't be told: nothing is stopped. The user can stop it themselves.",
            a.url,
            l.join(", "),
            a.name
        );
    }
    let pid = pids[0];
    if pid == std::process::id() || pid == procs::parent_id() || pid <= 4 {
        refuse!("What answers at {} is Archmarshal itself or the system: it isn't stopped.", a.url);
    }
    let name = (sys.name_of)(pid).await;
    Ok(Some((pid, if name.is_empty() { "a program".into() } else { name })))
}

/// Ends the program and waits until the app stops answering (ten seconds at most).
pub async fn end_at(a: &LiveApp, was: u32) -> Res {
    let Some((now, _)) = program_at(a).await? else { return Ok(()) };
    if now != was {
        refuse!(
            "Another program answers at {} now (process {now}, not {was}): nothing was stopped. Ask the user again.",
            a.url
        );
    }
    if let Err(e) = (system().end)(now).await {
        refuse!("It couldn't be ended ({}).", e.message.split('\n').next().unwrap_or(""));
    }
    forget(&a.url);
    let t0 = js::now();
    while js::now() - t0 < 10_000 {
        if manifest_of(&a.url, true).await.manifest.is_none() {
            return Ok(());
        }
        sleep(250).await;
    }
    Ok(())
}
