// A local model server is asked whether it's there before the harness is started for it (models.rs points the
// harness at it).
use super::models::{How, how_of};
use crate::ai::Found;
use crate::base::*;
use crate::shared::network::ModelPlace;

/// A local model server is asked first whether it's there (the harness itself would try for minutes before saying).
pub async fn reach(found: &Found, signal: Option<&Signal>) -> Res {
    let how = how_of(&found.provider);
    let ai = crate::store::read_settings().ai.clone();
    if how == Some(How::Strata) {
        // (Stopped, or serving another model: started with this one first, as a chat's answer would be.)
        if let Err(e) = crate::strata::strata_ready(&found.model, signal).await {
            if signal.is_some_and(Signal::aborted) {
                return Err(e);
            }
        }
        let ask = client::http().get(format!("{}/v1/models", ai.strata_url)).timeout(ms(4000)).send();
        let ok = ask.await.is_ok_and(|r| r.status().is_success());
        if !ok {
            bail!(
                "Strata isn't answering at {}. Start it (Settings → Local models), then send this again.",
                ai.strata_url
            );
        }
    }
    if how == Some(How::Basalt) {
        // (Stopped, or serving another pack: started with this one first.)
        if let Err(e) = crate::basalt::basalt_ready(&found.model, signal).await {
            if signal.is_some_and(Signal::aborted) {
                return Err(e);
            }
            bail!("{}", e.message);
        }
        if !crate::basalt::basalt_up().await {
            bail!(
                "Basalt isn't answering at {}. Start it (Settings → Local models → Basalt), then send this again.",
                ai.basalt_url
            );
        }
    }
    if how == Some(How::Ollama) {
        crate::local::room_for(&found.provider, &found.model, false).await?;
        // (Nothing is loaded by this: without a model named it only says so, in Anthropic's words if it speaks them.)
        let at = &found.provider.base_url;
        let far = found.provider.place == ModelPlace::Network;
        let ask = client::http()
            .post(format!("{at}/v1/messages"))
            .header("Content-Type", "application/json")
            .body("{}")
            .timeout(ms(if far { 10_000 } else { 4000 }))
            .send();
        let status = ask.await.map_or(0, |r| r.status().as_u16());
        if status == 0 {
            if far {
                bail!(
                    "{} isn't answering at {at}. Check that the computer is on and Ollama runs there, then send this again.",
                    found.provider.name
                );
            }
            bail!("Ollama isn't answering at {at}. Start it, then send this again.");
        }
        if status == 404 || status == 405 {
            bail!(
                "This Ollama is too old for code mode: it doesn't speak the Anthropic API yet (/v1/messages). Update Ollama, then send this again."
            );
        }
    }
    Ok(())
}
fn ms(n: u64) -> std::time::Duration {
    std::time::Duration::from_millis(n)
}
