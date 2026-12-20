const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'control_acceso.db');
console.log('Inspecting DB at', DB_PATH);
if (!fs.existsSync(DB_PATH)) {
  console.error('Database file not found:', DB_PATH);
  process.exit(2);
}

const db = new sqlite3.Database(DB_PATH, sqlite3.OPEN_READONLY, (err) => {
  if (err) { console.error('Failed to open DB:', err.message); process.exit(1); }
});

function run(sql, params=[]) {
  return new Promise((resolve, reject) => db.all(sql, params, (err, rows) => err ? reject(err) : resolve(rows)));
}

(async () => {
  try {
    console.log('\n--- sqlite_master for users table ---');
    const master = await run("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'");
    if (master && master.length) console.log(master[0].sql);
    else console.log('No users table found');

    console.log('\n--- PRAGMA table_info(users) ---');
    const cols = await run("PRAGMA table_info('users')");
    console.table(cols);

    console.log('\n--- PRAGMA foreign_key_list(users) ---');
    try { const fk = await run("PRAGMA foreign_key_list('users')"); console.table(fk); } catch(e) { console.log('none'); }

    console.log('\n--- Recent SQLite errors (sqlite_stat1 if available) ---');
    // There's no central error log; show row counts instead
    const counts = await run("SELECT name, type FROM sqlite_master WHERE type IN ('table','index') LIMIT 20");
    console.log('Found objects:', counts.map(c => `${c.type}:${c.name}`).join(', '));

    console.log('\n--- Sample users rows (up to 5) ---');
    const sample = await run('SELECT id, name, email, role, creado FROM users ORDER BY id DESC LIMIT 5');
    console.table(sample);

    db.close();
  } catch (e) {
    console.error('Error inspecting DB:', e && e.message ? e.message : e);
    try { db.close(); } catch(e2) {}
    process.exit(1);
  }
})();
