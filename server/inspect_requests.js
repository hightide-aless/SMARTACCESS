const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'control_acceso.db');
const db = new sqlite3.Database(DB_PATH, sqlite3.OPEN_READONLY, (err) => { if (err) return console.error('Failed to open DB:', err.message); });

db.all('SELECT id, type, title, details, from_date, to_date, created_by, created_at FROM requests ORDER BY id DESC LIMIT 20', [], (err, rows) => {
  if (err) { console.error('Query error:', err.message); db.close(); process.exit(1); }
  if (!rows || rows.length === 0) console.log('No requests found');
  else rows.forEach(r => console.log(r));
  db.close();
});
