// A picture with transparency to draw on, and its way onto a layered window: GDI+ (smooth lines, round corners, text)
// over a bitmap whose every pixel has its own opacity. Places are in the picture's own pixels.
use windows::Win32::Foundation::{COLORREF, HWND, POINT, SIZE};
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::Graphics::GdiPlus::*;
use windows::Win32::UI::WindowsAndMessaging::{ULW_ALPHA, UpdateLayeredWindow};
use windows::core::{HSTRING, w};

/// GDI+'s number for pixels with opacity already multiplied in, which a layered window wants.
const PARGB: i32 = 0xE200B;
pub type At = (f32, f32, f32, f32);

/// Starts GDI+ (once, on the thread that draws).
pub fn begin() {
    let (mut token, input) = (0usize, GdiplusStartupInput { GdiplusVersion: 1, ..Default::default() });
    unsafe { GdiplusStartup(&mut token, &input, std::ptr::null_mut()) };
}

pub struct Canvas {
    dc: HDC,
    bits: HBITMAP,
    was: HGDIOBJ,
    image: *mut GpBitmap,
    pub(super) g: *mut GpGraphics,
    size: SIZE,
}

impl Canvas {
    pub fn new(w: i32, h: i32) -> Option<Canvas> {
        let (w, h) = (w.max(1), h.max(1));
        unsafe {
            let mut info = BITMAPINFO::default();
            info.bmiHeader = BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w,
                biHeight: -h,
                biPlanes: 1,
                biBitCount: 32,
                ..Default::default()
            };
            let dc = CreateCompatibleDC(None);
            let mut at = std::ptr::null_mut();
            let made = CreateDIBSection(Some(dc), &info, DIB_RGB_COLORS, &mut at, None, 0);
            let Some(bits) = made.ok() else {
                let _ = DeleteDC(dc);
                return None;
            };
            let was = SelectObject(dc, bits.into());
            let (mut image, mut g) = (std::ptr::null_mut(), std::ptr::null_mut());
            GdipCreateBitmapFromScan0(w, h, w * 4, PARGB, Some(at as *const u8), &mut image);
            GdipGetImageGraphicsContext(image as *mut GpImage, &mut g);
            GdipSetSmoothingMode(g, SmoothingModeAntiAlias);
            GdipSetTextRenderingHint(g, TextRenderingHintAntiAlias);
            Some(Canvas { dc, bits, was, image, g, size: SIZE { cx: w, cy: h } })
        }
    }

    /// Puts the picture in the window, the window at that place on the screen. `alpha`: how much of it shows, 0 to 255 (it fades in and out).
    pub fn show(&self, window: HWND, x: i32, y: i32, alpha: u8) {
        let blend = BLENDFUNCTION { BlendOp: 0, BlendFlags: 0, SourceConstantAlpha: alpha, AlphaFormat: 1 };
        let (to, from) = (POINT { x, y }, POINT::default());
        let (to, from, size) = (Some(&raw const to), Some(&raw const from), Some(&raw const self.size));
        unsafe {
            let _ =
                UpdateLayeredWindow(window, None, to, size, Some(self.dc), from, COLORREF(0), Some(&blend), ULW_ALPHA);
        }
    }

    fn rounded(&self, (x, y, w, h): At, r: f32, f: impl FnOnce(*mut GpPath)) {
        let d = (r * 2.0).min(w).min(h).max(0.1);
        unsafe {
            let mut p = std::ptr::null_mut();
            GdipCreatePath(FillModeAlternate, &mut p);
            GdipAddPathArc(p, x, y, d, d, 180.0, 90.0);
            GdipAddPathArc(p, x + w - d, y, d, d, 270.0, 90.0);
            GdipAddPathArc(p, x + w - d, y + h - d, d, d, 0.0, 90.0);
            GdipAddPathArc(p, x, y + h - d, d, d, 90.0, 90.0);
            GdipClosePathFigure(p);
            f(p);
            GdipDeletePath(p);
        }
    }
    pub(super) fn brush(color: u32, f: impl FnOnce(*mut GpBrush)) {
        unsafe {
            let mut b = std::ptr::null_mut();
            GdipCreateSolidFill(color, &mut b);
            f(b as *mut GpBrush);
            GdipDeleteBrush(b as *mut GpBrush);
        }
    }
    fn pen(color: u32, width: f32, f: impl FnOnce(*mut GpPen)) {
        unsafe {
            let mut p = std::ptr::null_mut();
            GdipCreatePen1(color, width, UnitPixel, &mut p);
            GdipSetPenLineCap197819(p, LineCapRound, LineCapRound, DashCapRound);
            f(p);
            GdipDeletePen(p);
        }
    }
    pub fn fill(&self, at: At, r: f32, color: u32) {
        Self::brush(color, |b| self.rounded(at, r, |p| unsafe { _ = GdipFillPath(self.g, b, p) }));
    }
    pub fn outline(&self, at: At, r: f32, color: u32, width: f32) {
        Self::pen(color, width, |pen| self.rounded(at, r, |p| unsafe { _ = GdipDrawPath(self.g, pen, p) }));
    }
    pub fn line(&self, points: &[(f32, f32)], color: u32, width: f32) {
        // (In one go: pieces of a see-through line would show where they overlap.)
        let all: Vec<PointF> = points.iter().map(|p| PointF { X: p.0, Y: p.1 }).collect();
        Self::pen(color, width, |pen| unsafe {
            GdipSetPenLineJoin(pen, LineJoinRound);
            GdipDrawLines(self.g, pen, all.as_ptr(), all.len() as i32);
        });
    }

    pub(super) fn font(size: f32, bold: bool, f: impl FnOnce(*mut GpFont)) {
        unsafe {
            let (mut family, mut font) = (std::ptr::null_mut(), std::ptr::null_mut());
            // (GDI+ knows regular and bold: the calmer semibold is a family of its own.)
            let semi = bold
                && GdipCreateFontFamilyFromName(w!("Segoe UI Semibold"), std::ptr::null_mut(), &mut family)
                    == Status(0);
            if !semi {
                GdipCreateFontFamilyFromName(w!("Segoe UI"), std::ptr::null_mut(), &mut family);
            }
            let style = if bold && !semi { FontStyleBold } else { FontStyleRegular };
            GdipCreateFont(family, size, style.0, UnitPixel, &mut font);
            f(font);
            GdipDeleteFont(font);
            GdipDeleteFontFamily(family);
        }
    }
    /// How wide and high the text gets when it's wrapped to that width.
    pub fn measure(&self, text: &str, size: f32, width: f32, bold: bool) -> (f32, f32) {
        let (all, mut got) = (RectF { X: 0.0, Y: 0.0, Width: width, Height: 100_000.0 }, RectF::default());
        let (mut fitted, mut lines) = (0, 0);
        Self::font(size, bold, |f| unsafe {
            let t = HSTRING::from(text);
            GdipMeasureString(self.g, &t, -1, f, &all, std::ptr::null(), &mut got, &mut fitted, &mut lines);
        });
        (got.Width.ceil(), got.Height.ceil())
    }
    /// Text wrapped in a box, moved up by `up` and cut off at the box's edges.
    pub fn text(&self, text: &str, (x, y, w, h): At, up: f32, size: f32, bold: bool, color: u32) {
        let at = RectF { X: x, Y: y - up, Width: w, Height: 100_000.0 };
        Self::font(size, bold, |f| {
            Self::brush(color, |b| unsafe {
                GdipSetClipRect(self.g, x, y, w, h, CombineModeReplace);
                GdipDrawString(self.g, &HSTRING::from(text), -1, f, &at, std::ptr::null(), b);
                GdipResetClip(self.g);
            })
        });
    }
}
impl Drop for Canvas {
    fn drop(&mut self) {
        unsafe {
            GdipDeleteGraphics(self.g);
            GdipDisposeImage(self.image as *mut GpImage);
            SelectObject(self.dc, self.was);
            let _ = DeleteObject(self.bits.into());
            let _ = DeleteDC(self.dc);
        }
    }
}
