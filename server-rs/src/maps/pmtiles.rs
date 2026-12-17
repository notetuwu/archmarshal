// Reading single tiles out of a PMTiles file on the web (version 3,
// https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md), by ranges: its header and root directory once, a
// leaf directory when a tile under it is first wanted, then the tile's own bytes. That's how the height map
// (terrain.rs) gets the tiles the map shows from Mapterhorn's files, without downloading the 9.9 TB.
use super::fetch::{client, host_of};
pub use super::pmtiles_format::{Entry, Header, find_entry, read_directory, read_header, tile_id};
use crate::base::task::Shared;
use crate::base::*;
use indexmap::IndexMap;
use std::cell::RefCell;

/// The most asked for at once.
const RANGE_MAX: u64 = 64 << 20;
/// Reads bytes `[from, to)` of a file on the web: exactly those, or an error (`short`: the file may end before `to`).
/// The files are hundreds of GB, so a server that sends the whole one instead is refused, not read.
pub async fn read_range(url: &str, from: u64, to: u64, signal: Option<&Signal>, short: bool) -> Res<Vec<u8>> {
    let own;
    let signal = match signal {
        Some(s) => s,
        None => {
            own = Signal::timeout(60_000);
            &own
        }
    };
    let want = to.saturating_sub(from);
    let host = host_of(url);
    if !(want > 0 && want <= RANGE_MAX) {
        bail!("This PMTiles file is damaged.");
    }
    let q = client().get(url).header("range", format!("bytes={from}-{}", to - 1));
    let mut r = client::send(q, signal).await?;
    let status = r.status().as_u16();
    let range = r.headers().get("content-range").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let starts = re!(r"^bytes (\d+)-").captures(&range).map(|c| c[1].parse::<u64>().unwrap_or(u64::MAX));
    if status != 206 || starts.is_some_and(|s| s != from) {
        if status == 206 || status == 200 {
            bail!("{host} didn't send the part that was asked for.");
        }
        bail!("{host} answered {status}.");
    }
    let mut out = Vec::with_capacity(want as usize);
    while let Some(c) = signal.race(r.chunk()).await?? {
        if (out.len() + c.len()) as u64 > want {
            bail!("{host} sent more than was asked for.");
        }
        out.extend_from_slice(&c);
    }
    if (out.len() as u64) < want && !short {
        bail!("{host} broke off.");
    }
    Ok(out)
}

type Head = Res<(Header, Rc<Vec<Entry>>)>;
/// One PMTiles file on the web, its directories read as they're needed and kept (leaves: the last few hundred).
pub struct RemoteArchive {
    pub url: String,
    head: RefCell<Option<Shared<Head>>>,
    leaves: RefCell<IndexMap<u64, Shared<Res<Rc<Vec<Entry>>>>>>,
}
impl RemoteArchive {
    pub fn new(url: &str) -> Rc<RemoteArchive> {
        Rc::new(RemoteArchive { url: url.into(), head: RefCell::default(), leaves: RefCell::default() })
    }
    async fn start(self: &Rc<Self>) -> Head {
        let have = self.head.borrow().clone();
        let s = match have {
            Some(s) => s,
            None => {
                let url = self.url.clone();
                let s = task::shared(async move {
                    let first = read_range(&url, 0, 16384, None, true).await?;
                    let h = read_header(&first)?;
                    let (o, l) = (h.root_offset, h.root_length);
                    let root = if o + l <= first.len() as u64 {
                        read_directory(&first[o as usize..(o + l) as usize], h.internal)?
                    } else {
                        read_directory(&read_range(&url, o, o + l, None, false).await?, h.internal)?
                    };
                    Ok((h, Rc::new(root)))
                });
                *self.head.borrow_mut() = Some(s.clone());
                s
            }
        };
        let got = s.await;
        if got.is_err() {
            *self.head.borrow_mut() = None;
        }
        got
    }
    async fn leaf(self: &Rc<Self>, h: &Header, e: &Entry) -> Res<Rc<Vec<Entry>>> {
        let at = h.leaf_offset + e.offset;
        let have = self.leaves.borrow().get(&at).cloned();
        let s = match have {
            Some(s) => s,
            None => {
                let (url, len, how) = (self.url.clone(), e.length, h.internal);
                let s = task::shared(async move {
                    Ok(Rc::new(read_directory(&read_range(&url, at, at + len, None, false).await?, how)?))
                });
                let mut l = self.leaves.borrow_mut();
                l.insert(at, s.clone());
                if l.len() > 400 {
                    l.shift_remove_index(0);
                }
                s
            }
        };
        let got = s.await;
        if got.is_err() {
            self.leaves.borrow_mut().shift_remove(&at);
        }
        got
    }
    /// Where tile z/x/y's bytes are in the file (offset, length), or None when the file has none.
    pub async fn locate(self: &Rc<Self>, z: u32, x: i64, y: i64) -> Res<Option<(u64, u64)>> {
        let (h, root) = self.start().await?;
        if z < h.min_zoom as u32 || z > h.max_zoom as u32 {
            return Ok(None);
        }
        let id = tile_id(z, x, y);
        let mut dir = root;
        for _ in 0..4 {
            let Some(e) = find_entry(&dir, id) else { return Ok(None) };
            if e.run > 0 {
                return Ok(Some((h.data_offset + e.offset, e.length)));
            }
            dir = self.leaf(&h, &e).await?;
        }
        Ok(None)
    }
}
