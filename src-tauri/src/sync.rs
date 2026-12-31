//! Wi-Fi sync: while switched on, the desktop app answers paired devices on
//! the local network. The phone app (to be built) pairs once with a 6-digit
//! code, then exchanges changes. The newer edit of a record wins.
//!
//! Protocol, version 2: HTTP/1.1 over TLS 1.3 (all JSON unless noted):
//!   GET  /v1/hello                          -> { app, version, lab_id }
//!   POST /v1/pair    { code, device_name }  -> { token, lab_id }
//!   GET  /v1/changes?since=N                -> { changes: [Change], last_seq }   (token)
//!   POST /v1/push    { changes: [{ store, id, record|null, updated_at }] }
//!                                           -> { applied, skipped }               (token)
//! Edit times must be written like 2026-01-05T09:30:00.000Z. A device keeps
//! the last_seq from /v1/changes as its place and asks again with ?since=.
//!   GET  /v1/photos/<file>                  -> image bytes                         (token)
//!   PUT  /v1/photos/<file>   image bytes    -> { ok }                              (token)
//! The token goes in an "Authorization: Bearer <token>" header.
//!
//! Everything is encrypted. The certificate is this computer's own
//! (identity.rs), so the phone must check it itself, on every connection:
//!   - Pairing by QR code: `wunderlab://pair?v=2&a=<addresses>&k=<key>&c=<code>`,
//!     where k is the certificate's SHA-256 in URL-safe base64.
//!   - Pairing by typing: address, code and the 20-character key (identity.rs,
//!     `typed_key`), which is compared with the certificate the same way.
//!     The phone keeps the full fingerprint from that connection.
//!   - A certificate that doesn't match means it isn't this computer: stop, and
//!     never send the code or the token.
//!
//! Time limits and connection limits are in listen.rs.

use crate::identity::Identity;
use crate::listen::{self, Limits, Running};
use crate::store::{valid_stamp, valid_store};
use crate::{err, iso_in, now_iso, random_hex, AppState, SharedStore};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use bytes::Bytes;
use http_body_util::Full;
use hyper::body::Incoming;
use hyper::header::{HeaderValue, AUTHORIZATION, CONTENT_TYPE};
use hyper::{Method, Request, Response, StatusCode};
use std::net::{IpAddr, TcpListener};
use tauri::{AppHandle, Emitter};

/// Tells the app window something happened (pairing, new data).
pub type Notify = Arc<dyn Fn(&str, Value) + Send + Sync>;

const FIRST_PORT: u16 = 47820;
const CODE_MINUTES: u64 = 10;
const MAX_BODY: usize = 64 * 1024 * 1024;
const MAX_PAIR_BODY: usize = 4 * 1024;
/// Wrong codes allowed from one address before it is ignored for a while.
const MAX_FAILURES_PER_ADDRESS: u32 = 5;
const LOCKOUT_MS: u64 = 10 * 60_000;
/// Wrong codes allowed in total, from all addresses, before the code is cancelled.
/// Stops someone guessing from many addresses (easy with IPv6).
const MAX_WRONG_TOTAL: u32 = 20;

#[derive(Default)]
struct Pairing {
    code: String,
    expires_ms: u64,
    /// Wrong guesses per address: (count, locked until).
    failures: std::collections::HashMap<String, (u32, u64)>,
    /// Wrong guesses for the current code, from anywhere.
    wrong_total: u32,
    /// The last code was cancelled after too many wrong guesses.
    cancelled: bool,
}

#[derive(Default)]
pub struct SyncServer {
    server: Option<Running>,
    port: u16,
    /// Set once sync has been on: how phones recognize this computer.
    key: String,
    fingerprint: String,
    pairing: Arc<Mutex<Pairing>>,
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn new_code(p: &mut Pairing) {
    use rand::{rand_core::UnwrapErr, rngs::SysRng, RngExt};
    p.code = format!("{:06}", UnwrapErr(SysRng).random_range(0..1_000_000));
    p.expires_ms = now_ms() + CODE_MINUTES * 60_000;
    p.failures.clear();
    p.wrong_total = 0;
    p.cancelled = false;
}

fn hash(token: &str) -> String {
    hex::encode(Sha256::digest(token.as_bytes()))
}

fn addresses(port: u16) -> Vec<String> {
    local_ip_address::list_afinet_netifas()
        .unwrap_or_default()
        .into_iter()
        .map(|(_, ip)| ip)
        .filter(|ip| ip.is_ipv4() && !ip.is_loopback())
        .map(|ip| format!("{ip}:{port}"))
        .collect()
}

/// What the phone's camera reads: where this computer is, its key and the code.
fn pair_link(addresses: &[String], fingerprint: &str, code: &str) -> String {
    let list = addresses.iter().take(4).cloned().collect::<Vec<_>>().join(",");
    format!("wunderlab://pair?v=2&a={list}&k={fingerprint}&c={code}")
}

/// A QR code as rows of 1 (dark) and 0 (light).
fn qr_rows(text: &str) -> Vec<String> {
    use qrcodegen::{QrCode, QrCodeEcc};
    let Ok(qr) = QrCode::encode_text(text, QrCodeEcc::Medium) else { return vec![] };
    (0..qr.size()).map(|y| (0..qr.size()).map(|x| if qr.get_module(x, y) { '1' } else { '0' }).collect()).collect()
}

fn status_json(state: &AppState) -> Result<Value, String> {
    let sync = state.sync.lock().map_err(err)?;
    let p = sync.pairing.lock().map_err(err)?;
    let devices = state.store.lock().map_err(err)?.devices().map_err(err)?;
    let running = sync.server.is_some();
    let addresses = if running { addresses(sync.port) } else { vec![] };
    let code = if running && p.expires_ms > now_ms() { p.code.clone() } else { String::new() };
    let qr = if code.is_empty() || addresses.is_empty() { vec![] } else { qr_rows(&pair_link(&addresses, &sync.fingerprint, &code)) };
    Ok(json!({
        "running": running,
        "port": sync.port,
        "addresses": addresses,
        "code": code,
        "key": sync.key,
        "qr": qr,
        "code_expires_ms": p.expires_ms,
        "code_cancelled": p.cancelled,
        "devices": devices,
    }))
}

#[tauri::command]
pub async fn sync_status(state: tauri::State<'_, AppState>) -> Result<Value, String> {
    status_json(&state)
}

#[tauri::command]
pub async fn sync_start(app: AppHandle, state: tauri::State<'_, AppState>) -> Result<Value, String> {
    if state.unreadable.is_some() {
        return Err("the lab on this computer could not be read".into());
    }
    {
        let mut sync = state.sync.lock().map_err(err)?;
        if sync.server.is_none() {
            let mut bound = None;
            for port in FIRST_PORT..FIRST_PORT + 10 {
                if let Ok(l) = TcpListener::bind(("0.0.0.0", port)) {
                    bound = Some((l, port));
                    break;
                }
            }
            let (listener, port) = bound.ok_or("No free network port for sync.")?;
            new_code(&mut *sync.pairing.lock().map_err(err)?);
            let app = app.clone();
            let notify: Notify = Arc::new(move |event, payload| {
                let _ = app.emit(event, payload);
            });
            let id = Identity::load_or_create(&state.data_dir)?;
            let photos = state.data_dir.join("photos");
            sync.server = Some(serve(listener, &id, state.store.clone(), photos, sync.pairing.clone(), notify, listen::LIMITS)?);
            sync.key = id.typed_key();
            sync.fingerprint = id.fingerprint();
            sync.port = port;
        }
    }
    status_json(&state)
}

#[tauri::command]
pub async fn sync_stop(state: tauri::State<'_, AppState>) -> Result<Value, String> {
    {
        let mut sync = state.sync.lock().map_err(err)?;
        sync.server = None; // closes every connection too
    }
    status_json(&state)
}

#[tauri::command]
pub async fn sync_new_code(state: tauri::State<'_, AppState>) -> Result<Value, String> {
    {
        let sync = state.sync.lock().map_err(err)?;
        new_code(&mut *sync.pairing.lock().map_err(err)?);
    }
    status_json(&state)
}

#[tauri::command]
pub async fn sync_remove_device(state: tauri::State<'_, AppState>, id: String) -> Result<Value, String> {
    state.store.lock().map_err(err)?.remove_device(&id).map_err(err)?;
    status_json(&state)
}

// ---- request handling

struct Ctx {
    store: SharedStore,
    photos: PathBuf,
    pairing: Arc<Mutex<Pairing>>,
    notify: Notify,
}

fn serve(
    listener: TcpListener,
    id: &Identity,
    store: SharedStore,
    photos: PathBuf,
    pairing: Arc<Mutex<Pairing>>,
    notify: Notify,
    limits: Limits,
) -> Result<Running, String> {
    let ctx = Arc::new(Ctx { store, photos, pairing, notify });
    listen::start(listener, id.tls()?, limits, move |from, req| answer(ctx.clone(), from, req, limits)).map_err(err)
}

type Reply = (u16, Vec<u8>, &'static str);

fn json_reply(status: u16, v: Value) -> Reply {
    (status, v.to_string().into_bytes(), "application/json")
}

fn fail(status: u16, msg: &str) -> Reply {
    json_reply(status, json!({ "error": msg }))
}

/// A request without its body.
struct Head {
    method: Method,
    path: String,
    query: String,
    token: Option<String>,
    from: IpAddr,
}

/// Answers one request: first whether it is allowed, and only then its body.
async fn answer(ctx: Arc<Ctx>, from: IpAddr, req: Request<Incoming>, limits: Limits) -> Response<Full<Bytes>> {
    let head = Arc::new(Head {
        method: req.method().clone(),
        path: req.uri().path().to_string(),
        query: req.uri().query().unwrap_or("").to_string(),
        token: token_of(&req),
        from,
    });
    let reply = async {
        let (c, h) = (ctx.clone(), head.clone());
        let max = match blocking(move || allowed(&c, &h)).await? {
            Ok(max) => max,
            Err(refused) => return Ok(refused),
        };
        let body = match listen::read_body(req.into_body(), max, limits.body_gap).await {
            Ok(b) => b,
            Err(why) => return Ok(fail(400, why)),
        };
        blocking(move || route(&ctx, &head, &body)).await
    };
    let (status, body, kind) = reply.await.unwrap_or_else(|e: String| fail(500, &e));
    let mut res = Response::new(Full::new(Bytes::from(body)));
    *res.status_mut() = StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
    res.headers_mut().insert(CONTENT_TYPE, HeaderValue::from_static(kind));
    res
}

/// Database and file work, kept off the threads that talk to the network.
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(err)?
}

fn token_of(req: &Request<Incoming>) -> Option<String> {
    let v = req.headers().get(AUTHORIZATION)?.to_str().ok()?;
    v.strip_prefix("Bearer ").map(|t| t.trim().to_string())
}

/// The largest body this request may send, or why it is refused.
fn allowed(ctx: &Ctx, head: &Head) -> Result<Result<usize, Reply>, String> {
    if head.path == "/v1/hello" {
        return Ok(Ok(0));
    }
    if head.path == "/v1/pair" {
        let p = ctx.pairing.lock().map_err(err)?;
        let from = head.from.to_string();
        if p.failures.get(&from).is_some_and(|(n, until)| *n >= MAX_FAILURES_PER_ADDRESS && *until > now_ms()) {
            return Ok(Err(fail(429, "too many wrong codes; try again later")));
        }
        return Ok(Ok(MAX_PAIR_BODY));
    }
    // Everything else needs a paired device.
    let Some(token) = &head.token else { return Ok(Err(fail(401, "not paired"))) };
    let th = hash(token);
    let s = ctx.store.lock().map_err(err)?;
    if s.device_by_token(&th).map_err(err)?.is_none() {
        return Ok(Err(fail(401, "not paired")));
    }
    s.touch_device(&th, &now_iso()).map_err(err)?;
    Ok(Ok(MAX_BODY))
}

fn route(ctx: &Ctx, head: &Head, body: &[u8]) -> Result<Reply, String> {
    let (method, path, query) = (&head.method, head.path.as_str(), head.query.as_str());

    if *method == Method::GET && path == "/v1/hello" {
        let lab = ctx.store.lock().map_err(err)?.meta("lab_id").map_err(err)?;
        return Ok(json_reply(200, json!({ "app": "wunderlab", "version": 2, "lab_id": lab })));
    }
    if *method == Method::POST && path == "/v1/pair" {
        let from = head.from.to_string();
        let body: Value = serde_json::from_slice(body).map_err(err)?;
        let code = body["code"].as_str().unwrap_or("");
        let name: String = body["device_name"].as_str().unwrap_or("Phone").chars().take(60).collect();
        {
            let mut p = ctx.pairing.lock().map_err(err)?;
            if p.code.is_empty() || p.expires_ms < now_ms() {
                return Ok(fail(403, "pairing code expired"));
            }
            if code != p.code {
                p.wrong_total += 1;
                if p.wrong_total >= MAX_WRONG_TOTAL {
                    p.code.clear();
                    p.cancelled = true;
                    return Ok(fail(403, "too many wrong codes; make a new code on the computer"));
                }
                let e = p.failures.entry(from).or_insert((0, 0));
                e.0 += 1;
                if e.0 >= MAX_FAILURES_PER_ADDRESS {
                    e.1 = now_ms() + LOCKOUT_MS;
                }
                return Ok(fail(403, "wrong pairing code"));
            }
            p.code.clear(); // one device per code
        }
        let token = random_hex(32);
        let s = ctx.store.lock().map_err(err)?;
        s.add_device(&hash(&token), &name, &now_iso()).map_err(err)?;
        (ctx.notify)("sync-paired", json!(name));
        return Ok(json_reply(200, json!({ "token": token, "lab_id": s.meta("lab_id").map_err(err)? })));
    }

    if *method == Method::GET && path == "/v1/changes" {
        let since: i64 = query.split('&').find_map(|kv| kv.strip_prefix("since=")).and_then(|v| v.parse().ok()).unwrap_or(0);
        let s = ctx.store.lock().map_err(err)?;
        let changes = s.changes_since(since, 500).map_err(err)?;
        let last = changes.last().map(|c| c.seq).unwrap_or(s.last_seq().map_err(err)?);
        return Ok(json_reply(200, json!({ "changes": changes, "last_seq": last, "more": changes.len() == 500 })));
    }
    if *method == Method::POST && path == "/v1/push" {
        let body: Value = serde_json::from_slice(body).map_err(err)?;
        let list = body["changes"].as_array().cloned().unwrap_or_default();
        let (applied, skipped) = {
            let mut s = ctx.store.lock().map_err(err)?;
            s.atomic(|s| {
                let (mut applied, mut skipped) = (0, 0);
                // A device whose clock runs ahead must not win every later edit.
                let latest = iso_in(24 * 3600);
                for c in &list {
                    let store = c["store"].as_str().unwrap_or("");
                    let id = c["id"].as_str().unwrap_or("");
                    let updated_at = c["updated_at"].as_str().unwrap_or("");
                    let record = c.get("record").filter(|r| r.is_object());
                    let id_ok = record.is_none_or(|r| r["id"].as_str() == Some(id));
                    if !valid_store(store) || id.is_empty() || id.len() > 120 || !valid_stamp(updated_at) || updated_at > latest.as_str() || !id_ok {
                        skipped += 1;
                        continue;
                    }
                    if s.merge(store, id, record, updated_at)? { applied += 1 } else { skipped += 1 }
                }
                Ok((applied, skipped))
            })
            .map_err(err)?
        };
        if applied > 0 {
            (ctx.notify)("lab-changed", json!(applied));
        }
        // No sequence number here: the phone's place in the change list
        // only ever comes from /v1/changes, so it never skips a change.
        return Ok(json_reply(200, json!({ "applied": applied, "skipped": skipped })));
    }
    if let Some(name) = path.strip_prefix("/v1/photos/") {
        if !crate::files::safe_name(name) {
            return Ok(fail(400, "bad file name"));
        }
        let file = ctx.photos.join(name);
        if *method == Method::GET {
            return Ok(match std::fs::read(&file) {
                Ok(b) => (200, b, "application/octet-stream"),
                Err(_) => fail(404, "no such photo"),
            });
        }
        if *method == Method::PUT {
            std::fs::write(&file, body).map_err(err)?;
            return Ok(json_reply(200, json!({ "ok": true })));
        }
    }
    Ok(fail(404, "not found"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::Store;
    use std::io::{Read, Write};
    use std::net::TcpStream;
    use std::time::Duration;

    /// What the phone app must do: accept exactly the certificate whose
    /// fingerprint came from the computer's screen, and prove it holds the key.
    #[derive(Debug)]
    struct Pinned(String, Arc<rustls::crypto::CryptoProvider>);

    impl rustls::client::danger::ServerCertVerifier for Pinned {
        fn verify_server_cert(
            &self,
            cert: &rustls::pki_types::CertificateDer<'_>,
            _: &[rustls::pki_types::CertificateDer<'_>],
            _: &rustls::pki_types::ServerName<'_>,
            _: &[u8],
            _: rustls::pki_types::UnixTime,
        ) -> Result<rustls::client::danger::ServerCertVerified, rustls::Error> {
            use base64::Engine;
            let got = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(Sha256::digest(cert));
            if got == self.0 {
                Ok(rustls::client::danger::ServerCertVerified::assertion())
            } else {
                Err(rustls::Error::General("not the paired computer".into()))
            }
        }
        fn verify_tls12_signature(
            &self,
            _: &[u8],
            _: &rustls::pki_types::CertificateDer<'_>,
            _: &rustls::DigitallySignedStruct,
        ) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
            Err(rustls::Error::General("TLS 1.3 only".into()))
        }
        fn verify_tls13_signature(
            &self,
            message: &[u8],
            cert: &rustls::pki_types::CertificateDer<'_>,
            dss: &rustls::DigitallySignedStruct,
        ) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
            rustls::crypto::verify_tls13_signature(message, cert, dss, &self.1.signature_verification_algorithms)
        }
        fn supported_verify_schemes(&self) -> Vec<rustls::SignatureScheme> {
            self.1.signature_verification_algorithms.supported_schemes()
        }
    }

    /// The phone's side of a connection: one request each, as plain as it gets.
    struct Phone {
        address: String,
        tls: Arc<rustls::ClientConfig>,
    }

    impl Phone {
        fn new(address: &str, fingerprint: &str) -> Phone {
            let provider = Arc::new(rustls::crypto::aws_lc_rs::default_provider());
            let tls = rustls::ClientConfig::builder_with_provider(provider.clone())
                .with_protocol_versions(&[&rustls::version::TLS13])
                .unwrap()
                .dangerous()
                .with_custom_certificate_verifier(Arc::new(Pinned(fingerprint.into(), provider)))
                .with_no_client_auth();
            Phone { address: address.into(), tls: Arc::new(tls) }
        }

        fn connect(&self) -> rustls::StreamOwned<rustls::ClientConnection, TcpStream> {
            let tcp = TcpStream::connect(&self.address).unwrap();
            tcp.set_read_timeout(Some(Duration::from_secs(8))).unwrap();
            let conn = rustls::ClientConnection::new(self.tls.clone(), "wunderlab.local".try_into().unwrap()).unwrap();
            rustls::StreamOwned::new(conn, tcp)
        }

        /// The answer's status and body, or why there was none.
        fn ask(&self, method: &str, path: &str, token: Option<&str>, body: &[u8]) -> Result<(u16, Vec<u8>), String> {
            let mut tls = self.connect();
            let auth = token.map(|t| format!("Authorization: Bearer {t}\r\n")).unwrap_or_default();
            let head = format!(
                "{method} {path} HTTP/1.1\r\nHost: x\r\n{auth}Content-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            tls.write_all(head.as_bytes()).map_err(err)?;
            // The computer may refuse, and answer, before it has read it all.
            let _ = tls.write_all(body).and_then(|_| tls.flush());
            let mut all = vec![];
            let end = tls.read_to_end(&mut all);
            let split = all.windows(4).position(|w| w == b"\r\n\r\n").ok_or(format!("no answer: {end:?}"))?;
            let head = String::from_utf8_lossy(&all[..split]).to_ascii_lowercase();
            let status = head.split(' ').nth(1).and_then(|s| s.parse().ok()).ok_or("no status")?;
            let length = head.lines().find_map(|l| l.strip_prefix("content-length: ")?.parse::<usize>().ok());
            let body = all.split_off(split + 4);
            assert_eq!(length, Some(body.len()), "the whole answer");
            Ok((status, body))
        }
    }

    struct Desk {
        address: String,
        store: SharedStore,
        pairing: Arc<Mutex<Pairing>>,
        events: Arc<Mutex<Vec<String>>>,
        dir: PathBuf,
        fingerprint: String,
        phone: Phone,
        running: Option<Running>,
    }

    fn setup_with(limits: Limits) -> Desk {
        let dir = std::env::temp_dir().join(format!("wl-sync-{}", random_hex(6)));
        std::fs::create_dir_all(dir.join("photos")).unwrap();
        let store: SharedStore = Arc::new(Mutex::new(Store::open(&dir.join("t.db")).unwrap()));
        let pairing = Arc::new(Mutex::new(Pairing::default()));
        new_code(&mut pairing.lock().unwrap());
        let events = Arc::new(Mutex::new(vec![]));
        let ev = events.clone();
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let id = Identity::load_or_create(&dir).unwrap();
        let notify: Notify = Arc::new(move |e, _| ev.lock().unwrap().push(e.to_string()));
        let running = serve(listener, &id, store.clone(), dir.join("photos"), pairing.clone(), notify, limits).unwrap();
        let fingerprint = id.fingerprint();
        let address = format!("127.0.0.1:{port}");
        let phone = Phone::new(&address, &fingerprint);
        Desk { address, store, pairing, events, dir, fingerprint, phone, running: Some(running) }
    }

    fn setup() -> Desk {
        setup_with(listen::LIMITS)
    }

    impl Desk {
        fn json(&self, method: &str, path: &str, token: Option<&str>, body: &[u8]) -> (u16, Value) {
            let (status, body) = self.phone.ask(method, path, token, body).unwrap();
            (status, serde_json::from_slice(&body).unwrap_or(Value::Null))
        }
        fn post(&self, path: &str, token: Option<&str>, body: Value) -> (u16, Value) {
            self.json("POST", path, token, body.to_string().as_bytes())
        }
        fn get(&self, path: &str, token: Option<&str>) -> (u16, Value) {
            self.json("GET", path, token, &[])
        }
        fn code(&self) -> String {
            self.pairing.lock().unwrap().code.clone()
        }
        fn pair(&self) -> String {
            let (status, body) = self.post("/v1/pair", None, json!({"code": self.code(), "device_name": "Phone"}));
            assert_eq!(status, 200);
            body["token"].as_str().unwrap().to_string()
        }
    }

    #[test]
    fn a_phone_refuses_a_computer_with_another_key() {
        let (real, impostor) = (setup(), setup());
        let ask = |address: &str| Phone::new(address, &real.fingerprint).ask("GET", "/v1/hello", None, &[]);
        assert_eq!(ask(&real.address).unwrap().0, 200);
        assert!(ask(&impostor.address).unwrap_err().contains("not the paired computer"));
    }

    #[test]
    fn nothing_is_answered_without_encryption() {
        let d = setup();
        let mut tcp = TcpStream::connect(&d.address).unwrap();
        tcp.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        tcp.write_all(b"GET /v1/hello HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n").unwrap();
        let mut got = vec![];
        let _ = tcp.read_to_end(&mut got);
        let got = String::from_utf8_lossy(&got);
        assert!(!got.contains("HTTP/") && !got.contains("wunderlab"), "{got}");
    }

    #[test]
    fn stalled_connections_are_dropped_and_cannot_block_sync() {
        let short = Duration::from_millis(700);
        let d = setup_with(Limits { handshake: short, headers: short, body_gap: short, connection: Duration::from_secs(20) });
        // Takes every place this address may have, and sends nothing.
        let mut held: Vec<_> =
            (0..listen::MAX_PER_ADDRESS).map(|_| TcpStream::connect(&d.address).unwrap()).collect();
        std::thread::sleep(Duration::from_millis(1500));
        for c in &mut held {
            c.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
            assert!(!matches!(c.read(&mut [0; 8]), Err(e) if e.kind() == std::io::ErrorKind::WouldBlock), "still open");
        }
        d.pair();
        // The same after encryption is agreed: half a header, half a body, and then silence.
        for text in ["GET /v1/hello HTTP/1.1\r\nHost", "POST /v1/pair HTTP/1.1\r\nHost: x\r\nContent-Length: 3000\r\n\r\n{", ""] {
            let mut tls = d.phone.connect();
            tls.write_all(text.as_bytes()).unwrap();
            tls.flush().unwrap();
            let began = std::time::Instant::now();
            let mut got = vec![];
            let end = tls.read_to_end(&mut got);
            assert!(!matches!(end, Err(e) if e.kind() == std::io::ErrorKind::WouldBlock), "still open after: {text}");
            assert!(began.elapsed() < Duration::from_secs(4));
        }
    }

    #[test]
    fn turning_sync_off_ends_open_connections() {
        let mut d = setup();
        let token = d.pair();
        assert_eq!(d.get("/v1/changes?since=0", Some(&token)).0, 200);
        d.running = None;
        std::thread::sleep(Duration::from_millis(300));
        assert!(TcpStream::connect(&d.address).is_err());
    }

    #[test]
    fn stored_keys_stay_the_same_across_versions() {
        // Paired phones are known by this; a different result would shut them all out.
        assert_eq!(hash("a-token"), "1f6076e3a47ba1ded08025ffe06e57af217c14f9407f33fba50f99b1c7019387");
    }

    #[test]
    fn pairing_codes_are_six_digits_and_spread_out() {
        let mut p = Pairing::default();
        let codes: std::collections::HashSet<String> = (0..500)
            .map(|_| {
                new_code(&mut p);
                assert!(p.code.len() == 6 && p.code.bytes().all(|b| b.is_ascii_digit()));
                p.code.clone()
            })
            .collect();
        assert!(codes.len() > 490 && random_hex(32) != random_hex(32) && random_hex(32).len() == 64);
    }

    #[test]
    fn the_qr_code_carries_address_key_and_code() {
        let link = pair_link(&["192.168.1.5:47820".into()], "abc", "123456");
        assert_eq!(link, "wunderlab://pair?v=2&a=192.168.1.5:47820&k=abc&c=123456");
        let rows = qr_rows(&link);
        assert!(rows.len() >= 21 && rows.iter().all(|r| r.len() == rows.len()));
    }

    #[test]
    fn a_body_over_the_limit_is_refused() {
        let d = setup();
        let (status, _) = d.post("/v1/pair", None, json!({"code": "x".repeat(MAX_PAIR_BODY)}));
        assert_eq!(status, 400);
        // Without pairing, a large upload is refused before it is read.
        assert_eq!(d.phone.ask("PUT", "/v1/photos/a.jpg", None, &[0; 1000]).unwrap().0, 401);
    }

    #[test]
    fn a_photo_travels_both_ways() {
        let d = setup();
        let token = d.pair();
        let picture: Vec<u8> = (0..3_000_000u32).map(|n| n as u8).collect();
        assert_eq!(d.phone.ask("PUT", "/v1/photos/pa.jpg", Some(&token), &picture).unwrap().0, 200);
        assert_eq!(std::fs::read(d.dir.join("photos/pa.jpg")).unwrap(), picture);
        let (_, back) = d.phone.ask("GET", "/v1/photos/pa.jpg", Some(&token), &[]).unwrap();
        assert!(back == picture);
    }

    #[test]
    fn pairing_needs_the_code_and_works_once() {
        let d = setup();
        let (pairing, events) = (d.pairing.clone(), d.events.clone());
        let code = pairing.lock().unwrap().code.clone();
        assert_eq!(d.get("/v1/changes", None).0, 401);
        assert_eq!(d.post("/v1/pair", None, json!({"code": "000000x", "device_name": "x"})).0, 403);
        let (status, body) = d.post("/v1/pair", None, json!({"code": code, "device_name": "Phone"}));
        assert_eq!(status, 200);
        assert!(body["token"].as_str().unwrap().len() == 64);
        assert_eq!(d.post("/v1/pair", None, json!({"code": code, "device_name": "Another"})).0, 403);
        assert_eq!(events.lock().unwrap().as_slice(), ["sync-paired"]);
    }

    #[test]
    fn an_address_guessing_codes_is_shut_out() {
        let d = setup();
        let pairing = d.pairing.clone();
        let code = pairing.lock().unwrap().code.clone();
        for _ in 0..5 {
            d.post("/v1/pair", None, json!({"code": "wrong", "device_name": "x"}));
        }
        assert_eq!(d.post("/v1/pair", None, json!({"code": code, "device_name": "x"})).0, 429);
        // The code itself still works for others.
        assert_eq!(pairing.lock().unwrap().code, code);
    }

    #[test]
    fn too_many_wrong_codes_from_anywhere_cancel_the_code() {
        let d = setup();
        let pairing = d.pairing.clone();
        let code = pairing.lock().unwrap().code.clone();
        // Pretend the guesses came from many addresses: only the total counts here.
        pairing.lock().unwrap().wrong_total = MAX_WRONG_TOTAL - 1;
        assert_eq!(d.post("/v1/pair", None, json!({"code": "wrong", "device_name": "x"})).0, 403);
        assert!(pairing.lock().unwrap().cancelled);
        assert_eq!(d.post("/v1/pair", None, json!({"code": code, "device_name": "x"})).0, 403);
        new_code(&mut pairing.lock().unwrap());
        assert!(!pairing.lock().unwrap().cancelled);
    }

    #[test]
    fn changes_travel_both_ways_and_newer_wins() {
        let d = setup();
        let (store, events) = (d.store.clone(), d.events.clone());
        let token = d.pair();
        store.lock().unwrap().put("strains", &json!({"id": "s1", "species": "Desk", "updated_at": "2026-01-02T00:00:00.000Z"})).unwrap();

        let (_, ch) = d.get("/v1/changes?since=0", Some(&token));
        assert_eq!(ch["changes"][0]["record"]["species"], "Desk");
        let seq = ch["last_seq"].as_i64().unwrap();

        // An older edit from the phone is skipped; a newer one and a new record apply.
        let (_, res) = d.post("/v1/push", Some(&token), json!({"changes": [
            {"store": "strains", "id": "s1", "record": {"id": "s1", "species": "Old phone"}, "updated_at": "2026-01-01T00:00:00.000Z"},
            {"store": "batches", "id": "b1", "record": {"id": "b1", "batch_code": "B1"}, "updated_at": "2026-01-03T00:00:00.000Z"},
            {"store": "nope", "id": "x", "record": {"id": "x"}, "updated_at": "2026-01-03T00:00:00.000Z"},
            {"store": "batches", "id": "b2", "record": {"id": "other"}, "updated_at": "2026-01-03T00:00:00.000Z"},
            {"store": "batches", "id": "b3", "record": {"id": "b3"}, "updated_at": "~"},
            {"store": "strains", "id": "s1", "record": {"id": "s1", "species": "Clock ahead"}, "updated_at": "2999-01-01T00:00:00.000Z"}
        ]}));
        assert_eq!((res["applied"].as_i64(), res["skipped"].as_i64()), (Some(1), Some(5)));
        assert!(events.lock().unwrap().contains(&"lab-changed".to_string()));

        // A deletion from the phone, newer than the desk edit, removes it.
        d.post("/v1/push", Some(&token), json!({"changes": [
            {"store": "strains", "id": "s1", "record": null, "updated_at": "2026-01-05T00:00:00.000Z"}
        ]}));
        let (_, ch) = d.get(&format!("/v1/changes?since={seq}"), Some(&token));
        let list = ch["changes"].as_array().unwrap();
        assert!(list.iter().any(|c| c["id"] == "b1"));
        assert!(list.iter().any(|c| c["id"] == "s1" && c["record"].is_null()));
        let (stores, _) = store.lock().unwrap().load_all().unwrap();
        assert_eq!(stores["strains"].as_array().unwrap().len(), 0);
    }

    #[test]
    fn photo_names_cannot_leave_the_folder() {
        let d = setup();
        let token = d.pair();
        for path in ["/v1/photos/..%2F..%2Fetc%2Fpasswd", "/v1/photos/../../../../etc/passwd", "/v1/photos/.hidden"] {
            assert!(matches!(d.get(path, Some(&token)).0, 400 | 404), "{path}");
        }
    }
}
