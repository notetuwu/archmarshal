// What the model asked a chain to do: its actions, checked field by field (a wrong type is a refusal with what to
// do instead, never a panic; a small local model gets that wrong), and the words for the question and the step's
// label. Running them is act.rs.
use super::node::Tree;
use crate::base::*;
use crate::refuse;

pub struct Act {
    pub node: u32,
    /// What to do with the control ("do" in what the model sends; a reserved word here).
    pub action: String,
    pub text: String,
    pub key: String,
    pub amount: i32,
    /// For drag: the control to let go over (0: none), and how many pixels further (for double and right: from its
    /// middle).
    pub to: u32,
    pub dx: i32,
    pub dy: i32,
    /// A spot of the window instead of a control (x, y from its top left), where a drag ends, and strokes to draw.
    pub at: Option<(i32, i32)>,
    pub to_at: Option<(i32, i32)>,
    pub strokes: Vec<Vec<(f32, f32)>>,
    /// The model says it deletes something, as the person asked: they're asked for their OK, in every mode.
    pub deletes: bool,
    pub then: u32,
    pub then_gone: u32,
    pub then_value: String,
}

/// What it's asked to do in the question ("click the \"OK\" button, then type into the name field"), for a step's
/// label; the numbers are the ones the model gave, and the tree says what they were.
pub fn summary(plan: &[Act], saved: &Tree) -> String {
    let parts: Vec<String> = plan
        .iter()
        .map(|a| {
            if a.action == "draw" {
                return format!("draw {} stroke(s)", a.strokes.len());
            }
            let at = saved.find(a.node).map(|n| n.words()).unwrap_or_else(|| format!("control {}", a.node));
            match a.action.as_str() {
                "type" => format!("type into {at}"),
                "set" => format!("set {at} to \"{}\"", js::cut(&a.text, 20)),
                "key" => format!("press {}", a.key),
                "toggle" => format!("toggle {at}"),
                "scroll" => format!("scroll {at}"),
                "drag" => format!("drag {at}"),
                "double" => format!("double-click {at}"),
                "right" => format!("right-click {at}"),
                _ => format!("click {at}"),
            }
        })
        .collect();
    js::cut(&js::one_line(&parts.join(", then ")), 60).to_string()
}

pub fn parse(v: Option<&Value>) -> Res<Vec<Act>> {
    let Some(Value::Array(items)) = v else {
        refuse!("desktop_act needs \"actions\": a list of steps, in the order they happen.");
    };
    if items.is_empty() {
        refuse!("desktop_act needs at least one action.");
    }
    if items.len() > 20 {
        refuse!("At most 20 actions in one call; break it into calls and read the window between them.");
    }
    let mut out = vec![];
    for (i, it) in items.iter().enumerate() {
        let Some(o) = it.as_object() else {
            refuse!("Step {} isn't an object; each action is {{node, do, …}}.", i + 1);
        };
        let kind = o.get("do").and_then(Value::as_str).unwrap_or("").to_string();
        let num = |k: &str| o.get(k).and_then(Value::as_i64).map(|n| n as i32).unwrap_or(0);
        let str = |k: &str| o.get(k).and_then(Value::as_str).unwrap_or("").to_string();
        if !matches!(
            kind.as_str(),
            "click" | "double" | "right" | "drag" | "move" | "draw" | "type" | "toggle" | "set" | "key" | "scroll"
        ) {
            refuse!(
                "Step {}: \"{}\" isn't an action. Use click, double, right, drag, move, draw, type, toggle, set, key or scroll.",
                i + 1,
                kind
            );
        }
        let node = num("node");
        let pair = |a: &str, b: &str| Some((o.get(a)?.as_f64()? as i32, o.get(b)?.as_f64()? as i32));
        let (at, to_at, strokes) = (pair("x", "y"), pair("to_x", "to_y"), super::spot::strokes(o.get("strokes")));
        if kind == "draw" && strokes.is_empty() {
            refuse!(
                "Step {}: \"draw\" needs \"strokes\": [[[x, y], [x, y], …], …], pixels from the window's top left.",
                i + 1
            );
        }
        let spot = at.is_some() || kind == "draw";
        if !spot && matches!(kind.as_str(), "click" | "double" | "right" | "drag" | "move") && node == 0 {
            refuse!(
                "Step {}: \"{}\" needs \"node\" (a control's number) or \"x\" and \"y\" (a spot of the window).",
                i + 1,
                kind
            );
        }
        if !spot && !matches!(kind.as_str(), "key" | "click" | "double" | "right" | "drag" | "move") && node == 0 {
            refuse!("Step {}: \"{}\" needs \"node\": the number from desktop_read.", i + 1, kind);
        }
        if kind == "drag" && !spot && num("to") == 0 && num("dx") == 0 && num("dy") == 0 {
            refuse!("Step {}: \"drag\" needs \"to\" (a control's number) or \"dx\" and \"dy\" (pixels).", i + 1);
        }
        if kind == "key" && str("key").is_empty() {
            refuse!("Step {}: \"key\" needs \"key\": a key or keys like \"ctrl+shift+tab\".", i + 1);
        }
        if kind == "set" && str("text").is_empty() {
            refuse!("Step {}: \"set\" needs \"text\": the value to put in.", i + 1);
        }
        out.push(Act {
            node: node as u32,
            action: kind,
            text: str("text"),
            key: str("key"),
            amount: num("amount"),
            to: num("to") as u32,
            dx: num("dx"),
            dy: num("dy"),
            at,
            to_at,
            strokes,
            deletes: o.get("deletes").and_then(Value::as_bool).unwrap_or(false),
            then: num("then") as u32,
            then_gone: num("then_gone") as u32,
            then_value: str("then_value"),
        });
    }
    Ok(out)
}
