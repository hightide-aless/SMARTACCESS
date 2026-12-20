const { getTableInfo } = require('./db');

const hasColumn = {};
const hasStatusColumn = {};

function checkStatusColumnFor(table, cb) {
  getTableInfo(table, (err, rows) => {
    if (err) return cb(err, false);
    const exists = Array.isArray(rows) && rows.some(r => r.name === 'status');
    hasStatusColumn[table] = exists;
    cb(null, exists);
  });
}

function checkColumnExists(table, column, cb) {
  getTableInfo(table, (err, rows) => {
    if (err) return cb(err, false);
    const exists = Array.isArray(rows) && rows.some(r => r.name === column);
    hasColumn[`${table}_${column}`] = exists;
    cb(null, exists);
  });
}

async function initializeDatabase({ db, useSupabaseDb, getTableInfo: tableInfo, bcrypt, crypto, RANKS_BY_SUBSECTION }) {
  if (useSupabaseDb) {
    console.log('Supabase/Postgres mode active. Skipping local SQLite schema initialization.');
    return;
  }

  const runAsync = (sql, params = [], maxAttempts = 8, delayBaseMs = 200) => new Promise((resolve, reject) => {
    let attempts = 0;
    function attemptRun() {
      attempts += 1;
      db.run(sql, params, function (err) {
        if (!err) return resolve(this);
        if (err && (err.code === 'SQLITE_BUSY' || err.errno === 5) && attempts < maxAttempts) {
          const backoff = delayBaseMs * attempts;
          console.warn(`SQLITE_BUSY; retrying run in ${backoff}ms (attempt ${attempts}/${maxAttempts})`);
          return setTimeout(attemptRun, backoff);
        }
        reject(err);
      });
    }
    attemptRun();
  });

  const getAsync = (sql, params = [], maxAttempts = 8, delayBaseMs = 200) => new Promise((resolve, reject) => {
    let attempts = 0;
    function attemptGet() {
      attempts += 1;
      db.get(sql, params, (err, row) => {
        if (!err) return resolve(row);
        if (err && (err.code === 'SQLITE_BUSY' || err.errno === 5) && attempts < maxAttempts) {
          const backoff = delayBaseMs * attempts;
          console.warn(`SQLITE_BUSY; retrying get in ${backoff}ms (attempt ${attempts}/${maxAttempts})`);
          return setTimeout(attemptGet, backoff);
        }
        reject(err);
      });
    }
    attemptGet();
  });

  try {
    await runAsync(`
      CREATE TABLE IF NOT EXISTS personal (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        grado TEXT,
        nombres TEXT,
        apellidos TEXT,
        cedula TEXT,
        direccion TEXT,
        categoria TEXT,
        categoria_id INTEGER
      )
    `);
  } catch (e) {
    console.error('Error creating personal table:', e && e.message ? e.message : e);
  }

  await runAsync(`CREATE TABLE IF NOT EXISTS deleted_personal (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    original_id INTEGER,
    person_data TEXT NOT NULL,
    deleted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT NOT NULL,
    deleted_by INTEGER,
    FOREIGN KEY(deleted_by) REFERENCES users(id)
  )`);
  await runAsync("DELETE FROM deleted_personal WHERE datetime(expires_at) <= datetime('now')");

  const personalCount = (await getAsync('SELECT COUNT(*) as count FROM personal')).count;
  if (!personalCount) {
    const sample = [
      ['Capitán de Navío', 'Juan', 'Pérez', '10000001', 'Av. Principal 123', 'OFICIAL'],
      ['Teniente de Navío', 'María', 'González', '10000002', 'Calle Secundaria 45', 'PROFESIONAL'],
      ['Cabo', 'Luis', 'Rodríguez', '10000003', 'Barrio Central 12', 'CIVIL'],
      ['Teniente', 'Ana', 'Martínez', '10000004', 'Sector Norte 5', 'OFICIAL'],
      ['Alférez', 'Pedro', 'Santos', '10000005', 'Col. Este 77', 'PROFESIONAL'],
      ['Sargento', 'Miguel', 'Hernández', '10000006', 'Av. Las Flores 9', 'TROPA PROFESIONAL'],
      ['Cabo', 'Rosa', 'López', '10000007', 'Calle 10 #4', 'TROPA ALISTADA'],
      ['Teniente', 'Carlos', 'Morales', '10000008', 'Barrio Nuevo 3', 'OFICIAL'],
      ['Mayor', 'Sofía', 'Ruiz', '10000009', 'Av. Central 200', 'OFICIAL'],
      ['Brigada', 'Fernando', 'Castro', '10000010', 'Camino Real 12', 'PROFESIONAL'],
      ['Soldado', 'Lucía', 'Vargas', '10000011', 'Pueblo Viejo 1', 'CIVIL'],
      ['Teniente', 'Andrés', 'Gutiérrez', '10000012', 'Sector Sur 21', 'OFICIAL'],
      ['Cabo', 'Patricia', 'Díaz', '10000013', 'Urbanización A 8', 'TROPA PROFESIONAL'],
      ['Alférez', 'Jorge', 'Méndez', '10000014', 'Calle 7', 'OFICIAL'],
      ['Sargento', 'Elena', 'Ortega', '10000015', 'Col. Jardín 2', 'TROPA ALISTADA'],
      ['Cabo', 'Ricardo', 'Paz', '10000016', 'Av. 5 de Mayo 45', 'PROFESIONAL'],
      ['Teniente', 'Marta', 'Sánchez', '10000017', 'Camino Verde 33', 'OFICIAL'],
      ['Soldado', 'Diego', 'Núñez', '10000018', 'Barrio Centro 6', 'TROPA ALISTADA'],
      ['Mayor', 'Laura', 'Flores', '10000019', 'Calle Luna 11', 'OFICIAL'],
      ['Cabo', 'Andrés', 'Pineda', '10000020', 'Av. Sol 88', 'CIVIL']
    ];
    for (const row of sample) {
      await runAsync('INSERT INTO personal (grado, nombres, apellidos, cedula, direccion, categoria) VALUES (?, ?, ?, ?, ?, ?)', row);
    }
    console.log('Seeded sample personal data');
  }

  await runAsync(`CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT,
    slug TEXT
  )`);

  await runAsync(`DELETE FROM categories WHERE id NOT IN (
    SELECT MIN(id) FROM categories GROUP BY slug
  )`);

  const categoriesSeed = [
    { slug: 'menu', name: 'MENU' },
    { slug: 'plana-mayor', name: 'PLANA MAYOR' },
    { slug: 'personal-g-1', name: 'PERSONAL (G-1)' },
    { slug: 'oficiales-superiores', name: 'OFICIALES SUPERIORES' },
    { slug: 'oficiales-subalternos', name: 'OFICIALES SUBALTERNOS' },
    { slug: 'tropa-profesional', name: 'TROPA PROFESIONAL' },
    { slug: 'tropa-alistada', name: 'TROPA ALISTADA' },
    { slug: 'inteligencia-g-2', name: 'INTELIGENCIA (G-2)' },
    { slug: 'operaciones-g-3', name: 'OPERACIONES (G-3)' },
    { slug: 'logistica-g-4', name: 'LOGÍSTICA (G-4)' }
  ];
  for (const c of categoriesSeed) {
    try {
      await runAsync('INSERT OR IGNORE INTO categories (slug, name) VALUES (?, ?)', [c.slug, c.name]);
    } catch (e) {
      console.warn('Could not seed category', c.slug, e && e.message);
    }
  }

  await runAsync(`CREATE TABLE IF NOT EXISTS grades (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT UNIQUE,
    name TEXT,
    category_slug TEXT
  )`);

  function slugifyNameLocal(input) {
    if (!input) return '';
    return input.toString().toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9\-]/g, '').replace(/\-+/g, '-');
  }

  for (const cat in RANKS_BY_SUBSECTION) {
    const ranks = RANKS_BY_SUBSECTION[cat] || [];
    for (const rank of ranks) {
      try {
        const slug = `${cat}-${slugifyNameLocal(rank)}`;
        await runAsync('INSERT OR IGNORE INTO grades (slug, name, category_slug) VALUES (?, ?, ?)', [slug, rank, cat]);
      } catch (e) {
        console.warn('Failed to seed grade', rank, e && e.message);
      }
    }
  }

  try {
    await runAsync(`CREATE TABLE IF NOT EXISTS migrations (key TEXT PRIMARY KEY, value TEXT)`);
    const already = await getAsync('SELECT value FROM migrations WHERE key = ?', ['grades_randomized_v1']);
    if (!already) {
      const rows = await new Promise((resolve, reject) => db.all('SELECT id, grado, categoria, categoria_id FROM personal', [], (err, rows) => err ? reject(err) : resolve(rows)));
      let updated = 0;
      for (const row of (rows || [])) {
        const currentGrado = (row.grado || '').toString().trim();
        let catSlug = null;
        if (row.categoria_id) {
          try {
            const catRow = await getAsync('SELECT slug, name FROM categories WHERE id = ?', [row.categoria_id]);
            if (catRow && catRow.slug) catSlug = catRow.slug;
          } catch (e) {}
        }
        if (!catSlug && row.categoria) catSlug = row.categoria;

        let base = null;
        if (catSlug) {
          const parts = String(catSlug).split('_');
          const last = parts[parts.length - 1] || '';
          base = last.split('-').slice(-2).join('-');
        }

        const looksLegacy = !currentGrado || /OFICIAL|TROPA|ALISTADA|SUBALTERNOS|SUPERIORES/i.test(currentGrado) || (row.categoria && currentGrado.toUpperCase() === String(row.categoria).trim().toUpperCase());
        const looksLikeFirstOption = !!(base && RANKS_BY_SUBSECTION[base] && RANKS_BY_SUBSECTION[base].length && currentGrado === RANKS_BY_SUBSECTION[base][0]);

        if ((looksLegacy || looksLikeFirstOption) && base && RANKS_BY_SUBSECTION[base] && RANKS_BY_SUBSECTION[base].length) {
          const choices = RANKS_BY_SUBSECTION[base];
          const rand = Math.floor(Math.random() * choices.length);
          const newGrado = choices[rand];
          await runAsync('UPDATE personal SET grado = ? WHERE id = ?', [newGrado, row.id]);
          updated += 1;
        }
      }
      if (updated) console.log(`Randomized ${updated} personal.grado rows to canonical ranks`);
      try {
        await runAsync('INSERT INTO migrations (key, value) VALUES (?, ?)', ['grades_randomized_v1', new Date().toISOString()]);
      } catch (e) {}
    }
  } catch (e) {
    console.warn('Migration to normalize personal.grado failed', e && e.message);
  }

  await runAsync(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT,
    email TEXT UNIQUE,
    password_hash TEXT,
    role TEXT DEFAULT 'user',
    creado TEXT DEFAULT CURRENT_TIMESTAMP,
    actualizado TEXT DEFAULT CURRENT_TIMESTAMP
  )`);

  try {
    const existingRows = await new Promise((resolve, reject) => {
      tableInfo('users', (err, rows) => err ? reject(err) : resolve(rows));
    });
    const cols = (existingRows || []).map(c => c.name);
    if (!cols.includes('creado')) {
      await runAsync("ALTER TABLE users ADD COLUMN creado TEXT");
      try { await runAsync("UPDATE users SET creado = datetime('now','localtime') WHERE creado IS NULL"); } catch (e) {}
      console.log('Migrated users: added column `creado`');
    }
    if (!cols.includes('actualizado')) {
      await runAsync("ALTER TABLE users ADD COLUMN actualizado TEXT");
      try { await runAsync("UPDATE users SET actualizado = datetime('now','localtime') WHERE actualizado IS NULL"); } catch (e) {}
      console.log('Migrated users: added column `actualizado`');
    }
    if (!cols.includes('password_hash') && cols.includes('password')) {
      console.warn('users table missing `password_hash` column; please review schema (found `password` instead)');
    }
  } catch (e) {
    console.warn('Could not migrate users table columns:', e && e.message);
  }

  await runAsync(`CREATE TABLE IF NOT EXISTS reset_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    token TEXT,
    expires_at TEXT,
    used INTEGER DEFAULT 0,
    FOREIGN KEY(user_id) REFERENCES users(id)
  )`);

  const resetTokenHashMigration = await getAsync('SELECT value FROM migrations WHERE key = ?', ['reset_tokens_hash_v1']);
  if (!resetTokenHashMigration) {
    // Old reset codes were stored in plaintext. Revoke them and remove their values;
    // users can request a fresh code, which is stored as a hash from this version on.
    await runAsync('UPDATE reset_tokens SET token = NULL, used = 1');
    await runAsync('INSERT INTO migrations (key, value) VALUES (?, ?)', ['reset_tokens_hash_v1', new Date().toISOString()]);
  }

  await runAsync(`CREATE TABLE IF NOT EXISTS attendance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    person_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    timestamp TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    note TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(person_id) REFERENCES personal(id)
  )`);

  await runAsync(`CREATE TABLE IF NOT EXISTS requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    person_id INTEGER,
    type TEXT NOT NULL,
    title TEXT,
    details TEXT,
    from_date TEXT,
    to_date TEXT,
    created_by INTEGER,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(person_id) REFERENCES personal(id),
    FOREIGN KEY(created_by) REFERENCES users(id)
  )`);

  await runAsync(`CREATE TABLE IF NOT EXISTS invites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token TEXT UNIQUE,
    created_by INTEGER,
    used INTEGER DEFAULT 0,
    used_by INTEGER,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT,
    used_at TEXT
  )`);

  try {
    const inviteColsRows = await new Promise((resolve, reject) => tableInfo('invites', (err, rows) => err ? reject(err) : resolve(rows)));
    const inviteCols = (inviteColsRows || []).map(r => r.name);
    if (!inviteCols.includes('expires_at')) {
      await runAsync('ALTER TABLE invites ADD COLUMN expires_at TEXT');
      if (inviteCols.includes('expira_en')) await runAsync('UPDATE invites SET expires_at = expira_en WHERE expira_en IS NOT NULL');
    }
    if (!inviteCols.includes('used_at')) {
      await runAsync('ALTER TABLE invites ADD COLUMN used_at TEXT');
      if (inviteCols.includes('usado_en')) await runAsync('UPDATE invites SET used_at = usado_en WHERE usado_en IS NOT NULL');
    }
    if (!inviteCols.includes('created_at')) {
      await runAsync('ALTER TABLE invites ADD COLUMN created_at TEXT');
      if (inviteCols.includes('creado')) await runAsync('UPDATE invites SET created_at = creado WHERE creado IS NOT NULL');
    }
    if (!inviteCols.includes('created_by') && inviteCols.includes('creado_por')) {
      await runAsync('ALTER TABLE invites ADD COLUMN created_by INTEGER');
      await runAsync('UPDATE invites SET created_by = creado_por WHERE creado_por IS NOT NULL');
    }
    if (!inviteCols.includes('used_by') && inviteCols.includes('usado_por')) {
      await runAsync('ALTER TABLE invites ADD COLUMN used_by INTEGER');
      await runAsync('UPDATE invites SET used_by = usado_por WHERE usado_por IS NOT NULL');
    }
  } catch (e) {
    console.warn('Could not migrate invites table columns (early):', e && e.message);
  }

  const usersRow = await getAsync('SELECT COUNT(*) as count FROM users');
  if (usersRow && usersRow.count === 0) {
    try {
      const adminPw = process.env.ADMIN_PASSWORD || 'admin123';
      const hashed = await bcrypt.hash(adminPw, 10);
      await runAsync('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)', ['Admin', 'admin@example.com', hashed, 'admin']);
      console.log('Seeded default admin user: admin@example.com (password: ' + adminPw + ')');
    } catch (e) {
      console.error('Failed to seed admin user', e);
    }
  }

  const invitesRow = await getAsync('SELECT COUNT(*) as count FROM invites');
  if (invitesRow && invitesRow.count === 0) {
    try {
      const token = crypto.randomBytes(16).toString('hex');
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      await runAsync('INSERT INTO invites (token, expires_at) VALUES (?, ?)', [token, expiresAt]);
      console.log('Seeded initial invite token (valid 7 days):', token);
    } catch (e) {
      console.error('Failed to seed invite token', e);
    }
  }
}

module.exports = {
  hasColumn,
  hasStatusColumn,
  checkStatusColumnFor,
  checkColumnExists,
  initializeDatabase,
};
