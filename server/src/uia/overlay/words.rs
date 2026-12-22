// Single words of a text on the canvas: where they stand in it, the text without them, and one of them alone, so the
// newest words can fade in while the rest stands still (typing.rs says which).
use super::canvas::{At, Canvas};
use super::typing::Fresh;
use windows::Win32::Graphics::GdiPlus::*;
use windows::core::HSTRING;

/// GDI+ tells the places of no more than this many at once.
const MOST: usize = 32;

impl Canvas {
    /// Where each word stands in the text wrapped to that width, from the text's own corner.
    pub fn places(&self, text: &str, words: &[Fresh], width: f32, size: f32, bold: bool) -> Vec<At> {
        let mut out = Vec::with_capacity(words.len());
        let all = RectF { X: 0.0, Y: 0.0, Width: width, Height: 100_000.0 };
        let t = HSTRING::from(text);
        Self::font(size, bold, |font| {
            for some in words.chunks(MOST) {
                let ranges: Vec<CharacterRange> =
                    some.iter().map(|w| CharacterRange { First: w.start as i32, Length: w.len as i32 }).collect();
                let (mut format, count) = (std::ptr::null_mut(), some.len());
                let mut regions = vec![std::ptr::null_mut::<GpRegion>(); count];
                unsafe {
                    GdipCreateStringFormat(0, 0, &mut format);
                    GdipSetStringFormatMeasurableCharacterRanges(format, count as i32, ranges.as_ptr());
                    for r in &mut regions {
                        GdipCreateRegion(r);
                    }
                    let (n, at) = (count as i32, regions.as_mut_ptr());
                    GdipMeasureCharacterRanges(self.g, &t, -1, font, &all, format, n, at);
                    for r in regions {
                        let mut b = RectF::default();
                        GdipGetRegionBounds(r, self.g, &mut b);
                        // (A letter may lean a little out of its place.)
                        out.push((b.X - 1.0, b.Y, b.Width + 2.0, b.Height));
                        GdipDeleteRegion(r);
                    }
                    GdipDeleteStringFormat(format);
                }
            }
        });
        out
    }

    /// The text as `text` draws it, without the words at these places.
    #[allow(clippy::too_many_arguments)]
    pub fn text_but(&self, text: &str, at: At, up: f32, size: f32, bold: bool, color: u32, but: &[At]) {
        self.clipped(text, at, (at.0, at.1 - up), size, bold, color, |g| {
            for w in but {
                unsafe { GdipSetClipRect(g, at.0 + w.0, at.1 - up + w.1, w.2, w.3, CombineModeExclude) };
            }
        });
    }
    /// One word of it alone, `low` pixels under its place.
    #[allow(clippy::too_many_arguments)]
    pub fn word(&self, text: &str, at: At, up: f32, size: f32, bold: bool, color: u32, word: At, low: f32) {
        let (x, y) = (at.0, at.1 - up + low);
        self.clipped(text, at, (x, y), size, bold, color, |g| unsafe {
            GdipSetClipRect(g, x + word.0, y + word.1, word.2, word.3, CombineModeIntersect);
        });
    }
    /// The text from `from` on, only inside `at` and what `clip` leaves of it.
    #[allow(clippy::too_many_arguments)]
    fn clipped(
        &self,
        text: &str,
        (x, y, w, h): At,
        from: (f32, f32),
        size: f32,
        bold: bool,
        color: u32,
        clip: impl FnOnce(*mut GpGraphics),
    ) {
        let all = RectF { X: from.0, Y: from.1, Width: w, Height: 100_000.0 };
        Self::font(size, bold, |f| {
            Self::brush(color, |b| unsafe {
                GdipSetClipRect(self.g, x, y, w, h, CombineModeReplace);
                clip(self.g);
                GdipDrawString(self.g, &HSTRING::from(text), -1, f, &all, std::ptr::null(), b);
                GdipResetClip(self.g);
            })
        });
    }
}

#[test]
fn words_have_their_places() {
    super::canvas::begin();
    let c = Canvas::new(1, 1).unwrap();
    let word = |start, len| Fresh { start, len, part: 0.5 };
    let at = c.places("Switch it on", &[word(0, 6), word(7, 2), word(10, 2)], 400.0, 16.0, true);
    assert!(at[0].2 > at[1].2 && at[1].0 > at[0].0 + at[0].2 - 6.0, "one beside the other: {at:?}");
    let low = c.places("Switch it on", &[word(0, 6), word(10, 2)], at[1].0 + 4.0, 16.0, true);
    assert!(low[1].1 > low[0].1, "and wrapped as the text is: {low:?}");
}
