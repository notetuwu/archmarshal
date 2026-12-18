// An upload streamed from the guest's browser to Archmarshal, which writes it (uploads.rs).
use super::link::{Answer, Begun, Link};
use super::send::{Ctx, sent};
use crate::base::*;
use crate::share::desk::Ask;
use crate::share::limits::LIMITS;
use futures_util::StreamExt;

/// The most of an upload handed on at once.
const PIECE: usize = 512 << 10;

/// An upload, handed on piece by piece as it arrives: it's Archmarshal that writes it (uploads.rs).
pub async fn upload(req: &Req, ask: &Ask, link: &Rc<Link>, cx: &Ctx) -> Reply {
    let (method, address) = (req.method(), req.target.as_str());
    let say = |a: Answer| match a {
        Answer::Json { status, body, cookies, who } => {
            link.log(who.as_deref(), method, address, status);
            let c: Vec<(&str, &str)> = cookies.iter().map(|c| ("Set-Cookie", c.as_str())).collect();
            sent(status, &body, &c)
        }
        _ => {
            link.log(None, method, address, 500);
            sent(500, &json!({ "error": "Something went wrong." }), &[])
        }
    };
    let begun = match link.begin(ask, req.head("content-length")).await {
        Ok(b) => b,
        Err(e) => {
            let status = e.status.unwrap_or(500);
            let message = if e.status.is_some() { e.message.clone() } else { "Something went wrong.".into() };
            return say(Answer::Json { status, body: json!({ "error": message }), cookies: vec![], who: None });
        }
    };
    let (id, who) = match begun {
        Begun::Refused(r) => return say(r),
        Begun::Id(id, who) => (id, who),
    };
    cx.dawdle.set(true);
    let mut over = false;
    let r: Res<Answer> = async {
        let mut body = req.stream();
        loop {
            // (Nothing for a minute: the connection is cut.)
            let next = tokio::time::timeout(std::time::Duration::from_millis(LIMITS.upload_idle_ms), body.next()).await;
            let Ok(next) = next else {
                cx.cut.abort("idle");
                bail!("idle");
            };
            let Some(chunk) = next else { break };
            let mut chunk = chunk?;
            while !chunk.is_empty() {
                let piece = chunk.split_to(chunk.len().min(PIECE));
                link.piece(&id, piece).await?;
            }
        }
        cx.body_done.set(true);
        over = true;
        link.end(&id).await
    }
    .await;
    if !over {
        link.drop_upload(&id).await;
    }
    match r {
        Ok(a) => say(a),
        Err(e) => {
            let message = if e.status.is_some() { e.message.clone() } else { "The upload stopped half-way.".into() };
            say(Answer::Json {
                status: e.status.unwrap_or(400),
                body: json!({ "error": message }),
                cookies: vec![],
                who,
            })
        }
    }
}
