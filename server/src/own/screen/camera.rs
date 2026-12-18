// What reads the screen and the pointer, for screen_look (mod.rs): the pictures of a screen, with a ring where the
// mouse points. Tests put their own camera in (`set_camera`).
use super::capture::{self, Monitor};
use crate::base::*;
use crate::own::tools::refused;
use crate::refuse;
use crate::shared::types::Picture;
use base64::Engine as _;
use std::cell::RefCell;

/// The longer side of the whole screen's picture at most (as for pictures the person attaches: ChatView.tsx, shrink),
/// and how much around the pointer the close-up shows.
const MOST: f64 = 1568.0;
const NEAR: (i64, i64) = (960, 640);

/// Where the mouse points: the screen's place, and where on it (0 to 1, so that a scaled display makes no difference).
#[derive(Clone, Copy, Debug)]
pub struct Pointer {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub across: f64,
    pub down: f64,
}
#[derive(Clone, Debug)]
pub struct Shot {
    pub pictures: Vec<Picture>,
    pub screen: usize,
    pub screens: usize,
    pub width: i64,
    pub height: i64,
    /// The pointer is on it, marked.
    pub pointed: bool,
}

#[derive(Clone)]
pub struct Camera {
    pub ready: Rc<dyn Fn() -> bool>,
    pub pointer: Rc<dyn Fn() -> Soon<Option<Pointer>>>,
    pub take: Rc<dyn Fn(Option<usize>, Option<Pointer>, bool) -> Soon<Res<Shot>>>,
}
impl Camera {
    pub fn ready(&self) -> bool {
        (self.ready)()
    }
}
thread_local! {
    static CAMERA: RefCell<Option<Camera>> = const { RefCell::new(None) };
}
/// What reads the screen and the pointer.
pub fn camera() -> Camera {
    if let Some(c) = CAMERA.with_borrow(Clone::clone) {
        return c;
    }
    let c = Camera {
        ready: Rc::new(|| capture::CAN),
        pointer: Rc::new(|| Box::pin(async { heavy(pointer).await.ok().flatten() })),
        take: Rc::new(|want, at, whole| Box::pin(take(want, at, whole))),
    };
    CAMERA.set(Some(c.clone()));
    c
}
#[cfg(test)]
pub fn set_camera(c: Camera) {
    CAMERA.set(Some(c));
}

fn pointer() -> Option<Pointer> {
    let a = capture::pointer()?;
    let (x, y, width, height) = a.screen;
    if width <= 0 || height <= 0 {
        return None;
    }
    let (x, y, width, height) = (x as f64, y as f64, width as f64, height as f64);
    Some(Pointer { x, y, width, height, across: (a.px as f64 - x) / width, down: (a.py as f64 - y) / height })
}

/// The pictures of a screen: the one given (1: the main one, then from left to right), else the one pointed at, else
/// the main one. `whole`: the whole screen too when it's pointed at, not only what's around the pointer.
async fn take(want: Option<usize>, at: Option<Pointer>, whole: bool) -> Res<Shot> {
    if !capture::CAN {
        refuse!("The screen can't be read on this computer.");
    }
    heavy(move || shoot(want, at, whole)).await?
}

fn shoot(want: Option<usize>, at: Option<Pointer>, whole: bool) -> Res<Shot> {
    let mut all: Vec<Monitor> = capture::monitors();
    all.sort_by(|a, b| b.primary.cmp(&a.primary).then(a.x.cmp(&b.x)).then(a.y.cmp(&b.y)));
    if all.is_empty() {
        refuse!("No screen was found.");
    }
    if let Some(w) = want
        && w > all.len()
    {
        refuse!("There is no screen {w}: this computer has {}.", all.len());
    }
    // (The screen pointed at: the one whose place is nearest to what was told.)
    let pointed_at = at.map(|at| {
        let off = |m: &Monitor| (m.x as f64 - at.x).abs() + (m.y as f64 - at.y).abs();
        (0..all.len()).fold(0, |best, i| if off(&all[i]) < off(&all[best]) { i } else { best })
    });
    let n = want.map_or(pointed_at.unwrap_or(0), |w| w - 1);
    let pointed = pointed_at == Some(n);
    let m = all[n];
    let Some(raw) = capture::grab(&m) else {
        refuse!("The screen couldn't be read. It may be locked, or Archmarshal may not be allowed to see it.");
    };
    let (width, height) = (m.width as i64, m.height as i64);
    let k = (MOST / width.max(height) as f64).min(1.0);
    let (w, h) = ((width as f64 * k).round() as i64, (height as f64 * k).round() as i64);
    let small = || resize(&raw, width, height, w, h);
    let shot = |pictures| Shot { pictures, screen: n + 1, screens: all.len(), width, height, pointed };
    let Some(at) = at.filter(|_| pointed) else {
        return Ok(shot(vec![picture(&small()?, w, h)?]));
    };
    let within = |v: f64, most: i64| ((v * most as f64).round() as i64).clamp(0, most - 1);
    let (x, y) = (within(at.across, width), within(at.down, height));
    let (cw, ch) = (NEAR.0.min(width), NEAR.1.min(height));
    let left = (x - (cw as f64 / 2.0).round() as i64).min(width - cw).max(0);
    let top = (y - (ch as f64 / 2.0).round() as i64).min(height - ch).max(0);
    let mut pictures = vec![];
    if whole {
        let mut s = small()?;
        ring(&mut s, w, h, (x as f64 * k).round(), (y as f64 * k).round(), 16.0);
        pictures.push(picture(&s, w, h)?);
    }
    let mut near = Vec::with_capacity((cw * ch * 3) as usize);
    for row in top..top + ch {
        let at = ((row * width + left) * 3) as usize;
        near.extend_from_slice(&raw[at..at + (cw * 3) as usize]);
    }
    ring(&mut near, cw, ch, (x - left) as f64, (y - top) as f64, 22.0);
    pictures.push(picture(&near, cw, ch)?);
    Ok(shot(pictures))
}

fn resize(raw: &[u8], width: i64, height: i64, w: i64, h: i64) -> Res<Vec<u8>> {
    use fast_image_resize::{FilterType, PixelType, ResizeAlg, ResizeOptions, Resizer, images::Image};
    if (w, h) == (width, height) {
        return Ok(raw.to_vec());
    }
    let src =
        Image::from_vec_u8(width as u32, height as u32, raw.to_vec(), PixelType::U8x3).map_err(|e| fail!("{e}"))?;
    let mut dst = Image::new(w as u32, h as u32, PixelType::U8x3);
    let o = ResizeOptions::new().resize_alg(ResizeAlg::Convolution(FilterType::Lanczos3));
    Resizer::new().resize(&src, &mut dst, &o).map_err(|e| fail!("{e}"))?;
    Ok(dst.into_vec())
}

/// A ring with a dot in it, dark and light so it shows on anything (white under magenta); what's under it stays
/// readable.
fn ring(px: &mut [u8], w: i64, h: i64, cx: f64, cy: f64, r: f64) {
    const WHITE: [u8; 3] = [255, 255, 255];
    const PINK: [u8; 3] = [255, 0, 255];
    let reach = (r + 5.0).ceil() as i64;
    for y in (cy as i64 - reach).max(0)..(cy as i64 + reach + 1).min(h) {
        for x in (cx as i64 - reach).max(0)..(cx as i64 + reach + 1).min(w) {
            let d = ((x as f64 + 0.5 - cx).powi(2) + (y as f64 + 0.5 - cy).powi(2)).sqrt();
            let band = |half: f64, c: f64| (half + 0.5 - (d - c).abs()).clamp(0.0, 1.0);
            let i = ((y * w + x) * 3) as usize;
            for (cover, color) in [(band(3.5, r), WHITE), (band(2.0, r), PINK), (band(3.5, 0.0), WHITE)] {
                blend(&mut px[i..i + 3], color, cover);
            }
            blend(&mut px[i..i + 3], PINK, (3.0 - d).clamp(0.0, 1.0));
        }
    }
}
fn blend(p: &mut [u8], c: [u8; 3], a: f64) {
    if a > 0.0 {
        for k in 0..3 {
            p[k] = (p[k] as f64 * (1.0 - a) + c[k] as f64 * a).round() as u8;
        }
    }
}

fn picture(rgb: &[u8], w: i64, h: i64) -> Res<Picture> {
    let mut out = vec![];
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 85)
        .encode(rgb, w as u32, h as u32, image::ExtendedColorType::Rgb8)
        .map_err(|e| fail!("{e}"))?;
    Ok(Picture { kind: "image/jpeg".into(), data: base64::engine::general_purpose::STANDARD.encode(out) })
}
