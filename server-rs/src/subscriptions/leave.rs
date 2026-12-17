// The ways of leaving a list from here: one click (a POST to the sender's public https address), an email to the
// address it gives, and archiving its emails in the inbox.
use crate::base::*;
use crate::google::{Outgoing, gmail_api, send_mail};
use std::net::IpAddr;
use std::sync::LazyLock;
use std::time::Duration;
use url::Url;

/// No address on this computer or its network: a one-click link is the sender's, but it's this server that asks it.
pub async fn outside(url: &Url) -> bool {
    if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    let Some(host) = url.host_str() else { return false };
    let host = host.trim_start_matches('[').trim_end_matches(']');
    if re!(r"(?i)^localhost$|\.local$|\.internal$").is_match(host) {
        return false;
    }
    let ips: Vec<String> = match host.parse::<IpAddr>() {
        Ok(ip) => vec![ip.to_string()],
        Err(_) => match tokio::net::lookup_host((host, 443)).await {
            Ok(found) => found.map(|a| a.ip().to_string()).collect(),
            Err(_) => vec![],
        },
    };
    !ips.is_empty() && ips.iter().all(|ip| !private(ip))
}
/// An address of this computer, of its network, or of no one.
pub fn private(ip: &str) -> bool {
    re!(r"(?i)^(0\.|10\.|127\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1$|::$|f[cd]|fe80:|::ffff:(127|10|192\.168)\.)").is_match(ip)
}

/// The sender's one-click address asked, without following where it sends (a redirect counts as accepted).
static ONE_CLICK: LazyLock<reqwest::Client> =
    LazyLock::new(|| client::base().redirect(reqwest::redirect::Policy::none()).build().expect("an HTTP client"));

pub async fn one_click(link: &str) -> Res {
    let url = Url::parse(link).map_err(|_| fail!("Invalid URL"))?;
    if !outside(&url).await {
        bail!("its unsubscribe address isn't a public https one");
    }
    let res = ONE_CLICK
        .post(url)
        .header("Content-Type", "application/x-www-form-urlencoded")
        .header("User-Agent", "Mozilla/5.0 (mail client; List-Unsubscribe=One-Click)")
        .body("List-Unsubscribe=One-Click")
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() { fail!("The operation was aborted due to timeout") } else { fail!("fetch failed") }
        })?;
    if res.status().as_u16() >= 400 {
        bail!("its server answered {}", res.status().as_u16());
    }
    Ok(())
}

pub async fn by_email(account: &str, link: &str) -> Res {
    let rest = re!(r"(?i)^mailto:").replace(link, "");
    let mut parts = rest.split('?');
    let (to, query) = (parts.next().unwrap_or(""), parts.next().unwrap_or(""));
    let params: Vec<(String, String)> = url::form_urlencoded::parse(query.as_bytes()).into_owned().collect();
    let get = |k: &str| params.iter().find(|(n, _)| n == k).map(|(_, v)| v.clone()).filter(|v| !v.is_empty());
    let to = js::decode(to).ok_or_else(|| fail!("URI malformed"))?;
    let o = Outgoing {
        to: js::trim(to.split(',').next().unwrap_or("")).to_string(),
        subject: get("subject").unwrap_or_else(|| "unsubscribe".into()),
        text: get("body").unwrap_or_else(|| "unsubscribe".into()),
        ..Outgoing::default()
    };
    send_mail(account, &o).await?;
    Ok(())
}

/// Their emails in the inbox, archived (out of the inbox, still under All mail).
pub async fn archive(account: &str, address: &str) -> Res<usize> {
    let q = url::form_urlencoded::Serializer::new(String::new())
        .append_pair("q", &format!("from:{address} in:inbox"))
        .append_pair("maxResults", "500")
        .finish();
    let got = gmail_api(account, &format!("/messages?{q}"), None).await?;
    let ids: Vec<String> =
        got["messages"].as_array().map(|a| a.iter().map(|m| js::text(&m["id"])).collect()).unwrap_or_default();
    if !ids.is_empty() {
        let body = json!({ "ids": ids, "removeLabelIds": ["INBOX"] });
        gmail_api(account, "/messages/batchModify", Some(("POST", Some(body)))).await?;
    }
    Ok(ids.len())
}
