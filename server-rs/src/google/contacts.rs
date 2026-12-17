// People to suggest while an address is typed, taken from the mail itself.
use super::Contact;
use super::gmail::{Init, gmail};
use super::messages::query;
use super::parse::{header, sender, split_outside_quotes};
use crate::base::*;
use indexmap::IndexMap;
use std::cell::RefCell;
use std::collections::HashMap;

thread_local! {
    static KEPT: RefCell<HashMap<String, (i64, Vec<Contact>)>> = RefCell::default();
}

/// People to suggest while an address is typed: who the account wrote to lately (first), and who wrote to it. Taken
/// from the mail itself, so no permission for Google's contacts is asked for. Kept for a quarter of an hour.
pub async fn contacts(email: &str) -> Res<Vec<Contact>> {
    if let Some((at, list)) = KEPT.with_borrow(|k| k.get(email).cloned())
        && js::now() - at < 15 * 60_000
    {
        return Ok(list);
    }
    let mut seen: IndexMap<String, (String, String, i64)> = IndexMap::new();
    for (label, heads, weight, most) in [("SENT", &["To", "Cc"][..], 3, "40"), ("INBOX", &["From"][..], 1, "25")] {
        let path = format!("/messages?{}", query(&[("labelIds", label), ("maxResults", most)]));
        let got = gmail(email, &path, &Init::default()).await?;
        let ids: Vec<String> =
            got.get("messages").and_then(Value::as_array).into_iter().flatten().map(|m| js::text(&m["id"])).collect();
        let wanted: Vec<String> = heads.iter().map(|h| format!("metadataHeaders={h}")).collect();
        let wanted = wanted.join("&");
        // (A few at a time: Gmail limits how fast one account may be asked.)
        for some in ids.chunks(15) {
            let got = futures_util::future::join_all(some.iter().map(|id| {
                let path = format!("/messages/{id}?format=metadata&{wanted}");
                async move { gmail(email, &path, &Init::default()).await.ok() }
            }))
            .await;
            for m in got {
                let m = m.unwrap_or_else(|| json!({}));
                for h in heads {
                    for one in split_outside_quotes(&header(&m, &h.to_lowercase()), &[',']) {
                        let who = sender(js::trim(&one));
                        let key = who.address.to_lowercase();
                        if !re!(r"^[^\s@]+@[^\s@]+\.[^\s@]+$").is_match(&key)
                            || key == email.to_lowercase()
                            || re!(r"(?i)no-?reply|donotreply|notification").is_match(&key)
                        {
                            continue;
                        }
                        let was = seen.get(&key);
                        let name = match was {
                            Some((n, a, _)) if !n.is_empty() && n != a => n.clone(),
                            _ => who.name.clone(),
                        };
                        let n = was.map_or(0, |w| w.2) + weight;
                        seen.insert(key, (name, who.address, n));
                    }
                }
            }
        }
    }
    let mut all: Vec<(String, String, i64)> = seen.into_values().collect();
    all.sort_by(|a, b| b.2.cmp(&a.2));
    let list: Vec<Contact> = all
        .into_iter()
        .take(300)
        .map(|(name, address, _)| Contact { name: if name == address { String::new() } else { name }, address })
        .collect();
    KEPT.with_borrow_mut(|k| k.insert(email.to_string(), (js::now(), list.clone())));
    Ok(list)
}
