const fs = require('fs');
const path = require('path');
const fetch = global.fetch || require('node-fetch');

(async () => {
  const base = 'http://localhost:3000';
  try {
    const [tmplRes, dataRes] = await Promise.all([
      fetch(base + '/api/reports/personal.template'),
      fetch(base + '/api/personal')
    ]);
    if (!tmplRes.ok) throw new Error('Template fetch failed: ' + tmplRes.status);
    if (!dataRes.ok) throw new Error('Personal fetch failed: ' + dataRes.status);
    let tmpl = await tmplRes.text();
    const personals = await dataRes.json();

    function esc(s){ if (s==null) return ''; return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
    const rows = (personals || []).map((p,i) => {
      const estado = (p.status ? (p.status === 'active' ? 'Disponible' : (p.status === 'inactive' ? 'Indisponible' : p.status)) : 'Disponible');
      return `<tr><td>${i+1}</td><td>${esc(p.grado)}</td><td>${esc(p.nombres)}</td><td>${esc(p.apellidos)}</td><td>${esc(p.cedula)}</td><td>${esc(p.direccion)}</td><td>${esc(estado)}</td></tr>`;
    }).join('\n');

    tmpl = tmpl.replace('<!--TABLE_PERSONAL-->', rows);
    tmpl = tmpl.replace('<!--REPORT_DATE-->', new Date().toLocaleString('es-ES'));
    tmpl = tmpl.replace('<!--REPORT_TITLE-->', 'Relación del Personal - TEST');

    const outPath = path.join(__dirname, 'output_personal_report.html');
    fs.writeFileSync(outPath, tmpl, 'utf8');
    console.log('Wrote merged HTML to', outPath);
  } catch (e) {
    console.error('Error generating report:', e && e.message);
    process.exit(2);
  }
})();
