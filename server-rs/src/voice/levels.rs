// How loud the recording is where: finding the speaker's pauses, where to cut, and which parts have speech in them.
use super::files::RATE;
use super::session::Session;

/// How loud each 20 ms of the sound is, for finding where the speaker pauses.
pub const FRAME: usize = RATE / 50;
/// A pause: this long without speech. A stretch is cut at one once that much more sound has come after it (so it's
/// a pause and not the gap in "eight…y"), and never shorter than MIN_STRETCH.
const PAUSE_FRAMES: usize = 18;
const MIN_STRETCH: f64 = RATE as f64 * 1.2;
/// Someone who doesn't pause: past this long the tail is cut anyway, at its quietest place in the later part.
const LONG_TAIL: usize = RATE * 14;

fn sorted(loud: &[f64]) -> (f64, f64) {
    let mut s = loud.to_vec();
    s.sort_by(f64::total_cmp);
    let at = |f: f64| s.get((s.len() as f64 * f).floor() as usize).copied().unwrap_or(0.0);
    (at(0.1), at(0.9))
}
/// What counts as speech in this recording: well above its quietest moments (a microphone's own hiss), and above a
/// least level. That least is low (-56 dBFS): a quiet microphone gives speech around -50 dBFS, and at 0.006, as it
/// was, such speech was taken for silence and nothing was heard at all (measured: a sentence at -54 dBFS came back as
/// "", at -48 dBFS half of it).
pub fn speech_level(s: &Session) -> f64 {
    let (floor, loud) = sorted(&s.loud);
    // (A recording that is nearly all speech, as conversation mode's are, from the first word to the last: its quietest
    // tenth is speech too, and three and a half times that would be louder than the speech itself.)
    0.0015f64.max((floor * 3.5).min(loud * 0.25))
}
/// The first and last of frames a..b that are at `level` or above (None: none); with `low`, softer frames next to them
/// (each within 0.3 s of what's kept) are taken in too.
pub fn speech_frames(loud: &[f64], a: usize, b: usize, level: f64, low: Option<f64>) -> Option<(usize, usize)> {
    let at = |f: usize| loud.get(f).copied().unwrap_or(f64::NAN);
    let (mut first, mut last) = (None, 0);
    for f in a..b {
        if at(f) >= level {
            first.get_or_insert(f);
            last = f;
        }
    }
    let mut first = first?;
    if let Some(low) = low {
        let mut f = first as isize - 1;
        while f >= a as isize && f >= first as isize - 15 {
            if at(f as usize) >= low {
                first = f as usize;
            }
            f -= 1;
        }
        let mut f = last + 1;
        while f < b && f <= last + 15 {
            if at(f) >= low {
                last = f;
            }
            f += 1;
        }
    }
    Some((first, last))
}
/// Softer than speech, but more than the room: a quiet first word ("yo", said under the breath), a soft ending.
pub fn soft_level(s: &Session) -> f64 {
    let (floor, loud) = sorted(&s.loud);
    0.0008f64.max((floor * 2.0).min(loud * 0.06))
}
/// Where the tail can be cut: the middle of the last pause in it that has had time to be one, as a sample index (0:
/// nowhere yet); and whether it had to be cut where there was no pause.
pub fn cut_at(s: &Session) -> (usize, bool) {
    let level = speech_level(s);
    let (first, last) = (s.from.div_ceil(FRAME), s.length() / FRAME);
    let at = |f: usize| s.loud.get(f).copied().unwrap_or(f64::NAN);
    let (mut quiet, mut best) = (0usize, 0usize);
    for f in first..last {
        if at(f) < level {
            quiet += 1;
            continue;
        }
        // (Speech again after a pause: the pause before it is one to cut at, if there's enough before it.)
        if quiet >= PAUSE_FRAMES {
            let mid = (f - quiet / 2) * FRAME;
            if (mid as f64 - s.from as f64) >= MIN_STRETCH {
                best = mid;
            }
        }
        quiet = 0;
    }
    // (A pause that is still going on, long enough by now.)
    if quiet >= PAUSE_FRAMES * 2 {
        let mid = (last - quiet / 2) * FRAME;
        if (mid as f64 - s.from as f64) >= MIN_STRETCH {
            best = best.max(mid);
        }
    }
    if best > 0 {
        return (best, false);
    }
    if s.length() - s.from < LONG_TAIL {
        return (0, false);
    }
    // No pause in a long while: the quietest quarter second between 8 and 12 seconds in.
    let (mut cut, mut least) = (0, f64::INFINITY);
    let mut f = first + 400;
    while f < first + 600 && f + 12 < last {
        let sum: f64 = (0..12).map(|k| at(f + k)).sum();
        if sum < least {
            least = sum;
            cut = (f + 6) * FRAME;
        }
        f += 1;
    }
    (cut, true)
}
/// Whether anything is said in a stretch (silence given to Whisper comes back as words it made up).
pub fn spoken(s: &Session, from: usize, to: usize) -> bool {
    let level = speech_level(s);
    let mut n = 0;
    for f in from / FRAME..to / FRAME {
        if s.loud.get(f).is_some_and(|l| *l >= level) {
            n += 1;
            if n >= 6 {
                return true;
            }
        }
    }
    false
}
/// The part of a stretch that has speech in it, with a little room on each side. Parakeet gives nothing at all for a
/// short phrase in a stretch that is mostly quiet ("I was thinking about, and" with a second of silence around it,
/// measured: ""), which is what a pause in the middle of something said leaves on either side of a cut.
pub fn voiced(s: &Session, from: usize, to: usize, before: usize, after: usize, soft: bool) -> (usize, usize) {
    let (a, b) = (from / FRAME, to / FRAME);
    let low = soft.then(|| soft_level(s));
    let Some((first, last)) = speech_frames(&s.loud, a, b, speech_level(s), low) else { return (from, to) };
    let start = (first as isize - before as isize) * FRAME as isize;
    (from.max(start.max(0) as usize), to.min((last + after) * FRAME))
}
/// A pass that lost its way: the same few letters over and over.
pub fn lost(text: &str) -> bool {
    crate::rx!(r"(.{1,6}?)\1{5,}").find(text).is_some()
}
