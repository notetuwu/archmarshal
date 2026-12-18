// "Nothing listens there", said at once. On Windows a connection to a closed port of this computer is tried three times
// before it's refused, which takes two seconds; Node (libuv) switches that off for this computer's own addresses, and
// so the TypeScript learned in 20 ms that Strata, Ollama or an app isn't running. Here the same: before a connection to
// this computer is made, one is tried with the retries off, and a refusal is told right away.
use std::future::Future;
use std::io;
use std::net::SocketAddr;
use std::pin::Pin;
use std::task::{Context, Poll};
use tokio::net::TcpStream;

/// Connects, a refusal of this computer's own being told at once.
pub async fn connect(addr: SocketAddr) -> io::Result<TcpStream> {
    let socket = if addr.is_ipv4() { tokio::net::TcpSocket::new_v4() } else { tokio::net::TcpSocket::new_v6() }?;
    if addr.ip().is_loopback() {
        no_retries(&socket);
    }
    socket.connect(addr).await
}
/// The same for a host by its name ("localhost") or number.
pub async fn connect_to(host: &str, port: u16) -> io::Result<TcpStream> {
    let mut last = io::Error::new(io::ErrorKind::NotFound, "No such address.");
    for addr in tokio::net::lookup_host((host, port)).await? {
        match connect(addr).await {
            Ok(s) => return Ok(s),
            Err(e) => last = e,
        }
    }
    Err(last)
}
/// This computer's own address in a connection's target ("http://127.0.0.1:11434/"), when it is one.
fn own(target: &str) -> Option<SocketAddr> {
    let m = re!(r"(https?)://(127\.\d+\.\d+\.\d+|localhost|\[::1\])(?::(\d+))?").captures(target)?;
    let port = m.get(3).map_or(if &m[1] == "https" { 443 } else { 80 }, |p| p.as_str().parse().unwrap_or(0));
    let host = match &m[2] {
        "localhost" => "127.0.0.1",
        "[::1]" => "::1",
        ip => ip,
    };
    Some(SocketAddr::new(host.parse().ok()?, port))
}

#[cfg(windows)]
fn no_retries(socket: &tokio::net::TcpSocket) {
    use std::os::windows::io::AsRawSocket;
    use windows::Win32::Networking::WinSock::{SOCKET, WSAIoctl};
    /// TCP_INITIAL_RTO_PARAMETERS: the round trip time left as it is, no SYN sent again.
    #[repr(C)]
    struct Rto {
        rtt: u16,
        max_syn_retransmissions: u8,
    }
    const SIO_TCP_INITIAL_RTO: u32 = 0x9800_0011;
    let (set, mut got) = (Rto { rtt: 0xFFFF, max_syn_retransmissions: 0xFE }, 0u32);
    // SAFETY: the socket is open, the structure is as Windows declares it and lives through the call.
    unsafe {
        let _ = WSAIoctl(
            SOCKET(socket.as_raw_socket() as usize),
            SIO_TCP_INITIAL_RTO,
            Some((&raw const set).cast()),
            size_of::<Rto>() as u32,
            None,
            0,
            &raw mut got,
            None,
            None,
        );
    }
}
#[cfg(not(windows))]
fn no_retries(_: &tokio::net::TcpSocket) {}

/// For the HTTP client: knocks before each new connection to this computer (reqwest's connector_layer).
#[derive(Clone, Copy)]
pub struct Knock;
#[derive(Clone)]
pub struct Knocked<S>(S);
impl<S> tower_layer::Layer<S> for Knock {
    type Service = Knocked<S>;
    fn layer(&self, inner: S) -> Knocked<S> {
        Knocked(inner)
    }
}
type BoxError = Box<dyn std::error::Error + Send + Sync>;
impl<S, R> tower_service::Service<R> for Knocked<S>
where
    S: tower_service::Service<R, Error = BoxError> + Clone + Send + 'static,
    S::Future: Send + 'static,
    R: std::fmt::Debug + Send + 'static,
{
    type Response = S::Response;
    type Error = BoxError;
    type Future = Pin<Box<dyn Future<Output = Result<S::Response, BoxError>> + Send>>;
    fn poll_ready(&mut self, cx: &mut Context) -> Poll<Result<(), BoxError>> {
        self.0.poll_ready(cx)
    }
    fn call(&mut self, target: R) -> Self::Future {
        // (Elsewhere a refusal comes at once by itself. The target says where only in how it's printed.)
        let at = if cfg!(windows) { own(&format!("{target:?}")) } else { None };
        let mut inner = self.0.clone();
        Box::pin(async move {
            if let Some(at) = at {
                match connect(at).await {
                    Err(e) if e.kind() == io::ErrorKind::ConnectionRefused => return Err(Box::new(e) as BoxError),
                    _ => {}
                }
            }
            inner.call(target).await
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::base::{client, task};
    use std::time::Instant;

    #[test]
    fn a_closed_port_of_this_computer_is_refused_at_once() {
        task::run(async {
            assert_eq!(own("Unnameable(http://localhost:5190/api)").unwrap().to_string(), "127.0.0.1:5190");
            assert!(own("Unnameable(https://example.com/)").is_none());
            // (A port that was just free.)
            let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
            let t = Instant::now();
            assert!(connect(([127, 0, 0, 1], port).into()).await.is_err());
            assert!(client::http().get(format!("http://127.0.0.1:{port}/x")).send().await.is_err());
            assert!(client::http().get(format!("http://localhost:{port}/x")).send().await.is_err());
            assert!(t.elapsed().as_millis() < 600, "took {:?}", t.elapsed());
        });
    }
}
