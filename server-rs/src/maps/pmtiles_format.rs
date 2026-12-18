// The PMTiles format (version 3): its header, its directories (unpacked and read), a tile's number and the entry
// that holds it. Nothing here reads from the web (pmtiles.rs does).
use crate::base::*;
use std::io::Read;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Header {
    pub root_offset: u64,
    pub root_length: u64,
    pub meta_offset: u64,
    pub meta_length: u64,
    pub leaf_offset: u64,
    pub leaf_length: u64,
    pub data_offset: u64,
    pub data_length: u64,
    pub internal: u8,
    pub min_zoom: u8,
    pub max_zoom: u8,
}
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Entry {
    pub id: u64,
    pub offset: u64,
    pub length: u64,
    pub run: u64,
}

pub fn read_header(b: &[u8]) -> Res<Header> {
    if b.len() < 127 || &b[..7] != b"PMTiles" || b[7] != 3 {
        bail!("That isn't a PMTiles file of version 3.");
    }
    let u = |at: usize| u64::from_le_bytes(b[at..at + 8].try_into().unwrap_or_default());
    Ok(Header {
        root_offset: u(8),
        root_length: u(16),
        meta_offset: u(24),
        meta_length: u(32),
        leaf_offset: u(40),
        leaf_length: u(48),
        data_offset: u(56),
        data_length: u(64),
        internal: b[97],
        min_zoom: b[100],
        max_zoom: b[101],
    })
}

/// A directory unpacked is a few MB at most.
const UNPACKED: u64 = 64 << 20;
fn unpack(b: &[u8], how: u8) -> Res<Vec<u8>> {
    match how {
        0 | 1 => Ok(b.to_vec()),
        2 => {
            let mut out = vec![];
            flate2::read::MultiGzDecoder::new(b).take(UNPACKED + 1).read_to_end(&mut out)?;
            if out.len() as u64 > UNPACKED {
                bail!("This PMTiles file is damaged.");
            }
            Ok(out)
        }
        // (No brotli decoder is among the server's crates: Mapterhorn's and Protomaps' files use gzip.)
        3 => bail!("This PMTiles file's directories are compressed in a way that can't be read here (brotli)."),
        _ => bail!("This PMTiles file's directories are compressed in a way that can't be read here (zstd)."),
    }
}

/// A directory: varints, column by column (ids as differences, run lengths, lengths, offsets with 0 for "right after
/// the one before").
pub fn read_directory(raw: &[u8], how: u8) -> Res<Vec<Entry>> {
    let b = unpack(raw, how)?;
    let mut at = 0usize;
    // (Numbers past 2^53 don't occur: tile ids to zoom 26 and offsets of files under 9 PB.)
    let mut varint = || -> Res<u64> {
        let (mut n, mut mul) = (0f64, 1f64);
        loop {
            if at >= b.len() {
                bail!("This PMTiles file is damaged.");
            }
            let byte = b[at];
            at += 1;
            n += (byte & 0x7f) as f64 * mul;
            mul *= 128.0;
            if byte & 0x80 == 0 {
                return Ok(n as u64);
            }
        }
    };
    let count = varint()?;
    if count as f64 > b.len() as f64 / 4.0 {
        bail!("This PMTiles file is damaged."); // (Four numbers each: more can't be in it.)
    }
    let mut out = vec![Entry::default(); count as usize];
    let mut last = 0u64;
    for e in out.iter_mut() {
        last += varint()?;
        e.id = last;
    }
    for e in out.iter_mut() {
        e.run = varint()?;
    }
    for e in out.iter_mut() {
        e.length = varint()?;
    }
    for i in 0..out.len() {
        let v = varint()?;
        out[i].offset = if v == 0 && i > 0 { out[i - 1].offset + out[i - 1].length } else { v.wrapping_sub(1) };
    }
    Ok(out)
}

/// A tile's number: every tile of the zoom levels before it, then its place along the Hilbert curve of its level.
pub fn tile_id(z: u32, x: i64, y: i64) -> u64 {
    // (As PMTiles' own code does it: the low bits are all that count, so the coordinates may run negative.)
    let (mut x, mut y) = (x as i32 as i64, y as i32 as i64);
    let mut d: i64 = 0;
    let mut s: i64 = (1i64 << z) / 2;
    while s >= 1 {
        let rx = i64::from((x as i32 & s as i32) != 0);
        let ry = i64::from((y as i32 & s as i32) != 0);
        d += s * s * ((3 * rx) ^ ry);
        if ry == 0 {
            if rx == 1 {
                x = s - 1 - x;
                y = s - 1 - y;
            }
            std::mem::swap(&mut x, &mut y);
        }
        s /= 2;
    }
    (((1u64 << (2 * z)) - 1) / 3).wrapping_add(d as u64)
}

/// The entry that holds tile `id`, or the leaf directory to look in (`run` 0), or None: the file has no such tile.
pub fn find_entry(entries: &[Entry], id: u64) -> Option<Entry> {
    let (mut lo, mut hi) = (0i64, entries.len() as i64 - 1);
    while lo <= hi {
        let k = ((lo + hi) >> 1) as usize;
        match id.cmp(&entries[k].id) {
            std::cmp::Ordering::Greater => lo = k as i64 + 1,
            std::cmp::Ordering::Less => hi = k as i64 - 1,
            std::cmp::Ordering::Equal => return Some(entries[k]),
        }
    }
    if hi >= 0 {
        let e = entries[hi as usize];
        if e.run == 0 || id - e.id < e.run {
            return Some(e);
        }
    }
    None
}
