const fs = require('fs');
const path = require('path');
const p = path.join(__dirname, '..', 'img', 'brim4-logo-circle.jpg');
if (!fs.existsSync(p)) { console.error('File not found:', p); process.exit(2); }
const data = fs.readFileSync(p);
const b64 = data.toString('base64');
console.log('data:image/jpeg;base64,' + b64);
