//! The problem log on this computer: one JSON object per line in
//! `errors.jsonl`. The app window adds what goes wrong there; this side adds its
//! own panics, and notices when the app did not close normally last time.
//! Nothing here is ever sent anywhere.

use crate::{err, now_iso, AppState};
use serde_json::{json, Value};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
#[cfg(target_os = "linux")]
use std::time::{Duration, Instant};

const LOG: &str = "errors.jsonl";
/// Exists while the app runs, with the last buttons pressed.
const RUNNING: &str = "running.json";
const KEEP: usize = 200;
const MAX_LINE: usize = 20_000;
const TRIM_AT: u64 = 1_000_000;

/// Where a panic is written; known once the app has found its data folder.
static FOLDER: OnceLock<PathBuf> = OnceLock::new();

fn add(dir: &Path, entry: &Value) -> std::io::Result<()> {
    let path = dir.join(LOG);
    let mut f = std::fs::OpenOptions::new().create(true).append(true).open(&path)?;
    writeln!(f, "{entry}")?;
    if f.metadata()?.len() > TRIM_AT {
        trim(dir);
    }
    Ok(())
}

fn trim(dir: &Path) {
    let path = dir.join(LOG);
    let Ok(text) = std::fs::read_to_string(&path) else { return };
    let lines: Vec<&str> = text.lines().collect();
    if lines.len() > KEEP {
        let _ = std::fs::write(&path, lines[lines.len() - KEEP..].join("\n") + "\n");
    }
}

/// A person's name is often in the path to their home folder.
fn without_home(text: &str) -> String {
    match std::env::var(if cfg!(windows) { "USERPROFILE" } else { "HOME" }) {
        Ok(home) if home.len() > 1 => text.replace(&home, "~"),
        _ => text.to_string(),
    }
}

/// Changes each time the computer starts or the person logs in, where the system
/// says so: being ended by a restart or a logout is not a crash.
fn boot_id() -> Option<String> {
    let boot = std::fs::read_to_string("/proc/sys/kernel/random/boot_id").ok()?;
    Some(format!("{} {}", boot.trim(), std::env::var("XDG_SESSION_ID").unwrap_or_default()))
}

/// Writes panics to the log, as well as to the terminal as usual.
pub fn catch_panics() {
    let usual = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        if let Some(dir) = FOLDER.get() {
            let said = info.payload();
            let message = said
                .downcast_ref::<&str>()
                .map(|s| s.to_string())
                .or_else(|| said.downcast_ref::<String>().cloned())
                .unwrap_or_default();
            let place = info.location().map(|l| format!("{}:{}", l.file(), l.line())).unwrap_or_default();
            let _ = add(
                dir,
                &json!({
                    "at": now_iso(), "version": env!("CARGO_PKG_VERSION"), "kind": "desktop",
                    "what": "The desktop part of the app failed",
                    "message": without_home(&message), "stack": [without_home(&place)],
                }),
            );
        }
        usual(info);
    }));
}

/// Call once at start. Says whether the app stopped unexpectedly last time:
/// its marker is still there, and the computer has not been restarted since.
pub fn started(dir: &Path) -> bool {
    let _ = FOLDER.set(dir.to_path_buf());
    trim(dir);
    begin(dir, boot_id())
}

fn begin(dir: &Path, boot: Option<String>) -> bool {
    let marker = dir.join(RUNNING);
    let last: Option<Value> = std::fs::read_to_string(&marker).ok().map(|t| serde_json::from_str(&t).unwrap_or_default());
    let crashed = last.as_ref().is_some_and(|m| boot.is_none() || m["boot"].as_str() == boot.as_deref());
    if let (true, Some(m)) = (crashed, last) {
        let entry = json!({
            "at": now_iso(), "version": m["version"], "kind": "crash",
            "what": "The app closed unexpectedly", "message": "", "stack": [],
            "opened": m["opened"], "steps": m["steps"],
        });
        let _ = add(dir, &entry);
    }
    mark(dir, boot, json!([]), &now_iso());
    crashed
}

fn mark(dir: &Path, boot: Option<String>, steps: Value, opened: &str) {
    let m = json!({ "boot": boot, "version": env!("CARGO_PKG_VERSION"), "opened": opened, "steps": steps });
    let _ = std::fs::write(dir.join(RUNNING), m.to_string());
}

/// The app is closing as it should.
pub fn closed(dir: &Path) {
    let _ = std::fs::remove_file(dir.join(RUNNING));
}

/// The page the app is drawn in runs as a program of its own. When that stops,
/// the window goes blank: note it, and load the page again.
#[cfg(target_os = "linux")]
pub fn revive_page(window: &tauri::WebviewWindow) {
    use tauri::Manager;
    use webkit2gtk::WebViewExt;
    let app = window.app_handle().clone();
    let last = Mutex::new(None::<Instant>);
    let _ = window.with_webview(move |w| {
        w.inner().connect_web_process_terminated(move |page, reason| {
            let state = app.state::<AppState>();
            let marker = std::fs::read_to_string(state.data_dir.join(RUNNING)).unwrap_or_default();
            let m: Value = serde_json::from_str(&marker).unwrap_or_default();
            let entry = json!({
                "at": now_iso(), "version": env!("CARGO_PKG_VERSION"), "kind": "crash",
                "what": "The app window stopped working", "message": format!("{reason:?}"),
                "stack": [], "steps": m["steps"],
            });
            let _ = add(&state.data_dir, &entry);
            state.session.crashed.store(true, Ordering::Relaxed);
            // Twice within a minute: loading it again won't help.
            let Ok(mut last) = last.lock() else { return };
            if last.is_none_or(|t| t.elapsed() > Duration::from_secs(60)) {
                page.reload();
            }
            *last = Some(Instant::now());
        });
    });
}

#[derive(Default)]
pub struct Session {
    /// Something stopped without warning and the person hasn't been told yet.
    pub crashed: AtomicBool,
    /// Held while the marker is written; true once the app is closing.
    pub closing: Mutex<bool>,
    pub opened: String,
}

/// The log, and whether the app closed unexpectedly last time.
#[tauri::command]
pub async fn problem_log(state: tauri::State<'_, AppState>) -> Result<Value, String> {
    let text = std::fs::read_to_string(state.data_dir.join(LOG)).unwrap_or_default();
    let list: Vec<Value> = text.lines().filter_map(|l| serde_json::from_str(l).ok()).collect();
    Ok(json!({ "entries": list, "crashed": state.session.crashed.swap(false, Ordering::Relaxed) }))
}

#[tauri::command]
pub async fn problem_add(state: tauri::State<'_, AppState>, entry: Value) -> Result<(), String> {
    if !entry.is_object() || entry.to_string().len() > MAX_LINE {
        return Err("not a log entry".into());
    }
    add(&state.data_dir, &entry).map_err(err)
}

#[tauri::command]
pub async fn problem_clear(state: tauri::State<'_, AppState>) -> Result<(), String> {
    match std::fs::remove_file(state.data_dir.join(LOG)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(err(e)),
        _ => Ok(()),
    }
}

/// The last buttons pressed, kept in case the app stops without warning.
#[tauri::command]
pub async fn problem_steps(state: tauri::State<'_, AppState>, steps: Vec<String>) -> Result<(), String> {
    let steps: Vec<String> = steps.into_iter().rev().take(20).rev().map(|s| s.chars().take(60).collect()).collect();
    let closing = state.session.closing.lock().map_err(err)?;
    if !*closing {
        mark(&state.data_dir, boot_id(), json!(steps), &state.session.opened);
    }
    Ok(())
}

/// The project's page, as in src/core/constants.ts.
pub const PROJECT_PAGE: &str = "https://github.com/trapperflamingo/wunderlab";

fn is_project_page(url: &str) -> bool {
    let Some(rest) = url.strip_prefix(PROJECT_PAGE) else { return false };
    let path = rest.split('?').next().unwrap_or("").to_ascii_lowercase();
    (rest.is_empty() || rest.starts_with('/')) && !path.contains("..") && !path.contains("%2e") && !path.contains('\\')
}

/// Opens a page of the project in the browser, and nothing else.
#[tauri::command]
pub async fn open_project(app: tauri::AppHandle, url: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    if !is_project_page(&url) {
        return Err("not the project's page".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(err)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("wl-problems-{}", crate::random_hex(6)));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }
    fn log(dir: &Path) -> Vec<Value> {
        let text = std::fs::read_to_string(dir.join(LOG)).unwrap_or_default();
        text.lines().map(|l| serde_json::from_str(l).unwrap()).collect()
    }

    #[test]
    fn an_unexpected_close_is_noticed_with_the_last_steps() {
        let dir = folder();
        let boot = || Some("boot-1".to_string());
        assert!(!begin(&dir, boot()), "first start");
        mark(&dir, boot(), json!(["nav genealogy", "open-batch-detail"]), "x");
        assert!(begin(&dir, boot()));
        assert_eq!(log(&dir)[0]["kind"], "crash");
        assert_eq!(log(&dir)[0]["steps"][1], "open-batch-detail");
        // Closed as it should be: nothing to report.
        closed(&dir);
        assert!(!begin(&dir, boot()));
        // The computer was switched off or restarted: not the app's doing.
        assert!(!begin(&dir, Some("boot-2".into())));
        assert_eq!(log(&dir).len(), 1);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn only_the_projects_pages_can_be_opened() {
        for ok in ["", "/", "/issues/new?labels=bug&body=a..b", "/blob/main/LICENSE"] {
            assert!(is_project_page(&format!("{PROJECT_PAGE}{ok}")), "{ok}");
        }
        for bad in ["-evil", ".evil.example/", "/../../other/repo", "/%2e%2e/%2E%2E/other", "@evil.example"] {
            assert!(!is_project_page(&format!("{PROJECT_PAGE}{bad}")), "{bad}");
        }
        assert!(!is_project_page("file:///etc/passwd") && !is_project_page("http://github.com/trapperflamingo/wunderlab"));
        // The same address in the app itself.
        assert!(include_str!("../../src/core/constants.ts").contains(&format!("'{PROJECT_PAGE}'")));
    }

    #[test]
    fn only_the_newest_entries_are_kept() {
        let dir = folder();
        for n in 0..KEEP + 50 {
            add(&dir, &json!({ "n": n })).unwrap();
        }
        trim(&dir);
        assert_eq!(log(&dir).len(), KEEP);
        assert_eq!(log(&dir)[0]["n"], 50);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
