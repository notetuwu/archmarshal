// Getting and running a model: Strata's launch in the background (its downloads paced by the proxy), or a build got
// from Hugging Face by Archmarshal itself and then started.
use super::cli::{spawn_strata, strata};
use super::customs::{Custom, customs, save_customs};
use super::download::{strata_data_dir, watch_job};
use super::hf::get_file;
use super::net::{limit_bytes, strata_proxy};
use super::plan::launch_args;
use super::program;
use super::serving::up;
use super::state::{HfGet, Job, JobRef, LIVE, Phase, end_job, forget_models, is_job, running};
use crate::base::*;
use crate::store::{data, write_settings};
use std::cell::RefCell;
use std::path::Path;

fn number(s: &str) -> f64 {
    s.parse::<f64>().unwrap_or(f64::NAN)
}
/// A chunk of what Strata printed: its lines kept, the last one shown, and how far a download is when it says so.
fn keep(mine: &JobRef, chunk: &str) {
    let mut j = mine.borrow_mut();
    for raw in re!(r"[\r\n]+").split(chunk) {
        let line = re!(r"^\s*\[[!X]\]\s*").replace(raw, "");
        let line = js::cut(js::trim(&line), 300).to_string();
        if line.is_empty() {
            continue;
        }
        if j.file.is_empty() {
            let of = re!(r"([\d.]+) of ([\d.]+) GB").captures(&line);
            let pct = re!(r"(\d{1,3}(?:\.\d+)?)\s?%").captures(&line);
            j.pct = match (of, pct) {
                (Some(of), _) if number(&of[2]) != 0.0 && !number(&of[2]).is_nan() => {
                    Some((number(&of[1]) / number(&of[2]) * 100.0).min(100.0))
                }
                (_, Some(p)) => Some(number(&p[1]).min(100.0)),
                _ if re!(r"(?i)download").is_match(&line) => j.pct,
                _ => None,
            };
        }
        j.line = line.clone();
        j.log.push(line);
    }
    let over = j.log.len().saturating_sub(40);
    j.log.drain(..over);
}

/// Downloads what the model still needs and serves it, in the background; the job says how far it is: Strata's last
/// line, and while a file downloads, how much of it is here.
pub fn launch(family: &str, model: &str, restart: bool, id: Option<&str>, afresh: bool) {
    if running() {
        return;
    }
    let mut j = Job::new(family, model, "Starting…");
    j.id = id.filter(|i| !i.is_empty()).map(String::from);
    let mine: JobRef = Rc::new(RefCell::new(j));
    LIVE.with_borrow_mut(|l| l.job = Some(mine.clone()));
    let watch = watch_job(&mine);
    let (family, model) = (family.to_string(), model.to_string());
    // (Strata never restarts a model that already serves these very choices, it only prints its address: started
    // afresh means stopped first.)
    // (And what Ollama or another server has loaded is taken out first: two at once don't fit the graphics card.)
    go(async move {
        if let Err(e) = crate::local::room_for_strata().await {
            if mine.borrow().phase == Phase::Running {
                end_job(&mine, &e.message);
            }
            watch.abort();
            return;
        }
        if afresh && mine.borrow().phase == Phase::Running {
            mine.borrow_mut().line = "Stopping the model that runs…".into();
            strata(&["launch", "--stop"], 200_000).await;
        }
        // (Its downloads go through the pacing proxy, so the speed limit applies, also when it's changed meanwhile.)
        let proxy = strata_proxy().await;
        if mine.borrow().phase == Phase::Running && is_job(&mine) {
            begin(mine, &family, &model, restart, &proxy, watch).await;
        } else {
            watch.abort();
        }
    });
}
async fn begin(mine: JobRef, family: &str, model: &str, restart: bool, proxy: &str, watch: tokio::task::AbortHandle) {
    // --yes never restarts a model that is serving other choices; --restart does (asked for by a click on Run).
    let mut args = launch_args(family, model);
    args.extend(["--yes", "--no-tui"].map(String::from));
    if restart {
        args.push("--restart".into());
    }
    let more: &[(&str, &str)] =
        if proxy.is_empty() { &[] } else { &[("HTTPS_PROXY", proxy), ("NO_PROXY", "127.0.0.1,localhost,::1")] };
    let (a, b) = (mine.clone(), mine.clone());
    let started = spawn_strata(&args, more)
        .and_then(|c| program::start(c, Rc::new(move |t: &str| keep(&a, t)), Rc::new(move |t: &str| keep(&b, t))));
    let child = match started {
        Ok(c) => c,
        Err(e) => {
            end_job(&mine, &e.message);
            return;
        }
    };
    mine.borrow_mut().proxied = Some(!proxy.is_empty());
    let pid = child.pid;
    LIVE.with_borrow_mut(|l| l.child = Some(pid));
    let code = child.ended.await;
    LIVE.with_borrow_mut(|l| {
        if l.child == Some(pid) {
            l.child = None;
        }
    });
    watch.abort();
    forget_models();
    if mine.borrow().phase != Phase::Running {
        return;
    }
    if code == Some(0) && up().await {
        end_job(&mine, "");
        // Remembered: this is the model started with Archmarshal when Settings says Strata starts by itself.
        let _ = write_settings(&json!({ "ai": { "strataModel": format!("{family}/{model}") } }));
        return;
    }
    // (Exit 0 without a server: Strata got the files but has no engine for this computer; its last lines say so.)
    let last = {
        let j = mine.borrow();
        j.log[j.log.len().saturating_sub(2)..].join(" ")
    };
    let code = code.map_or("null".into(), |c| c.to_string());
    end_job(&mine, &if last.is_empty() { format!("Strata stopped (exit code {code}).") } else { last });
}

/// Gets a build from Hugging Face (going on where it stopped) as the job every view shows, then starts it in Strata.
pub async fn get_custom(repo: &str, file: &str, size: i64, label: &str) {
    let dir = strata_data_dir().await;
    let dest = if dir.is_empty() { data().join("strata-custom") } else { Path::new(&dir).join("custom") }
        .join(repo.replacen('/', "__", 1))
        .join(file);
    let mut j = Job::new("", label, &format!("Downloading {file}…"));
    j.id = Some(label.into());
    j.pct = Some(0.0);
    j.file = file.into();
    j.total = size as f64;
    j.nth = Some(1.0);
    j.proxied = Some(true);
    j.hf = Some(HfGet { repo: repo.into(), file: file.into(), dest: files::text(&dest), size });
    let mine: JobRef = Rc::new(RefCell::new(j));
    let ctrl = Rc::new(Signal::new());
    LIVE.with_borrow_mut(|l| {
        l.job = Some(mine.clone());
        l.abort = Some(ctrl.clone());
    });
    let m = mine.clone();
    let tell = move |g: super::hf::Got| {
        let mut j = m.borrow_mut();
        j.done = g.done;
        j.total = if g.total != 0.0 { g.total } else { size as f64 };
        j.rate = g.rate;
        j.pct = (g.total != 0.0).then(|| g.done / g.total * 100.0);
    };
    let got = get_file(repo, file, &dest, &ctrl, &limit_bytes, &tell).await;
    LIVE.with_borrow_mut(|l| {
        if l.abort.as_ref().is_some_and(|a| Rc::ptr_eq(a, &ctrl)) {
            l.abort = None;
        }
    });
    if let Err(e) = got {
        // (Paused or cancelled: the route said so already. The partial file stays, to go on from.)
        if mine.borrow().phase == Phase::Running {
            end_job(&mine, &e.message);
        }
        return;
    }
    if mine.borrow().phase != Phase::Running {
        return;
    }
    let mut all: Vec<Custom> = customs().into_iter().filter(|c| c.label != label).collect();
    all.push(Custom { label: label.into(), repo: repo.into(), file: file.into(), path: files::text(&dest), size });
    let _ = save_customs(&all);
    super::state::CACHE.with_borrow_mut(|c| c.installed = None);
    end_job(&mine, "");
    launch("", label, true, Some(label), false);
}
