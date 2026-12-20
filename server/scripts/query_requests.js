const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'control_acceso.db');

const db = new sqlite3.Database(DB_PATH, sqlite3.OPEN_READONLY, (err) => {
  if (err) {
    console.error('Failed to open DB at', DB_PATH, err && err.message);
    process.exit(1);
  }
});

const sql = `SELECT id, person_id, type, title, details, from_date, to_date, created_at FROM requests WHERE LOWER(type) IN ('permiso','reposo') ORDER BY datetime(created_at) DESC LIMIT 10`;

db.all(sql, [], (err, rows) => {
  if (err) {
    console.error('Query failed:', err && err.message);
    db.close();
    process.exit(1);
  }
  console.log(JSON.stringify(rows || [], null, 2));
  db.close();
});
