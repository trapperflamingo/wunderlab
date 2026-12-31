//! Closing without losing what is still being saved. The window is asked to
//! finish first, and closes the app itself when it has. If the window doesn't
//! answer (it may have stopped working), the app closes anyway.

use crate::AppState;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

#[derive(Default)]
pub struct Closing {
    asked: AtomicBool,
    answered: AtomicBool,
    /// Asked before, and still saving: the next time, close at once.
    again: AtomicBool,
}

/// The person closed the window: wait as long as the window says it needs.
/// Closing it again after a few seconds closes at once.
pub fn ask(app: &AppHandle) {
    let state = app.state::<AppState>();
    if state.closing.again.load(Ordering::SeqCst) {
        app.exit(0);
        return;
    }
    if state.closing.asked.swap(true, Ordering::SeqCst) {
        return;
    }
    state.closing.answered.store(false, Ordering::SeqCst);
    let _ = app.emit("closing", ());
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(4)).await;
        let closing = &app.state::<AppState>().closing;
        if closing.answered.load(Ordering::SeqCst) {
            closing.asked.store(false, Ordering::SeqCst);
            closing.again.store(true, Ordering::SeqCst);
        } else {
            app.exit(0);
        }
    });
}

/// The system wants the app to stop, at logout say: it won't wait long.
pub async fn hurry(app: &AppHandle) {
    let _ = app.emit("closing", ());
    tokio::time::sleep(Duration::from_secs(4)).await;
    app.exit(0);
}

#[tauri::command]
pub async fn closing_heard(state: tauri::State<'_, AppState>) -> Result<(), String> {
    state.closing.answered.store(true, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
pub async fn close_now(app: AppHandle) -> Result<(), String> {
    app.exit(0);
    Ok(())
}
