// What the watcher is told from outside (code/shown): a change is still to be shown on the page, so looking at it is
// its work and takes its calls; and something new is being built, where going on changing is no going round in circles.
use super::state::NUDGES;
use super::watch::Circles;

impl Circles {
    /// Whether a change is still to be shown on the page (code/shown). Once it isn't, the calls it took don't count.
    pub fn showing(&self, on: bool) {
        let mut i = self.inner.borrow_mut();
        i.showed |= on;
        if std::mem::replace(&mut i.showing, on) && !on {
            i.by.values_mut().for_each(|s| s.since = 0);
        }
    }
    /// Told to answer without more tools.
    pub fn spent(&self) -> bool {
        self.inner.borrow().nudges > NUDGES
    }
    /// It builds something new and has just added to it: the words it was given before don't count against it. (A
    /// build of a hundred calls gets a few on the way, and isn't stopped for them while it gets on.)
    pub fn forgive(&self) {
        let mut i = self.inner.borrow_mut();
        (i.nudges, i.refused) = (0, 0);
    }
}
