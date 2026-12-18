// A picture made small, inside the locked pictures program (pictures_main.rs): decoded with the `image` crate (only the
// kinds there are thumbnails of, whatever a file is called, with limits), turned by its EXIF orientation, resized with
// Lanczos3, written as a JPEG (or a WebP, which keeps see-through parts). The sizes and qualities are sharp's of before.
// What's kept in memory is the picture as it's decoded (3 bytes a pixel for a photo) and the small one: it's made small
// first and turned afterwards, so a 100-megapixel photo fits in the program's memory limit.
//
// Only JPEG, PNG, WebP, GIF and TIFF are read: an SVG named photo.jpg was once drawn, and an SVG may show other files.
// HEIC (iPhones') is read by heif-oxide, a decoder in plain Rust with limits of its own (what heic-decode did before).
use fast_image_resize::images::{Image, ImageRef};
use fast_image_resize::{FilterType, PixelType, ResizeAlg, ResizeOptions, Resizer};
use image::metadata::Orientation;
use image::{DynamicImage, GenericImageView, ImageFormat, ImageReader, Limits};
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
    let (img, turn) = if job.heic { (heic(bytes, job.pixels)?, None) } else { decode(bytes, job.pixels)? };
    let quality = if job.square { 82 } else { 88 };
    // (Turned a quarter, the picture's width is its height as it's shown.)
    let quarter = turn.is_some_and(|o| {
        use Orientation::*;
        matches!(o, Rotate90 | Rotate270 | Rotate90FlipH | Rotate270FlipH)
    });
    let mut img = if job.square { cover(img, job.side, quarter)? } else { inside(img, job.side, quarter)? };
    if let Some(o) = turn {
        img.apply_orientation(o);
    }
    let (w, h) = img.dimensions();
    if job.webp {
        let out = if img.color().has_alpha() {
            webp::Encoder::from_rgba(img.to_rgba8().as_raw(), w, h).encode(82.0)
        } else {
            webp::Encoder::from_rgb(img.to_rgb8().as_raw(), w, h).encode(82.0)
        };
        return Ok(out.to_vec());
    }
    jpeg(&img, quality)
}

/// HEIC/HEIF, as the phone shows it (the file's own turning is applied by the decoder).
fn heic(bytes: &[u8], pixels: u64) -> Result<DynamicImage, String> {
    let mut limits = heif_oxide::Limits::default();
    limits.max_pixels = pixels as usize;
    let img = heif_oxide::decode_bytes_with(bytes, &limits).map_err(|e| e.to_string())?;
    let (w, h) = (img.width, img.height);
    image::RgbaImage::from_raw(w, h, img.to_rgba8())
        .map(|i| DynamicImage::ImageRgb8(DynamicImage::ImageRgba8(i).into_rgb8()))
        .ok_or_else(|| "That picture couldn't be read.".to_string())
}

fn decode(bytes: &[u8], pixels: u64) -> Result<(DynamicImage, Option<Orientation>), String> {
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
    let img: DynamicImage = r.decode().map_err(|e| e.to_string())?;
    // (16 bits a channel, or floats: made 8 bits, which is all a JPEG holds.)
    let img = match img {
        DynamicImage::ImageLuma8(_) | DynamicImage::ImageLumaA8(_) => img,
        DynamicImage::ImageRgb8(_) | DynamicImage::ImageRgba8(_) => img,
        other if other.color().has_alpha() => DynamicImage::ImageRgba8(other.into_rgba8()),
        other => DynamicImage::ImageRgb8(other.into_rgb8()),
    };
    Ok((img, orientation(bytes)))
}
/// The EXIF orientation of the picture, when it says one.
fn orientation(bytes: &[u8]) -> Option<Orientation> {
    let exif = exif::Reader::new().read_from_container(&mut Cursor::new(bytes)).ok()?;
    let n = exif.get_field(exif::Tag::Orientation, exif::In::PRIMARY)?.value.get_uint(0)?;
    Orientation::from_exif(u8::try_from(n).ok()?)
}

/// Made `w`×`h`, cut in the middle to that shape (an 8-bit picture of 1 to 4 channels, as decode gives).
fn resize(img: &DynamicImage, w: u32, h: u32) -> Result<DynamicImage, String> {
    let (sw, sh) = img.dimensions();
    let pt = match img {
        DynamicImage::ImageLuma8(_) => PixelType::U8,
        DynamicImage::ImageLumaA8(_) => PixelType::U8x2,
        DynamicImage::ImageRgb8(_) => PixelType::U8x3,
        _ => PixelType::U8x4,
    };
    let src = ImageRef::new(sw, sh, img.as_bytes(), pt).map_err(|e| e.to_string())?;
    let mut dst = Image::new(w, h, pt);
    let o = ResizeOptions::new()
        .resize_alg(ResizeAlg::Convolution(FilterType::Lanczos3))
        .fit_into_destination(Some((0.5, 0.5)));
    Resizer::new().resize(&src, &mut dst, &o).map_err(|e| e.to_string())?;
    let (raw, bad) = (dst.into_vec(), || "That picture couldn't be read.".to_string());
    Ok(match pt {
        PixelType::U8 => DynamicImage::ImageLuma8(image::GrayImage::from_raw(w, h, raw).ok_or_else(bad)?),
        PixelType::U8x2 => DynamicImage::ImageLumaA8(image::GrayAlphaImage::from_raw(w, h, raw).ok_or_else(bad)?),
        PixelType::U8x3 => DynamicImage::ImageRgb8(image::RgbImage::from_raw(w, h, raw).ok_or_else(bad)?),
        _ => DynamicImage::ImageRgba8(image::RgbaImage::from_raw(w, h, raw).ok_or_else(bad)?),
    })
}
/// Cut to a square of `side`, never made larger: a smaller picture is only cut to what it has. (`quarter`: it's
/// shown turned, so its sides are the other way round.)
fn cover(img: DynamicImage, side: u32, quarter: bool) -> Result<DynamicImage, String> {
    let (w, h) = img.dimensions();
    let scale = (side as f64 / w as f64).max(side as f64 / h as f64);
    if scale >= 1.0 {
        // (Shown as it's turned: the cut's width there is its height here. The middle is the middle either way.)
        let (sw, sh) = if quarter { (h, w) } else { (w, h) };
        let (cw, ch) = (sw.min(side), sh.min(side));
        let (cw, ch) = if quarter { (ch, cw) } else { (cw, ch) };
        return Ok(img.crop_imm((w - cw) / 2, (h - ch) / 2, cw, ch));
    }
    resize(&img, side, side)
}
/// At most `side` on its longer side, never made larger.
fn inside(img: DynamicImage, side: u32, quarter: bool) -> Result<DynamicImage, String> {
    let (w, h) = img.dimensions();
    if w <= side && h <= side {
        return Ok(img);
    }
    // (The longer side is the same one however it's turned; the rounding is the shown picture's.)
    let (sw, sh) = if quarter { (h, w) } else { (w, h) };
    let (tw, th) = if sw >= sh {
        (side, ((sh as f64 * side as f64 / sw as f64).round() as u32).max(1))
    } else {
        (((sw as f64 * side as f64 / sh as f64).round() as u32).max(1), side)
    };
    let (tw, th) = if quarter { (th, tw) } else { (tw, th) };
    resize(&img, tw, th)
}
/// A JPEG, what's see-through laid on black (as libvips does); a grey picture stays grey.
fn jpeg(img: &DynamicImage, quality: u8) -> Result<Vec<u8>, String> {
    let (w, h) = img.dimensions();
    let (px, kind) = match img {
        DynamicImage::ImageLuma8(g) => (g.as_raw().clone(), image::ExtendedColorType::L8),
        DynamicImage::ImageRgb8(c) => (c.as_raw().clone(), image::ExtendedColorType::Rgb8),
        other => {
            let mut rgb = Vec::with_capacity((w * h * 3) as usize);
            for p in other.to_rgba8().pixels() {
                let a = p[3] as u32;
                rgb.extend([0, 1, 2].map(|i| ((p[i] as u32 * a + 127) / 255) as u8));
            }
            (rgb, image::ExtendedColorType::Rgb8)
        }
    };
    let mut out = vec![];
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, quality)
        .encode(&px, w, h, kind)
        .map_err(|e| e.to_string())?;
    Ok(out)
}
