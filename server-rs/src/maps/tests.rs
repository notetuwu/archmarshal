// Map data: tile numbers, the height map's tiles read out of PMTiles files by range and kept (also without the internet
// afterwards), an area saved for offline, a big download that goes on where it stopped and is checked by its MD5, the
// safety of what's fetched, and the routes. Against a small server of the test's own standing in for Mapterhorn;
// nothing leaves this computer, nothing big is downloaded, Photon is never started.
use super::fetch::{GetOpts, get_url};
use super::pmtiles::{read_directory, read_range, tile_id};
use super::terrain::terrain_tile;
use super::terrain_areas::{AreaOpts, save_area};
use super::terrain_source::tile_path;
use crate::base::reply::{json, pipe, whole};
use crate::base::serve::{Handler, Server, listen_free};
use crate::base::*;
use crate::store;
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::path::Path;

fn varints(nums: &[u64]) -> Vec<u8> {
    let mut out = vec![];
    for &n in nums {
        let mut n = n;
        while n >= 128 {
            out.push((n % 128) as u8 | 0x80);
            n /= 128;
        }
        out.push(n as u8);
    }
    out
}
/// A PMTiles file of our own: one root directory, uncompressed, tiles in tile-number order.
fn pmtiles(mut tiles: Vec<(u64, Vec<u8>)>, min: u8, max: u8) -> Vec<u8> {
    tiles.sort_by_key(|t| t.0);
    let mut nums = vec![tiles.len() as u64];
    let mut last = 0;
    for t in &tiles {
        nums.push(t.0 - last);
        last = t.0;
    }
    nums.extend(tiles.iter().map(|_| 1));
    nums.extend(tiles.iter().map(|t| t.1.len() as u64));
    nums.extend((0..tiles.len()).map(|i| if i == 0 { 1 } else { 0 }));
    let dir = varints(&nums);
    let data: Vec<u8> = tiles.iter().flat_map(|t| t.1.clone()).collect();
    let mut h = vec![0u8; 127];
    h[..7].copy_from_slice(b"PMTiles");
    h[7] = 3;
    let d = dir.len() as u64;
    let n = tiles.len() as u64;
    for (i, v) in [127, d, 127 + d, 0, 127 + d, 0, 127 + d, data.len() as u64, n, n, n].iter().enumerate() {
        h[8 + i * 8..16 + i * 8].copy_from_slice(&v.to_le_bytes());
    }
    (h[96], h[97], h[98], h[99], h[100], h[101]) = (1, 1, 1, 4, min, max);
    [h, dir, data].concat()
}
fn tile(z: u32, x: i64, y: i64) -> Vec<u8> {
    format!("RIFF tile {z}/{x}/{y} ").repeat(20).into_bytes()
}

thread_local! {
    static FILES: RefCell<HashMap<String, Rc<Vec<u8>>>> = RefCell::default();
    static HITS: Cell<u32> = const { Cell::new(0) };
}
/// The stand-in for Mapterhorn and the download sources: files by ranges, and one that never ends.
async fn source() -> (String, Server) {
    let (l, port) = listen_free(0, 0).await.unwrap();
    let at = format!("http://127.0.0.1:{port}");
    let me = at.clone();
    let h: Handler = Rc::new(move |req: Rc<Req>| {
        let me = me.clone();
        Box::pin(async move {
            HITS.set(HITS.get() + 1);
            let p = req.path().to_string();
            if p == "/download_urls.json" {
                let item = |name: &str, min: u32, max: u32| json!({ "name": name, "url": format!("{me}/{name}"), "min_zoom": min, "max_zoom": max });
                return json(
                    200,
                    &json!({ "version": "test", "items": [item("planet.pmtiles", 0, 2), item("1-1-0.pmtiles", 3, 3)] }),
                );
            }
            if p == "/endless" {
                let s = futures_util::stream::repeat_with(|| Ok(bytes::Bytes::from(vec![7u8; 1 << 20])));
                return pipe(200, &[], None, s);
            }
            let Some(f) = FILES.with_borrow(|f| f.get(&p).cloned()) else { return whole(404, &[], "") };
            let range = req.header("range").to_string();
            let Some(c) = re!(r"^bytes=(\d+)-(\d*)$").captures(&range) else {
                return whole(200, &[], f.to_vec());
            };
            let start: usize = c[1].parse().unwrap();
            let end = if c[2].is_empty() { f.len() - 1 } else { c[2].parse::<usize>().unwrap().min(f.len() - 1) };
            if start >= f.len() {
                return whole(416, &[("content-range", &format!("bytes */{}", f.len()))], "");
            }
            whole(206, &[("content-range", &format!("bytes {start}-{end}/{}", f.len()))], f[start..=end].to_vec())
        })
    });
    (at, Server::start(l, h))
}
fn set_up_files() {
    let mut planet = vec![];
    for z in 0..=2u32 {
        for x in 0..1i64 << z {
            for y in 0..1i64 << z {
                planet.push((tile_id(z, x, y), tile(z, x, y)));
            }
        }
    }
    let mut region = vec![];
    for x in 4..8 {
        for y in 0..4 {
            if !(x == 7 && y == 0) {
                region.push((tile_id(3, x, y), tile(3, x, y)));
            }
        }
    }
    let big: Vec<u8> = (0..3_000_000u32).map(|i| (i.wrapping_mul(2654435761) >> 13) as u8).collect();
    FILES.with_borrow_mut(|f| {
        f.insert("/planet.pmtiles".into(), Rc::new(pmtiles(planet, 0, 2)));
        f.insert("/1-1-0.pmtiles".into(), Rc::new(pmtiles(region, 3, 3)));
        f.insert("/big.bin".into(), Rc::new(big));
    });
}
fn opts<'a>(signal: &'a Signal, md5: Option<String>, size: Option<i64>) -> GetOpts<'a> {
    GetOpts { signal, limit: &|| 0.0, tell: &|_| {}, size, md5, sha256: None }
}

#[test]
fn tile_numbers_are_the_specs() {
    assert_eq!(
        [tile_id(0, 0, 0), tile_id(1, 0, 0), tile_id(1, 0, 1), tile_id(1, 1, 1), tile_id(1, 1, 0)],
        [0, 1, 2, 3, 4]
    );
    assert_eq!(tile_id(2, 0, 0), 5);
    let ids: std::collections::HashSet<u64> = (0..8).flat_map(|x| (0..8).map(move |y| tile_id(3, x, y))).collect();
    assert_eq!((ids.len(), *ids.iter().min().unwrap(), *ids.iter().max().unwrap()), (64, 21, 84));
    assert!(read_directory(&[0xff, 0xff, 0xff, 0x7f, 1, 2], 1).is_err(), "a damaged directory is refused");
}

#[test]
fn java_versions() {
    use super::photon::java_major;
    assert_eq!(java_major(r#"openjdk version "21.0.5" 2024-10-15 LTS"#), Some(21));
    assert_eq!(java_major(r#"java version "1.8.0_402""#), Some(8));
    assert_eq!(java_major(r#"openjdk version "17" 2021-09-14"#), Some(17));
    assert_eq!(java_major(r#"openjdk version "25-ea" 2025-09-16"#), Some(25));
    assert_eq!(java_major("nothing"), None);
}

#[test]
fn height_map_and_downloads() {
    let _data = store::testing::folder();
    task::run(async {
        set_up_files();
        let (at, srv) = source().await;
        // SAFETY: only this test reads it, and nothing else of the program runs in it.
        unsafe { std::env::set_var("MAPS_TERRAIN_LIST", format!("{at}/download_urls.json")) };
        let base = tempfile::tempdir().unwrap();
        let folder = files::text(base.path().join("Maps"));

        // A tile from the planet's file, kept, and answered again without the server.
        let b = terrain_tile(&folder, 2, 1, 3).await.unwrap().unwrap();
        assert_eq!(&b[..], &tile(2, 1, 3)[..]);
        assert!(tile_path(&folder, 2, 1, 3).exists());
        let before = HITS.get();
        assert_eq!(&terrain_tile(&folder, 2, 1, 3).await.unwrap().unwrap()[..], &tile(2, 1, 3)[..]);
        assert_eq!(HITS.get(), before, "a kept tile is answered from the folder");
        // A region's tile; none where there is none.
        assert_eq!(&terrain_tile(&folder, 3, 5, 2).await.unwrap().unwrap()[..], &tile(3, 5, 2)[..]);
        assert!(terrain_tile(&folder, 3, 7, 0).await.unwrap().is_none(), "a hole in the region's file");
        assert!(tile_path(&folder, 3, 7, 0).with_extension("none").exists());
        assert!(terrain_tile(&folder, 3, 0, 0).await.unwrap().is_none(), "outside every region");

        // An area: every tile there is up to its zoom, in long ranges.
        let before = HITS.get();
        let s = Signal::new();
        let got =
            save_area(&folder, &[5.0, 5.0, 175.0, 80.0], 3, AreaOpts { signal: &s, limit: &|| 0.0, tell: &|_| {} });
        let (tiles, _) = got.await.unwrap();
        for x in 4..8 {
            for y in 0..4 {
                assert_eq!(tile_path(&folder, 3, x, y).exists(), !(x == 7 && y == 0), "3/{x}/{y}");
            }
        }
        assert!(tile_path(&folder, 1, 1, 0).exists());
        assert_eq!(tiles, 1 + 1 + 4 + 15);
        assert!(HITS.get() - before <= 4, "{} requests", HITS.get() - before);

        // A big download goes on from a partial file and is checked by its MD5.
        let big = FILES.with_borrow(|f| f["/big.bin"].clone());
        let dest = base.path().join("dl").join("big.bin");
        std::fs::create_dir_all(dest.parent().unwrap()).unwrap();
        std::fs::write(format!("{}.part", dest.display()), &big[..1_000_000]).unwrap();
        let first = Cell::new(-1i64);
        let md5 = hex::encode(<md5::Md5 as md5::Digest>::digest(&big[..]));
        let tell = |g: super::fetch::Got| {
            if first.get() < 0 {
                first.set(g.done);
            }
        };
        let o = GetOpts { signal: &s, limit: &|| 0.0, tell: &tell, size: None, md5: Some(md5), sha256: None };
        get_url(&format!("{at}/big.bin"), &files::text(&dest), o).await.unwrap();
        assert_eq!(std::fs::read(&dest).unwrap(), *big);
        assert!(!Path::new(&format!("{}.part", dest.display())).exists());
        assert!(first.get() >= 1_000_000, "it began where the partial file ended");
        // A damaged one is thrown away.
        let bad = files::text(base.path().join("dl").join("bad.bin"));
        let e = get_url(&format!("{at}/big.bin"), &bad, opts(&s, Some("0".repeat(32)), None)).await.unwrap_err();
        assert!(e.message.contains("damaged") && e.is("Damaged"), "{}", e.message);
        assert!(!Path::new(&format!("{bad}.part")).exists() && !Path::new(&bad).exists());
        // A source that sends more than it said is stopped; one that ignores the range isn't read whole.
        let more = files::text(base.path().join("more.bin"));
        assert!(get_url(&format!("{at}/endless"), &more, opts(&s, None, Some(5_000_000))).await.is_err());
        assert!(!Path::new(&more).exists());
        assert!(read_range(&format!("{at}/endless"), 0, 1000, None, false).await.is_err());
        // Where there are no tiles, nothing is written for each; an area that doesn't fit on the drive isn't begun.
        let alps = files::text(base.path().join("Alps"));
        let ao = AreaOpts { signal: &s, limit: &|| 0.0, tell: &|_| {} };
        save_area(&alps, &[7.6, 45.9, 7.8, 46.1], 12, ao).await.unwrap();
        // (Up to zoom 3 the stand-in has the tiles; above, none.)
        assert!(tile_path(&alps, 3, 4, 2).exists());
        for z in 4..=12 {
            let zdir = Path::new(&alps).join("terrain").join("tiles").join(z.to_string());
            assert!(!zdir.exists(), "no file per missing tile at zoom {z}");
        }
        let e = super::budget::room_for(&alps, 1e18).unwrap_err();
        assert!(e.message.contains("room"), "{}", e.message);
        super::budget::room_for(&alps, 1.0).unwrap();
        // A drive that can't be written to is an error of that download.
        let gone = base.path().join("gone").join("x.bin");
        std::fs::create_dir_all(format!("{}.part", gone.display())).unwrap();
        assert!(get_url(&format!("{at}/big.bin"), &files::text(&gone), opts(&s, None, None)).await.is_err());
        srv.close();
    });
}

mod photon;
mod routes;
