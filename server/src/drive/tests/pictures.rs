// The pictures program's work, by calling it directly (the locked program itself is the share group's to start): a
// thumbnail cut square, a whole picture made smaller as JPEG or WebP (see-through kept), turned by its EXIF, never
// made larger; what isn't one of the kinds read (an SVG named .jpg, HEIC for now), too many pixels, and a broken file
// are refused. And the messages both ways.
use crate::drive::draw::{Job, draw};
use crate::drive::pictures_main::{answer, frame, read_frame};
use image::{ImageFormat, RgbaImage};
use std::io::Cursor;

fn png(w: u32, h: u32) -> Vec<u8> {
    let mut img = RgbaImage::new(w, h);
    for (i, p) in img.pixels_mut().enumerate() {
        let v = (i as u32).wrapping_mul(2654435761);
        *p = image::Rgba([v as u8, (v >> 8) as u8, (v >> 16) as u8, if i < 1000 { 0 } else { 255 }]);
    }
    let mut out = vec![];
    img.write_to(&mut Cursor::new(&mut out), ImageFormat::Png).unwrap();
    out
}
fn job(side: u32, square: bool, webp: bool) -> Job {
    Job { id: 1, heic: false, side, square, pixels: 120_000_000, seconds: 20, webp }
}
fn size(b: &[u8]) -> (u32, u32, ImageFormat) {
    let r = image::ImageReader::new(Cursor::new(b)).with_guessed_format().unwrap();
    let f = r.format().unwrap();
    let (w, h) = r.into_dimensions().unwrap();
    (w, h, f)
}

#[test]
fn draws_thumbnails_and_whole_pictures() {
    let p = png(3000, 1200);
    assert_eq!(size(&draw(&job(360, true, false), &p).unwrap()), (360, 360, ImageFormat::Jpeg));
    let w = draw(&job(2560, false, true), &p).unwrap();
    assert_eq!(size(&w), (2560, 1024, ImageFormat::WebP));
    let back = image::load_from_memory(&w).unwrap();
    assert!(back.color().has_alpha(), "see-through kept");
    assert_eq!(size(&draw(&job(2560, false, false), &p).unwrap()), (2560, 1024, ImageFormat::Jpeg));
    // (Never made larger: a small one is only cut to what it has.)
    let small = png(200, 500);
    assert_eq!(size(&draw(&job(360, true, false), &small).unwrap()), (200, 360, ImageFormat::Jpeg));
    assert_eq!(size(&draw(&job(2560, false, false), &small).unwrap()), (200, 500, ImageFormat::Jpeg));
}

#[test]
fn turns_by_exif() {
    let img = RgbaImage::from_pixel(40, 20, image::Rgba([200, 10, 10, 255]));
    let mut jpeg = vec![];
    image::DynamicImage::ImageRgba8(img).to_rgb8().write_to(&mut Cursor::new(&mut jpeg), ImageFormat::Jpeg).unwrap();
    // An APP1 segment saying "orientation 6" (turned a quarter to the right), after the start.
    let mut tiff = b"II\x2a\x00\x08\x00\x00\x00\x01\x00".to_vec();
    tiff.extend([0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0]);
    let mut app1 = b"Exif\0\0".to_vec();
    app1.extend(tiff);
    let mut with = jpeg[..2].to_vec();
    with.extend([0xff, 0xe1]);
    with.extend(((app1.len() + 2) as u16).to_be_bytes());
    with.extend(app1);
    with.extend(&jpeg[2..]);
    let (w, h, _) = size(&draw(&job(360, false, false), &with).unwrap());
    assert_eq!((w, h), (20, 40));
}

#[test]
fn refuses_what_it_doesnt_read() {
    let svg = br#"<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><image href="file:///C:/secret.png"/></svg>"#;
    assert!(draw(&job(360, true, false), svg).is_err(), "an SVG, whatever it's called");
    assert!(draw(&job(360, true, false), b"not a picture at all").is_err());
    let mut bmp = vec![];
    RgbaImage::new(4, 4).write_to(&mut Cursor::new(&mut bmp), ImageFormat::Bmp).unwrap();
    assert!(draw(&job(360, true, false), &bmp).is_err(), "only the kinds there are thumbnails of");
    let mut few = job(360, true, false);
    few.pixels = 1000;
    assert_eq!(draw(&few, &png(100, 100)).unwrap_err(), "Input image exceeds pixel limit");
    let mut heic = job(360, true, false);
    heic.heic = true;
    assert!(draw(&heic, &png(10, 10)).is_err(), "not a HEIC, whatever it's called");
    assert!(draw(&heic, b"not a picture at all").is_err());
}

#[test]
fn speaks_in_messages() {
    let p = png(50, 50);
    let head = serde_json::to_vec(&Job { id: 7, ..job(32, true, false) }).unwrap();
    let mut input = Cursor::new(frame(&head, &p));
    let (h, b) = read_frame(&mut input).unwrap().unwrap();
    assert!(read_frame(&mut input).unwrap().is_none(), "the end of the input");
    let out = answer(&h, &b);
    let (h, b) = read_frame(&mut Cursor::new(out)).unwrap().unwrap();
    assert_eq!(serde_json::from_slice::<serde_json::Value>(&h).unwrap(), serde_json::json!({ "id": 7 }));
    assert_eq!(size(&b), (32, 32, ImageFormat::Jpeg));
    let bad = answer(&serde_json::to_vec(&Job { id: 8, ..job(32, true, false) }).unwrap(), b"junk");
    let (h, b) = read_frame(&mut Cursor::new(bad)).unwrap().unwrap();
    let h: serde_json::Value = serde_json::from_slice(&h).unwrap();
    assert!(h["id"] == 8 && h["error"].is_string() && b.is_empty());
}

#[test]
#[ignore = "needs ARCHMARSHAL_EXE: a built archmarshal.exe"]
fn thumbnails_through_the_locked_program() {
    let _data = crate::store::testing::folder();
    let exe = std::env::var("ARCHMARSHAL_EXE").expect("ARCHMARSHAL_EXE: a built archmarshal.exe");
    crate::locked::TEST_EXE.set(Some(exe.into()));
    crate::base::task::run(async {
        let r = super::root();
        std::fs::write(r.path().join("a.png"), png(800, 600)).unwrap();
        std::fs::write(r.path().join("broken.png"), "nope").unwrap();
        let cache = crate::base::files::text(r.path().join(".cache"));
        let root = crate::base::files::text(r.path());
        let hit = crate::drive::thumbnail(&root, &cache, "a.png", false, crate::drive::Whose::Owner).await.unwrap();
        assert_eq!(size(&std::fs::read(hit.unwrap()).unwrap()), (360, 360, ImageFormat::Jpeg));
        let none = crate::drive::thumbnail(&root, &cache, "broken.png", false, crate::drive::Whose::Owner).await;
        assert!(none.unwrap().is_none());
        assert!(
            crate::drive::thumbnail(&root, &cache, "a.png", true, crate::drive::Whose::Owner).await.unwrap().is_none()
        );
        // Asked for many at once, each is made once.
        std::fs::remove_dir_all(r.path().join(".cache")).unwrap();
        let all = futures_util::future::join_all(
            (0..5).map(|_| crate::drive::thumbnail(&root, &cache, "a.png", false, crate::drive::Whose::Owner)),
        );
        let all: Vec<_> = all.await.into_iter().map(|x| x.unwrap()).collect();
        assert!(all[0].is_some() && all.iter().all(|x| *x == all[0]));
        // HEIC (no decoder yet): nothing, and the next still works; the original stays.
        let heic = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/fixtures/example.heic");
        std::fs::copy(&heic, r.path().join("IMG_0001.HEIC")).unwrap();
        for whole in [false, true] {
            let got = crate::drive::thumbnail(&root, &cache, "IMG_0001.HEIC", whole, crate::drive::Whose::Owner);
            assert!(got.await.unwrap().is_none());
        }
        std::fs::remove_dir_all(r.path().join(".cache")).unwrap();
        assert!(
            crate::drive::thumbnail(&root, &cache, "a.png", false, crate::drive::Whose::Owner).await.unwrap().is_some()
        );
        let size_of = |p: std::path::PathBuf| std::fs::metadata(p).unwrap().len();
        assert_eq!(size_of(r.path().join("IMG_0001.HEIC")), size_of(heic));
        crate::drive::pictures::stop(crate::drive::Whose::Owner).await;
    });
}

/// libheif's own example picture (1280×854), as tests/drive-heic.test.ts had it.
#[test]
fn draws_iphone_pictures() {
    let p = include_bytes!("../../../../tests/fixtures/example.heic");
    let heic = |side, square| Job { heic: true, ..job(side, square, false) };
    assert_eq!(size(&draw(&heic(360, true), p).unwrap()), (360, 360, ImageFormat::Jpeg));
    // (The whole picture for the viewer: never larger than the picture is.)
    assert_eq!(size(&draw(&heic(2560, false), p).unwrap()), (1280, 854, ImageFormat::Jpeg));
    assert_eq!(size(&draw(&heic(640, false), p).unwrap()), (640, 427, ImageFormat::Jpeg));
    // (A picture claiming more pixels than allowed isn't unpacked.)
    assert!(draw(&Job { pixels: 1000, ..heic(360, true) }, p).is_err());
}
