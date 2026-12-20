const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const dbPath = path.join(__dirname, '..', 'data', 'control_acceso.db');
const db = new sqlite3.Database(dbPath);
const col = "UPPER(COALESCE(c.name, p.categoria, p.grado, ''))";
const where = `${col} NOT LIKE '%SUPERIOR%' AND ${col} NOT LIKE '%SUBALTERN%' AND ${col} NOT LIKE '%TROPA%' AND ${col} NOT LIKE '%PROFESIONAL%' AND ${col} NOT LIKE '%ALIST%' AND ${col} NOT LIKE '%OFICIAL%'`;

db.get(`SELECT COUNT(*) AS cnt FROM personal p LEFT JOIN categories c ON p.categoria_id=c.id WHERE ${where}`, (e, r) => {
  if (e) { console.error('Count error', e.message); db.close(); process.exit(1); }
  console.log('otros_count:', r.cnt);
  db.all(`SELECT p.id AS id, p.grado AS grado, p.categoria AS categoria, c.name AS categoria_name FROM personal p LEFT JOIN categories c ON p.categoria_id=c.id WHERE ${where} ORDER BY p.id ASC LIMIT 100`, (err, rows) => {
    if (err) { console.error('Select error', err.message); db.close(); process.exit(1); }
    console.log('sample rows (up to 100):');
    rows.forEach(x => console.log(x));
    db.close();
  });
});
