//! Photos, exports and automatic backups on disk.
//!
//! The web view never names an arbitrary path. Photos live in the app's own
//! folder; exports go where the person picks in a save dialog; backups go to
//! the default folder or one the person picked.

use std::collections::HashSet;
use crate::{err, AppState};
use base64::Engine;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use tauri::http::{Response, StatusCode};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

pub(crate) fn safe_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 120
        && name.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
        && !name.starts_with('.')
}

/// Named from a hash of the id, so different ids never share a file. Saved labs
/// hold these names: they must never come out differently.
fn photo_name(id: &str, ext: &str) -> String {
    use sha2::{Digest, Sha256};
    format!("p{}.{ext}", &hex::encode(Sha256::digest(id.as_bytes()))[..32])
}

/// Saves a photo sent as a data: URL. Returns the stored file name.
#[tauri::command]
pub async fn save_photo(state: tauri::State<'_, AppState>, id: String, data_url: String) -> Result<String, String> {
    let (head, b64) = data_url.split_once(',').ok_or("not a data URL")?;
    let ext = match head {
        h if h.starts_with("data:image/jpeg") => "jpg",
        h if h.starts_with("data:image/png") => "png",
        h if h.starts_with("data:image/webp") => "webp",
        h if h.starts_with("data:image/gif") => "gif",
        _ => return Err("unsupported image type".into()),
    };
    let bytes = base64::engine::general_purpose::STANDARD.decode(b64).map_err(err)?;
    if id.is_empty() {
        return Err("bad photo id".into());
    }
    let name = photo_name(&id, ext);
    write_whole(&state.data_dir.join("photos").join(&name), &bytes)?;
    Ok(name)
}

/// Answers wlphoto://localhost/<file> requests from the app's own web view.
pub fn serve_photo(data_dir: &Path, path: &str) -> Response<Vec<u8>> {
    let name = path.trim_start_matches('/');
    let found = if safe_name(name) { std::fs::read(data_dir.join("photos").join(name)).ok() } else { None };
    match found {
        Some(bytes) => {
            let kind = match name.rsplit('.').next() {
                Some("png") => "image/png",
                Some("webp") => "image/webp",
                Some("gif") => "image/gif",
                _ => "image/jpeg",
            };
            Response::builder()
                .header("Content-Type", kind)
                .header("Access-Control-Allow-Origin", "*")
                .body(bytes)
                .unwrap()
        }
        None => Response::builder().status(StatusCode::NOT_FOUND).body(Vec::new()).unwrap(),
    }
}

/// Native save dialog for an export. Resolves to the saved path, or None.
#[tauri::command]
pub async fn save_export(app: tauri::AppHandle, suggested_name: String, text: String) -> Result<Option<String>, String> {
    let (label, ext) = if suggested_name.ends_with(".txt") { ("Text file", "txt") } else { ("WunderLab backup", "json") };
    let picked = app
        .dialog()
        .file()
        .set_file_name(&suggested_name)
        .add_filter(label, &[ext])
        .blocking_save_file();
    let Some(fp) = picked else { return Ok(None) };
    let mut path = fp.into_path().map_err(err)?;
    if path.extension().is_none() {
        path.set_extension(ext);
    }
    write_whole(&path, text.as_bytes())?;
    Ok(Some(path.display().to_string()))
}

/// Saves a spreadsheet the person exports, through a save dialog. The data
/// arrives as base64 so binary files (Excel) pass through intact.
#[tauri::command]
pub async fn save_sheet(app: tauri::AppHandle, suggested_name: String, data_b64: String, kind: String) -> Result<Option<String>, String> {
    use base64::Engine;
    let (label, ext) = match kind.as_str() {
        "xlsx" => ("Excel workbook", "xlsx"),
        "csv" => ("CSV table", "csv"),
        _ => return Err("unknown file type".into()),
    };
    let bytes = base64::engine::general_purpose::STANDARD.decode(data_b64.as_bytes()).map_err(err)?;
    let picked = app
        .dialog()
        .file()
        .set_file_name(&suggested_name)
        .add_filter(label, &[ext])
        .blocking_save_file();
    let Some(fp) = picked else { return Ok(None) };
    let mut path = fp.into_path().map_err(err)?;
    if path.extension().map(|e| e.to_string_lossy().to_lowercase()) != Some(ext.to_string()) {
        path.set_extension(ext);
    }
    write_whole(&path, &bytes)?;
    Ok(Some(path.display().to_string()))
}

// ---- automatic backups

fn allowed_folders(state: &AppState) -> Result<Vec<PathBuf>, String> {
    let s = state.store.lock().map_err(err)?;
    let mut out = vec![state.data_dir.join("backups")];
    if let Some(list) = s.meta("backup_folders").map_err(err)? {
        let extra: Vec<String> = serde_json::from_str(&list).unwrap_or_default();
        out.extend(extra.into_iter().map(PathBuf::from));
    }
    Ok(out)
}

/// '' means the default folder. Any other folder must have been picked here.
fn resolve_folder(state: &AppState, folder: &str) -> Result<PathBuf, String> {
    let allowed = allowed_folders(state)?;
    if folder.is_empty() {
        return Ok(allowed[0].clone());
    }
    let want = PathBuf::from(folder);
    if allowed.contains(&want) {
        Ok(want)
    } else {
        Err("That backup folder was not chosen in this app.".into())
    }
}

fn is_backup_file(name: &str) -> bool {
    safe_name(name) && name.starts_with("wunderlab-auto-") && name.ends_with(".json")
}

#[tauri::command]
pub async fn backup_dir(state: tauri::State<'_, AppState>, folder: String) -> Result<String, String> {
    Ok(resolve_folder(&state, &folder)?.display().to_string())
}

fn list_in(dir: &Path) -> Vec<Value> {
    let mut out: Vec<Value> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            if !is_backup_file(&name) {
                return None;
            }
            let meta = e.metadata().ok()?;
            let modified = meta
                .modified()
                .ok()
                .and_then(|m| m.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            Some(json!({ "path": e.path().display().to_string(), "name": name, "size": meta.len(), "modified_ms": modified }))
        })
        .collect();
    out.sort_by_key(|v| std::cmp::Reverse(v["modified_ms"].as_u64().unwrap_or(0)));
    out
}

/// Full-size photos are kept once, in this folder beside the backup files that
/// name them, rather than inside every backup.
const BACKUP_PHOTOS: &str = "wunderlab-photos";

/// Writes a file under a temporary name first, so a full disk or a crash
/// never leaves half a file under the real name.
fn write_whole(path: &Path, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    let part = path.with_extension(format!("{}.part", crate::random_hex(3)));
    // On the disk itself before it takes the name, in case the power goes.
    let written = std::fs::File::create(&part).and_then(|mut f| f.write_all(bytes).and_then(|_| f.sync_all()));
    written.and_then(|_| std::fs::rename(&part, path)).map_err(|e| {
        let _ = std::fs::remove_file(&part);
        err(e)
    })
}

/// Copies the photos in use that `to` doesn't have yet. Of two different ones
/// the larger stays: the other is a small preview, or was cut short.
fn copy_photos(from: &Path, to: &Path, in_use: &HashSet<String>) -> Result<(), String> {
    std::fs::create_dir_all(to).map_err(err)?;
    for name in in_use.iter().filter(|n| safe_name(n)) {
        let Ok(have) = std::fs::metadata(from.join(name)) else { continue };
        if std::fs::metadata(to.join(name)).is_ok_and(|m| m.len() >= have.len()) {
            continue;
        }
        write_whole(&to.join(name), &std::fs::read(from.join(name)).map_err(err)?)?;
    }
    Ok(())
}

/// When a backup was made, by its name: wunderlab-auto-2026-12-31-094500-manual.json.
/// File times change when a folder is copied or synced.
fn made(name: &str) -> &str {
    name.get(15..32).unwrap_or_default()
}

/// The backups to remove now that `new` is written: the oldest beyond `keep`,
/// counting safety backups (before a restore) apart, so they don't push out the
/// others. Never `new` itself, and at most two at a time, so picking a folder
/// that holds more doesn't clear it out. One dated after `new` was made with a
/// wrong clock and counts as the oldest.
fn too_many(names: Vec<String>, new: &str, keep: usize) -> Vec<String> {
    let safety = |n: &str| n.contains("-before-");
    let mut others: Vec<String> = names.into_iter().filter(|n| n != new && safety(n) == safety(new)).collect();
    others.sort_by_key(|n| (made(n) <= made(new), made(n).to_string()));
    let extra = (others.len() + 1).saturating_sub(keep.max(1)).min(2);
    others.truncate(extra);
    others
}

/// Removes backed-up photos that none of the remaining backups name. If a
/// backup can't be read, everything stays.
fn prune_backup_photos(dir: &Path) {
    let photos = dir.join(BACKUP_PHOTOS);
    let mut unused: HashSet<String> = std::fs::read_dir(&photos)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.file_name().to_string_lossy().to_string())
        .filter(|n| safe_name(n))
        .collect();
    for b in list_in(dir) {
        let Some(text) = b["path"].as_str().and_then(|p| std::fs::read_to_string(p).ok()) else { return };
        unused.retain(|n| !text.contains(n.as_str()));
    }
    for n in unused {
        let _ = std::fs::remove_file(photos.join(n));
    }
}

/// Before a restore: brings back photo files this computer no longer has from
/// the backup folders. Returns the names that were not found anywhere.
#[tauri::command]
pub async fn restore_photo_files(state: tauri::State<'_, AppState>, names: Vec<String>) -> Result<Vec<String>, String> {
    let here = state.data_dir.join("photos");
    let folders: Vec<PathBuf> = allowed_folders(&state)?.iter().map(|f| f.join(BACKUP_PHOTOS)).collect();
    Ok(bring_photos(&here, &folders, names))
}

fn bring_photos(here: &Path, folders: &[PathBuf], names: Vec<String>) -> Vec<String> {
    names
        .into_iter()
        .filter(|name| {
            if !safe_name(name) {
                return true;
            }
            // The largest there is: after a restore without them, this computer has small previews.
            let size = |p: &Path| std::fs::metadata(p).map_or(0, |m| m.len());
            let have = size(&here.join(name));
            let best = folders.iter().map(|f| f.join(name)).max_by_key(|p| size(p)).filter(|p| size(p) > have);
            let brought = best.is_some_and(|p| std::fs::read(p).is_ok_and(|b| write_whole(&here.join(name), &b).is_ok()));
            have == 0 && !brought
        })
        .collect()
}

#[tauri::command]
pub async fn backup_write(state: tauri::State<'_, AppState>, folder: String, name: String, text: String, keep: usize) -> Result<String, String> {
    if !is_backup_file(&name) {
        return Err("bad backup name".into());
    }
    let dir = resolve_folder(&state, &folder)?;
    std::fs::create_dir_all(&dir).map_err(err)?;
    // Photos first, so a finished backup never names a picture that isn't there.
    // If the list can't be read, the records are still worth saving.
    let in_use = state.store.lock().map_err(err)?.photo_files_in_use();
    if let Ok(in_use) = &in_use {
        copy_photos(&state.data_dir.join("photos"), &dir.join(BACKUP_PHOTOS), in_use)?;
    }
    let path = dir.join(&name);
    write_whole(&path, text.as_bytes())?;
    // After damage to the lab, every backup is kept until the person has dealt with it.
    let mut removed = false;
    if in_use.is_ok() && !damaged(&state)? {
        let names = list_in(&dir).iter().filter_map(|b| b["name"].as_str().map(String::from)).collect();
        for old in too_many(names, &name, keep) {
            removed |= std::fs::remove_file(dir.join(old)).is_ok();
        }
    }
    if removed {
        prune_backup_photos(&dir);
    }
    Ok(path.display().to_string())
}

#[tauri::command]
pub async fn backup_list(state: tauri::State<'_, AppState>, folder: String) -> Result<Vec<Value>, String> {
    Ok(list_in(&resolve_folder(&state, &folder)?))
}

#[tauri::command]
pub async fn backup_read(state: tauri::State<'_, AppState>, path: String) -> Result<String, String> {
    let p = PathBuf::from(&path);
    let name = p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let parent = p.parent().map(Path::to_path_buf).unwrap_or_default();
    if !is_backup_file(&name) || !allowed_folders(&state)?.contains(&parent) {
        return Err("That file is not one of this app's backups.".into());
    }
    std::fs::read_to_string(p).map_err(err)
}

#[tauri::command]
pub async fn pick_backup_folder(app: tauri::AppHandle, state: tauri::State<'_, AppState>) -> Result<Option<String>, String> {
    let Some(fp) = app.dialog().file().blocking_pick_folder() else { return Ok(None) };
    let path = fp.into_path().map_err(err)?.display().to_string();
    let s = state.store.lock().map_err(err)?;
    let mut list: Vec<String> = s.meta("backup_folders").map_err(err)?.and_then(|l| serde_json::from_str(&l).ok()).unwrap_or_default();
    if !list.contains(&path) {
        list.push(path.clone());
        s.set_meta("backup_folders", &serde_json::to_string(&list).map_err(err)?).map_err(err)?;
    }
    Ok(Some(path))
}

#[tauri::command]
pub async fn open_backup_folder(app: tauri::AppHandle, state: tauri::State<'_, AppState>, folder: String) -> Result<(), String> {
    let dir = resolve_folder(&state, &folder)?;
    app.opener().open_path(dir.display().to_string(), None::<&str>).map_err(err)
}

/// Removes photo files that no photo (and no restorable deleted photo) uses.
/// Files changed in the last day are left alone: a phone may have sent the
/// file just before its record.
pub fn remove_unused_photos(dir: &Path, in_use: &HashSet<String>, min_age: std::time::Duration) -> usize {
    let Ok(entries) = std::fs::read_dir(dir) else { return 0 };
    let now = std::time::SystemTime::now();
    let mut removed = 0;
    for e in entries.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if !safe_name(&name) || in_use.contains(&name) {
            continue;
        }
        let old_enough = e
            .metadata()
            .and_then(|m| m.modified())
            .map(|t| now.duration_since(t).unwrap_or_default() >= min_age)
            .unwrap_or(false);
        if old_enough && std::fs::remove_file(e.path()).is_ok() {
            removed += 1;
        }
    }
    removed
}

/// Was the lab's file damaged, with nothing restored yet?
fn damaged(state: &AppState) -> Result<bool, String> {
    Ok(state.store.lock().map_err(err)?.meta("damaged").map_err(err)?.is_some())
}

#[tauri::command]
pub async fn clean_photo_files(state: tauri::State<'_, AppState>) -> Result<usize, String> {
    if state.unreadable.is_some() || damaged(&state)? {
        return Ok(0); // the photos belong to the lab that couldn't be read
    }
    let in_use = state.store.lock().map_err(err)?.photo_files_in_use().map_err(err)?;
    Ok(remove_unused_photos(&state.data_dir.join("photos"), &in_use, std::time::Duration::from_secs(24 * 3600)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn photo_names_stay_the_same_across_versions() {
        assert_eq!(photo_name("pho_1", "jpg"), "paa09269960144f45a2f5dfcc4e8bc1c2.jpg");
    }

    #[test]
    fn old_backups_go_two_at_a_time_and_never_the_new_one() {
        let b = |stamp: &str, why: &str| format!("wunderlab-auto-{stamp}{why}.json");
        let days = |n: usize| (1..=n).map(|d| b(&format!("2026-11-{d:02}-090000"), "")).collect::<Vec<_>>();
        let new = b("2026-12-31-090000", "");
        let all = |mut v: Vec<String>| { v.push(new.clone()); v };
        assert!(too_many(all(days(9)), &new, 10).is_empty());
        assert_eq!(too_many(all(days(10)), &new, 10), [b("2026-11-01-090000", "")]);
        // A folder picked again with 30 in it keeps nearly all of them.
        assert_eq!(too_many(all(days(30)), &new, 10), [b("2026-11-01-090000", ""), b("2026-11-02-090000", "")]);
        // Safety backups have their own count.
        let safe = b("2026-12-31-100000", "-before-restore");
        let mut with_safe = days(10);
        with_safe.push(safe.clone());
        assert!(too_many(with_safe, &safe, 10).is_empty());
        // Ten made while the clock was a year ahead: they go first, not the new one.
        let ahead: Vec<String> = (1..=10).map(|d| b(&format!("2027-12-{d:02}-090000"), "")).collect();
        let gone = too_many(all(ahead), &new, 10);
        assert_eq!(gone, [b("2027-12-01-090000", "")]);
    }

    #[test]
    fn a_small_preview_never_replaces_the_full_photo() {
        let root = std::env::temp_dir().join(format!("wl-preview-{}", crate::random_hex(6)));
        let (here, there) = (root.join("photos"), root.join("usb"));
        for d in [&here, &there] { std::fs::create_dir_all(d).unwrap(); }
        let used = HashSet::from(["pa.jpg".to_string()]);
        // Restored before the folder was known, so this computer has the preview only.
        std::fs::write(here.join("pa.jpg"), [1u8; 9]).unwrap();
        std::fs::write(there.join("pa.jpg"), [2u8; 300]).unwrap();
        copy_photos(&here, &there, &used).unwrap();
        assert_eq!(std::fs::read(there.join("pa.jpg")).unwrap().len(), 300);
        // Picking the folder brings the full one back.
        assert!(bring_photos(&here, std::slice::from_ref(&there), vec!["pa.jpg".into()]).is_empty());
        assert_eq!(std::fs::read(here.join("pa.jpg")).unwrap().len(), 300);
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn backups_keep_each_photo_once_and_bring_it_back() {
        let root = std::env::temp_dir().join(format!("wl-backup-{}", crate::random_hex(6)));
        let (photos, dir) = (root.join("photos"), root.join("backups"));
        let kept = dir.join(BACKUP_PHOTOS);
        std::fs::create_dir_all(&photos).unwrap();
        for n in ["pa.jpg", "pb.jpg", "punused.jpg"] {
            std::fs::write(photos.join(n), n).unwrap();
        }
        let used: HashSet<String> = ["pa.jpg", "pb.jpg", "pmissing.jpg", "../x"].iter().map(|s| s.to_string()).collect();
        copy_photos(&photos, &kept, &used).unwrap();
        assert!(kept.join("pa.jpg").exists() && kept.join("pb.jpg").exists() && !kept.join("punused.jpg").exists());
        // Only what a remaining backup names is kept.
        std::fs::write(dir.join("wunderlab-auto-1.json"), "wlphoto://localhost/pa.jpg").unwrap();
        prune_backup_photos(&dir);
        assert!(kept.join("pa.jpg").exists() && !kept.join("pb.jpg").exists());
        // A lost photo comes back; one in no backup is reported.
        std::fs::remove_file(photos.join("pa.jpg")).unwrap();
        let names = ["pa.jpg", "pb.jpg", "pnowhere.jpg", "../x"].iter().map(|s| s.to_string()).collect();
        assert_eq!(bring_photos(&photos, &[root.join("none"), kept], names), ["pnowhere.jpg", "../x"]);
        assert_eq!(std::fs::read(photos.join("pa.jpg")).unwrap(), b"pa.jpg");
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn unused_photo_files_are_removed_and_used_ones_kept() {
        let dir = std::env::temp_dir().join(format!("wl-photos-{}", crate::random_hex(6)));
        std::fs::create_dir_all(&dir).unwrap();
        for n in ["pkeep.jpg", "pgone.jpg", "ptrash.jpg"] {
            std::fs::write(dir.join(n), b"x").unwrap();
        }
        let used: HashSet<String> = ["pkeep.jpg", "ptrash.jpg"].iter().map(|s| s.to_string()).collect();
        // Too new: nothing goes.
        assert_eq!(remove_unused_photos(&dir, &used, std::time::Duration::from_secs(3600)), 0);
        assert_eq!(remove_unused_photos(&dir, &used, std::time::Duration::ZERO), 1);
        assert!(dir.join("pkeep.jpg").exists() && dir.join("ptrash.jpg").exists() && !dir.join("pgone.jpg").exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
