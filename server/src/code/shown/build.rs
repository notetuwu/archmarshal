// Something new the model made this turn (an app, a page, a scene: new files a person sees, of some size) isn't shown
// by one element being there. It's done when its to-do list is, when the model has looked at it, when a reviewer with
// fresh eyes found it ready (review.rs; or reviewed it as often as there is), and when it was looked at again after
// what was changed since. What it's told at the end of its turn until then.
use super::files::how_to_open;
use super::state::Shown;
use crate::base::*;
use crate::shared::types::Picture;

/// Lines of new files that can be seen on a page, from which the turn made something new.
pub(super) const BUILT: usize = 80;
/// Reviews of what's finished in a turn (the early one of the base apart).
pub(super) const REVIEWS: u32 = 2;
/// Times it's sent back at the end of a turn that made something new; calls since its last change from which it isn't.
const BACK: u32 = 6;
const CALLS: u32 = 60;
/// Calls in a turn that makes something new from which it's told to wrap up, and again to stop building.
const BUDGET: [u32; 2] = [140, 190];
const FROM: &str = "(From the app, not from the user.)";

impl Shown {
    pub fn built(&self) -> bool {
        self.s.borrow().made >= BUILT
    }
    /// A picture it took of the page: it has looked since its last change. The last few are kept for the reviewer.
    /// The answer: what it's told with the first picture of something new, once.
    pub fn saw(&self, picture: Picture) -> Option<&'static str> {
        let mut s = self.s.borrow_mut();
        s.looked = true;
        s.looks.retain(|p| p.data != picture.data);
        s.looks.push(picture);
        let over = s.looks.len().saturating_sub(4);
        s.looks.drain(..over);
        if s.made < BUILT || s.early || s.reviews > 0 || self.found.is_none() || std::mem::replace(&mut s.hinted, true)
        {
            return None;
        }
        Some(
            "This is the base of something new. Before you build further, call browser_review with early: true: fresh eyes on its first view and direction, while they are cheap to change.",
        )
    }
    pub(super) fn build_done(&self) -> bool {
        self.s.borrow().build_done()
    }
    /// After a call: something new has taken many steps. What it's told, once at each mark.
    pub fn wrap_up(&self) -> Option<String> {
        let mut s = self.s.borrow_mut();
        let at = *BUDGET.get(s.wraps as usize)?;
        if s.made < BUILT || s.calls < at || s.build_done() {
            return None;
        }
        s.wraps += 1;
        Some(if s.wraps == 1 {
            format!(
                "{FROM} This has taken {at} steps. Wrap up: finish the part you are on, and strike what is left on your list unless the thing is broken without it. Then look at each main view, call browser_review, fix what it names, and answer."
            )
        } else {
            format!(
                "{FROM} {at} steps: stop building now. Mend only what is broken, look once, call browser_review if you haven't, and answer with what is there and what you left."
            )
        })
    }
    /// It wants to end a turn that made something new: what it's told, when it's sent back.
    pub(super) fn build_back(&self) -> Option<String> {
        let mut s = self.s.borrow_mut();
        if s.settled || s.sent_back >= BACK || s.since >= CALLS || s.build_done() {
            return None;
        }
        s.sent_back += 1;
        if !s.open.is_empty() && s.reviews == 0 && s.wraps == 0 {
            let open: Vec<&str> = s.open.iter().take(6).map(|t| js::cut(t, 90)).collect();
            return Some(format!(
                "{FROM} Not done yet: {} of the parts on your list {} still open: {}. Build them now, one at a time, and look after each. Strike one only if it truly can't be done here, and say so in your answer. Then have it reviewed (browser_review).",
                s.open.len(),
                if s.open.len() == 1 { "is" } else { "are" },
                open.join("; ")
            ));
        }
        if s.reviews > 0 && !s.ready && s.reviews < REVIEWS {
            return Some(format!(
                "{FROM} Not done yet: the reviewer didn't find it ready. Fix each fault it named, take a picture of each thing you fixed, then call browser_review again: it checks whether they are fixed."
            ));
        }
        if s.reviews > 0 {
            if s.looked {
                return None;
            }
            return Some(format!(
                "{FROM} You changed it after the review and haven't looked since. Open it again, take a picture (browser_screenshot) and see that the fixes hold and nothing else broke. Then answer."
            ));
        }
        if s.looked {
            return Some(format!(
                "{FROM} Not done yet: you made something new, and nobody but you has looked at it. Take a picture of each of its main views, then call browser_review: a reviewer with fresh eyes, who sees those pictures, says what is still weak or missing. Fix what it names, look again, then answer."
            ));
        }
        drop(s);
        Some(format!(
            "{FROM} Not done yet: you made something new and haven't looked at it.\n1. Open it with browser_open. {}\n2. Take a picture of each view and state (browser_screenshot), do each main action as the user would, and read the console (browser_console).\n3. Fix what is broken, empty, plain or awkward, and look again.\n4. Then call browser_review with its main view open, and fix what the reviewer names.\nThen answer.",
            how_to_open(&self.folder)
        ))
    }
}
