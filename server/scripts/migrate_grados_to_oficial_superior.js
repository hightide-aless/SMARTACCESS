const fs = require('fs');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();

(async function main(){
  try {
    const dbFile = path.join(__dirname, '..', 'data', 'control_acceso.db');
    if (!fs.existsSync(dbFile)) throw new Error('DB file not found: ' + dbFile);
    const bak = dbFile + '.bak.' + Date.now();
    fs.copyFileSync(dbFile, bak);
    console.log('Backup created:', bak);

    const db = new sqlite3.Database(dbFile);

    const get = (sql, params=[]) => new Promise((res, rej) => db.get(sql, params, (e, r) => e? rej(e): res(r)));
    const run = (sql, params=[]) => new Promise((res, rej) => db.run(sql, params, function(err){ if(err) return rej(err); res(this); }));
    const all = (sql, params=[]) => new Promise((res, rej) => db.all(sql, params, (e, r) => e? rej(e): res(r)));

    // Find or create category 'oficiales-superiores'
    let row = await get("SELECT id, slug, name FROM categories WHERE slug='oficiales-superiores' OR UPPER(name) LIKE '%SUPERIOR%' LIMIT 1");
    let catId;
    if (row && row.id) {
      catId = row.id;
      console.log('Found category id=', catId, 'slug=', row.slug, 'name=', row.name);
    } else {
      // Insert minimal category
      const name = 'OFICIALES SUPERIORES';
      const slug = 'oficiales-superiores';
      const res = await run('INSERT INTO categories (name, slug) VALUES (?, ?)', [name, slug]);
      catId = res.lastID || null;
      console.log('Inserted category id=', catId);
    }

    if (!catId) throw new Error('Failed to determine category id for oficiales-superiores');

    // Update personal rows where grado is one of the legacy academic codes
    const legacy = ['LIC','ING','MTRO','DR'];
    const placeholders = legacy.map(x=>"'"+x+"'").join(',');
    const updateSql = `UPDATE personal SET grado = 'Oficial Superior', categoria = 'OFICIALES SUPERIORES', categoria_id = ? WHERE UPPER(TRIM(grado)) IN (${placeholders}) OR UPPER(TRIM(categoria)) IN (${placeholders})`;
    const updateRes = await run(updateSql, [catId]);
    console.log('Updated rows count (affected):', updateRes.changes || 0);

    // Show samples of affected rows
    const samples = await all("SELECT p.id, p.grado, p.categoria, p.categoria_id, p.nombres, p.apellidos, p.cedula FROM personal p WHERE p.categoria_id = ? ORDER BY p.id DESC LIMIT 50", [catId]);
    console.log('Sample rows now assigned to Oficiales Superiores (up to 50):');
    console.table(samples);

    // Count total assigned to category
    const cntRow = await get('SELECT COUNT(*) AS cnt FROM personal WHERE categoria_id = ?', [catId]);
    console.log('Total personal rows with categoria_id=', catId, ' => ', cntRow.cnt);

    db.close();
    console.log('Migration completed successfully. DB backup at:', bak);
  } catch (err) {
    console.error('Migration failed:', err && err.message);
    process.exit(1);
  }
})();
