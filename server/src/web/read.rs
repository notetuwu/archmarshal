// Reading a page on the internet as plain text. Only public addresses are opened (each redirect is checked too), so a
// page, or a model misled by one, can't make the portal read something on this computer or the home network.
use super::{Page, extract::extract, site_of};
use crate::base::{Fail, Res, Signal, client};
use std::net::IpAddr;
use std::sync::LazyLock;
use url::Url;

const MAX_BYTES: usize = 2_000_000;
/// Redirects are followed by hand, so each address on the way is checked too.
static BY_HAND: LazyLock<reqwest::Client> =
    LazyLock::new(|| client::base().redirect(reqwest::redirect::Policy::none()).build().expect("an HTTP client"));

/// An address on this computer or a private network (never opened for a page).
fn is_private(ip: &IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => {
            let [a, b, ..] = v.octets();
            a == 0
                || a == 10
                || a == 127
                || (a == 100 && (64..=127).contains(&b))
                || (a == 169 && b == 254)
                || (a == 172 && (16..=31).contains(&b))
                || (a == 192 && b == 168)
                || a >= 224
        }
        IpAddr::V6(v) => {
            if let Some(v4) = v.to_ipv4_mapped() {
                return is_private(&IpAddr::V4(v4));
            }
            let s = v.to_string();
            s == "::" || s == "::1" || re!(r"^f[cd]").is_match(&s) || re!(r"^fe[89ab]").is_match(&s)
        }
    }
}
async fn check_public(u: &Url) -> Res {
    if u.scheme() != "http" && u.scheme() != "https" {
        crate::bail!("Only http and https pages can be read.");
    }
    let host = u.host_str().unwrap_or("").trim_start_matches('[').trim_end_matches(']').to_string();
    let ips: Vec<IpAddr> = match host.parse::<IpAddr>() {
        Ok(ip) => vec![ip],
        Err(_) => match tokio::net::lookup_host((host.as_str(), 0)).await {
            Ok(a) => a.map(|a| a.ip()).collect(),
            Err(_) => vec![],
        },
    };
    if ips.is_empty() {
        crate::bail!("{host} wasn't found.");
    }
    if host == "localhost" || ips.iter().any(is_private) {
        crate::bail!("That address is on this computer or the home network: only pages on the internet are read.");
    }
    Ok(())
}

/// Opens a page on the internet and returns what it says as plain text. Fails (in words for the person) when it can't
/// be opened, isn't text, or has nothing to read without running its scripts.
pub async fn read_page(address: &str, signal: &Signal) -> Res<Page> {
    let Ok(u) = Url::parse(address) else { crate::bail!("That isn't a web address.") };
    let stop = signal.within(20_000);
    match read(u, &stop).await {
        Ok(p) => Ok(p),
        Err(_) if signal.aborted() => Err(signal.reason()),
        Err(e) => Err(if e.is("TimeoutError") || re!(r"(?i)aborted|timeout").is_match(&e.message) {
            crate::fail!("The site took too long to answer.")
        } else if e.is("FetchFailed") {
            crate::fail!("The site couldn't be reached.")
        } else {
            e
        }),
    }
}

async fn fetch(u: &Url, stop: &Signal) -> Res<reqwest::Response> {
    let r = BY_HAND
        .get(u.clone())
        .header(
            "User-Agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
        )
        .header("Accept", "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5")
        .header("Accept-Language", "en,de;q=0.8,*;q=0.5");
    match stop.race(r.send()).await? {
        Ok(res) => Ok(res),
        Err(_) => Err(Fail::kind("FetchFailed", "fetch failed")),
    }
}

async fn read(mut u: Url, stop: &Signal) -> Res<Page> {
    let mut res = None;
    let mut again = true;
    for _ in 0..6 {
        check_public(&u).await?;
        let got = fetch(&u, stop).await?;
        let status = got.status().as_u16();
        // "Too many requests right now" (several pages of one site read at once): once more, after a moment.
        if (status == 429 || status == 503) && again {
            again = false;
            drop(got);
            stop.race(crate::base::sleep(2500)).await?;
            continue;
        }
        let to = if (300..400).contains(&status) {
            got.headers().get("location").and_then(|l| l.to_str().ok()).map(str::to_string)
        } else {
            None
        };
        let Some(to) = to else {
            res = Some(got);
            break;
        };
        drop(got);
        u = u.join(&to)?;
    }
    let Some(mut res) = res else { crate::bail!("The page keeps redirecting.") };
    let status = res.status().as_u16();
    if !res.status().is_success() {
        let why = if matches!(status, 403 | 401 | 429) { " (it doesn't let programs read it)" } else { "" };
        crate::bail!("The site answered {status}{why}.");
    }
    let kind = res.headers().get("content-type").and_then(|t| t.to_str().ok()).unwrap_or("").to_lowercase();
    if !kind.is_empty() && !re!(r"text/|xhtml|xml").is_match(&kind) {
        crate::bail!("It isn't a page of text ({}).", kind.split(';').next().unwrap_or(""));
    }
    let mut bytes = Vec::new();
    while bytes.len() < MAX_BYTES {
        match stop.race(res.chunk()).await? {
            Ok(Some(c)) => bytes.extend_from_slice(&c),
            Ok(None) => break,
            Err(e) => return Err(Fail::new(e.to_string())),
        }
    }
    drop(res);
    let head: String = bytes[..bytes.len().min(2000)].iter().map(|&b| b as char).collect();
    let charset = re!(r#"charset=["']?([\w-]+)"#)
        .captures(&kind)
        .or_else(|| re!(r#"(?i)<meta[^>]+charset=["']?([\w-]+)"#).captures(&head))
        .map_or_else(|| "utf-8".to_string(), |c| c[1].to_string());
    let raw = match encoding_rs::Encoding::for_label(charset.as_bytes()) {
        Some(enc) => enc.decode_with_bom_removal(&bytes).0.into_owned(),
        None => String::from_utf8_lossy(&bytes).into_owned(),
    };
    drop(bytes);
    let got = if kind.contains("text/plain") {
        super::extract::Extracted { title: String::new(), date: None, text: crate::base::js::trim(&raw).to_string() }
    } else {
        extract(&raw)
    };
    if crate::base::js::len(&got.text) < 200 {
        crate::bail!("The page has almost no text (it may only show something once its scripts run).");
    }
    let site = site_of(u.as_str());
    Ok(Page {
        url: u.to_string(),
        title: if got.title.is_empty() { site.clone() } else { got.title },
        site,
        date: got.date,
        text: got.text,
    })
}
