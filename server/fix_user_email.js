const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'control_acceso.db');
const id = process.argv[2];
const newEmail = process.argv[3];
if (!id || !newEmail) {
  console.error('Usage: node fix_user_email.js <id> <newEmail>');
  process.exit(1);
}

const db = new sqlite3.Database(DB_PATH, sqlite3.OPEN_READWRITE, (err) => {
  if (err) return console.error('Failed to open DB:', err.message);
});

db.run('UPDATE users SET email = ? WHERE id = ?', [newEmail, id], function(err) {
  if (err) {
    console.error('Update error:', err.message);
    db.close();
    process.exit(1);
  }
  console.log(`Updated rows: ${this.changes}`);
  db.get('SELECT id, email, name FROM users WHERE id = ?', [id], (err2, row) => {
    if (err2) console.error('Select error:', err2.message);
    else console.log('Row after update:', row);
    db.close();
  });
});
