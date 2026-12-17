// Finding apps that run on this computer: every port something on this computer listens on is asked for an app
// manifest (shared/protocol/); what answers with one and isn't in the list yet is offered to be added.
use super::launch::port_of;
use super::manifest_of;
use crate::base::*;
use crate::shared::protocol::{Manifest, clean_manifest};
use crate::store::read_settings;
use std::collections::HashSet;
use std::time::Duration;

/// Where apps usually are, for a system whose listening ports can't be listed.
const USUAL: [u16; 7] = [3000, 4100, 5000, 5173, 8000, 8080, 47615];

/// The ports something on this computer listens on (netstat's list, which Windows, macOS and Linux all have).
async fn listening() -> Vec<u16> {
    let o = proc::Opts { timeout: 8000, most: 8 << 20, ..Default::default() };
    let ran = match proc::run("netstat", &["-an"], o).await {
        Ok(r) if r.ok() => r.out(),
        _ => return USUAL.to_vec(),
    };
    let mut found: Vec<u16> = vec![];
    for line in ran.split('\n') {
        if !re!(r"(?i)\bLISTEN").is_match(line) || !re!(r"(?i)^\s*tcp").is_match(line) {
            continue;
        }
        // The first address on the line is the local one: "127.0.0.1:5173", "[::]:5173", or on macOS "127.0.0.1.5173".
        let local = js::trim(line).split_whitespace().skip(1).find(|t| re!(r"[:.]\d{1,5}$").is_match(t));
        let p = local.and_then(|l| re!(r"(\d{1,5})$").captures(l)).and_then(|c| c[1].parse::<u32>().ok());
        if let Some(p) = p.filter(|p| (1024..65536).contains(p))
            && !found.contains(&(p as u16))
        {
            found.push(p as u16);
        }
    }
    if found.is_empty() { USUAL.to_vec() } else { found }
}

/// Apps running on this computer that aren't in the list: each with its address and what it says about itself.
pub async fn find_apps() -> Vec<(String, Rc<Manifest>)> {
    let entries = read_settings().apps.clone();
    let known: HashSet<u16> = entries.iter().map(|e| port_of(&e.url)).collect();
    let looked = futures_util::future::join_all(entries.iter().map(|e| manifest_of(&e.url, false))).await;
    let have: HashSet<String> = looked.into_iter().filter_map(|l| l.manifest.map(|m| m.id.clone())).collect();
    // (Not the portal itself, nor the ports it shows the apps' pages through: those would answer as the apps.)
    let (api, proxies) = (crate::share::api_port(), crate::proxy::proxy_ports());
    let mut ask: Vec<u16> =
        listening().await.into_iter().filter(|p| *p != api && !proxies.contains(p) && !known.contains(p)).collect();
    ask.sort_unstable();
    let found = futures_util::future::join_all(ask.into_iter().map(|p| async move {
        let url = format!("http://127.0.0.1:{p}");
        let work = async {
            let res = client::http().get(format!("{url}/api/portal/manifest")).send().await.ok()?;
            if !res.status().is_success() {
                return None;
            }
            let v: Value = res.json().await.ok()?;
            clean_manifest(&v)
        };
        let m = tokio::time::timeout(Duration::from_millis(1500), work).await.ok().flatten();
        m.map(|m| (url, Rc::new(m)))
    }))
    .await;
    // One app can answer on two ports (a second one for phones): the first is kept. One that's in the list already
    // under another address isn't offered again.
    let mut ids = HashSet::new();
    found.into_iter().flatten().filter(|(_, m)| !have.contains(&m.id) && ids.insert(m.id.clone())).collect()
}

// ---- Starting ---------------------------------------------------------------------------------------------------------
