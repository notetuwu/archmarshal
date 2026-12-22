// Starting Basalt with a pack: what else is loaded is taken out first, the program is started hidden with what it
// prints kept in a file, and it's watched until the pack is loaded.
use super::config::{Pack, folder, last_pack, local_port, program};
use super::health::health;
use super::state::{Job, job, keep_pid, log_file, set, still};
use crate::base::*;
use crate::gamestate::card_held;
use crate::shared::types::AiSettings;
use crate::store::{read_settings, write_settings};
use std::process::Stdio;

/// RAM Basalt keeps free. Its cap does the limiting: with a high reserve and no cap its guard cut requests off.
const RAM_RESERVE_MIB: u32 = 4096;

pub fn args(pack: &Pack, port: u16, ai: &AiSettings) -> Vec<String> {
    let mut a: Vec<String> = vec!["serve".into(), pack.path.to_string_lossy().into_owned()];
    let mut put = |k: &str, v: String| a.extend([k.to_string(), v]);
    put("--max-context", ai.basalt_ctx.to_string());
    // ("dynamic": the image encoder runs in the engine and takes no graphics memory until there's a picture.)
    put("--vision", if ai.basalt_vision { "dynamic" } else { "off" }.into());
    put("--host", "127.0.0.1".into());
    put("--port", port.to_string());
    put("--alias", pack.name.clone());
    if ai.basalt_ram > 0 {
        put("--resident-budget-gib", ai.basalt_ram.to_string());
    }
    if ai.basalt_think_limit > 0 {
        put("--reasoning-budget-tokens", ai.basalt_think_limit.to_string());
    }
    put("--ram-reserve-mib", RAM_RESERVE_MIB.to_string());
    a
}
/// Why it can't be started at all; "" when it can.
pub fn blocked() -> &'static str {
    if local_port() == 0 {
        "Basalt's address is another computer: it is started and stopped there."
    } else if program().is_none() {
        "Set Basalt's folder (the one with bin and docs in it) under Settings → Local models → Basalt."
    } else {
        ""
    }
}

/// Starts it with this pack in the background; the job says how it goes. `force`: a model that's answering somebody is
/// taken out all the same. A Basalt that runs already is stopped first.
pub fn launch(pack: Pack, force: bool) {
    if matches!(job(), Job::Starting { .. }) {
        return;
    }
    let since = js::now();
    set(Job::Starting { model: pack.name.clone(), since, pid: 0 });
    go(async move {
        if let Err(e) = start(&pack, since, force).await
            && still(since)
        {
            set(Job::Failed { model: pack.name, error: e.message, at: js::now() });
        }
    });
}
async fn start(pack: &Pack, since: i64, force: bool) -> Res {
    let (why, Some(program), Some(dir)) = (blocked(), program(), folder()) else { bail!("{}", blocked()) };
    if !why.is_empty() {
        bail!("{why}");
    }
    crate::local::room_for_basalt(force).await?;
    if health().await.is_some() {
        super::stop::end_running().await?;
    }
    // (Something else on the port would answer in Basalt's place.)
    let port = local_port();
    if !crate::own::apps::listeners(port).await.is_empty() {
        bail!("Port {port} is taken by another program. Close it, or give Basalt another port in its address.");
    }
    if !still(since) {
        return Ok(());
    }
    let ai = read_settings().ai.clone();
    let log = std::fs::File::create(log_file())?;
    let mut c = proc::cmd(&program);
    c.args(args(pack, port, &ai));
    c.current_dir(&dir).env("PYTHONUTF8", "1").stdin(Stdio::null()).stdout(log.try_clone()?).stderr(log);
    let mut child = proc::own_group(&mut c).spawn()?;
    let pid = child.id().unwrap_or(0);
    keep_pid(pid);
    set(Job::Starting { model: pack.name.clone(), since, pid });
    loop {
        sleep(1000).await;
        if !still(since) {
            return Ok(());
        }
        if let Some(status) = child.try_wait()? {
            keep_pid(0);
            let code = status.code().map_or("unknown".into(), |c| c.to_string());
            bail!("{}", super::words::why_stopped(&std::fs::read_to_string(log_file()).unwrap_or_default(), &code));
        }
        if health().await.is_some_and(|h| h.loaded) {
            break;
        }
    }
    set(Job::None);
    let _ = write_settings(&json!({ "ai": { "basaltLast": pack.name } }));
    // (Its end is waited for, so that nothing is left of it when it goes.)
    go(async move {
        let _ = child.wait().await;
    });
    Ok(())
}

/// Starts the pack run last, if Basalt is set up and nothing is loaded. For the start of Archmarshal.
pub async fn ensure_basalt() {
    let Some(pack) = last_pack() else { return };
    if !blocked().is_empty()
        || card_held()
        || health().await.is_some()
        || !crate::local::loaded_local().await.is_empty()
    {
        return;
    }
    println!("Basalt is set up but not running; starting {}.", pack.name);
    launch(pack, false);
}
