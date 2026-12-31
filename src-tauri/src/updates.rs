//! Asks GitHub which version is the newest. The only time the app goes online,
//! and only when the person allowed it or pressed the button. It asks where
//! `releases/latest` leads and reads the version number from the address in the
//! answer; nothing is downloaded.

use crate::err;
use crate::problems::PROJECT_PAGE;
use hyper_util::rt::TokioIo;
use std::sync::Arc;
use std::time::Duration;
use tokio::io::{AsyncRead, AsyncWrite};

const HOST: &str = "github.com";

/// The newest version, such as "0.2.0", or none while nothing is released.
#[tauri::command]
pub async fn newest_version() -> Result<Option<String>, String> {
    let ask = async {
        let tcp = tokio::net::TcpStream::connect((HOST, 443)).await.map_err(|_| "it can't be reached")?;
        ask(secure(tcp).await?).await
    };
    tokio::time::timeout(Duration::from_secs(20), ask).await.map_err(|_| "it took too long to answer")?
}

/// Goes on only with a server this computer's own list of authorities vouches for.
async fn secure<S: AsyncRead + AsyncWrite + Unpin>(tcp: S) -> Result<tokio_rustls::client::TlsStream<S>, String> {
    let mut roots = rustls::RootCertStore::empty();
    roots.add_parsable_certificates(rustls_native_certs::load_native_certs().certs);
    let config = rustls::ClientConfig::builder_with_provider(Arc::new(rustls::crypto::aws_lc_rs::default_provider()))
        .with_safe_default_protocol_versions()
        .map_err(err)?
        .with_root_certificates(roots)
        .with_no_client_auth();
    let name = rustls::pki_types::ServerName::try_from(HOST).map_err(err)?;
    tokio_rustls::TlsConnector::from(Arc::new(config))
        .connect(name, tcp)
        .await
        .map_err(|_| "no secure connection could be made".into())
}

async fn ask<S: AsyncRead + AsyncWrite + Unpin + Send + 'static>(stream: S) -> Result<Option<String>, String> {
    let (mut sender, connection) = hyper::client::conn::http1::handshake(TokioIo::new(stream)).await.map_err(err)?;
    let request = hyper::Request::head(PROJECT_PAGE.trim_start_matches("https://github.com").to_string() + "/releases/latest")
        .header("host", HOST)
        .header("user-agent", "WunderLab")
        .body(http_body_util::Empty::<bytes::Bytes>::new())
        .map_err(err)?;
    let answer = async { sender.send_request(request).await };
    tokio::pin!(answer);
    let answer = tokio::select! {
        a = &mut answer => a,
        // The server may hang up right after its answer, which is then ready.
        _ = connection => answer.await,
    }
    .map_err(|_| "the connection was lost")?;
    let to = answer.headers().get("location").and_then(|l| l.to_str().ok()).unwrap_or_default();
    read_answer(answer.status().as_u16(), to)
}

fn read_answer(status: u16, to: &str) -> Result<Option<String>, String> {
    let page = to.strip_prefix(PROJECT_PAGE).filter(|_| status == 302);
    match page {
        Some("/releases") => Ok(None),
        Some(p) => match p.strip_prefix("/releases/tag/v").filter(|v| is_version(v)) {
            Some(v) => Ok(Some(v.to_string())),
            None => Err("its answer was not understood".into()),
        },
        None => Err(format!("it gave an unexpected answer ({status})")),
    }
}

fn is_version(v: &str) -> bool {
    let parts: Vec<&str> = v.split('.').collect();
    parts.len() == 3 && parts.iter().all(|p| (1..=5).contains(&p.len()) && p.bytes().all(|b| b.is_ascii_digit()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    #[test]
    fn only_a_version_of_this_project_is_believed() {
        let page = |rest: &str| read_answer(302, &format!("{PROJECT_PAGE}{rest}"));
        assert_eq!(page("/releases/tag/v0.2.0"), Ok(Some("0.2.0".into())));
        assert_eq!(page("/releases"), Ok(None));
        for bad in ["/releases/tag/v1.2", "/releases/tag/v1.2.3-beta", "/releases/tag/v1.2.3/../x", "-evil/releases/tag/v9.9.9", ""] {
            assert!(page(bad).is_err(), "{bad}");
        }
        assert!(read_answer(302, "https://example.com/releases/tag/v9.9.9").is_err());
        assert!(read_answer(200, &format!("{PROJECT_PAGE}/releases/tag/v9.9.9")).is_err());
        assert!(read_answer(503, "").is_err());
    }

    async fn served(answer: &'static str) -> (Result<Option<String>, String>, String) {
        let (app, mut server) = tokio::io::duplex(4096);
        let server = tokio::spawn(async move {
            let mut heard = Vec::new();
            while !heard.ends_with(b"\r\n\r\n") {
                heard.push(server.read_u8().await.unwrap());
            }
            server.write_all(answer.as_bytes()).await.unwrap();
            String::from_utf8(heard).unwrap()
        });
        (ask(app).await, server.await.unwrap())
    }

    #[tokio::test]
    async fn the_question_holds_nothing_about_the_lab_or_the_computer() {
        let (got, heard) = served(
            "HTTP/1.1 302 Found\r\nlocation: https://github.com/trapperflamingo/wunderlab/releases/tag/v1.10.2\r\ncontent-length: 0\r\n\r\n",
        )
        .await;
        assert_eq!(got, Ok(Some("1.10.2".into())));
        assert_eq!(
            heard,
            "HEAD /trapperflamingo/wunderlab/releases/latest HTTP/1.1\r\nhost: github.com\r\nuser-agent: WunderLab\r\n\r\n"
        );
        assert!(served("").await.0.is_err(), "the server hung up");
    }

    /// Asks the real GitHub: cargo test -- --ignored. Goes through HTTPS_PROXY if that is set.
    #[tokio::test]
    #[ignore]
    async fn github_answers() {
        let proxy = std::env::var("HTTPS_PROXY").unwrap_or_default();
        let proxy = proxy.trim_start_matches("http://").trim_end_matches('/');
        let mut tcp = tokio::net::TcpStream::connect(if proxy.is_empty() { "github.com:443" } else { proxy }).await.unwrap();
        if !proxy.is_empty() {
            tcp.write_all(b"CONNECT github.com:443 HTTP/1.1\r\nhost: github.com:443\r\n\r\n").await.unwrap();
            let mut heard = Vec::new();
            while !heard.ends_with(b"\r\n\r\n") {
                heard.push(tcp.read_u8().await.unwrap());
            }
        }
        let got = ask(secure(tcp).await.unwrap()).await;
        println!("{got:?}");
        assert!(got.is_ok());
    }
}
