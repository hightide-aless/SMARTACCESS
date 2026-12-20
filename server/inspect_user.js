const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'control_acceso.db');
console.log('Using DB at', DB_PATH);

const db = new sqlite3.Database(DB_PATH, sqlite3.OPEN_READONLY, (err) => {
  if (err) return console.error('Failed to open DB:', err.message);
});

const pattern = process.argv[2] || 'polanco%';
console.log('Querying users where email LIKE', pattern);

db.all('SELECT id, email, name FROM users WHERE email LIKE ? COLLATE NOCASE', [pattern], (err, rows) => {
  if (err) {
    console.error('Query error:', err.message);
    db.close();
    process.exit(1);
  }
  if (!rows || rows.length === 0) {
    console.log('No users found');
  } else {
    console.log('Found users:');
    rows.forEach(r => console.log(r));
  }
  db.close();
});
