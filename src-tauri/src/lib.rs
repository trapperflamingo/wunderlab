//! WunderLab desktop app: keeps lab data on this computer and offers it to
//! paired devices over the local network.

mod closing;
mod files;
mod identity;
mod listen;
mod problems;
mod store;
mod sync;
mod updates;

use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use store::{valid_store, Store};
use tauri::Manager;

pub type SharedStore = Arc<Mutex<Store>>;

pub struct AppState {
    pub store: SharedStore,
    pub data_dir: PathBuf,
    pub sync: Mutex<sync::SyncServer>,
    pub session: problems::Session,
    pub closing: closing::Closing,
    /// Why the lab couldn't be read, if it couldn't. Nothing is saved then.
    pub unreadable: Option<String>,
}

pub fn random_hex(bytes: usize) -> String {
    use rand::TryRng;
    let mut b = vec![0u8; bytes];
    // Straight from the system. Without it nothing secret can be made, so stop.
    rand::rngs::SysRng.try_fill_bytes(&mut b).expect("the system gave no random numbers");
    hex::encode(b)
}

/// Current time as an ISO 8601 UTC string, like JavaScript's toISOString().
pub fn now_iso() -> String {
    iso_in(0)
}

/// The time this many seconds from now.
pub fn iso_in(seconds: u64) -> String {
    let d = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default() + std::time::Duration::from_secs(seconds);
    let secs = d.as_secs() as i64;
    let (days, rem) = (secs.div_euclid(86400), secs.rem_euclid(86400));
    // Civil date from days since 1970-01-01 (Howard Hinnant's algorithm).
    let z = days + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + if month <= 2 { 1 } else { 0 };
    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}.{:03}Z",
        year, month, day, rem / 3600, (rem % 3600) / 60, rem % 60, d.subsec_millis()
    )
}

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn check_store(store: &str) -> Result<(), String> {
    if valid_store(store) { Ok(()) } else { Err(format!("unknown store {store}")) }
}

// Commands are async so they run off the window's thread.

#[tauri::command]
async fn load_all(state: tauri::State<'_, AppState>) -> Result<Value, String> {
    if let Some(why) = &state.unreadable {
        return Err(why.clone());
    }
    let s = state.store.lock().map_err(err)?;
    let (stores, kv) = s.load_all().map_err(err)?;
    Ok(json!({ "stores": stores, "kv": kv, "lab_id": s.meta("lab_id").map_err(err)?, "damaged": s.meta("damaged").map_err(err)? }))
}

/// A restore that replaces the lab: all of it, or nothing.
#[tauri::command]
async fn replace_all(state: tauri::State<'_, AppState>, stores: serde_json::Map<String, Value>) -> Result<(), String> {
    for store in stores.keys() {
        check_store(store)?;
    }
    state.store.lock().map_err(err)?.replace_all(&stores, &now_iso()).map_err(err)
}

/// The person starts afresh after the lab's file was damaged.
#[tauri::command]
async fn damage_done(state: tauri::State<'_, AppState>) -> Result<(), String> {
    state.store.lock().map_err(err)?.clear_meta("damaged").map_err(err)
}

#[tauri::command]
async fn put_records(state: tauri::State<'_, AppState>, store: String, records: Vec<Value>) -> Result<(), String> {
    check_store(&store)?;
    let mut s = state.store.lock().map_err(err)?;
    s.atomic(|s| {
        for r in &records {
            s.put(&store, r)?;
        }
        Ok(())
    })
    .map_err(err)
}

#[tauri::command]
async fn delete_record(state: tauri::State<'_, AppState>, store: String, id: String) -> Result<(), String> {
    check_store(&store)?;
    state.store.lock().map_err(err)?.delete(&store, &id, &now_iso()).map_err(err)
}

#[tauri::command]
async fn clear_stores(state: tauri::State<'_, AppState>, stores: Vec<String>) -> Result<(), String> {
    for store in &stores {
        check_store(store)?;
    }
    let mut s = state.store.lock().map_err(err)?;
    let now = now_iso();
    s.atomic(|s| {
        for store in &stores {
            for id in s.ids(store)? {
                s.delete(store, &id, &now)?;
            }
        }
        Ok(())
    })
    .map_err(err)
}

#[tauri::command]
async fn set_kv(state: tauri::State<'_, AppState>, key: String, value: Option<String>) -> Result<(), String> {
    state.store.lock().map_err(err)?.set_kv(&key, value.as_deref()).map_err(err)
}

pub fn run() {
    problems::catch_panics();
    tauri::Builder::default()
        // First, so a second start stops before it opens the lab: two windows
        // would each hold their own copy and overwrite the other's changes.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .register_uri_scheme_protocol("wlphoto", |ctx, request| {
            let state = ctx.app_handle().state::<AppState>();
            files::serve_photo(&state.data_dir, request.uri().path())
        })
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(data_dir.join("photos"))?;
            // Other people with an account on this computer have no business here.
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = std::fs::set_permissions(&data_dir, std::fs::Permissions::from_mode(0o700));
            }
            std::fs::create_dir_all(data_dir.join("backups"))?;
            if !only_one(&data_dir) {
                eprintln!("WunderLab is already open.");
                std::process::exit(0);
            }
            let session = problems::Session {
                crashed: problems::started(&data_dir).into(),
                opened: now_iso(),
                ..Default::default()
            };
            let opened = store::open_or_put_aside(&data_dir.join("wunderlab.db"))?;
            app.manage(AppState {
                store: Arc::new(Mutex::new(opened.store)),
                data_dir,
                sync: Mutex::new(sync::SyncServer::default()),
                session,
                closing: closing::Closing::default(),
                unreadable: opened.unreadable,
            });
            close_when_asked(app.handle().clone());
            #[cfg(target_os = "linux")]
            if let Some(w) = app.get_webview_window("main") {
                problems::revive_page(&w);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                closing::ask(window.app_handle());
            }
        })
        .invoke_handler(tauri::generate_handler![
            load_all,
            replace_all,
            damage_done,
            closing::closing_heard,
            closing::close_now,
            put_records,
            delete_record,
            clear_stores,
            set_kv,
            files::save_photo,
            files::clean_photo_files,
            files::save_sheet,
            files::save_export,
            files::backup_dir,
            files::backup_write,
            files::backup_list,
            files::backup_read,
            files::restore_photo_files,
            files::pick_backup_folder,
            files::open_backup_folder,
            problems::problem_log,
            problems::problem_add,
            problems::problem_clear,
            problems::problem_steps,
            problems::open_project,
            sync::sync_status,
            sync::sync_start,
            sync::sync_stop,
            sync::sync_new_code,
            sync::sync_remove_device,
            updates::newest_version,
        ])
        .build(tauri::generate_context!())
        .expect("error while starting WunderLab")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                let state = app.state::<AppState>();
                if let Ok(mut closing) = state.session.closing.lock() {
                    *closing = true;
                }
                problems::closed(&state.data_dir);
            }
        });
}

/// Whether this is the only WunderLab using the lab. The single-instance plugin
/// sees to that, but needs a session bus; this also works without one. The
/// system lets go of the lock when the app ends, however it ends.
fn only_one(data_dir: &std::path::Path) -> bool {
    let Ok(file) = std::fs::File::create(data_dir.join("in-use.lock")) else { return true };
    // One that is just closing gets a moment.
    for _ in 0..20 {
        match file.try_lock() {
            Err(std::fs::TryLockError::WouldBlock) => std::thread::sleep(std::time::Duration::from_millis(200)),
            _ => {
                // Held until the app ends. A disk that can't lock is left at that.
                std::mem::forget(file);
                return true;
            }
        }
    }
    false
}

/// Logging out or shutting down asks programs to stop. Close properly then, so
/// it isn't taken for a crash.
fn close_when_asked(app: tauri::AppHandle) {
    #[cfg(unix)]
    use tokio::signal::unix::{signal, SignalKind};
    #[cfg(unix)]
    for kind in [SignalKind::terminate(), SignalKind::hangup(), SignalKind::interrupt()] {
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            if let Ok(mut asked) = signal(kind) {
                asked.recv().await;
                closing::hurry(&app).await;
            }
        });
    }
    #[cfg(not(unix))]
    let _ = app;
}
