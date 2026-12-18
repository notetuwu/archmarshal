// What the server and the voice worker say to each other, over the worker's input and output: frames of a JSON head
// and raw samples (f32, little-endian). Each frame: the head's length and the number of samples (u32 each), then both.
use serde_json::Value;
use std::io::{self, Read, Write};

pub struct Frame {
    pub head: Value,
    pub data: Vec<f32>,
}

fn bytes(head: &Value, data: &[f32]) -> Vec<u8> {
    let h = serde_json::to_vec(head).unwrap_or_default();
    let mut b = Vec::with_capacity(8 + h.len() + data.len() * 4);
    b.extend((h.len() as u32).to_le_bytes());
    b.extend((data.len() as u32).to_le_bytes());
    b.extend(h);
    for x in data {
        b.extend(x.to_le_bytes());
    }
    b
}
fn samples(b: &[u8]) -> Vec<f32> {
    b.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect()
}

/// The worker's side: plain reading and writing.
pub fn write(w: &mut impl Write, head: &Value, data: &[f32]) -> io::Result<()> {
    w.write_all(&bytes(head, data))?;
    w.flush()
}
/// None: the other side has gone.
pub fn read(r: &mut impl Read) -> io::Result<Option<Frame>> {
    let mut n = [0u8; 8];
    if let Err(e) = r.read_exact(&mut n) {
        return if e.kind() == io::ErrorKind::UnexpectedEof { Ok(None) } else { Err(e) };
    }
    let (h, d) = (u32::from_le_bytes([n[0], n[1], n[2], n[3]]), u32::from_le_bytes([n[4], n[5], n[6], n[7]]));
    let mut head = vec![0u8; h as usize];
    r.read_exact(&mut head)?;
    let mut data = vec![0u8; d as usize * 4];
    r.read_exact(&mut data)?;
    Ok(Some(Frame { head: serde_json::from_slice(&head).unwrap_or(Value::Null), data: samples(&data) }))
}

/// The server's side, without holding its thread up.
pub async fn send(w: &mut (impl tokio::io::AsyncWrite + Unpin), head: &Value, data: &[f32]) -> io::Result<()> {
    use tokio::io::AsyncWriteExt;
    w.write_all(&bytes(head, data)).await?;
    w.flush().await
}
pub async fn receive(r: &mut (impl tokio::io::AsyncRead + Unpin)) -> io::Result<Option<Frame>> {
    use tokio::io::AsyncReadExt;
    let mut n = [0u8; 8];
    if let Err(e) = r.read_exact(&mut n).await {
        return if e.kind() == io::ErrorKind::UnexpectedEof { Ok(None) } else { Err(e) };
    }
    let (h, d) = (u32::from_le_bytes([n[0], n[1], n[2], n[3]]), u32::from_le_bytes([n[4], n[5], n[6], n[7]]));
    let mut head = vec![0u8; h as usize];
    r.read_exact(&mut head).await?;
    let mut data = vec![0u8; d as usize * 4];
    r.read_exact(&mut data).await?;
    Ok(Some(Frame { head: serde_json::from_slice(&head).unwrap_or(Value::Null), data: samples(&data) }))
}
