//! Preserve the cache's checked unsigned-integer contract across SQLite updates.
use rusqlite::{Connection, MAIN_DB, params};

#[test]
fn unsigned_values_survive_backup_and_reopen_without_wrapping() {
    let directory = tempfile::tempdir().unwrap();
    let live = directory.path().join("live.sqlite3");
    let backup = directory.path().join("backup.sqlite3");
    let db = Connection::open(&live).unwrap();
    db.execute_batch("CREATE TABLE counters(value INTEGER NOT NULL);")
        .unwrap();
    for value in [0_u64, 42, i64::MAX as u64] {
        db.execute("INSERT INTO counters VALUES (?1)", params![value])
            .unwrap();
    }
    for value in [(i64::MAX as u64) + 1, u64::MAX] {
        assert!(
            db.execute("INSERT INTO counters VALUES (?1)", params![value])
                .is_err()
        );
    }
    db.backup(MAIN_DB, &backup, None::<fn(rusqlite::backup::Progress)>)
        .unwrap();
    drop(db);
    for path in [&live, &backup] {
        let reopened = Connection::open(path).unwrap();
        let mut query = reopened
            .prepare("SELECT value FROM counters ORDER BY value")
            .unwrap();
        let values = query
            .query_map([], |row| row.get::<_, u64>(0))
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap();
        assert_eq!(values, vec![0, 42, i64::MAX as u64]);
    }
}

#[test]
fn negative_database_integer_is_not_an_unsigned_size_or_counter() {
    let db = Connection::open_in_memory().unwrap();
    assert!(
        db.query_row("SELECT -1", [], |row| row.get::<_, u64>(0))
            .is_err()
    );
    assert_eq!(
        db.query_row("SELECT 0", [], |row| row.get::<_, u64>(0))
            .unwrap(),
        0
    );
}
