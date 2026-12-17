// Finding the lists in a Gmail account: its mail of the last six months with a List-Unsubscribe header, grouped by
// sender, with the ways each offers to leave. Kept for half an hour.
use crate::base::*;
use crate::google::gmail_api;
use futures_util::future::join_all;
use indexmap::IndexMap;
use std::cell::RefCell;
use std::collections::HashMap;

const MONTHS: i64 = 6;
const MOST: usize = 1500;
const KEEP_MS: i64 = 30 * 60_000;

/// How they can be left: one click, by email, or only on their web page.
#[derive(Clone, Debug, Default)]
pub struct Ways {
    pub one_click: Option<String>,
    pub mailto: Option<String>,
    pub web: Option<String>,
}
#[derive(Clone, Debug, Default)]
pub struct Found {
    pub account: String,
    pub address: String,
    pub name: String,
    /// How many of their emails came in the last six months, and the newest one's date and subject.
    pub count: i64,
    pub unread: i64,
    pub date: String,
    pub subject: String,
    pub ways: Ways,
}

thread_local! {
    static KEPT: RefCell<HashMap<String, (i64, Rc<Vec<Found>>)>> = RefCell::default();
}

fn header(m: &Value, name: &str) -> String {
    let h = m["payload"]["headers"]
        .as_array()
        .and_then(|hs| hs.iter().find(|h| js::text(&h["name"]).to_lowercase() == name).map(|h| js::text(&h["value"])));
    let v = h.unwrap_or_default();
    let v = re!(r"&(amp|lt|gt|quot|#39);").replace_all(&v, |c: &regex::Captures| {
        match &c[1] {
            "amp" => "&",
            "lt" => "<",
            "gt" => ">",
            "quot" => "\"",
            _ => "'",
        }
        .to_string()
    });
    js::trim(&v).to_string()
}
/// (name, address)
fn sender(from: &str) -> (String, String) {
    let inside = re!(r"<([^>]+)>\s*$").captures(from).map(|c| c[1].to_string());
    let address = inside.unwrap_or_else(|| if from.contains('@') { from.to_string() } else { String::new() });
    let address = js::trim(&address).to_lowercase();
    let name = re!(r"\s*<[^>]*>\s*$").replace(from, "");
    let name = re!(r#"^"|"$"#).replace_all(&name, "");
    let name = js::trim(&name);
    (if name.is_empty() { address.clone() } else { name.to_string() }, address)
}
/// "<mailto:a@b?subject=x>, <https://…>" as the ways it offers.
fn ways(list: &str, post: &str) -> Ways {
    let mut out = Ways::default();
    for c in re!(r"<\s*([^>\s]+)\s*>").captures_iter(list) {
        let link = c[1].to_string();
        if re!(r"(?i)^mailto:").is_match(&link) && out.mailto.is_none() {
            out.mailto = Some(link);
        } else if re!(r"(?i)^https?://").is_match(&link) && out.web.is_none() {
            out.web = Some(link);
        }
    }
    if out.web.as_deref().is_some_and(|w| w.starts_with("https://"))
        && re!(r"(?i)List-Unsubscribe\s*=\s*One-Click").is_match(post)
    {
        out.one_click = out.web.clone();
    }
    out
}

/// One account's lists, looked for again when asked to (`fresh`) or after half an hour.
pub async fn scan(email: &str, fresh: bool) -> Res<Rc<Vec<Found>>> {
    let have = KEPT.with_borrow(|k| k.get(email).cloned());
    if let Some((at, found)) = have
        && !fresh
        && js::now() - at < KEEP_MS
    {
        return Ok(found);
    }
    // (Mail with "unsubscribe" anywhere, or in Gmail's tabs for promotions and the like: then only what has the
    // header counts.)
    let q = format!(
        "(unsubscribe OR category:promotions OR category:social OR category:forums) newer_than:{MONTHS}m -in:sent -in:chats -in:drafts"
    );
    let mut ids: Vec<String> = vec![];
    let mut page = String::new();
    while ids.len() < MOST {
        let mut s = url::form_urlencoded::Serializer::new(String::new());
        s.append_pair("q", &q).append_pair("maxResults", "500");
        if !page.is_empty() {
            s.append_pair("pageToken", &page);
        }
        let got = gmail_api(email, &format!("/messages?{}", s.finish()), None).await?;
        if let Some(ms) = got["messages"].as_array() {
            ids.extend(ms.iter().map(|m| js::text(&m["id"])).filter(|id| re!(r"^[\w-]+$").is_match(id)));
        }
        page = js::text(&got["nextPageToken"]);
        if page.is_empty() {
            break;
        }
    }
    let mut by: IndexMap<String, Found> = IndexMap::new();
    let heads = ["From", "Subject", "List-Unsubscribe", "List-Unsubscribe-Post"]
        .map(|h| format!("metadataHeaders={h}"))
        .join("&");
    // (Twenty at a time: Gmail limits how fast one account may be asked, and gmail_api waits for room.)
    let ids = &ids[..ids.len().min(MOST)];
    for chunk in ids.chunks(20) {
        let ms = join_all(chunk.iter().map(|id| {
            let path = format!("/messages/{id}?format=metadata&{heads}");
            async move { gmail_api(email, &path, None).await.ok() }
        }))
        .await;
        for m in ms.into_iter().flatten() {
            let list = header(&m, "list-unsubscribe");
            if list.is_empty() {
                continue;
            }
            let (name, address) = sender(&header(&m, "from"));
            if address.is_empty() || address == email.to_lowercase() {
                continue;
            }
            let date = match &m["internalDate"] {
                v if js::truthy(v) => js::iso(js::number(v) as i64),
                _ => String::new(),
            };
            let unread = i64::from(m["labelIds"].as_array().is_some_and(|l| l.iter().any(|x| x == "UNREAD")));
            let Some(was) = by.get_mut(&address) else {
                let ways = ways(&list, &header(&m, "list-unsubscribe-post"));
                let subject = header(&m, "subject");
                let f = Found {
                    account: email.into(),
                    address: address.clone(),
                    name,
                    count: 1,
                    unread,
                    date,
                    subject,
                    ways,
                };
                by.insert(address, f);
                continue;
            };
            was.count += 1;
            was.unread += unread;
            // The newest email says how to leave (an older one's link may have expired).
            if date > was.date {
                was.date = date;
                was.subject = header(&m, "subject");
                if !name.is_empty() {
                    was.name = name;
                }
                was.ways = ways(&list, &header(&m, "list-unsubscribe-post"));
            }
        }
    }
    let found: Vec<Found> = by
        .into_values()
        .filter(|f| f.ways.one_click.is_some() || f.ways.mailto.is_some() || f.ways.web.is_some())
        .collect();
    let found = Rc::new(found);
    KEPT.with_borrow_mut(|k| k.insert(email.to_string(), (js::now(), found.clone())));
    Ok(found)
}

#[cfg(test)]
pub(super) fn ways_of(list: &str, post: &str) -> Ways {
    ways(list, post)
}
#[cfg(test)]
pub(super) fn sender_of(from: &str) -> (String, String) {
    sender(from)
}
