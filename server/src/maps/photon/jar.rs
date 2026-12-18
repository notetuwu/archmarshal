// Photon's jar: the newest 1.x release's from GitHub, into <search folder>/photon, checked by the SHA-256 GitHub lists.
use super::super::fetch::{GetOpts, Got, client, get_url, room_for};
use super::{PHOTON_MAJOR, photon_dirs};
use crate::base::*;

/// The jar of Photon's newest 1.x release, into <search folder>/photon (older jars there go). Answers its version.
pub async fn get_jar(folder: &str, signal: &Signal, tell: &dyn Fn(Got)) -> Res<String> {
    let q = client()
        .get("https://api.github.com/repos/komoot/photon/releases?per_page=30")
        .header("accept", "application/vnd.github+json");
    let r = client::send(q, &signal.within(30_000)).await?;
    if !r.status().is_success() {
        bail!("GitHub answered {}.", r.status().as_u16());
    }
    let all: Value = r.json().await?;
    let major = re::build(&format!(r"^v?{PHOTON_MAJOR}\."));
    let mut found = None;
    for x in all.as_array().into_iter().flatten() {
        if js::truthy(&x["prerelease"])
            || js::truthy(&x["draft"])
            || !major.is_match(x["tag_name"].as_str().unwrap_or(""))
        {
            continue;
        }
        let jar = x["assets"].as_array().into_iter().flatten().find(|a| {
            let n = a["name"].as_str().unwrap_or("");
            re!(r"^photon-\d[\w.-]*\.jar$").is_match(n) && !re!(r"(?i)opensearch|sources|javadoc").is_match(n)
        });
        if let Some(jar) = jar {
            found = Some((x, jar));
            break;
        }
    }
    let Some((rel, jar)) = found else { bail!("GitHub lists no Photon {PHOTON_MAJOR}.x release with a jar.") };
    let link = js::text(&jar["browser_download_url"]);
    if !link.starts_with("https://github.com/komoot/photon/") {
        bail!("GitHub pointed somewhere unexpected.");
    }
    let name = js::text(&jar["name"]);
    let dir = photon_dirs(folder).jar;
    let dest = dir.join(&name);
    if !dest.exists() {
        let size = js::number(&jar["size"]);
        room_for(folder, size)?;
        let sha = re!(r"(?i)^sha256:([0-9a-f]{64})$")
            .captures(jar["digest"].as_str().unwrap_or(""))
            .map(|c| c[1].to_string());
        let o = GetOpts {
            signal,
            limit: &|| 0.0,
            tell,
            size: Some(size as i64).filter(|n| *n > 0),
            md5: None,
            sha256: sha,
        };
        get_url(&link, &files::text(&dest), o).await?;
    }
    for f in std::fs::read_dir(&dir)?.flatten() {
        let n = f.file_name().to_string_lossy().into_owned();
        if n != name && n.ends_with(".jar") {
            let _ = std::fs::remove_file(f.path());
        }
    }
    let tag = js::text(&rel["tag_name"]);
    Ok(tag.strip_prefix('v').unwrap_or(&tag).to_string())
}
/// The jar that's here (None: none yet).
pub fn jar_in(folder: &str) -> Option<String> {
    let dir = photon_dirs(folder).jar;
    let rd = std::fs::read_dir(&dir).ok()?;
    let mut names: Vec<String> = rd.flatten().map(|d| d.file_name().to_string_lossy().into_owned()).collect();
    names.sort();
    names.into_iter().find(|x| re!(r"^photon-[\w.-]+\.jar$").is_match(x)).map(|f| files::text(dir.join(f)))
}
