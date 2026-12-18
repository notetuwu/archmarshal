// Invite links (tokens.rs): a link that works once, for seven days; only its hash is kept.
use super::tokens::*;
use crate::base::*;

/// A new single-use invite link for a share: the token for the guest, only its hash kept here.
pub fn issue_invite(share_id: &str) -> (String, i64) {
    let token = new_token(18);
    let exp = js::now() + INVITE_MS;
    let mut list: Vec<Tok> = read_tokens(&invites()).into_iter().filter(|x| expires(x) > now()).collect();
    let mut t = Tok::new();
    t.insert("hash".into(), hash(&token).into());
    t.insert("share".into(), share_id.into());
    t.insert("expires".into(), exp.into());
    list.push(t);
    write_tokens(&invites(), &list);
    (token, exp)
}

/// Redeems an invite link: the share it was made for, or None when the token isn't one of ours, is spent, or has
/// expired. One use: the invite is gone as soon as it's redeemed, however it went.
pub fn redeem_invite(token: &str) -> Option<String> {
    if token.is_empty() {
        return None;
    }
    let mut list = read_tokens(&invites());
    let h = hash(token);
    let i = list
        .iter()
        .position(|x| has_hash(x, &h) && expires(x) > now() && x.get("share").is_some_and(Value::is_string))?;
    let hit = list.remove(i);
    write_tokens(&invites(), &list);
    hit["share"].as_str().map(str::to_string)
}

/// Forgets the unused links of a share (it was taken away), or of every share (None).
pub fn drop_invites(share_id: Option<&str>) {
    let left: Vec<Tok> = match share_id {
        None => vec![],
        Some(id) => {
            read_tokens(&invites()).into_iter().filter(|x| x.get("share").and_then(Value::as_str) != Some(id)).collect()
        }
    };
    write_tokens(&invites(), &left);
}
