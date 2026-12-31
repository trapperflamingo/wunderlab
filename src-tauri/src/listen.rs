//! Accepts encrypted connections for Wi-Fi sync and keeps any one of them, or
//! any one device, from holding up the rest: every step has a time limit, and
//! each address may only have a few connections open.

use bytes::Bytes;
use http_body_util::{BodyExt, Full};
use hyper::body::{Body, Incoming};
use hyper::service::service_fn;
use hyper::{Request, Response};
use hyper_util::rt::{TokioIo, TokioTimer};
use std::collections::HashMap;
use std::future::Future;
use std::net::{IpAddr, TcpListener};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::watch;
use tokio::time::timeout;
use tokio_rustls::TlsAcceptor;

const MAX_CONNECTIONS: usize = 64;
pub const MAX_PER_ADDRESS: usize = 8;

#[derive(Clone, Copy)]
pub struct Limits {
    /// To agree on encryption.
    pub handshake: Duration,
    /// To send a request's headers, and to sit idle between requests.
    pub headers: Duration,
    /// Between two pieces of a request's body.
    pub body_gap: Duration,
    /// For a whole connection.
    pub connection: Duration,
}

pub const LIMITS: Limits = Limits {
    handshake: Duration::from_secs(5),
    headers: Duration::from_secs(10),
    body_gap: Duration::from_secs(10),
    connection: Duration::from_secs(10 * 60),
};

/// Open connections by address. A `Seat` gives its place back when dropped.
type Seats = Arc<Mutex<HashMap<IpAddr, usize>>>;

struct Seat(Seats, IpAddr);

impl Seat {
    fn take(seats: &Seats, ip: IpAddr) -> Option<Seat> {
        let mut open = seats.lock().unwrap();
        if open.values().sum::<usize>() >= MAX_CONNECTIONS || open.get(&ip).is_some_and(|n| *n >= MAX_PER_ADDRESS) {
            return None;
        }
        *open.entry(ip).or_insert(0) += 1;
        Some(Seat(seats.clone(), ip))
    }
}

impl Drop for Seat {
    fn drop(&mut self) {
        let mut open = self.0.lock().unwrap();
        if let Some(n) = open.get_mut(&self.1) {
            *n -= 1;
            if *n == 0 {
                open.remove(&self.1);
            }
        }
    }
}

/// Stops listening, and ends every open connection, when dropped.
pub struct Running {
    _stop: watch::Sender<()>,
}

pub fn start<F, R>(listener: TcpListener, tls: Arc<rustls::ServerConfig>, limits: Limits, answer: F) -> std::io::Result<Running>
where
    F: Fn(IpAddr, Request<Incoming>) -> R + Clone + Send + Sync + 'static,
    R: Future<Output = Response<Full<Bytes>>> + Send + 'static,
{
    listener.set_nonblocking(true)?;
    let (stop, stopped) = watch::channel(());
    let tls = TlsAcceptor::from(tls);
    let seats = Seats::default();
    tauri::async_runtime::spawn(async move {
        let Ok(listener) = tokio::net::TcpListener::from_std(listener) else { return };
        let mut ended = stopped.clone();
        loop {
            let (tcp, from) = tokio::select! {
                _ = ended.changed() => return,
                got = listener.accept() => match got {
                    Ok(c) => c,
                    // Out of file handles, say: wait a little instead of spinning.
                    Err(_) => {
                        tokio::time::sleep(Duration::from_millis(100)).await;
                        continue;
                    }
                },
            };
            let Some(seat) = Seat::take(&seats, from.ip()) else { continue };
            let (tls, answer, mut ended) = (tls.clone(), answer.clone(), stopped.clone());
            tauri::async_runtime::spawn(async move {
                let _seat = seat;
                let talk = async {
                    let Ok(Ok(stream)) = timeout(limits.handshake, tls.accept(tcp)).await else { return };
                    let service = service_fn(|req| {
                        let reply = answer(from.ip(), req);
                        async move { Ok::<_, std::convert::Infallible>(reply.await) }
                    });
                    let _ = hyper::server::conn::http1::Builder::new()
                        .timer(TokioTimer::new())
                        .header_read_timeout(limits.headers)
                        .serve_connection(TokioIo::new(stream), service)
                        .await;
                };
                tokio::select! {
                    _ = ended.changed() => {}
                    _ = timeout(limits.connection, talk) => {}
                }
            });
        }
    });
    Ok(Running { _stop: stop })
}

/// Reads a request's body, giving up when it is too large or stops arriving.
pub async fn read_body(mut body: Incoming, max: usize, gap: Duration) -> Result<Vec<u8>, &'static str> {
    if body.size_hint().lower() > max as u64 {
        return Err("request too large");
    }
    let mut out = Vec::new();
    while let Some(frame) = timeout(gap, body.frame()).await.map_err(|_| "request took too long")? {
        if let Ok(data) = frame.map_err(|_| "request was cut off")?.into_data() {
            if out.len() + data.len() > max {
                return Err("request too large");
            }
            out.extend_from_slice(&data);
        }
    }
    Ok(out)
}
