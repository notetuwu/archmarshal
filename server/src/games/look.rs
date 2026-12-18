// Game mode's looking: every few seconds which game runs (Steam's, one Windows noted as a game, one the person added),
// and the programs with a window now, to add one from. Asked of Windows itself (win.rs), on a helper thread: the
// PowerShell that did it before cost about 60 MB.
use crate::base::*;
use serde::Serialize;
use std::cell::Cell;
use std::collections::HashMap;

/// `key`: what "Not a game" is kept by (a program's path, or "steam:<id>").
#[derive(Clone, Debug, PartialEq)]
pub struct Game {
    pub key: String,
    pub name: String,
}
pub const WIN: bool = cfg!(windows);
const EVERY_S: u64 = 4;

/// A look's line ("-" or empty for none): the key, a tab, the name.
pub fn line_of(line: &str) -> Option<Game> {
    let mut parts = js::trim(line).split('\t');
    let key = parts.next().unwrap_or("");
    let name = parts.next().unwrap_or("");
    if key.is_empty() || key == "-" {
        return None;
    }
    let name = if name.is_empty() { key.rsplit(['\\', '/']).next().unwrap_or(key) } else { name };
    Some(Game { key: js::cut(key, 500).to_string(), name: js::cut(js::trim(name), 80).to_string() })
}

/// What a look keeps between turns: the programs known as games by their name (lower case), made again every 15 looks.
#[derive(Default)]
struct Known {
    turn: u32,
    by_name: HashMap<String, Vec<String>>,
}
fn stem(p: &str) -> String {
    let f = p.rsplit(['\\', '/']).next().unwrap_or(p);
    f.rsplit_once('.').map_or(f, |(s, _)| s).to_lowercase()
}
/// One look: the game that runs, as its line.
#[cfg(windows)]
fn look(k: &mut Known, extra: &[String], not: &[String]) -> String {
    use super::win;
    if k.turn % 15 == 0 {
        k.by_name.clear();
        for m in extra {
            k.by_name.entry(stem(m)).or_default().push(m.clone());
        }
        let store = r"System\GameConfigStore\Children";
        for c in win::reg_children(store) {
            if let Some(f) = win::reg_text(&format!(r"{store}\{c}"), "MatchedExeFullPath").filter(|f| !f.is_empty()) {
                k.by_name.entry(stem(&f)).or_default().push(f);
            }
        }
    }
    k.turn += 1;
    let not_has = |key: &str| not.iter().any(|n| n.to_lowercase() == key.to_lowercase());
    for p in win::processes() {
        let Some(want) = k.by_name.get(&p.name.to_lowercase()) else { continue };
        let at = win::path_of(p.pid);
        let ok = want.iter().any(|w| {
            !w.contains(['\\', '/'])
                || at.as_deref().is_some_and(|a| a.to_lowercase() == w.to_lowercase())
                || at.is_none()
        });
        let key = at.clone().unwrap_or_else(|| format!("{}.exe", p.name));
        if !ok || not_has(&key) {
            continue;
        }
        let title = at.as_deref().and_then(win::description);
        return format!("{key}\t{}", title.unwrap_or(p.name));
    }
    if let Some(id) = win::reg_number(r"Software\Valve\Steam", "RunningAppID").filter(|&i| i != 0)
        && !not_has(&format!("steam:{id}"))
    {
        let n = win::reg_text(&format!(r"Software\Valve\Steam\Apps\{id}"), "Name").filter(|n| !n.is_empty());
        return format!("steam:{id}\t{}", n.as_deref().unwrap_or("Steam"));
    }
    "-".into()
}
#[cfg(not(windows))]
fn look(_: &mut Known, _: &[String], _: &[String]) -> String {
    "-".into()
}

/// Starts looking; `tell` gets each look, `gone` is called when it ends by itself. Returns what ends it.
pub fn watch(extra: Vec<String>, not: Vec<String>, tell: Rc<dyn Fn(Option<Game>)>, gone: Rc<dyn Fn()>) -> impl Fn() {
    let ended = Rc::new(Cell::new(false));
    let e = ended.clone();
    let job = go(async move {
        let (extra, not) = (Rc::new(extra), Rc::new(not));
        let mut known = Known::default();
        loop {
            let (x, n) = ((*extra).clone(), (*not).clone());
            let Ok((k, line)) = heavy(move || {
                let line = look(&mut known, &x, &n);
                (known, line)
            })
            .await
            else {
                break;
            };
            known = k;
            if e.get() {
                return;
            }
            tell(line_of(&line));
            sleep(EVERY_S * 1000).await;
        }
        if !e.replace(true) {
            gone();
        }
    });
    move || {
        ended.set(true);
        job.abort();
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct Program {
    pub name: String,
    pub path: String,
}
/// The programs with a window now, to pick one to add.
pub async fn running() -> Vec<Program> {
    #[cfg(windows)]
    let all = heavy(|| {
        use super::win;
        let shown = win::windowed();
        let mut seen = std::collections::HashSet::new();
        let mut all = vec![];
        for p in win::processes().into_iter().filter(|p| shown.contains(&p.pid)) {
            let Some(at) = win::path_of(p.pid) else { continue };
            if seen.insert(at.to_lowercase()) {
                let d = win::description(&at).unwrap_or(p.name);
                all.push(format!("{at}\t{d}"));
            }
        }
        all
    })
    .await
    .unwrap_or_default();
    #[cfg(not(windows))]
    let all: Vec<String> = vec![];
    let mut out: Vec<Program> =
        all.iter().filter_map(|l| line_of(l)).map(|g| Program { name: g.name, path: g.key }).collect();
    out.sort_by(|a, b| crate::base::natural::compare(&a.name, &b.name));
    out
}
