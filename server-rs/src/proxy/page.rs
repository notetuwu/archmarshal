// What the portal adds to an app's page (window.__PORTAL__, its colours, and in the installed app the outside links
// handed over), and the page shown in place of an app that doesn't answer.
use crate::base::*;
use crate::shared::theme::app_theme_css;
use crate::shared::types::Grants;

/// In the installed app's window, the app's outside links (window.open, a link to another site) are handed to the
/// portal's page, which opens them in the default browser (desktop): not in a pop-up of the window's own Edge
/// profile, where none of the person's accounts are signed in.
const LINKS: &str = concat!(
    r#"<script>(function(){function out(u){try{var x=new URL(u,document.baseURI);return /^https?:$/.test(x.protocol)&&x.origin!==location.origin?x.href:null}catch(e){return null}}"#,
    r#"function go(h){parent.postMessage({type:"portal-link",url:h},"*")}var o=window.open;"#,
    r#"window.open=function(u){var h=u?out(String(u)):null;if(h){go(h);return null}return o.apply(window,arguments)};"#,
    r#"["click","auxclick"].forEach(function(n){document.addEventListener(n,function(e){if(e.button>1)return;var a=e.target&&e.target.closest&&e.target.closest("a[href],area[href]");"#,
    r#"if(!a||a.hasAttribute("download"))return;var h=out(a.getAttribute("href"));if(!h)return;e.preventDefault();go(h)},true)})})();</script>"#,
);

/// The app's page with the portal's bits in its head.
pub fn dressed(app_url: &str, html: &str) -> String {
    let settings = crate::store::read_settings();
    let theme = &settings.theme;
    let grants = settings.apps.iter().find(|a| a.url == app_url).map(|a| a.grants).unwrap_or(Grants::default());
    let info =
        js::json(&json!({ "name": theme.brand, "scheme": theme.scheme, "grants": grants })).replace('<', "\\u003c");
    let links = if crate::desktop::packaged() { LINKS } else { "" };
    let mut html = html.to_string();
    if let Some(m) = re!(r"(?i)<head([^>]*)>").find(&html) {
        html.insert_str(m.end(), &format!("<script>window.__PORTAL__={info};</script>{links}"));
    }
    if let Some(m) = re!(r"(?i)</head>").find(&html) {
        html.insert_str(m.start(), &format!("<style id=\"portal-theme\">{}</style>", app_theme_css(theme)));
    }
    html
}

/// The page shown in place of an app that doesn't answer. `starting`: the portal knows how to start it and is doing
/// so. Either way the page looks again by itself and shows the app as soon as it's there.
pub fn down(target: &str, starting: bool) -> String {
    let settings = crate::store::read_settings();
    let (css, brand) = (app_theme_css(&settings.theme), &settings.theme.brand);
    let said = if starting {
        format!(
            "<h2>Starting…</h2><p>It wasn't running, so {brand} is starting it. It shows here as soon as it answers.</p>"
        )
    } else {
        format!(
            "<h2>This app isn't running</h2><p>{brand} looks for it at {target}. Start it the way you usually do: this page shows it as soon as it's there. (Settings → Apps changes the address, and how it's started.)</p><button onclick=\"location.reload()\">Try again</button>"
        )
    };
    let every = if starting { 250 } else { 1000 };
    format!(
        r#"<!doctype html><meta charset="utf-8"><title>Not running</title>
<style>{css} body {{ margin: 0; height: 100vh; display: grid; place-items: center; background: var(--bg); color: var(--ink); font: 14px/1.5 system-ui, sans-serif; }}
div {{ max-width: 420px; text-align: center; }} p {{ color: var(--muted); }} button {{ font: inherit; height: 36px; padding: 0 16px; border: 0; border-radius: var(--radius); background: var(--accent); color: var(--accent-ink); font-weight: 600; cursor: pointer; }}</style>
<div data-portal-down>{said}</div>
<script>setInterval(function () {{ fetch(location.href, {{ cache: "no-store", headers: {{ Accept: "text/html" }} }}).then(function (r) {{ return r.text(); }}).then(function (t) {{ if (t.indexOf("data-portal-down") < 0) location.reload(); }}).catch(function () {{}}); }}, {every});</script>"#
    )
}
