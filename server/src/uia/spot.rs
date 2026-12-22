// Actions at a spot rather than on a control: for what shows nothing as text (a drawing canvas, a map, a game). The
// places are pixels from the top left of the control named (a canvas), or of the window when none is, and every one
// is kept inside it, so the mouse never leaves the program that was allowed. `draw` holds the button down along
// strokes, as a hand draws: straight from point to point, so corners stay corners (a curve is many points).
use super::input;
use super::list::Win;
use super::node::Node;
use super::plan::Act;
use crate::base::*;
use std::time::Duration;

/// The strokes a model sent ([[[x, y], …], …]): those with two points or more, 40 of 300 points at most.
pub fn strokes(v: Option<&Value>) -> Vec<Vec<(f32, f32)>> {
    let point = |p: &Value| Some((p.get(0)?.as_f64()? as f32, p.get(1)?.as_f64()? as f32));
    let stroke = |s: &Value| -> Vec<_> { s.as_array().into_iter().flatten().take(300).filter_map(point).collect() };
    let all = v.and_then(Value::as_array).into_iter().flatten().take(40).map(stroke);
    all.filter(|s| s.len() > 1).collect()
}

pub fn run(win: &Win, window: &Node, a: &Act) -> Res<String> {
    // (On the screen, inside the control, or the window.)
    let put = |(x, y): (f32, f32)| {
        let x = (x as i32).clamp(0, (window.w - 1).max(0)) + window.x;
        (x, (y as i32).clamp(0, (window.h - 1).max(0)) + window.y)
    };
    let (x, y) = a.at.unwrap_or((0, 0));
    let here = put((x as f32, y as f32));
    super::front::bring(win)?;
    Ok(match a.action.as_str() {
        "click" => {
            input::click(here.0, here.1, 1);
            format!("clicked at {x}, {y}")
        }
        "double" => {
            input::click(here.0, here.1, 2);
            format!("double-clicked at {x}, {y}")
        }
        "right" => {
            input::right_click(here.0, here.1);
            format!("right-clicked at {x}, {y}")
        }
        "move" => {
            input::move_to(here.0, here.1);
            format!("moved the mouse to {x}, {y}")
        }
        "drag" => {
            let to = a.to_at.unwrap_or((x + a.dx, y + a.dy));
            super::mouse::drag(here, put((to.0 as f32, to.1 as f32)));
            format!("dragged from {x}, {y} to {}, {}", to.0, to.1)
        }
        "draw" => {
            for s in &a.strokes {
                let line: Vec<(i32, i32)> = s.iter().copied().map(put).collect();
                super::mouse::stroke(&line);
                std::thread::sleep(Duration::from_millis(40));
            }
            format!("drew {} stroke(s)", a.strokes.len())
        }
        other => bail!("\"{other}\" isn't done at a spot: give it a node."),
    })
}
