//! Lab records kept in a SQLite file in the app's data folder.
//!
//! Every change gets an increasing sequence number so other devices can ask
//! for "everything since N". Deletions leave a tombstone so they travel too.
//! When the same record changes in two places, the newer `updated_at` wins.

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::{Map, Value};
use std::path::Path;

/// Record stores the app uses. Anything else is refused.
pub const STORES: &[&str] = &[
    "strains", "inventory_items", "batches", "harvests", "notes", "photos", "tasks", "cultures", "recipes",
    "stock_log", "trash", "lab_lists",
];

pub fn valid_store(s: &str) -> bool {
    STORES.contains(&s)
}

pub struct Store {
    conn: Connection,
}

#[derive(Serialize)]
pub struct Change {
    pub store: String,
    pub id: String,
    /// The record, or null when it was deleted.
    pub record: Option<Value>,
    pub updated_at: String,
    pub seq: i64,
}

/// Edit times must look exactly like JavaScript's toISOString(), so that
/// comparing them as text orders them correctly.
pub fn valid_stamp(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 24
        && b.iter().enumerate().all(|(i, c)| match i {
            4 | 7 => *c == b'-',
            10 => *c == b'T',
            13 | 16 => *c == b':',
            19 => *c == b'.',
            23 => *c == b'Z',
            _ => c.is_ascii_digit(),
        })
}

fn updated_at_of(v: &Value) -> String {
    v.get("updated_at").and_then(|x| x.as_str()).unwrap_or("").to_string()
}

/// What opening the lab's file came to.
pub struct Opened {
    pub store: Store,
    /// The file couldn't be read, but isn't damaged (no permission, say, or made
    /// by a newer version): why. Nothing may be saved then.
    pub unreadable: Option<String>,
}

fn is_damage(e: &rusqlite::Error) -> bool {
    use rusqlite::ErrorCode::{DatabaseCorrupt, NotADatabase};
    matches!(e.sqlite_error_code(), Some(DatabaseCorrupt | NotADatabase))
}

/// Opens the lab, and reads it all once to be sure it can be. A damaged file is
/// put aside, never deleted, and a new one started; the name of the old one is
/// kept under "damaged" until a backup is restored or the person starts afresh.
pub fn open_or_put_aside(path: &Path) -> rusqlite::Result<Opened> {
    let tried = Store::open(path).and_then(|s| s.load_all().map(|_| s));
    match tried {
        Ok(store) => Ok(Opened { store, unreadable: None }),
        Err(e) if is_damage(&e) => {
            let stamp: String = crate::now_iso().chars().filter(|c| c.is_ascii_digit()).take(14).collect();
            let aside = format!("wunderlab-damaged-{stamp}.db");
            let part = |ext: &str| std::path::PathBuf::from(format!("{}{ext}", path.display()));
            if std::fs::rename(path, path.with_file_name(&aside)).is_err() {
                return Ok(Opened { store: Store::open(Path::new(":memory:"))?, unreadable: Some(e.to_string()) });
            }
            for ext in ["-wal", "-shm"] {
                let _ = std::fs::rename(part(ext), path.with_file_name(format!("{aside}{ext}")));
            }
            let store = Store::open(path)?;
            store.set_meta("damaged", &aside)?;
            Ok(Opened { store, unreadable: None })
        }
        Err(e) => Ok(Opened { store: Store::open(Path::new(":memory:"))?, unreadable: Some(e.to_string()) }),
    }
}

impl Store {
    pub fn open(path: &Path) -> rusqlite::Result<Store> {
        let conn = Connection::open(path)?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        let s = Store { conn };
        s.migrate()?;
        Ok(s)
    }

    /// Numbered schema upgrades. Each runs once, inside a transaction.
    fn migrate(&self) -> rusqlite::Result<()> {
        let version: i64 = self.conn.pragma_query_value(None, "user_version", |r| r.get(0))?;
        if version > 1 {
            return Err(rusqlite::Error::InvalidParameterName("the lab was saved by a newer version of the app".into()));
        }
        if version < 1 {
            self.conn.execute_batch(
                "BEGIN;
                 CREATE TABLE records (store TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL,
                   updated_at TEXT NOT NULL DEFAULT '', seq INTEGER NOT NULL, PRIMARY KEY (store, id));
                 CREATE TABLE tombstones (store TEXT NOT NULL, id TEXT NOT NULL, deleted_at TEXT NOT NULL,
                   seq INTEGER NOT NULL, PRIMARY KEY (store, id));
                 CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
                 CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
                 CREATE TABLE devices (token_hash TEXT PRIMARY KEY, name TEXT NOT NULL, paired_at TEXT NOT NULL,
                   last_seen TEXT);
                 CREATE INDEX records_seq ON records(seq);
                 CREATE INDEX tombstones_seq ON tombstones(seq);
                 PRAGMA user_version = 1;
                 COMMIT;",
            )?;
        }
        if self.meta("lab_id")?.is_none() {
            self.set_meta("lab_id", &crate::random_hex(12))?;
        }
        Ok(())
    }

    /// Runs `f` as one transaction: all of it is saved, or none of it.
    pub fn atomic<T>(&mut self, f: impl FnOnce(&mut Store) -> rusqlite::Result<T>) -> rusqlite::Result<T> {
        self.conn.execute_batch("BEGIN IMMEDIATE")?;
        match f(self) {
            Ok(v) => {
                self.conn.execute_batch("COMMIT")?;
                Ok(v)
            }
            Err(e) => {
                let _ = self.conn.execute_batch("ROLLBACK");
                Err(e)
            }
        }
    }

    pub fn meta(&self, key: &str) -> rusqlite::Result<Option<String>> {
        self.conn.query_row("SELECT value FROM meta WHERE key = ?1", [key], |r| r.get(0)).optional()
    }

    pub fn set_meta(&self, key: &str, value: &str) -> rusqlite::Result<()> {
        self.conn.execute("INSERT INTO meta(key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2", [key, value])?;
        Ok(())
    }

    pub fn clear_meta(&self, key: &str) -> rusqlite::Result<()> {
        self.conn.execute("DELETE FROM meta WHERE key = ?1", [key])?;
        Ok(())
    }

    /// Replaces everything in the lab with these records, or changes nothing.
    pub fn replace_all(&mut self, stores: &Map<String, Value>, now: &str) -> rusqlite::Result<()> {
        self.atomic(|s| {
            for store in STORES {
                let list = stores.get(*store).and_then(|l| l.as_array()).cloned().unwrap_or_default();
                let new: std::collections::HashSet<&str> = list.iter().filter_map(|r| r["id"].as_str()).collect();
                for id in s.ids(store)? {
                    if !new.contains(id.as_str()) {
                        s.delete(store, &id, now)?;
                    }
                }
                for r in &list {
                    s.put(store, r)?;
                }
            }
            s.clear_meta("damaged")
        })
    }

    fn next_seq(&self) -> rusqlite::Result<i64> {
        let cur: i64 = self.meta("seq")?.and_then(|s| s.parse().ok()).unwrap_or(0);
        let next = cur + 1;
        self.set_meta("seq", &next.to_string())?;
        Ok(next)
    }

    pub fn last_seq(&self) -> rusqlite::Result<i64> {
        Ok(self.meta("seq")?.and_then(|s| s.parse().ok()).unwrap_or(0))
    }

    /// Everything, grouped by store, in the order it was first saved.
    pub fn load_all(&self) -> rusqlite::Result<(Map<String, Value>, Map<String, Value>)> {
        let mut stores = Map::new();
        for s in STORES {
            stores.insert((*s).to_string(), Value::Array(vec![]));
        }
        let mut stmt = self.conn.prepare("SELECT store, body FROM records ORDER BY rowid")?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
        for row in rows {
            let (store, body) = row?;
            if let (Some(Value::Array(list)), Ok(v)) = (stores.get_mut(&store), serde_json::from_str::<Value>(&body)) {
                list.push(v);
            }
        }
        let mut kv = Map::new();
        let mut stmt = self.conn.prepare("SELECT key, value FROM kv")?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
        for row in rows {
            let (k, v) = row?;
            kv.insert(k, Value::String(v));
        }
        Ok((stores, kv))
    }

    /// Save a record from this device. It always wins: it is the newest edit.
    pub fn put(&mut self, store: &str, record: &Value) -> rusqlite::Result<()> {
        let id = record.get("id").and_then(|x| x.as_str()).unwrap_or("");
        if id.is_empty() {
            return Ok(());
        }
        let seq = self.next_seq()?;
        self.conn.execute(
            "INSERT INTO records(store, id, body, updated_at, seq) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(store, id) DO UPDATE SET body = ?3, updated_at = ?4, seq = ?5",
            params![store, id, record.to_string(), updated_at_of(record), seq],
        )?;
        self.conn.execute("DELETE FROM tombstones WHERE store = ?1 AND id = ?2", params![store, id])?;
        Ok(())
    }

    pub fn delete(&mut self, store: &str, id: &str, at: &str) -> rusqlite::Result<()> {
        let seq = self.next_seq()?;
        self.conn.execute("DELETE FROM records WHERE store = ?1 AND id = ?2", params![store, id])?;
        self.conn.execute(
            "INSERT INTO tombstones(store, id, deleted_at, seq) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(store, id) DO UPDATE SET deleted_at = ?3, seq = ?4",
            params![store, id, at, seq],
        )?;
        Ok(())
    }

    /// Every photo file name still referenced by a photo or by a deleted photo
    /// in Recently deleted (which can still be restored).
    pub fn photo_files_in_use(&self) -> rusqlite::Result<std::collections::HashSet<String>> {
        let mut used = std::collections::HashSet::new();
        let mut q = self.conn.prepare(
            "SELECT json_extract(body, '$.photo_file') FROM records WHERE store = 'photos'
             UNION ALL
             SELECT json_extract(body, '$.record.photo_file') FROM records
               WHERE store = 'trash' AND json_extract(body, '$.store') = 'photos'",
        )?;
        let rows = q.query_map([], |r| r.get::<_, Option<String>>(0))?;
        for name in rows {
            match name {
                Ok(name) => used.extend(name),
                // A photo without a proper file name.
                Err(rusqlite::Error::InvalidColumnType(..)) => {}
                // Stopping here unnoticed would make the rest look unused, and they'd be deleted.
                Err(e) => return Err(e),
            }
        }
        Ok(used)
    }

    pub fn ids(&self, store: &str) -> rusqlite::Result<Vec<String>> {
        let mut stmt = self.conn.prepare("SELECT id FROM records WHERE store = ?1")?;
        let ids = stmt.query_map([store], |r| r.get(0))?.collect::<Result<Vec<String>, _>>()?;
        Ok(ids)
    }

    pub fn set_kv(&self, key: &str, value: Option<&str>) -> rusqlite::Result<()> {
        match value {
            Some(v) => self.conn.execute("INSERT INTO kv(key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2", [key, v])?,
            None => self.conn.execute("DELETE FROM kv WHERE key = ?1", [key])?,
        };
        Ok(())
    }

    /// A change from another device. Applied only if it is newer than what is
    /// here. The record is saved with the edit time that was compared.
    pub fn merge(&mut self, store: &str, id: &str, record: Option<&Value>, updated_at: &str) -> rusqlite::Result<bool> {
        let here: Option<String> = self
            .conn
            .query_row("SELECT updated_at FROM records WHERE store = ?1 AND id = ?2", params![store, id], |r| r.get(0))
            .optional()?;
        let gone: Option<String> = self
            .conn
            .query_row("SELECT deleted_at FROM tombstones WHERE store = ?1 AND id = ?2", params![store, id], |r| r.get(0))
            .optional()?;
        let newest_here = here.into_iter().chain(gone).max().unwrap_or_default();
        if !newest_here.is_empty() && updated_at <= newest_here.as_str() {
            return Ok(false);
        }
        match record {
            Some(v) => {
                let mut v = v.clone();
                if let Some(o) = v.as_object_mut() {
                    o.insert("updated_at".into(), Value::String(updated_at.to_string()));
                }
                self.put(store, &v)?
            }
            None => self.delete(store, id, updated_at)?,
        }
        Ok(true)
    }

    /// Records and deletions changed after `since`, oldest first.
    pub fn changes_since(&self, since: i64, limit: i64) -> rusqlite::Result<Vec<Change>> {
        let mut out = Vec::new();
        let mut stmt = self.conn.prepare(
            "SELECT store, id, body, updated_at, seq FROM records WHERE seq > ?1
             UNION ALL SELECT store, id, NULL, deleted_at, seq FROM tombstones WHERE seq > ?1
             ORDER BY 5 LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![since, limit], |r| {
            Ok(Change {
                store: r.get(0)?,
                id: r.get(1)?,
                record: r.get::<_, Option<String>>(2)?.and_then(|b| serde_json::from_str(&b).ok()),
                updated_at: r.get(3)?,
                seq: r.get(4)?,
            })
        })?;
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn add_device(&self, token_hash: &str, name: &str, now: &str) -> rusqlite::Result<()> {
        self.conn.execute("INSERT INTO devices(token_hash, name, paired_at) VALUES (?1, ?2, ?3)", params![token_hash, name, now])?;
        Ok(())
    }

    pub fn device_by_token(&self, token_hash: &str) -> rusqlite::Result<Option<String>> {
        self.conn.query_row("SELECT name FROM devices WHERE token_hash = ?1", [token_hash], |r| r.get(0)).optional()
    }

    pub fn touch_device(&self, token_hash: &str, now: &str) -> rusqlite::Result<()> {
        self.conn.execute("UPDATE devices SET last_seen = ?2 WHERE token_hash = ?1", params![token_hash, now])?;
        Ok(())
    }

    pub fn devices(&self) -> rusqlite::Result<Vec<Value>> {
        let mut stmt = self.conn.prepare("SELECT token_hash, name, paired_at, last_seen FROM devices ORDER BY paired_at")?;
        let rows = stmt.query_map([], |r| {
            Ok(serde_json::json!({
                "id": r.get::<_, String>(0)?.chars().take(12).collect::<String>(),
                "name": r.get::<_, String>(1)?,
                "paired_at": r.get::<_, String>(2)?,
                "last_seen": r.get::<_, Option<String>>(3)?,
            }))
        })?;
        rows.collect()
    }

    pub fn remove_device(&self, short_id: &str) -> rusqlite::Result<()> {
        if short_id.len() < 12 {
            return Ok(());
        }
        self.conn.execute("DELETE FROM devices WHERE substr(token_hash, 1, 12) = ?1", [short_id])?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn temp() -> Store {
        Store::open(&std::env::temp_dir().join(format!("wl-store-{}.db", crate::random_hex(6)))).unwrap()
    }

    #[test]
    fn saves_and_loads_in_order() {
        let mut s = temp();
        s.put("strains", &json!({"id": "b", "updated_at": "1"})).unwrap();
        s.put("strains", &json!({"id": "a", "updated_at": "2"})).unwrap();
        let (stores, _) = s.load_all().unwrap();
        let ids: Vec<_> = stores["strains"].as_array().unwrap().iter().map(|r| r["id"].as_str().unwrap().to_string()).collect();
        assert_eq!(ids, ["b", "a"]);
    }

    #[test]
    fn deletion_beats_an_older_edit_but_not_a_newer_one() {
        let mut s = temp();
        s.put("notes", &json!({"id": "n", "updated_at": "2026-01-02"})).unwrap();
        s.delete("notes", "n", "2026-01-03").unwrap();
        assert!(!s.merge("notes", "n", Some(&json!({"id": "n"})), "2026-01-02T12").unwrap());
        assert!(s.merge("notes", "n", Some(&json!({"id": "n"})), "2026-01-04").unwrap());
        // The stored copy carries the edit time it was judged by.
        assert!(!s.merge("notes", "n", Some(&json!({"id": "n"})), "2026-01-03T23").unwrap());
        let (stores, _) = s.load_all().unwrap();
        assert_eq!(stores["notes"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn photo_files_in_use_include_restorable_deleted_photos() {
        let mut s = temp();
        s.put("photos", &json!({"id": "p1", "photo_file": "pa.jpg", "updated_at": "1"})).unwrap();
        s.put("trash", &json!({"id": "photos.p2", "store": "photos", "record": {"id": "p2", "photo_file": "pb.jpg"}})).unwrap();
        s.put("trash", &json!({"id": "notes.n", "store": "notes", "record": {"id": "n", "photo_file": "pc.jpg"}})).unwrap();
        let used = s.photo_files_in_use().unwrap();
        assert!(used.contains("pa.jpg") && used.contains("pb.jpg") && !used.contains("pc.jpg"));
    }

    #[test]
    fn an_unreadable_photo_record_is_not_taken_for_an_unused_photo() {
        let mut s = temp();
        s.put("photos", &json!({"id": "p1", "photo_file": "pa.jpg"})).unwrap();
        s.put("photos", &json!({"id": "p2", "photo_file": 5})).unwrap();
        assert_eq!(s.photo_files_in_use().unwrap().len(), 1, "a wrong name is passed over");
        s.conn.execute("UPDATE records SET body = '{broken' WHERE id = 'p2'", []).unwrap();
        assert!(s.photo_files_in_use().is_err());
    }

    #[test]
    fn edit_times_must_be_exact() {
        assert!(valid_stamp("2026-01-05T09:30:00.000Z"));
        for bad in ["2026-01-05", "2026-01-05T09:30:00Z", "2026-01-05T09:30:00.000+02:00", "~", ""] {
            assert!(!valid_stamp(bad), "{bad}");
        }
    }

    #[test]
    fn a_failed_batch_saves_nothing() {
        let mut s = temp();
        let r = s.atomic(|s| {
            s.put("strains", &json!({"id": "a"}))?;
            Err::<(), _>(rusqlite::Error::InvalidQuery)
        });
        assert!(r.is_err());
        assert_eq!(s.load_all().unwrap().0["strains"].as_array().unwrap().len(), 0);
    }

    #[test]
    fn a_damaged_file_is_put_aside_and_a_new_lab_started() {
        let dir = std::env::temp_dir().join(format!("wl-damaged-{}", crate::random_hex(6)));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("wunderlab.db");
        std::fs::write(&path, vec![7u8; 9000]).unwrap();
        let o = open_or_put_aside(&path).unwrap();
        assert!(o.unreadable.is_none());
        let aside = o.store.meta("damaged").unwrap().unwrap();
        assert_eq!(std::fs::read(dir.join(&aside)).unwrap(), vec![7u8; 9000]);
        drop(o);
        // Damage in the middle of a real lab is found too, and remembered until dealt with.
        let path = dir.join("two.db");
        {
            let mut s = Store::open(&path).unwrap();
            for i in 0..400 {
                s.put("notes", &json!({"id": format!("n{i}"), "content": "x".repeat(300)})).unwrap();
            }
            s.conn.pragma_update(None, "wal_checkpoint", "TRUNCATE").ok();
        }
        let mut b = std::fs::read(&path).unwrap();
        let (from, to) = (b.len() / 3, b.len() / 2);
        b[from..to].fill(0xA5);
        std::fs::write(&path, b).unwrap();
        drop(open_or_put_aside(&path).unwrap());
        let mut o = open_or_put_aside(&path).unwrap();
        assert!(o.store.meta("damaged").unwrap().is_some());
        o.store.replace_all(json!({"notes": [{"id": "a"}]}).as_object().unwrap(), "2026-01-01T00:00:00.000Z").unwrap();
        assert!(o.store.meta("damaged").unwrap().is_none());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_lab_from_a_newer_version_is_left_alone() {
        let path = std::env::temp_dir().join(format!("wl-newer-{}.db", crate::random_hex(6)));
        Store::open(&path).unwrap().conn.pragma_update(None, "user_version", 9).unwrap();
        let before = std::fs::read(&path).unwrap();
        let o = open_or_put_aside(&path).unwrap();
        assert!(o.unreadable.unwrap().contains("newer version"));
        assert_eq!(std::fs::read(&path).unwrap(), before);
        std::fs::remove_file(&path).unwrap();
    }

    #[test]
    fn replacing_the_lab_swaps_every_record() {
        let mut s = temp();
        s.put("notes", &json!({"id": "old"})).unwrap();
        s.put("notes", &json!({"id": "both", "t": 1})).unwrap();
        s.put("tasks", &json!({"id": "t"})).unwrap();
        s.replace_all(json!({"notes": [{"id": "both", "t": 2}, {"id": "new"}]}).as_object().unwrap(), "2026-01-01T00:00:00.000Z").unwrap();
        let (stores, _) = s.load_all().unwrap();
        let mut ids: Vec<_> = stores["notes"].as_array().unwrap().iter().map(|r| r["id"].as_str().unwrap()).collect();
        ids.sort();
        assert_eq!(ids, ["both", "new"]);
        assert!(stores["tasks"].as_array().unwrap().is_empty());
        // The ones that went are known to be gone, so sync tells other devices.
        assert!(s.changes_since(0, 100).unwrap().iter().any(|c| c.id == "old" && c.record.is_none()));
    }

    #[test]
    fn settings_round_trip() {
        let s = temp();
        s.set_kv("unit", Some("metric")).unwrap();
        s.set_kv("gone", Some("x")).unwrap();
        s.set_kv("gone", None).unwrap();
        let (_, kv) = s.load_all().unwrap();
        assert_eq!(kv.get("unit").unwrap(), "metric");
        assert!(kv.get("gone").is_none());
    }

    #[test]
    fn reopening_keeps_data_and_lab_id() {
        let path = std::env::temp_dir().join(format!("wl-store-{}.db", crate::random_hex(6)));
        let lab = {
            let mut s = Store::open(&path).unwrap();
            s.put("batches", &json!({"id": "x"})).unwrap();
            s.meta("lab_id").unwrap().unwrap()
        };
        let s = Store::open(&path).unwrap();
        assert_eq!(s.meta("lab_id").unwrap().unwrap(), lab);
        assert_eq!(s.load_all().unwrap().0["batches"].as_array().unwrap().len(), 1);
    }
}
