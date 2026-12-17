// What a new session starts: a shell of the menu, or a saved terminal (an SSH one through ssh), and in which folder.
use super::saved::read_saved;
use super::shells::{bad, shells, ssh_exe};
use crate::base::{Res, Value, files, js};
use crate::shared::term::TermKind;
use std::path::Path;

/// What to start: the program, its arguments, and what the session is.
pub struct Plan {
    pub file: std::path::PathBuf,
    pub args: Vec<String>,
    pub title: String,
    pub kind: TermKind,
    pub folder: String,
    pub saved_id: Option<String>,
    pub shell_id: Option<String>,
}
fn text(b: &Value, k: &str) -> String {
    b.get(k).filter(|v| js::truthy(v)).map(js::text).unwrap_or_default()
}
pub fn plan(b: &Value) -> Res<Plan> {
    let home = files::text(files::home());
    let pick = |id: &str| {
        let all = shells();
        all.iter().position(|s| s.id == id).or(if all.is_empty() { None } else { Some(0) }).map(|i| {
            let s = &all[i];
            (s.file.clone(), s.args.iter().map(|a| a.to_string()).collect::<Vec<_>>(), s.label.clone(), s.id)
        })
    };
    let saved_id = text(b, "savedId");
    if !saved_id.is_empty() {
        let Some(saved) = read_saved().into_iter().find(|e| e.id == saved_id) else {
            return Err(bad("That saved terminal is gone; save it again."));
        };
        if saved.kind == TermKind::Ssh {
            let to = format!("{}@{}", saved.user.as_deref().unwrap_or(""), saved.host.as_deref().unwrap_or(""));
            let args = vec!["-p".into(), saved.port.unwrap_or(22).to_string(), to];
            let p = Plan {
                file: ssh_exe(),
                args,
                title: saved.name,
                kind: TermKind::Ssh,
                folder: home,
                saved_id: Some(saved.id),
                shell_id: None,
            };
            return Ok(p);
        }
        let (file, args, _, id) =
            pick(saved.shell.as_deref().unwrap_or("")).ok_or_else(|| bad("No shell was found on this computer."))?;
        let folder = saved.folder.filter(|f| !f.is_empty() && Path::new(f).exists()).unwrap_or(home);
        let p = Plan {
            file,
            args,
            title: saved.name,
            kind: TermKind::Local,
            folder,
            saved_id: Some(saved.id),
            shell_id: Some(id.into()),
        };
        return Ok(p);
    }
    let (file, args, label, id) = pick(&text(b, "shell")).ok_or_else(|| bad("No shell was found on this computer."))?;
    let asked = text(b, "folder");
    let folder = if !asked.is_empty() && Path::new(&asked).is_dir() { asked } else { home };
    Ok(Plan { file, args, title: label, kind: TermKind::Local, folder, saved_id: None, shell_id: Some(id.into()) })
}
