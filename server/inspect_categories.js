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
    console.log('\n--- Distinct categoria and grado values (up to 200) ---');
    const cats = await run("SELECT categoria, grado, COUNT(*) as cnt FROM personal GROUP BY categoria, grado ORDER BY cnt DESC LIMIT 200");
    if (!cats || cats.length === 0) console.log('No categoria values found');
    else console.table(cats);

    console.log('\n--- Distinct categoria (text-only) ---');
    const cats2 = await run("SELECT UPPER(TRIM(COALESCE(categoria, ''))) as categoria_text, COUNT(*) as cnt FROM personal GROUP BY categoria_text ORDER BY cnt DESC LIMIT 200");
    console.table(cats2);

    console.log('\n--- Distinct grado values ---');
    const grados = await run("SELECT UPPER(TRIM(COALESCE(grado, ''))) as grado_text, COUNT(*) as cnt FROM personal GROUP BY grado_text ORDER BY cnt DESC LIMIT 200");
    console.table(grados);

    console.log('\n--- Rows with non-canonical categoria (not the four expected) ---');
    const nonCanonical = await run("SELECT id, grado, categoria, nombres, apellidos, cedula FROM personal WHERE UPPER(TRIM(COALESCE(categoria,''))) NOT IN ('TROPA ALISTADA','TROPA PROFESIONAL','OFICIALES SUBALTERNOS','OFICIALES SUPERIORES') ORDER BY id ASC LIMIT 200");
    if (!nonCanonical || nonCanonical.length === 0) console.log('No non-canonical categoria rows found');
    else console.table(nonCanonical);

    db.close();
  } catch (e) {
    console.error('Error inspecting DB:', e && e.message ? e.message : e);
    try { db.close(); } catch(e2) {}
    process.exit(1);
  }
})();
