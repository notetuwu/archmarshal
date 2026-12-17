// Passing one request of an app's page on to the app, and its answer back, both as streams; a page gets the portal's
// bits added (page.rs). When the page goes away, the app's request stops too.
use super::page::{down, dressed};
use crate::base::*;
use bytes::Bytes;
use futures_util::StreamExt;
use http::{HeaderName, HeaderValue, Request};
use http_body_util::{BodyExt, BodyStream, StreamBody};
use hyper::body::Frame;
use hyper_util::rt::TokioIo;

pub async fn pass(app_url: &str, req: &Rc<Req>) -> Reply {
    let Ok(target) = url::Url::parse(app_url) else { return failed(app_url, false) };
    let path = req.target.as_str();
    // This only answers this computer's own pages: another website can't reach the app through it (the request's
    // origin is replaced below, so the app's own check wouldn't catch it).
    let origin = req.head("origin");
    let local =
        |o: &str| re!(r"^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$").is_match(&re!(r"^https?://").replace(o, ""));
    if !crate::remote::is_local_host(req) || origin.is_some_and(|o| !o.is_empty() && !local(o)) {
        return reply::whole(
            403,
            &[("content-type", "application/json")],
            r#"{"error":"This only answers on this computer."}"#,
        );
    }
    // (What looks like a page: asked for as one, or the usual addresses of one.)
    let page =
        req.method() == "GET" && (req.header("accept").contains("text/html") || path == "/" || path.starts_with("/?"));
    let host = match (target.host_str(), target.port()) {
        (Some(h), Some(p)) => format!("{h}:{p}"),
        (Some(h), None) => h.to_string(),
        _ => return failed(app_url, page),
    };
    let mut headers = req.headers.clone();
    let put = |h: &mut http::HeaderMap, k: &str, v: &str| {
        if let (Ok(k), Ok(v)) = (HeaderName::from_bytes(k.as_bytes()), HeaderValue::from_str(v)) {
            h.insert(k, v);
        }
    };
    put(&mut headers, "host", &host);
    for (k, v) in crate::app_share::headers_for(app_url) {
        put(&mut headers, k, &v);
    }
    if headers.contains_key("origin") {
        put(&mut headers, "origin", &target.origin().ascii_serialization());
    }
    headers.remove("referer");
    if page {
        headers.remove("accept-encoding");
    }
    let body = StreamBody::new(req.stream().map(|b| b.map(Frame::data).map_err(|e| std::io::Error::other(e.message))));
    let mut up = Request::new(body);
    *up.method_mut() = http::Method::from_bytes(req.method().as_bytes()).unwrap_or(http::Method::GET);
    *up.uri_mut() = path.parse().unwrap_or_else(|_| http::Uri::from_static("/"));
    *up.headers_mut() = headers;

    // The page went away (Cancel): the app's request stops too (the connection is dropped with it).
    let stop = req.gone.clone();
    // (As http.request was given it: the port written, else 80; an IPv6 address without its brackets.)
    let port = target.port().unwrap_or(80);
    let hostname = target.host_str().unwrap_or("localhost").trim_start_matches('[').trim_end_matches(']').to_string();
    let asked = async {
        let tcp = tokio::net::TcpStream::connect((hostname.as_str(), port)).await?;
        let (mut send, conn) = hyper::client::conn::http1::handshake(TokioIo::new(tcp)).await?;
        let s = stop.clone();
        go(async move {
            let _ = s.race(conn).await;
        });
        Ok::<_, Fail>(send.send_request(up).await?)
    };
    let back = match stop.race(asked).await {
        Ok(Ok(back)) => back,
        _ => return failed(app_url, page),
    };
    let status = back.status().as_u16();
    let html =
        back.headers().get("content-type").and_then(|v| v.to_str().ok()).is_some_and(|t| t.contains("text/html"));
    if page && html {
        let (parts, body) = back.into_parts();
        let Ok(got) = body.collect().await else { return failed(app_url, page) };
        let mut r = reply::whole(status, &[], dressed(app_url, &String::from_utf8_lossy(&got.to_bytes())));
        copy(&parts.headers, &mut r, &["content-length", "x-frame-options", "content-security-policy"]);
        reply::set(&mut r, "cache-control", "no-store");
        return r;
    }
    let (parts, body) = back.into_parts();
    let length = parts.headers.get("content-length").and_then(|v| v.to_str().ok()?.parse::<u64>().ok());
    let stream = BodyStream::new(body).filter_map(|f| async move {
        match f {
            Ok(f) => f.into_data().ok().map(Ok::<Bytes, Fail>),
            Err(e) => Some(Err(Fail::from(e))),
        }
    });
    let mut r = reply::pipe(status, &[], length, stream);
    copy(&parts.headers, &mut r, &[]);
    r
}

/// The app's headers onto the answer, as many of each as it sent, but for those left out (and the framing, which is
/// the server's own).
fn copy(from: &http::HeaderMap, to: &mut Reply, but: &[&str]) {
    for (k, v) in from {
        let k_ = k.as_str();
        if !but.contains(&k_) && k_ != "transfer-encoding" && k_ != "connection" && k_ != "keep-alive" {
            to.headers_mut().append(k.clone(), v.clone());
        }
    }
}

/// It doesn't answer: the list of apps says so at once, and one the portal knows how to start is started.
fn failed(app_url: &str, page: bool) -> Reply {
    crate::apps::forget(app_url);
    let entry = crate::store::read_settings().apps.iter().find(|a| a.url == app_url).cloned();
    let starting =
        page && entry.as_ref().is_some_and(|e| e.enabled && e.start.as_ref().is_some_and(|s| !s.command.is_empty()));
    if let (true, Some(entry)) = (starting, entry) {
        go(async move {
            let _ = crate::apps::start_app(&entry).await;
        });
    }
    let origin = url::Url::parse(app_url).map(|u| u.origin().ascii_serialization()).unwrap_or_default();
    if page {
        reply::whole(
            200,
            &[("content-type", "text/html; charset=utf-8"), ("cache-control", "no-store")],
            down(&origin, starting),
        )
    } else {
        reply::whole(
            502,
            &[("content-type", "application/json"), ("cache-control", "no-store")],
            r#"{"error":"The app isn't running."}"#,
        )
    }
}
