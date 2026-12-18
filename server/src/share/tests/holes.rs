// tests/drive-share-holes.test.ts: the holes found in the security review of 2026-12-15 (docs/sharing-security.md),
// each closed. What a guest must not read (holes_read.rs), must not add (holes_add.rs), who gets in (holes_who.rs), and
// what neither a guest nor a stranger can do to the computer (holes_dos.rs). This file: what they share.
use super::kit::*;
use crate::base::*;
use crate::share::store::{create_share, set_override};
use crate::shared::drive_share::ShareRecord;

/// A guest with one share, signed in (as the TypeScript's `guest`: a session started for them directly).
pub struct G<'a> {
    pub k: &'a Kit,
    pub id: String,
    pub cookie: String,
}
impl G<'_> {
    pub async fn list(&self, dir: &str) -> Got {
        self.k.get(&format!("/api/drive/list?drive={}&dir={}", self.id, js::encode(dir)), &self.cookie).await
    }
    pub async fn read(&self, p: &str) -> Got {
        self.k.get(&format!("/api/drive/file?drive={}&path={}", self.id, js::encode(p)), &self.cookie).await
    }
    pub async fn get(&self, route: &str, p: &str) -> Got {
        let e = js::encode(p);
        self.k.get(&format!("/api/drive/{route}?drive={}&path={e}&rel={e}", self.id), &self.cookie).await
    }
    pub async fn up(&self, name: &str, dir: &str, body: &str) -> Got {
        let url = format!("/api/drive/upload?drive={}&dir={}&name={}", self.id, js::encode(dir), js::encode(name));
        self.k.call("POST", &url, Opts { body: Some(body.as_bytes().to_vec()), ..cookie(&self.cookie) }).await
    }
}
pub fn session(email: &str) -> String {
    format!("am_share={}", crate::share::tokens::start_session(email).0)
}
pub fn guest<'a>(k: &'a Kit, email: &str, rel: &str, role: &str) -> G<'a> {
    let id = share("d1", rel, email, role).unwrap().id;
    G { k, id, cookie: session(email) }
}
pub fn share(drive: &str, rel: &str, email: &str, role: &str) -> Res<ShareRecord> {
    let role = if role.is_empty() { Value::Null } else { json!(role) };
    create_share(&json!(drive), &json!(rel), &json!(email), &role, &Value::Null)
}
pub fn ovr(drive: &str, rel: &str, email: &str, role: &str) {
    set_override(&json!(drive), &json!(rel), &json!(email), &json!(role), &Value::Null).unwrap();
}
/// The owner's own Drive (its routes as this computer's page asks them), on drive d1: the status.
pub async fn owner(k: &Kit, route: &str, body: Value) -> u16 {
    k.owner("POST", &format!("/api/drive/{route}?drive=d1"), body).await.status
}
/// What `dir /x` says of `dir` (Windows; else nothing).
fn dir_x(dir: &std::path::Path) -> String {
    if !cfg!(windows) {
        return String::new();
    }
    let out = std::process::Command::new("cmd").args(["/c", "dir", "/x", "/a"]).arg(dir).output().unwrap();
    String::from_utf8_lossy(&out.stdout).to_string()
}
/// The short (8.3) names Windows gives what's in `dir`.
pub fn shorts(dir: &std::path::Path) -> Vec<String> {
    re!(r"\S+~\d\S*").find_iter(&dir_x(dir)).map(|m| m.as_str().to_string()).collect()
}
/// The short name of the one in `dir` called `name`, if it has one.
pub fn short_of(dir: &std::path::Path, name: &str) -> Option<String> {
    let text = dir_x(dir);
    let line = text.lines().find(|l| l.to_lowercase().contains(&name.to_lowercase()))?;
    line.split_whitespace().find(|w| re!(r"~\d").is_match(w)).map(str::to_string)
}
/// A picture of one colour, in `format`.
pub fn picture(w: u32, h: u32, format: image::ImageFormat) -> Vec<u8> {
    let img = image::DynamicImage::ImageRgb8(image::RgbImage::from_pixel(w, h, image::Rgb([0x11, 0x22, 0x33])));
    let mut out = std::io::Cursor::new(Vec::new());
    img.write_to(&mut out, format).unwrap();
    out.into_inner()
}
/// Pictures are drawn by the real locked program (drive's pictures): ARCHMARSHAL_EXE.
pub fn real_pictures() {
    let exe = std::env::var("ARCHMARSHAL_EXE").expect("ARCHMARSHAL_EXE: a built archmarshal.exe");
    crate::locked::TEST_EXE.set(Some(exe.into()));
}
