// A picture made small, inside the locked pictures program (pictures_main.rs): decoded with the `image` crate (only the
// kinds there are thumbnails of, whatever a file is called, with limits), turned by its EXIF orientation, resized with
// Lanczos3, written as a JPEG (or a WebP, which keeps see-through parts). The sizes and qualities are sharp's of before.
//
// Only JPEG, PNG, WebP, GIF and TIFF are read: an SVG named photo.jpg was once drawn, and an SVG may show other files.
// HEIC (iPhones') needs a decoder no crate here has yet: such a picture answers as one that can't be read, so it has no
// small picture (`heic` below is where one goes in).
use fast_image_resize::images::Image;
use fast_image_resize::{FilterType, PixelType, ResizeAlg, ResizeOptions, Resizer};
use image::{DynamicImage, ImageFormat, ImageReader, Limits, RgbaImage};
use std::io::Cursor;

/// One picture to draw. `square`: a thumbnail, cut to a square of `side`; else the whole picture, `side` on its
/// longer side at most. `pixels`: a picture of more than this isn't unpacked (a small file can claim to be a huge
/// one). `webp`: a WebP in place of a JPEG (the wallpaper).
#[derive(Clone, Debug, Default, serde::Serialize, serde::Deserialize)]
pub struct Job {
    pub id: u64,
    pub heic: bool,
    pub side: u32,
    pub square: bool,
    pub pixels: u64,
    pub seconds: u64,
    #[serde(default)]
    pub webp: bool,
}

pub fn draw(job: &Job, bytes: &[u8]) -> Result<Vec<u8>, String> {
    let img = if job.heic { heic(bytes, job.pixels)? } else { decode(bytes, job.pixels)? };
    let quality = if job.square { 82 } else { 88 };
    let img = if job.square { cover(&img, job.side)? } else { inside(&img, job.side)? };
    if job.webp {
        let (w, h) = img.dimensions();
        return Ok(webp::Encoder::from_rgba(img.as_raw(), w, h).encode(82.0).to_vec());
    }
    jpeg(&img, quality)
}

/// HEIC/HEIF: no decoder yet.
fn heic(_bytes: &[u8], _pixels: u64) -> Result<RgbaImage, String> {
    Err("That picture couldn't be read.".into())
}

fn decode(bytes: &[u8], pixels: u64) -> Result<RgbaImage, String> {
    let reader = || ImageReader::new(Cursor::new(bytes)).with_guessed_format().map_err(|e| e.to_string());
    let r = reader()?;
    let allowed = [ImageFormat::Jpeg, ImageFormat::Png, ImageFormat::WebP, ImageFormat::Gif, ImageFormat::Tiff];
    if !r.format().is_some_and(|f| allowed.contains(&f)) {
        return Err("Input buffer contains unsupported image format".into());
    }
    let (w, h) = r.into_dimensions().map_err(|e| e.to_string())?;
    if w as u64 * h as u64 > pixels {
        return Err("Input image exceeds pixel limit".into());
    }
    let mut r = reader()?;
    let mut limits = Limits::default();
    limits.max_image_width = Some(w);
    limits.max_image_height = Some(h);
    limits.max_alloc = Some(pixels * 8 + (64 << 20));
    r.limits(limits);
    // (An animated GIF or WebP: its first frame.)
    let mut img: DynamicImage = r.decode().map_err(|e| e.to_string())?;
    if let Some(o) = orientation(bytes) {
        img.apply_orientation(o);
    }
    Ok(img.into_rgba8())
}
/// The EXIF orientation of the picture, when it says one.
fn orientation(bytes: &[u8]) -> Option<image::metadata::Orientation> {
    let exif = exif::Reader::new().read_from_container(&mut Cursor::new(bytes)).ok()?;
    let n = exif.get_field(exif::Tag::Orientation, exif::In::PRIMARY)?.value.get_uint(0)?;
    image::metadata::Orientation::from_exif(u8::try_from(n).ok()?)
}

fn resize(img: &RgbaImage, w: u32, h: u32) -> Result<RgbaImage, String> {
    let (sw, sh) = img.dimensions();
    let src = Image::from_vec_u8(sw, sh, img.as_raw().clone(), PixelType::U8x4).map_err(|e| e.to_string())?;
    let mut dst = Image::new(w, h, PixelType::U8x4);
    let o = ResizeOptions::new()
        .resize_alg(ResizeAlg::Convolution(FilterType::Lanczos3))
        .fit_into_destination(Some((0.5, 0.5)));
    Resizer::new().resize(&src, &mut dst, &o).map_err(|e| e.to_string())?;
    RgbaImage::from_raw(w, h, dst.into_vec()).ok_or_else(|| "That picture couldn't be read.".to_string())
}
/// Cut to a square of `side`, never made larger: a smaller picture is only cut to what it has.
fn cover(img: &RgbaImage, side: u32) -> Result<RgbaImage, String> {
    let (w, h) = img.dimensions();
    let scale = (side as f64 / w as f64).max(side as f64 / h as f64);
    if scale >= 1.0 {
        let (cw, ch) = (w.min(side), h.min(side));
        return Ok(image::imageops::crop_imm(img, (w - cw) / 2, (h - ch) / 2, cw, ch).to_image());
    }
    resize(img, side, side)
}
/// At most `side` on its longer side, never made larger.
fn inside(img: &RgbaImage, side: u32) -> Result<RgbaImage, String> {
    let (w, h) = img.dimensions();
    if w <= side && h <= side {
        return Ok(img.clone());
    }
    let (tw, th) = if w >= h {
        (side, ((h as f64 * side as f64 / w as f64).round() as u32).max(1))
    } else {
        (((w as f64 * side as f64 / h as f64).round() as u32).max(1), side)
    };
    resize(img, tw, th)
}
/// A JPEG, what's see-through laid on black (as libvips does).
fn jpeg(img: &RgbaImage, quality: u8) -> Result<Vec<u8>, String> {
    let (w, h) = img.dimensions();
    let mut rgb = Vec::with_capacity((w * h * 3) as usize);
    for p in img.pixels() {
        let a = p[3] as u32;
        rgb.extend([0, 1, 2].map(|i| ((p[i] as u32 * a + 127) / 255) as u8));
    }
    let mut out = vec![];
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, quality)
        .encode(&rgb, w, h, image::ExtendedColorType::Rgb8)
        .map_err(|e| e.to_string())?;
    Ok(out)
}
