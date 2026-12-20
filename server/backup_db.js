const fs = require('fs');
const path = require('path');
const dbPath = process.env.DB_PATH || path.join(__dirname, 'data', 'control_acceso.db');
if (!fs.existsSync(dbPath)) {
  console.error('Database file not found:', dbPath);
  process.exit(2);
}
const ts = new Date().toISOString().replace(/[:.]/g, '-');
const dest = dbPath + '.bak-' + ts;
try {
  fs.copyFileSync(dbPath, dest);
  console.log('Backup created:', dest);
} catch (e) {
  console.error('Backup failed:', e && e.message);
  process.exit(1);
}
