//! This computer's identity for Wi-Fi sync: a private key and a certificate it
//! signs itself, made once and kept in the app's data folder.
//!
//! No outside authority vouches for the certificate. Instead a phone learns its
//! fingerprint from this computer's screen while pairing, and from then on talks
//! only to a computer that proves it holds the matching key.

use crate::err;
use base64::Engine;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use rustls::pki_types::{CertificateDer, PrivateKeyDer, PrivatePkcs8KeyDer};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::path::Path;
use std::sync::Arc;

pub struct Identity {
    cert: Vec<u8>,
    key: Vec<u8>,
}

impl Identity {
    /// The saved identity, or a new one if there is none (or it is damaged, in
    /// which case devices have to pair again).
    pub fn load_or_create(data_dir: &Path) -> Result<Identity, String> {
        let path = data_dir.join("sync-identity.json");
        if let Some(found) = std::fs::read_to_string(&path).ok().and_then(|t| Self::parse(&t)) {
            return Ok(found);
        }
        let made = rcgen::generate_simple_self_signed(vec!["wunderlab.local".to_string()]).map_err(err)?;
        let id = Identity { cert: made.cert.der().to_vec(), key: made.signing_key.serialize_der() };
        let text = json!({ "cert": STANDARD.encode(&id.cert), "key": STANDARD.encode(&id.key) }).to_string();
        write_private(&path, text.as_bytes())?;
        Ok(id)
    }

    fn parse(text: &str) -> Option<Identity> {
        let v: Value = serde_json::from_str(text).ok()?;
        let part = |k: &str| STANDARD.decode(v[k].as_str()?).ok();
        let id = Identity { cert: part("cert")?, key: part("key")? };
        id.tls().ok().map(|_| id)
    }

    /// TLS 1.3 only: there are no older apps to stay friends with.
    pub fn tls(&self) -> Result<Arc<rustls::ServerConfig>, String> {
        let provider = Arc::new(rustls::crypto::aws_lc_rs::default_provider());
        let key = PrivateKeyDer::Pkcs8(PrivatePkcs8KeyDer::from(self.key.clone()));
        let config = rustls::ServerConfig::builder_with_provider(provider)
            .with_protocol_versions(&[&rustls::version::TLS13])
            .map_err(err)?
            .with_no_client_auth()
            .with_single_cert(vec![CertificateDer::from(self.cert.clone())], key)
            .map_err(err)?;
        Ok(Arc::new(config))
    }

    fn digest(&self) -> [u8; 32] {
        Sha256::digest(&self.cert).into()
    }

    /// SHA-256 of the certificate, as the QR code carries it.
    pub fn fingerprint(&self) -> String {
        URL_SAFE_NO_PAD.encode(self.digest())
    }

    /// The first 100 bits of the fingerprint, for typing when there is no camera:
    /// five groups of four, without letters that look like digits.
    pub fn typed_key(&self) -> String {
        const LETTERS: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
        let d = self.digest();
        let bit = |i: usize| (d[i / 8] >> (7 - i % 8)) & 1;
        let chars: Vec<char> = (0..20)
            .map(|c| LETTERS[(0..5).fold(0u8, |n, b| n << 1 | bit(c * 5 + b)) as usize] as char)
            .collect();
        chars.chunks(4).map(|g| g.iter().collect::<String>()).collect::<Vec<_>>().join("-")
    }
}

/// Writes a file only this user can read, whole or not at all.
fn write_private(path: &Path, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    let part = path.with_extension("part");
    let _ = std::fs::remove_file(&part);
    let mut open = std::fs::OpenOptions::new();
    open.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut open, 0o600);
    open.open(&part)
        .and_then(|mut f| f.write_all(bytes).and_then(|_| f.sync_all()))
        .and_then(|_| std::fs::rename(&part, path))
        .map_err(err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_identity_is_made_once_and_kept_private() {
        let dir = std::env::temp_dir().join(format!("wl-identity-{}", crate::random_hex(6)));
        std::fs::create_dir_all(&dir).unwrap();
        let first = Identity::load_or_create(&dir).unwrap();
        let again = Identity::load_or_create(&dir).unwrap();
        assert_eq!(first.fingerprint(), again.fingerprint());
        assert_eq!(first.typed_key().len(), 24);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(dir.join("sync-identity.json")).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
        }
        // A damaged file is replaced rather than stopping sync for good.
        std::fs::write(dir.join("sync-identity.json"), "{").unwrap();
        assert_ne!(Identity::load_or_create(&dir).unwrap().fingerprint(), first.fingerprint());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
