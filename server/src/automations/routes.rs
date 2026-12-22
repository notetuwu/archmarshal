// /api/projects/:id/automations… : see shared/automations.ts. What changes or runs one comes from the page alone
// (`page`): a model's command or an app's server calling this gets 403.
use super::kept::{last_run, runs_of};
use super::{check, run, store};
use crate::base::reply::reply;
use crate::base::*;
use crate::shared::automations::AutomationsState;

/// `rest`: what follows /automations.
pub async fn handle_automations(req: &Rc<Req>, project: &str, rest: &[String], page: bool) -> Handled {
    let method = req.method();
    if method != "GET" && !page {
        return reply(403, &json!({ "error": "Automations are set on the project's page only." }));
    }
    let checked = |b: &Value| check::automation_of(b).map_err(|e| fail!(400; "{e}"));
    match (rest, method) {
        ([], "GET") => reply(200, &state(project)),
        ([], "POST") => reply(200, &store::save(project, None, checked(&req.json().await?)?)?),
        ([id], "PUT") => {
            let mut a = checked(&req.json().await?)?;
            a.by_chat = store::find(project, id).and_then(|(_, a)| a.by_chat);
            reply(200, &store::save(project, Some(id), a)?)
        }
        ([id], "PATCH") => {
            let b = req.json().await?;
            let Some(on) = b["on"].as_bool() else { return Err(fail!(400; "Say on: true or false.")) };
            reply(200, &store::switch(project, id, on)?)
        }
        ([id], "DELETE") => {
            store::remove(project, id)?;
            reply(200, &json!({ "ok": true }))
        }
        ([id, what], "POST") if what == "run" => reply(200, &run::run_now(project, id)?),
        ([id, what], "POST") if what == "stop" => reply(200, &json!({ "ok": run::stop(id) })),
        ([id, what], "GET") if what == "last" => {
            let all = runs_of(project);
            match all.iter().rev().find(|r| r.borrow().automation == *id) {
                Some(r) => reply(200, &*r.borrow()),
                None => reply(404, &json!({ "error": "It hasn't run yet." })),
            }
        }
        _ => Ok(None),
    }
}
fn state(project: &str) -> AutomationsState {
    let list = store::list(project);
    let last = list.iter().filter_map(|a| last_run(project, &a.id)).collect();
    AutomationsState { list, last }
}
