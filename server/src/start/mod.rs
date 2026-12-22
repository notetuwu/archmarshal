// The program's start: what it was started as, and the server with what goes with it.
//   archmarshal --locked <name>   one of the locked helpers (locked)
//   archmarshal --worker voice    the voice models in a process of their own (voice)
//   archmarshal --window <port> …  the installed app's own window (desktop/own)
//   archmarshal [--prod] [--no-window]
// It's the installed program when an `app` folder with the built page lies beside it (macOS: in Resources): then
// installed.rs sets it up (its data folder, a copy already running asked to open its window,
// the log). Otherwise it's a copy run from source (npm run dev, or --prod with the built page in ./dist).
// Parts: installed.rs, console.rs (the console and the log), serve.rs (main.ts: the server and what starts with it).
mod console;
mod installed;
mod serve;
#[cfg(test)]
mod tests;

/// The server's thread has room for deep JSON and big futures.
const STACK: usize = 8 << 20;

pub fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let at = |flag: &str| args.iter().position(|a| a == flag);
    if let Some(i) = at("--locked") {
        crate::locked::main(args.get(i + 1).map_or("", String::as_str));
    }
    if let Some(i) = at("--worker") {
        if args.get(i + 1).map(String::as_str) == Some("voice") {
            crate::voice::worker_main();
            return;
        }
    }
    #[cfg(windows)]
    if let Some(i) = at("--window") {
        crate::desktop::own::main(&args[i + 1..]);
    }
    // (Environment variables are set here, before the runtime and its threads start.)
    let prod = match installed::app_folder() {
        Some(app) => {
            installed::prepare(&app);
            true
        }
        None => {
            // (A shell of the installed app passes on that it is one: this copy isn't.)
            // SAFETY: no other thread runs yet.
            unsafe {
                std::env::remove_var("ARCHMARSHAL_PACKAGED");
                std::env::remove_var("ARCHMARSHAL_HOME");
            }
            let prod = at("--prod").is_some();
            if prod {
                console::attach();
            }
            prod
        }
    };
    let server = std::thread::Builder::new()
        .name("server".into())
        .stack_size(STACK)
        .spawn(move || crate::base::task::run(serve::serve(prod)));
    match server.map(std::thread::JoinHandle::join) {
        Ok(Ok(())) => {}
        _ => crate::desktop::exit(1),
    }
}
