// What a previewed page of the folder gets put on top: a script that tells the frame's owner of links and scrolling.
import { linksLeave } from "../../links";

/** What a page inside the preview tells this one: a link to another of the folder's pages was clicked (`go`, the
 *  page's path in the folder), or how far down it's scrolled now. */
export interface SiteNote {
  type: "code-site";
  go?: string;
  scroll?: number;
}
/** A few lines put on top of a previewed page (as the chat's own previews do): links to the folder's other pages are
 *  told to the frame's owner instead of followed, so the address, Back and Forward know where the preview is; links to
 *  the web open in a tab of their own (from the installed app's window, in the default browser: links.ts); and the page says how far it's scrolled, and goes back there after a reload. */
const helper = (site: string, page: string) =>
  `<base href="${page.replace(/"/g, "%22")}"><script>(function(){var B=${JSON.stringify(site)};
${
  linksLeave()
    ? `function away(h){try{var x=new URL(h,document.baseURI);return /^https?:$/.test(x.protocol)&&x.href.indexOf(B)!==0&&(parent.postMessage({type:"portal-link",url:x.href},"*"),true)}catch(x){return false}}
var o=window.open;window.open=function(u){return u&&away(String(u))?null:o.apply(window,arguments)};
["click","auxclick"].forEach(function(n){addEventListener(n,function(e){if(e.defaultPrevented||e.button>1)return;var a=e.target&&e.target.closest&&e.target.closest("a[href],area[href]");if(a&&!a.hasAttribute("download")&&away(a.getAttribute("href")))e.preventDefault()},true)});
`
    : ""
}addEventListener("click",function(e){if(e.defaultPrevented||e.button||e.ctrlKey||e.metaKey||e.shiftKey)return;var a=e.target&&e.target.closest&&e.target.closest("a[href]");if(!a||a.hasAttribute("download"))return;
var u;try{u=new URL(a.getAttribute("href"),document.baseURI)}catch(x){return}
if(u.href.indexOf(B)!==0){if(/^https?:/.test(u.protocol)){e.preventDefault();window.open(u.href,"_blank","noopener")}return}
var h=new URL(document.baseURI);if(u.pathname===h.pathname&&u.search===h.search){e.preventDefault();var t=u.hash?document.getElementById(decodeURIComponent(u.hash.slice(1))):null;if(t)t.scrollIntoView();else scrollTo(0,0);return}
if(a.target==="_blank")return;e.preventDefault();parent.postMessage({type:"code-site",go:u.href.slice(B.length)},"*")},true);
var s;addEventListener("scroll",function(){clearTimeout(s);s=setTimeout(function(){parent.postMessage({type:"code-site",scroll:scrollY},"*")},120)},true);
addEventListener("message",function(e){if(e.data&&e.data.type==="code-site-scroll")scrollTo(0,e.data.y)});})();</` +
  `script>`;
/** A page's text with the helper in it: at the start of its head (or where a head would be). */
export function withHelper(html: string, site: string, page: string): string {
  const add = helper(site, page),
    at = /<head[^>]*>/i.exec(html) || /<html[^>]*>/i.exec(html) || /<!doctype[^>]*>/i.exec(html);
  return at ? html.slice(0, at.index + at[0].length) + add + html.slice(at.index + at[0].length) : add + html;
}
