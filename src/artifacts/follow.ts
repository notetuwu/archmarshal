// The script put first into a previewed page (FOLLOW): it says where a link leads and answers fetch() with the
// chat's files, since the page's frame can't reach Archmarshal.
import type { ProjectFile } from "./host";

/** Where a previewed page thinks it is: nowhere that exists. What it asks for by a relative address would otherwise
 *  be asked of Archmarshal's own server. */
export const HOME = "https://preview.invalid";

/** Put into a page before it is shown. The page is in a frame that can't reach Archmarshal, so it can't be told from
 *  outside where to go: a click on a link (a form sent to a page, a window opened, a script that goes to another
 *  address through __preview) says where it leads, and the panel shows that file. fetch() of a file of the chat
 *  answers with that file. It also says that it is there: when the frame loads something that doesn't, the page left
 *  for somewhere the panel couldn't follow. */
export const FOLLOW = `(function () {
  var hash = HASH, files = FILES, home = "${HOME}";
  var tell = function (m) { parent.postMessage(m, "*"); };
  var say = function (href) { tell({ type: "artifact-nav", href: String(href) }); };
  var at = function (id) { try { id = decodeURIComponent(id); } catch (e) {} var el = document.getElementById(id) || document.getElementsByName(id)[0]; if (el) el.scrollIntoView(); };
  var own = function (ref) {
    var u; try { u = new URL(String(ref), document.baseURI); } catch (e) { return null; }
    if (u.origin !== home) return null;
    var p = u.pathname.slice(1); try { p = decodeURIComponent(p); } catch (e) {} p = p.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(files, p)) return p;
    for (var k in files) if (p && (k.slice(-p.length - 1) === "/" + p || p.slice(-k.length - 1) === "/" + k)) return k;
    return null;
  };
  var leave = function (ref) { ref = String(ref); if (ref.charAt(0) === "#") at(ref.slice(1)); else say(ref); };
  window.__preview = { go: leave };
  Object.defineProperty(window.__preview, "to", { set: leave });
  addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest("a[href], area[href]") : null;
    if (!a || e.button) return;
    var href = a.getAttribute("href") || "";
    if (/^\\s*javascript:/i.test(href)) return;
    e.preventDefault();
    if (href.charAt(0) === "#") { if (href.length > 1) at(href.slice(1)); else scrollTo(0, 0); }
    else if (href) say(href);
  }, true);
  // (The frame doesn't send forms at all, and so there is no "submit" to hear: the button's click stands for it.)
  addEventListener("click", function (e) {
    var b = e.target && e.target.closest ? e.target.closest("button, input") : null, f = b && b.form;
    if (!f || e.defaultPrevented || e.button || (b.type !== "submit" && b.type !== "image")) return;
    var action = b.getAttribute("formaction") || f.getAttribute("action");
    if (action && (b.getAttribute("formmethod") || f.getAttribute("method") || "get").toLowerCase() === "get") say(action);
  });
  addEventListener("submit", function (e) { e.preventDefault(); });
  window.open = function (u) { if (u) say(u); return null; };
  var kinds = { json: "application/json", html: "text/html", htm: "text/html", css: "text/css", js: "text/javascript", mjs: "text/javascript", svg: "image/svg+xml", xml: "application/xml", csv: "text/csv" };
  var real = window.fetch;
  if (real) window.fetch = function (input, init) {
    var asked = input && typeof input === "object" && "url" in input ? input.url : input;
    var k = /^get$/i.test((init && init.method) || (input && input.method) || "GET") ? own(asked) : null;
    if (k === null) return real.apply(this, arguments);
    return Promise.resolve(new Response(files[k], { status: 200, headers: { "Content-Type": (kinds[k.split(".").pop()] || "text/plain") + "; charset=utf-8" } }));
  };
  tell({ type: "artifact-here" });
  if (hash) addEventListener("DOMContentLoaded", function () { at(hash); });
})();`;
export const inScript = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");
export const svgUrl = (f: ProjectFile) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(f.text)}`;
