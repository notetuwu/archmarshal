// The front's questions as they come over its pipes (wire/calls.rs), answered by its desk. What the front sends is a
// visitor's word: read as JSON field by field, and anything that isn't what it should be is refused.
use super::open::{Begun, Desk};
use super::reply::{Ask, Reply};
use crate::base::*;
use crate::share::wire::calls::tell;
use crate::share::wire::{FRONT_CHANS, Msg, Mux};

/// The answer as the front reads it.
pub fn reply_msg(id: u64, r: Reply) -> Msg {
    let v = |x: Value| json!({ "id": id, "value": x });
    match r {
        Reply::Json { status, body, cookies, who } => {
            Msg::new(v(json!({ "do": "json", "status": status, "body": body, "cookies": cookies, "who": who })))
        }
        Reply::Bytes { bytes, kind, keep, who } => {
            Msg::with(v(json!({ "do": "bytes", "type": kind, "keep": keep, "who": who })), bytes)
        }
        Reply::Opened { id: file, size, headers, ranges, who } => Msg::new(v(
            json!({ "do": "file", "file": file, "size": size, "headers": headers, "ranges": ranges, "who": who }),
        )),
        Reply::Code => Msg::new(v(json!({ "do": "code" }))),
        Reply::Body { who } => Msg::new(v(json!({ "do": "body", "who": who }))),
        // (The desk hands these over as what they are before they get here.)
        _ => Msg::new(v(json!({ "do": "json", "status": 500, "body": { "error": "Something went wrong." } }))),
    }
}
fn ask_of(x: &Value) -> Res<Ask> {
    serde_json::from_value(x.clone()).map_err(|_| fail!(400; "That isn't a request."))
}
fn text(x: &Value) -> String {
    x.as_str().unwrap_or("").to_string()
}

/// One question of the front's: answered in a task of its own, so that the others go on.
pub fn question(desk: &Rc<Desk>, mux: &Rc<Mux>, m: Msg) {
    let (desk, mux) = (desk.clone(), mux.clone());
    go(async move {
        let Some(id) = m.v["id"].as_u64() else { return };
        let call = text(&m.v["call"]);
        let args = &m.v["args"];
        let out = answer(&desk, &mux, id, &call, args, m.tail).await;
        let out = out.unwrap_or_else(|e| {
            // (Only an error written for a guest has a status: any other could say something of this computer.)
            if e.status.is_none() {
                eprintln!("[share] {}", e.message);
            }
            let message = if e.status.is_some() { e.message.as_str() } else { "Something went wrong." };
            Msg::new(json!({ "id": id, "error": { "status": e.status, "message": message } }))
        });
        tell(&mux, out);
    });
}

async fn answer(desk: &Rc<Desk>, mux: &Rc<Mux>, id: u64, call: &str, args: &Value, tail: bytes::Bytes) -> Res<Msg> {
    let done = || Msg::new(json!({ "id": id, "value": null }));
    Ok(match call {
        "ask" => {
            let a = ask_of(args)?;
            let r = desk.ask(&a).await;
            reply_msg(id, desk.hand(&a, r).await)
        }
        "begin" => {
            let a = ask_of(&args["ask"])?;
            let length = args["length"].as_str().map(|l| js::cut(l, 40).to_string());
            match desk.begin(&a, length.as_deref()).await {
                Begun::Id { id: up, who } => Msg::new(json!({ "id": id, "value": { "id": up, "who": who } })),
                Begun::Refused(r) => {
                    let mut m = reply_msg(id, r);
                    let refused = m.v["value"].take();
                    m.v["value"] = json!({ "refused": refused });
                    m
                }
            }
        }
        "piece" => {
            desk.piece(&text(&args["id"]), &tail).await?;
            done()
        }
        "end" => reply_msg(id, desk.end(&text(&args["id"])).await),
        "drop" => {
            desk.drop_upload(&text(&args["id"])).await;
            done()
        }
        "page" => Msg::with(json!({ "id": id, "value": null }), desk.page()),
        "asset" => reply_msg(id, desk.asset(&text(&args["path"]))),
        "read" => {
            let (Some(file), Some(start), Some(end), Some(chan)) =
                (args["file"].as_u64(), args["start"].as_u64(), args["end"].as_u64(), args["chan"].as_u64())
            else {
                bail!(400; "That isn't a request.")
            };
            // (The front's own channels only, and not one that's open.)
            let chan = u32::try_from(chan)
                .ok()
                .filter(|c| *c >= FRONT_CHANS && !mux.has(*c))
                .ok_or_else(|| fail!(400; "No."))?;
            desk.read(mux, file, start, end, mux.chan(chan));
            done()
        }
        "close" => {
            desk.close_file(args["file"].as_u64().unwrap_or(0));
            done()
        }
        _ => bail!(400; "That isn't a request."),
    })
}
