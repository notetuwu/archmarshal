// The code view's extra endpoints, each a module of its own beside this one:
//   /api/code/x/<name>[/…]  →  code::<name>::handle(req)
// A handler that doesn't take the request answers None; an error it gives is answered with its status (500 when it
// has none) and `{ error }`, by whoever called this.
use crate::base::*;

pub async fn handle_extras(req: &Rc<Req>) -> Handled {
    let Some(m) = re!(r"^/api/code/x/([a-z]+)(/.*)?$").captures(req.path()) else { return Ok(None) };
    match &m[1] {
        "search" => super::search::handle(req).await,
        "todos" => super::todos::handle(req).await,
        "problems" => super::problems::handle(req).await,
        "stats" => super::stats::handle(req).await,
        "complete" => super::complete::handle(req).await,
        "snippets" => super::snippets::handle(req).await,
        "gitdo" => super::gitdo::handle(req).await,
        "move" => super::moving::handle(req).await,
        "format" => super::format::handle(req).await,
        "ask" => super::ask::handle(req).await,
        _ => Ok(None),
    }
}
