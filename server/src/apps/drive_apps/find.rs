// Looking through the drives for apps: a drive's own top folder, and the folders right in it. What was found is kept a
// few minutes, as a shared drive is on another computer.
use super::install::job_of;
use super::known::{Place, by_id};
use super::package::{Package, folders, read_package, under};
use crate::base::*;
use crate::drive::{remotes, settings};
use crate::shared::update::compare_versions;
use std::cell::RefCell;

/// At most this many folders of a drive are looked into.
const FOLDERS_MAX: usize = 80;
const KEPT_MS: i64 = 5 * 60_000;

#[derive(Clone)]
struct Found {
    place: Place,
    drive_name: String,
    shared: bool,
    package: Package,
}
thread_local! {
    /// When, in which drives, and what was found.
    static LAST: RefCell<Option<(i64, Vec<String>, Vec<Found>, Vec<String>)>> = const { RefCell::new(None) };
}

/// One drive's apps.
async fn in_drive(id: String, name: String, shared: bool) -> Res<Vec<Found>> {
    let mut places = vec![String::new()];
    places.extend(folders(&id, "").await?.into_iter().take(FOLDERS_MAX).map(|n| under("", &n)));
    let look = |rel: String| {
        let place = Place { drive: id.clone(), rel };
        let drive_name = name.clone();
        async move {
            let package = read_package(&place).await.ok()?;
            Some(Found { place, drive_name, shared, package })
        }
    };
    use futures_util::StreamExt;
    let all: Vec<_> = futures_util::stream::iter(places.into_iter().map(look)).buffered(6).collect().await;
    Ok(all.into_iter().flatten().collect())
}
async fn look() -> (Vec<Found>, Vec<String>) {
    let own = settings().drives.clone().into_iter().map(|d| (d.id, d.name, false));
    let all = own.chain(remotes().into_iter().map(|r| (r.id, r.name, true)));
    let got = futures_util::future::join_all(all.map(|(id, name, shared)| in_drive(id, name, shared))).await;
    let (mut found, mut problems) = (vec![], vec![]);
    for g in got {
        match g {
            Ok(f) => found.extend(f),
            Err(e) => problems.push(e.message),
        }
    }
    (found, problems)
}

/// The apps in the drives, as Settings shows them: { apps, problems }.
pub async fn found(fresh: bool) -> Value {
    // (A drive added or taken out since: looked again.)
    let drives: Vec<_> =
        settings().drives.iter().map(|d| d.id.clone()).chain(remotes().into_iter().map(|r| r.id)).collect();
    let kept = LAST.with_borrow(|l| l.clone()).filter(|l| !fresh && js::now() - l.0 < KEPT_MS && l.1 == drives);
    let (found, problems) = match kept {
        Some((_, _, f, p)) => (f, p),
        None => {
            let (f, p) = look().await;
            f.iter().for_each(|f| super::updates::note(&f.place, f.package.clone()));
            LAST.set(Some((js::now(), drives, f.clone(), p.clone())));
            (f, p)
        }
    };
    let taken = crate::store::read_settings().apps.clone();
    let list = found.iter().map(|f| {
        let mut v = serde_json::to_value(&f.package).unwrap_or_default();
        let have = by_id(&f.package.id);
        v["drive"] = json!(f.place.drive);
        v["rel"] = json!(f.place.rel);
        v["driveName"] = json!(f.drive_name);
        v["shared"] = json!(f.shared);
        v["installed"] = json!(have.as_ref().map(|k| &k.version));
        v["newer"] = json!(have.as_ref().is_some_and(|k| compare_versions(&f.package.version, &k.version) > 0.0));
        v["added"] = json!(have.is_none() && taken.iter().any(|a| a.url == f.package.url));
        v["job"] = json!(job_of(&f.package.id));
        v
    });
    json!({ "apps": list.collect::<Vec<_>>(), "problems": problems })
}
