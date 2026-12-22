// What one action does to its control, from the patterns UI Automation offers: a click is Invoke (or Select for a
// radio or a list item, and the mouse only when there's no pattern); type focuses the field and sends the text as
// keys; toggle flips a switch; set puts a value in (text or a number for a slider); scroll moves the wheel over
// the control. Everything here happens on the acting thread, inside the chain's one `heavy` call (act.rs).
use super::list::Win;
use super::node::Node;
use super::plan::Act;
use super::{front, input};
use crate::base::*;
use windows::Win32::UI::Accessibility::*;
use windows::core::BSTR;

pub fn click(win: &Win, el: &IUIAutomationElement, n: &Node) -> Res<String> {
    unsafe {
        if let Ok(i) = el.GetCurrentPatternAs::<IUIAutomationInvokePattern>(UIA_InvokePatternId) {
            i.Invoke().map_err(|e| fail!("the click was refused: {e}"))?;
            return Ok(format!("clicked {}", n.words()));
        }
        if let Ok(s) = el.GetCurrentPatternAs::<IUIAutomationSelectionItemPattern>(UIA_SelectionItemPatternId) {
            s.Select().map_err(|e| fail!("choosing was refused: {e}"))?;
            return Ok(format!("chose {}", n.words()));
        }
    }
    if n.w > 0 && n.h > 0 {
        let (x, y) = n.center();
        front::bring(win)?;
        input::click(x, y, 1);
        Ok(format!("clicked {} (with the mouse)", n.words()))
    } else {
        bail!("{} can't be clicked: it has no pattern and no place.", n.words())
    }
}

pub fn type_text(win: &Win, el: &IUIAutomationElement, n: &Node, text: &str) -> Res<String> {
    front::bring(win)?;
    let focused = unsafe { el.SetFocus() }.is_ok();
    if !focused && n.w > 0 && n.h > 0 {
        let (x, y) = n.center();
        input::click(x, y, 1);
    }
    front::check(win)?;
    input::select_all()?;
    input::type_text(text)?;
    Ok(format!("typed \"{}\" into {}", js::cut(&js::one_line(text), 40), n.words()))
}

pub fn toggle(el: &IUIAutomationElement, n: &Node) -> Res<String> {
    let t = unsafe { el.GetCurrentPatternAs::<IUIAutomationTogglePattern>(UIA_TogglePatternId) }
        .map_err(|_| fail!("{} can't be toggled: it has no switch.", n.words()))?;
    unsafe { t.Toggle() }.map_err(|e| fail!("toggling was refused: {e}"))?;
    Ok(format!("toggled {}", n.words()))
}

pub fn set(el: &IUIAutomationElement, n: &Node, value: &str) -> Res<String> {
    if value.is_empty() {
        bail!("\"set\" needs \"text\": what to put in.");
    }
    let value_pat = unsafe { el.GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId) };
    if let Ok(v) = value_pat {
        unsafe { v.SetValue(&BSTR::from(value)) }.map_err(|e| fail!("setting was refused: {e}"))?;
        return Ok(format!("set {} to \"{}\"", n.words(), js::cut(value, 40)));
    }
    let range_pat = unsafe { el.GetCurrentPatternAs::<IUIAutomationRangeValuePattern>(UIA_RangeValuePatternId) };
    if let Ok(r) = range_pat {
        let f = value.parse::<f64>().map_err(|_| fail!("\"{value}\" isn't a number for a slider."))?;
        unsafe { r.SetValue(f) }.map_err(|e| fail!("setting was refused: {e}"))?;
        return Ok(format!("set {} to {}", n.words(), js::num(f)));
    }
    bail!("{} can't be set: it takes no text and no number.", n.words())
}

pub fn scroll(win: &Win, n: &Node, amount: i32) -> Res<String> {
    if n.w == 0 || n.h == 0 {
        bail!("{} has no place to scroll.", n.words());
    }
    let (x, y) = n.center();
    front::bring(win)?;
    input::move_to(x, y);
    input::wheel(amount);
    Ok(format!("scrolled {} {} line(s)", n.words(), amount))
}

/// The mouse's other ways, for what no pattern does: double-click and right-click at a control (dx, dy from its
/// middle), and dragging it over another or so many pixels.
pub fn mouse(win: &Win, n: &Node, a: &Act, over: Option<&Node>) -> Res<String> {
    if n.w == 0 || n.h == 0 {
        bail!("{} has no place on the screen.", n.words());
    }
    let (x, y) = n.center();
    front::bring(win)?;
    Ok(match a.action.as_str() {
        "double" => {
            input::click(x + a.dx, y + a.dy, 2);
            format!("double-clicked {}", n.words())
        }
        "right" => {
            input::right_click(x + a.dx, y + a.dy);
            format!("right-clicked {}", n.words())
        }
        _ => {
            let (tx, ty) = over.map_or((x, y), Node::center);
            super::mouse::drag((x, y), (tx + a.dx, ty + a.dy));
            format!("dragged {} by {}, {} pixels", n.words(), tx + a.dx - x, ty + a.dy - y)
        }
    })
}
