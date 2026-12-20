const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { pathToFileURL } = require('url');
const iconv = require('iconv-lite');
const ExcelJS = require('exceljs');

const COMMISSION_XLSX_TEMPLATE = path.join(__dirname, 'templates', 'REPORTE(COMISION).xlsx');
const PERMIT_XLSX_TEMPLATE = path.join(__dirname, 'templates', 'REPORTE(PERMISOS).xlsx');

function getPuppeteerLaunchOptions() {
  const opts = { args: ['--no-sandbox', '--disable-setuid-sandbox'] };
  try {
    const envPath = process.env.PUPPETEER_EXECUTABLE_PATH;
    if (envPath && fs.existsSync(envPath)) {
      console.log('[puppeteer] using executable from PUPPETEER_EXECUTABLE_PATH:', envPath);
      opts.executablePath = envPath;
      return opts;
    }
    const candidates = [];
    if (process.platform === 'win32') {
      const pf = process.env.PROGRAMFILES || 'C:\\Program Files';
      const pf86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
      const local = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || '', 'AppData', 'Local');
      candidates.push(path.join(pf, 'Vivaldi', 'Application', 'vivaldi.exe'));
      candidates.push(path.join(pf86, 'Vivaldi', 'Application', 'vivaldi.exe'));
      candidates.push(path.join(local, 'Programs', 'Vivaldi', 'Application', 'vivaldi.exe'));
      candidates.push(path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'));
      candidates.push(path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'));
      candidates.push(path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    } else if (process.platform === 'darwin') {
      candidates.push('/Applications/Vivaldi.app/Contents/MacOS/Vivaldi');
      candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
      candidates.push('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
    } else {
      candidates.push('/usr/bin/vivaldi');
      candidates.push('/usr/bin/vivaldi-stable');
      candidates.push('/usr/bin/google-chrome');
      candidates.push('/usr/bin/chromium-browser');
      candidates.push('/usr/bin/chromium');
    }
    for (const c of candidates) {
      if (c && fs.existsSync(c)) {
        console.log('[puppeteer] found browser executable:', c);
        opts.executablePath = c;
        return opts;
      }
    }
  } catch (e) {
    console.warn('[puppeteer] error while detecting browser executable', e && e.message);
  }
  return opts;
}

function readTemplate(name) {
  const file = path.join(__dirname, 'templates', name);
  try {
    const buf = fs.readFileSync(file);
    const ascii = buf.toString('ascii');
    const m = ascii.match(/charset\s*=\s*['\"]?([^'\"\s>]+)/i);
    const encoding = (m && m[1]) ? m[1].toLowerCase() : 'utf8';
    let decoded = null;
    if (['windows-1252', 'cp1252', 'win1252', 'iso-8859-1', 'latin1'].includes(encoding)) {
      decoded = iconv.decode(buf, 'windows-1252');
    } else {
      try { decoded = buf.toString(encoding); } catch (e) { decoded = buf.toString('utf8'); }
    }
    decoded = decoded.replace(/<meta[^>]*charset=[^>]*>/i, '<meta http-equiv="Content-Type" content="text/html; charset=utf-8">');
    if (!/\.report-injected-css\b/i.test(decoded)) {
      const css = `\n<style class="report-injected-css">\n@page { size: A4 landscape; margin: 10mm; }\n@media print { body { -webkit-print-color-adjust: exact; } }\nbody { box-sizing: border-box; }\nimg { max-width: 120px; height: auto; display: block; }\nspan[style*="position:absolute"] img, img[v\\:shapes], v\\:imagedata { max-width: 120px !important; height: auto !important; }\n.report-wrapper { width: 297mm; box-sizing: border-box; }\n</style>\n`;
      decoded = decoded.replace(/<head(.*?)>/i, `<head$1>` + css);
    }
    return decoded;
  } catch (e) {
    throw new Error('Template not found: ' + name);
  }
}

function applyPlaceholders(tmpl, values = {}, rawHtmlKeys = []) {
  if (!tmpl) return tmpl;
  for (const k of Object.keys(values || {})) {
    const placeholder = `<!--${k}-->`;
    const v = values[k] == null ? '' : String(values[k]);
    if (rawHtmlKeys && rawHtmlKeys.includes(k)) {
      tmpl = tmpl.split(placeholder).join(v);
    } else {
      tmpl = tmpl.split(placeholder).join(escapeHtml(v));
    }
  }
  return tmpl;
}

function escapeHtml(input) {
  if (!input) return '';
  return String(input).replace(/[&<>\"]+/g, function(s) {
    return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[s]);
  });
}

function buildSimpleReport({ title, subtitle, tablesHtml, headerImg }) {
  const headerImageTag = headerImg ? `<img src="${headerImg}" style="max-width:120px; height:auto; display:block; float:left; margin-right:12px;">` : '';
  const css = `
    <style>
      @page { size: A4 landscape; margin: 10mm; }
      body { font-family: 'Times New Roman', serif; color:#000; background:#fff; }
      .report-header { overflow: hidden; padding: 8px 0 18px 0; }
      .report-title { text-align:center; font-size:18px; font-weight:bold; }
      .report-subtitle { text-align:center; margin-bottom:12px; }
      table { width:100%; border-collapse:collapse; margin-bottom:12px; font-size:12px; }
      th, td { border:1px solid #333; padding:6px 8px; }
      th { background:#eee; }
      .section-title { font-weight:bold; margin-top:8px; margin-bottom:6px; }
      .report-entry-list { display:flex; flex-direction:column; gap:10px; }
      .report-entry-card { border:1px solid #000; border-radius:4px; padding:10px 12px; background:#fff; }
      .report-entry-grid { display:grid; grid-template-columns: 1.8fr 0.9fr 0.9fr; gap:8px; margin-bottom:8px; }
      .report-entry-field { border:1px solid #000; padding:6px 8px; min-height:42px; }
      .report-entry-field.full { grid-column:1 / -1; }
      .report-entry-label { display:block; font-weight:bold; font-size:11px; margin-bottom:4px; text-transform:uppercase; }
      .report-entry-value { font-size:12px; white-space:pre-wrap; word-break:break-word; }
      .report-empty-state { border:1px dashed #999; padding:14px; text-align:center; color:#666; }
      .footer { text-align:center; margin-top:28px; }
    </style>
  `;
  const body = `
    <div class="report-header">${headerImageTag}<div style="overflow:hidden"> <div class="report-title">${title || ''}</div><div class="report-subtitle">${subtitle || ''}</div></div></div>
    ${Array.isArray(tablesHtml) ? tablesHtml.join('\n') : (tablesHtml || '')}
    <div class="footer">Generado: ${new Date().toLocaleString()}</div>
  `;
  return `<!doctype html><html><head><meta charset="utf-8">${css}</head><body>${body}</body></html>`;
}

function buildCommissionRows(arr) {
  if (!arr || !arr.length) return '<tr><td colspan="9" style="text-align:center; color:#666;">No hay registros</td></tr>';
  return arr.map((it, idx) => {
    let from = it.from_date || '';
    let to = it.to_date || '';
    let leader = it.person_name || '';
    let destino = '';
    let personnelHtml = '';
    try {
      const details = (typeof it.details === 'string') ? JSON.parse(it.details) : (it.details || {});
      if (details) {
        if (details.leader) leader = details.leader.nombre || details.leader.name || leader;
        destino = details.destination || details.destino || details.location || details.lugar || destino || (it.title || '');
        if (Array.isArray(details.personnel) && details.personnel.length) {
          personnelHtml = details.personnel.map(p => ((p.grado || '') + ' ' + (p.nombre || p.nombres || p.name || '')).trim() + (p.cedula ? (' — ' + p.cedula) : '')).join('<br>');
        }
      }
    } catch (e) {}
    let days = '';
    try {
      const f = from ? new Date(from) : null;
      const t = to ? new Date(to) : null;
      if (f && t) {
        const diff = Math.round((t - f) / (1000 * 60 * 60 * 24)) + 1;
        days = String(diff);
      }
    } catch (e) {}
    const obs = '';
    return `<tr><td class="center">${idx + 1}</td><td>${escapeHtml(leader)}</td><td>${escapeHtml(it.cedula || '')}</td><td>${escapeHtml(it.grado || '')}</td><td>${escapeHtml(destino)}</td><td>${escapeHtml(from)}</td><td>${escapeHtml(to)}</td><td class="center">${escapeHtml(days)}</td><td>${escapeHtml(obs)}</td></tr>`;
  }).join('\n');
}

function buildPermitEntryCard(it) {
  const entry = (typeof it.details === 'string') ? (() => { try { return JSON.parse(it.details || '{}'); } catch (e) { return {}; } })() : (it.details || {});

  let from = it.from_date || '';
  let to = it.to_date || '';
  let person = it.person_name || '';
  let destino = '';
  let observ = '';
  let tipo = '';

  if (entry) {
    destino = entry.destination || entry.destino || entry.lugar || entry.location || it.title || '';
    person = person || (entry.leader && (entry.leader.nombre || entry.leader.name || entry.leader.apellidos || '')) || '';
    observ = entry.observaciones || entry.observacion || entry.observ || '';
    tipo = entry.tipo || entry.tipo_permiso || entry.type || '';
  }

  const types = ['Permiso', 'Reposo', 'Salida', 'Otro'];
  const typesHtml = types.map(t => `
    <span style="display:inline-block; margin-right:8px;">${(t.toLowerCase() === (tipo || '').toString().toLowerCase()) ? 'X' : '&nbsp;'} ${escapeHtml(t)}</span>
  `).join('');

  return `
    <div class="report-entry-card">
      <div class="report-entry-grid">
        <div class="report-entry-field">
          <span class="report-entry-label">Datos del agraciado(a)</span>
          <div class="report-entry-value">${escapeHtml(person || '—')}</div>
        </div>
        <div class="report-entry-field">
          <span class="report-entry-label">Desde</span>
          <div class="report-entry-value">${escapeHtml(from || '—')}</div>
        </div>
        <div class="report-entry-field">
          <span class="report-entry-label">Hasta</span>
          <div class="report-entry-value">${escapeHtml(to || '—')}</div>
        </div>
        <div class="report-entry-field full">
          <span class="report-entry-label">Lugar de destino</span>
          <div class="report-entry-value">${escapeHtml(destino || '—')}</div>
        </div>
        <div class="report-entry-field full">
          <span class="report-entry-label">Tipo</span>
          <div class="report-entry-value">${typesHtml}</div>
        </div>
        <div class="report-entry-field full">
          <span class="report-entry-label">Observaciones</span>
          <div class="report-entry-value">${escapeHtml(observ || '—')}</div>
        </div>
      </div>
    </div>
  `;
}

function buildPermitReportHtml(rows, { title, subtitle, headerImg }) {
  const cardsHtml = (rows || []).map(it => buildPermitEntryCard(it)).join('\n');
  const content = cardsHtml ? `<div class="report-entry-list">${cardsHtml}</div>` : '<div class="report-empty-state">No hay registros</div>';
  return buildSimpleReport({ title, subtitle, tablesHtml: [content], headerImg });
}

async function renderPdfFromHtml(puppeteer, html, filenamePrefix) {
  if (!puppeteer) {
    return { html, note: 'puppeteer_not_installed' };
  }
  let browser;
  try {
    browser = await puppeteer.launch(getPuppeteerLaunchOptions());
  } catch (e) {
    console.error(`Puppeteer launch failed (${filenamePrefix})`, e && e.message);
    return { html, note: 'puppeteer_launch_failed', error: e && e.message };
  }
  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 900 });
  await page.setContent(html, { waitUntil: 'networkidle0' });
  const pdfBuffer = await page.pdf({
    format: 'A4',
    landscape: true,
    printBackground: true,
    preferCSSPageSize: true,
    margin: { top: '8mm', bottom: '10mm', left: '10mm', right: '10mm' }
  });
  await browser.close();
  return { pdfBuffer, note: 'pdf' };
}

function parseDetails(value) {
  if (typeof value !== 'string') return value || {};
  try { return JSON.parse(value || '{}') || {}; } catch (e) { return {}; }
}

function formatReportDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
}

function classifyCategory(value) {
  const text = String(value || '').toUpperCase().replace(/[\-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (text.includes('SUPERIOR')) return 'oficialesSuperiores';
  if (text.includes('SUBALTERNO')) return 'oficialesSubalternos';
  if (text.includes('PROFESIONAL')) return 'tropasProfesionales';
  if (text.includes('ALISTADA')) return 'tropasAlistadas';
  return null;
}

function countCommissionCategories(personnel) {
  const counts = { oficialesSuperiores: 0, oficialesSubalternos: 0, tropasProfesionales: 0, tropasAlistadas: 0 };
  (Array.isArray(personnel) ? personnel : []).forEach(person => {
    const key = classifyCategory(person.categoria || person.categoria_name || person.category);
    if (key) counts[key] += 1;
  });
  return counts;
}

async function createCommissionReportCounts(db, personnel) {
  const baseCounts = countCommissionCategories(personnel);
  const cedulas = [...new Set((personnel || []).map(person => String(person.cedula || '').replace(/\D+/g, '')).filter(Boolean))];
  if (!cedulas.length) return baseCounts;
  const placeholders = cedulas.map(() => '?').join(',');
  const sql = `SELECT DISTINCT p.cedula, UPPER(TRIM(COALESCE(c.slug, c.name, p.categoria, ''))) AS cat_text
    FROM personal p LEFT JOIN categories c ON p.categoria_id = c.id
    WHERE REPLACE(REPLACE(REPLACE(REPLACE(p.cedula, '-', ''), '.', ''), ' ', ''), '/', '') IN (${placeholders})`;
  return new Promise(resolve => db.all(sql, cedulas, (err, rows) => {
    if (err) return resolve(baseCounts);
    const counts = { oficialesSuperiores: 0, oficialesSubalternos: 0, tropasProfesionales: 0, tropasAlistadas: 0 };
    const found = new Set();
    (rows || []).forEach(row => {
      const cedula = String(row.cedula || '').replace(/\D+/g, '');
      if (!cedula) return;
      found.add(cedula);
      const key = classifyCategory(row.cat_text);
      if (key) counts[key] += 1;
    });
    cedulas.filter(cedula => !found.has(cedula)).forEach(() => {
      Object.keys(baseCounts).forEach(key => { counts[key] += baseCounts[key]; });
    });
    return resolve(counts);
  }));
}

async function buildCommissionWorkbook(row, details, categoryCounts) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(COMMISSION_XLSX_TEMPLATE);
  const sheet = workbook.getWorksheet(1);
  const leader = details.leader || {};
  const leaderName = `${leader.nombre || leader.name || ''} ${leader.apellidos || ''}`.trim() || row.person_name || '';
  const destination = details.destination || details.destino || details.location || details.lugar || row.title || '';
  const observations = details.observaciones || details.observacion || details.observ || '';
  const today = new Date();
  const cityDate = `PUNTO FIJO, ${String(today.getDate()).padStart(2, '0')}-${String(today.getMonth() + 1).padStart(2, '0')}-${today.getFullYear()}`;
  for (let column = 2; column <= 10; column += 1) sheet.getRow(8).getCell(column).value = cityDate;
  sheet.getCell('B13').value = leaderName;
  sheet.getCell('E13').value = formatReportDate(row.from_date);
  sheet.getCell('G13').value = formatReportDate(row.to_date);
  sheet.getCell('J13').value = destination;
  [['C15', categoryCounts.oficialesSuperiores], ['C16', categoryCounts.oficialesSubalternos], ['C17', categoryCounts.tropasProfesionales], ['C18', categoryCounts.tropasAlistadas], ['C19', Object.values(categoryCounts).reduce((sum, value) => sum + value, 0)]].forEach(([address, value]) => {
    const cell = sheet.getCell(address);
    cell.value = value;
    cell.numFmt = '00';
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });
  sheet.getCell('E16').value = observations;
  sheet.getCell('E16').alignment = { wrapText: true, vertical: 'top', horizontal: 'left' };
  sheet.pageSetup.orientation = 'landscape';
  sheet.pageSetup.paperSize = 9;
  sheet.pageSetup.fitToWidth = 1;
  sheet.pageSetup.fitToHeight = 0;
  sheet.pageSetup.fitToPage = true;
  return workbook;
}

async function buildPermitWorkbook(row, details) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(PERMIT_XLSX_TEMPLATE);
  const sheet = workbook.getWorksheet(1);
  const person = details.leader || details;
  const personName = row.person_name || `${person.nombre || person.name || ''} ${person.apellidos || ''}`.trim();
  const destination = details.destination || details.destino || details.lugar || details.location || row.title || '';
  const observations = details.observaciones || details.observacion || details.observ || '';
  const today = new Date();
  const cityDate = `PUNTO FIJO, ${String(today.getDate()).padStart(2, '0')}-${String(today.getMonth() + 1).padStart(2, '0')}-${today.getFullYear()}`;
  for (let column = 2; column <= 10; column += 1) sheet.getRow(8).getCell(column).value = cityDate;
  sheet.getCell('B13').value = personName;
  sheet.getCell('E13').value = formatReportDate(row.from_date);
  sheet.getCell('G13').value = formatReportDate(row.to_date);
  sheet.getCell('J13').value = destination;
  sheet.getCell('E16').value = observations;
  sheet.getCell('E16').alignment = { wrapText: true };
  sheet.pageSetup.orientation = 'landscape';
  sheet.pageSetup.paperSize = 9;
  sheet.pageSetup.fitToWidth = 1;
  sheet.pageSetup.fitToHeight = 0;
  sheet.pageSetup.fitToPage = true;
  return workbook;
}

function copyWorksheet(source, target) {
  target.pageSetup = Object.assign({}, source.pageSetup || {});
  target.properties = Object.assign({}, source.properties || {});
  source.eachRow({ includeEmpty: true }, (sourceRow, rowNumber) => {
    const targetRow = target.getRow(rowNumber);
    targetRow.height = sourceRow.height;
    sourceRow.eachCell({ includeEmpty: true }, (sourceCell, columnNumber) => {
      const targetCell = targetRow.getCell(columnNumber);
      targetCell.value = sourceCell.value;
      targetCell.style = Object.assign({}, sourceCell.style || {});
      targetCell.numFmt = sourceCell.numFmt;
    });
  });
  Object.keys(source._merges || {}).forEach(range => { try { target.mergeCells(range); } catch (e) {} });
}

async function convertWorkbookToPdf(buffer, filename) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartaccess-report-'));
  const safeFilename = String(filename || 'report').replace(/[^a-zA-Z0-9_-]/g, '_');
  const xlsxPath = path.join(tempDir, `${safeFilename}.xlsx`);
  const pdfPath = path.join(tempDir, `${safeFilename}.pdf`);
  const profilePath = path.join(tempDir, 'libreoffice-profile');
  const envPath = process.env.LIBREOFFICE_PATH || process.env.SOFFICE_PATH;
  const candidates = [
    envPath,
    ...(process.platform === 'win32' ? [
      path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'LibreOffice', 'program', 'soffice.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'LibreOffice', 'program', 'soffice.exe')
    ] : ['/usr/bin/soffice', '/usr/local/bin/soffice'])
  ].filter(Boolean);
  const soffice = candidates.find(candidate => fs.existsSync(candidate)) || 'soffice';

  try {
    fs.writeFileSync(xlsxPath, buffer);
    await new Promise((resolve, reject) => {
      execFile(soffice, [
        '--headless',
        `-env:UserInstallation=${pathToFileURL(profilePath).href}`,
        '--convert-to', 'pdf',
        '--outdir', tempDir,
        xlsxPath
      ], { timeout: 120000, windowsHide: true }, error => error ? reject(error) : resolve());
    });
    if (!fs.existsSync(pdfPath) || fs.statSync(pdfPath).size < 5) {
      throw new Error('PDF conversion failed or produced an empty file');
    }
    const pdf = fs.readFileSync(pdfPath);
    if (pdf.subarray(0, 5).toString() !== '%PDF-') {
      throw new Error('Report conversion did not produce a valid PDF');
    }
    return pdf;
  } finally {
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch (e) {}
  }
}

module.exports = function registerReportRoutes(app, deps) {
  const { db, puppeteer } = deps || {};

  app.post('/api/reports/comisiones', async (req, res) => {
    try {
      const body = req.body || {};
      const limit = Number(body.limit || 200);
      const preview = !!body.preview;
      const rows = await new Promise((resolve, reject) => db.all('SELECT * FROM requests WHERE type = ? ORDER BY COALESCE(from_date, created_at) DESC LIMIT ?', ['comision', limit], (err, rows) => err ? reject(err) : resolve(rows)));
      const now = new Date();
      const recentWindowDays = 30;
      const recentSince = new Date(now.getTime() - (recentWindowDays * 24 * 60 * 60 * 1000));
      const recent = [], inprogress = [], scheduled = [];

      for (const it of (rows || [])) {
        let f = null, t = null;
        try { f = it.from_date ? new Date(it.from_date) : null; } catch (e) { f = null; }
        try { t = it.to_date ? new Date(it.to_date) : null; } catch (e) { t = null; }
        const isInProgress = f && t && f <= now && now <= t;
        const isScheduled = f && f > now;
        const isRecent = (t && t < now && t >= recentSince) || (it.created_at && new Date(it.created_at) >= recentSince) || (!f && !t && it.created_at && new Date(it.created_at) >= recentSince);
        if (isInProgress) inprogress.push(it);
        else if (isScheduled) scheduled.push(it);
        else if (isRecent) recent.push(it);
        else recent.push(it);
      }

      let tmpl;
      try { tmpl = readTemplate('REPORTE(COMISION).html'); } catch (e) {
        try { tmpl = readTemplate('comision_report.html'); } catch (e2) { tmpl = null; }
      }
      const recentHtml = buildCommissionRows(recent);
      const inprogressHtml = buildCommissionRows(inprogress);
      const scheduledHtml = buildCommissionRows(scheduled);

      if (tmpl && /<!--TABLE_RECENT-->/.test(tmpl)) {
        tmpl = tmpl.replace('<!--TABLE_RECENT-->', recentHtml);
        tmpl = tmpl.replace('<!--TABLE_INPROGRESS-->', inprogressHtml);
        tmpl = tmpl.replace('<!--TABLE_SCHEDULED-->', scheduledHtml);
      } else {
        const tables = [
          `<div class="section-title">Recientes</div><table><thead><tr><th>#</th><th>Nombre</th><th>Cédula</th><th>Grado</th><th>Destino</th><th>Desde</th><th>Hasta</th><th>Días</th><th>Obs</th></tr></thead><tbody>${recentHtml}</tbody></table>`,
          `<div class="section-title">En curso</div><table><thead><tr><th>#</th><th>Nombre</th><th>Cédula</th><th>Grado</th><th>Destino</th><th>Desde</th><th>Hasta</th><th>Días</th><th>Obs</th></tr></thead><tbody>${inprogressHtml}</tbody></table>`,
          `<div class="section-title">Programadas</div><table><thead><tr><th>#</th><th>Nombre</th><th>Cédula</th><th>Grado</th><th>Destino</th><th>Desde</th><th>Hasta</th><th>Días</th><th>Obs</th></tr></thead><tbody>${scheduledHtml}</tbody></table>`
        ];
        tmpl = buildSimpleReport({ title: 'RELACIÓN DEL PERSONAL MILITAR DESPLEGADO EN COMISIONES DEL SERVICIO', subtitle: '', tablesHtml: tables, headerImg: '/html/REPORTE(COMISION)_archivos/image002.png' });
      }

      tmpl = applyPlaceholders(tmpl, {
        REPORT_DATE: new Date().toLocaleString(),
        REPORT_NUMBER: String(Date.now()),
        LOGO_SRC: '/html/REPORTE(COMISION)_archivos/image002.png',
        TABLE_RECENT: recentHtml,
        TABLE_INPROGRESS: inprogressHtml,
        TABLE_SCHEDULED: scheduledHtml
      }, ['TABLE_RECENT', 'TABLE_INPROGRESS', 'TABLE_SCHEDULED']);

      if (preview || !puppeteer) {
        return res.json({ success: true, html: tmpl, note: puppeteer ? 'preview' : 'puppeteer_not_installed' });
      }

      const result = await renderPdfFromHtml(puppeteer, tmpl, 'reporte_comisiones');
      if (result.pdfBuffer) {
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="reporte_comisiones_${new Date().toISOString().slice(0,10)}.pdf"`);
        return res.send(result.pdfBuffer);
      }
      return res.json({ success: true, html: result.html, note: result.note, error: result.error });
    } catch (e) {
      console.error('Failed to generate commissions report', e);
      return res.status(500).json({ success: false, error: e && e.message });
    }
  });

  app.post('/api/reports/permisos', async (req, res) => {
    try {
      const body = req.body || {};
      const limit = Number(body.limit || 200);
      const preview = !!body.preview;
      const requestType = body.requestType === 'reposo' ? 'reposo' : (body.requestType === 'permiso' ? 'permiso' : null);
      const activeOnly = (typeof body.activeOnly === 'undefined') ? true : !!body.activeOnly;
      let rows = [];
      if (activeOnly) {
        const sql = `SELECT * FROM requests WHERE ${requestType ? 'type = ?' : "type IN ('permiso','reposo')"} AND (
          (from_date IS NOT NULL AND to_date IS NOT NULL AND datetime('now') BETWEEN datetime(from_date) AND datetime(to_date))
          OR (from_date IS NOT NULL AND (to_date IS NULL OR to_date = '') AND datetime('now') >= datetime(from_date))
        ) ORDER BY COALESCE(from_date, created_at) DESC`;
        rows = await new Promise((resolve, reject) => db.all(sql, requestType ? [requestType] : [], (err, r) => err ? reject(err) : resolve(r)));
      } else {
        const sql = requestType
          ? 'SELECT * FROM requests WHERE type = ? ORDER BY COALESCE(from_date, created_at) DESC LIMIT ?'
          : 'SELECT * FROM requests WHERE type IN (?,?) ORDER BY COALESCE(from_date, created_at) DESC LIMIT ?';
        const params = requestType ? [requestType, limit] : ['permiso', 'reposo', limit];
        rows = await new Promise((resolve, reject) => db.all(sql, requestType ? params : [...params, limit], (err, r) => err ? reject(err) : resolve(r)));
      }

      const buildRows = (list) => {
        if (!list || !list.length) return '<tr><td colspan="6" style="text-align:center; color:#666;">No hay registros</td></tr>';
        return list.map((it, idx) => {
          let from = it.from_date || '';
          let to = it.to_date || '';
          let personnel = '';
          try {
            let details = it.details || {};
            if (typeof details === 'string') details = JSON.parse(details);
            if (details) {
              if (Array.isArray(details.personnel) && details.personnel.length) personnel = details.personnel.map(p => ((p.grado || '') + ' ' + (p.nombre || p.nombres || p.name || '')).trim()).join('; ');
              else if (details.leader) personnel = ((details.leader.grado || '') + ' ' + (details.leader.nombre || details.leader.name || '')).trim();
            }
          } catch (e) { personnel = it.person_name || ''; }
          const destino = (() => { try { const d = (typeof it.details === 'string') ? JSON.parse(it.details) : it.details || {}; return d.destination || d.destino || d.lugar || it.title || ''; } catch (e) { return it.title || ''; } })();
          let estado = '';
          try {
            const now = new Date();
            const fdt = from ? new Date(from) : null;
            const tdt = to ? new Date(to) : null;
            if (fdt && tdt && fdt <= now && now <= tdt) estado = 'En Curso';
            else if (fdt && fdt > now) estado = 'Programada';
            else estado = 'Finalizada';
          } catch (e) { estado = ''; }
          return `<tr><td>${idx + 1}</td><td>${escapeHtml(from)}</td><td>${escapeHtml(to)}</td><td>${escapeHtml(personnel)}</td><td>${escapeHtml(destino)}</td><td>${escapeHtml(estado)}</td></tr>`;
        }).join('\n');
      };

      const rowsHtml = buildRows(rows);
      let tmpl = '';
      try { tmpl = readTemplate('REPORTE(PERMISOS).html'); } catch (e) { tmpl = null; }
      if (tmpl && /<!--TABLE_RECENT-->/.test(tmpl)) {
        tmpl = tmpl.replace('<!--REPORT_DATE-->', new Date().toLocaleString());
        tmpl = tmpl.replace('<!--REPORT_NUMBER-->', String(Date.now()));
      } else {
        const tableHtml = `<table><thead><tr><th>#</th><th>Desde</th><th>Hasta</th><th>Personal</th><th>Destino</th><th>Estado</th></tr></thead><tbody>${rowsHtml}</tbody></table>`;
        tmpl = buildSimpleReport({ title: 'Reporte de Permisos y Reposos', subtitle: '', tablesHtml: [tableHtml], headerImg: '/html/REPORTE(PERMISOS)_archivos/image001.png' });
      }

      const reportTitle = requestType === 'reposo' || (rows || []).some(it => (it.type || '').toString().toLowerCase() === 'reposo')
        ? 'RELACIÓN DEL PERSONAL MILITAR EN LA CONDICIÓN DE REPOSO'
        : 'RELACIÓN DEL PERSONAL MILITAR EN LA CONDICIÓN DE PERMISO';
      const reportSubtitle = activeOnly ? 'Registros vigentes al momento de generar el reporte' : 'Listado completo de registros';
      tmpl = buildPermitReportHtml(rows, { title: reportTitle, subtitle: reportSubtitle, headerImg: '/html/REPORTE(PERMISOS)_archivos/image001.png' });

      if (preview || !puppeteer) {
        return res.json({ success: true, html: tmpl, note: puppeteer ? 'preview' : 'puppeteer_not_installed' });
      }

      const result = await renderPdfFromHtml(puppeteer, tmpl, 'reporte_permisos');
      if (result.pdfBuffer) {
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="reporte_permisos_${new Date().toISOString().slice(0,10)}.pdf"`);
        return res.send(result.pdfBuffer);
      }
      return res.json({ success: true, html: result.html, note: result.note, error: result.error });
    } catch (e) {
      console.error('Failed to generate permits report', e);
      return res.status(500).json({ success: false, error: e && e.message });
    }
  });

  app.post('/api/reports/personal', async (req, res) => {
    try {
      const body = req.body || {};
      const limit = Number(body.limit || 1000);
      const preview = !!body.preview;
      const category = (body.category || '').toString().trim();

      function getDivisionQueryOptions(categorySlug) {
        const slug = (categorySlug || '').toString().toLowerCase().trim()
          .normalize('NFD').replace(/\p{Diacritic}/gu, '')
          .replace(/[\s_]+/g, '-')
          .replace(/[^a-z0-9-]/g, '')
          .replace(/-+/g, '-');
        const g1 = ['personal-g-1', 'oficiales-almirantes', 'oficiales-superiores', 'oficiales-subalternos', 'tropa-profesional', 'tropa-alistada'];
        if (!slug) return null;
        if (slug === 'inteligencia' || slug === 'inteligencia-g-2' || slug === 'g-2') {
          return { slugs: ['inteligencia-g-2'], label: 'INTELIGENCIA (G-2)' };
        }
        if (slug === 'operaciones' || slug === 'operaciones-g-3' || slug === 'g-3') {
          return { slugs: ['operaciones-g-3'], label: 'OPERACIONES (G-3)' };
        }
        if (slug === 'logistica' || slug === 'logistica-g-4' || slug === 'g-4') {
          return { slugs: ['logistica-g-4'], label: 'LOGÍSTICA (G-4)' };
        }
        if (slug === 'desarrollo' || slug === 'desarrollo-nacional' || slug.includes('desarrollo') || slug.includes('g-5') || slug === 'g-5') {
          return { slugs: ['desarrollo', 'desarrollo-nacional', 'desarrollo-nacional-g-5'], label: 'DESARROLLO NACIONAL (G-5)' };
        }
        if (['personal-g-1', 'g-1', 'personal', 'plana-mayor'].includes(slug)) {
          return { slugs: g1, label: 'PERSONAL (G-1)' };
        }
        if (slug.startsWith('int_') || slug.startsWith('int-')) {
          const bareSlug = slug.replace(/^int[_-]/, '');
          return { slugs: [bareSlug], label: 'INTELIGENCIA (G-2)' };
        }
        if (slug.startsWith('op_') || slug.startsWith('op-')) {
          const bareSlug = slug.replace(/^op[_-]/, '');
          return { slugs: [bareSlug], label: 'OPERACIONES (G-3)' };
        }
        if (slug.startsWith('log_') || slug.startsWith('log-')) {
          const bareSlug = slug.replace(/^log[_-]/, '');
          return { slugs: [bareSlug], label: 'LOGÍSTICA (G-4)' };
        }
        if (slug.startsWith('des_') || slug.startsWith('des-')) {
          const bareSlug = slug.replace(/^des[_-]/, '');
          return { slugs: [bareSlug], label: 'DESARROLLO NACIONAL (G-5)' };
        }
        if (g1.includes(slug)) {
          return { slugs: [slug], label: 'PERSONAL (G-1)' };
        }
        return { slugs: [slug], label: categorySlug.toString().toUpperCase().replace(/[-_]/g, ' ') };
      }

      const divisionOptions = getDivisionQueryOptions(category);
      const rows = await new Promise((resolve, reject) => {
        const fetchAll = () => db.all('SELECT * FROM personal ORDER BY id ASC LIMIT ?', [limit], (err, rows) => err ? reject(err) : resolve(rows));
        if (!category) return fetchAll();
        if (!divisionOptions || !divisionOptions.slugs.length) return fetchAll();

        const textConditions = divisionOptions.slugs.map(() => "UPPER(REPLACE(REPLACE(TRIM(COALESCE(categoria, '')), '-', ' '), '_', ' ')) = ?").join(' OR ');
        const textCategoryParams = divisionOptions.slugs.map(slug => slug.replace(/[-_]/g, ' ').toUpperCase());
        db.all(`SELECT * FROM personal WHERE ${textConditions} ORDER BY id ASC LIMIT ?`, [...textCategoryParams, limit], (err2, rows2) => err2 ? reject(err2) : resolve(rows2));
      });

      const divisionLabel = divisionOptions ? divisionOptions.label : 'REPORTE DE PERSONAL';
      const reportHeader = category ? `REPORTE DE PERSONAL - ${divisionLabel}` : 'REPORTE DE PERSONAL';
      function getDisplayRank(grado) {
        const map = { lic: 'Licenciado', ing: 'Ingeniero', mtro: 'Maestro', dr: 'Doctor' };
        return map[grado] || grado;
      }

      const personnelData = rows.map(p => ({
        rank: getDisplayRank(p.grado) || '',
        fullName: (p.nombres || '') + ' ' + (p.apellidos || ''),
        idNumber: p.cedula || ''
      }));
      if (personnelData.length > 0) {
        personnelData[personnelData.length - 1].idNumber = personnelData[personnelData.length - 1].idNumber.replace(/^V-/, '');
      }

      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.readFile(path.join(__dirname, 'templates', 'LISTADOGENERAL.xlsx'));
      const sheet = workbook.getWorksheet(1);
      sheet.headerFooter = sheet.headerFooter || {};
      sheet.headerFooter.oddFooter = '&LGenerado: &D &T&CInformación Confidencial - Uso Interno&RPágina &P de &N';

      const titleRow = sheet.getRow(10);
      titleRow.getCell(1).value = reportHeader;
      sheet.mergeCells('A10:H10');
      titleRow.font = { name: 'Times New Roman', size: 14, bold: true };
      titleRow.alignment = { horizontal: 'center' };
      titleRow.height = 24;

      // The template's first data row is row 12. Extend it by inserting rows
      // before the signature block, then copy the template row's formatting.
      const firstDataRow = 12;
      if (personnelData.length > 1) {
        sheet.spliceRows(firstDataRow + 1, 0, ...Array.from({ length: personnelData.length - 1 }, () => []));
      }
      const templateRow = sheet.getRow(firstDataRow);
      for (const [index, person] of personnelData.entries()) {
        const rowNumber = firstDataRow + index;
        const row = sheet.getRow(rowNumber);
        if (rowNumber !== firstDataRow) {
          row.height = templateRow.height || 15.75;
          for (let column = 1; column <= 9; column += 1) {
            row.getCell(column).style = Object.assign({}, templateRow.getCell(column).style || {});
          }
          sheet.mergeCells(`C${rowNumber}:D${rowNumber}`);
          sheet.mergeCells(`E${rowNumber}:G${rowNumber}`);
        }
        row.getCell(2).value = index + 1;
        row.getCell(3).value = person.rank;
        row.getCell(5).value = person.fullName.trim();
        row.getCell(8).value = person.idNumber;
        row.font = { name: 'Times New Roman', size: 12 };
        row.alignment = { horizontal: 'center', vertical: 'middle' };
        row.height = templateRow.height || 15.75;
      }

      const lastReportRow = Math.max(26 + Math.max(0, personnelData.length - 1), firstDataRow + personnelData.length - 1);
      sheet.pageSetup.printArea = `A1:H${lastReportRow}`;
      sheet.pageSetup.paperSize = 1;
      sheet.pageSetup.orientation = 'portrait';
      sheet.pageSetup.horizontalCentered = true;
      sheet.pageSetup.fitToPage = true;
      sheet.pageSetup.fitToWidth = 1;
      sheet.pageSetup.fitToHeight = 0;
      sheet.pageSetup.margins = { left: 0.5, right: 0.5, top: 0.5, bottom: 0.5, header: 0.25, footer: 0.25 };

      const fileName = `reporte_personal_${Date.now()}`;
      const workbookBuffer = await workbook.xlsx.writeBuffer();
      const pdfBuffer = await convertWorkbookToPdf(workbookBuffer, fileName);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `${preview ? 'inline' : 'attachment'}; filename="${fileName}.pdf"`);
      return res.send(pdfBuffer);
    } catch (e) {
      console.error('Failed to generate personal report', e);
      return res.status(500).json({ success: false, error: e && e.message });
    }
  });

  // Dedicated Excel/PDF export handlers. Keep these after the HTML report handlers
  // so all report generation shares the same module-owned helpers.
  app.get('/api/reports/comisiones.xlsx', async (req, res) => {
    const limit = Math.min(1000, parseInt(req.query.limit, 10) || 1000);
    db.all("SELECT r.*, p.nombres || ' ' || p.apellidos as person_name FROM requests r LEFT JOIN personal p ON r.person_id = p.id WHERE LOWER(r.type) = 'comision' ORDER BY datetime(r.created_at) ASC LIMIT ?", [limit], async (err, rows) => {
      if (err) return res.status(500).json({ success: false, error: err.message });
      if (!rows || rows.length === 0) return res.status(404).json({ success: false, error: 'No hay comisiones para exportar' });
      try {
        let workbook;
        for (let index = 0; index < rows.length; index += 1) {
          const row = rows[index];
          const details = parseDetails(row.details);
          const counts = await createCommissionReportCounts(db, Array.isArray(details.personnel) ? details.personnel : []);
          const source = await buildCommissionWorkbook(row, details, counts);
          if (!workbook) {
            workbook = source;
            source.getWorksheet(1).name = `Comision ${index + 1}`;
          } else {
            copyWorksheet(source.getWorksheet(1), workbook.addWorksheet(`Comision ${index + 1}`));
          }
        }
        const buffer = await workbook.xlsx.writeBuffer();
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="reporte_comisiones_${new Date().toISOString().slice(0, 10)}.xlsx"`);
        return res.send(buffer);
      } catch (exportErr) {
        return res.status(500).json({ success: false, error: exportErr.message || 'Failed to create Excel file' });
      }
    });
  });

  app.get('/api/reports/comision/:id.xlsx', async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ success: false, error: 'Invalid comisión id' });
    db.get("SELECT r.*, p.nombres || ' ' || p.apellidos as person_name FROM requests r LEFT JOIN personal p ON r.person_id = p.id WHERE r.id = ? AND LOWER(r.type) = 'comision'", [id], async (err, row) => {
      if (err) return res.status(500).json({ success: false, error: err.message });
      if (!row) return res.status(404).json({ success: false, error: 'Comisión not found' });
      try {
        const details = parseDetails(row.details);
        const counts = await createCommissionReportCounts(db, Array.isArray(details.personnel) ? details.personnel : []);
        const buffer = await (await buildCommissionWorkbook(row, details, counts)).xlsx.writeBuffer();
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="comision_${id}.xlsx"`);
        return res.send(buffer);
      } catch (exportErr) {
        return res.status(500).json({ success: false, error: exportErr.message || 'Failed to create Excel file' });
      }
    });
  });

  app.get('/api/reports/permiso/:id.xlsx', async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ success: false, error: 'Invalid permiso id' });
    db.get("SELECT r.*, p.nombres || ' ' || p.apellidos as person_name FROM requests r LEFT JOIN personal p ON r.person_id = p.id WHERE r.id = ? AND LOWER(r.type) IN ('permiso','reposo')", [id], async (err, row) => {
      if (err) return res.status(500).json({ success: false, error: err.message });
      if (!row) return res.status(404).json({ success: false, error: 'Permiso not found' });
      try {
        const buffer = await (await buildPermitWorkbook(row, parseDetails(row.details))).xlsx.writeBuffer();
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="permiso_${id}.xlsx"`);
        return res.send(buffer);
      } catch (exportErr) {
        return res.status(500).json({ success: false, error: exportErr.message || 'Failed to create Excel file' });
      }
    });
  });

  const registerPdfExport = (route, typeSql, filenamePrefix, buildWorkbook) => {
    app.get(route, async (req, res) => {
      const id = parseInt(req.params.id, 10);
      if (!id) return res.status(400).json({ success: false, error: `Invalid ${filenamePrefix} id` });
      db.get(`SELECT r.*, p.nombres || ' ' || p.apellidos as person_name FROM requests r LEFT JOIN personal p ON r.person_id = p.id WHERE r.id = ? AND ${typeSql}`, [id], async (err, row) => {
        if (err) return res.status(500).json({ success: false, error: err.message });
        if (!row) return res.status(404).json({ success: false, error: `${filenamePrefix} not found` });
        try {
          const buffer = await (await buildWorkbook(row, parseDetails(row.details))).xlsx.writeBuffer();
          const pdf = await convertWorkbookToPdf(buffer, `${filenamePrefix}_${id}`);
          res.setHeader('Content-Type', 'application/pdf');
          res.setHeader('Content-Disposition', `attachment; filename="${filenamePrefix}_${id}.pdf"`);
          return res.send(pdf);
        } catch (exportErr) {
          console.error(`Failed to generate ${filenamePrefix} PDF:`, exportErr.message || exportErr);
          return res.status(500).json({ success: false, error: 'Failed to generate PDF. Ensure LibreOffice is installed and available.' });
        }
      });
    });
  };

  registerPdfExport('/api/reports/comision/:id.pdf', "LOWER(r.type) = 'comision'", 'comision', async (row, details) => buildCommissionWorkbook(row, details, await createCommissionReportCounts(db, Array.isArray(details.personnel) ? details.personnel : [])));
  registerPdfExport('/api/reports/permiso/:id.pdf', "LOWER(r.type) IN ('permiso','reposo')", 'permiso', buildPermitWorkbook);

  app.get('/api/reports/comisiones.pdf', (req, res) => {
    const limit = Math.min(1000, parseInt(req.query.limit, 10) || 1000);
    db.all("SELECT r.*, p.nombres || ' ' || p.apellidos as person_name FROM requests r LEFT JOIN personal p ON r.person_id = p.id WHERE LOWER(r.type) = 'comision' ORDER BY datetime(r.created_at) DESC LIMIT ?", [limit], async (err, rows) => {
      if (err) return res.status(500).json({ success: false, error: err.message });
      const tableRows = buildCommissionRows(rows || []);
      const html = buildSimpleReport({
        title: 'RELACIÓN DEL PERSONAL MILITAR DESPLEGADO EN COMISIONES DEL SERVICIO',
        subtitle: '',
        tablesHtml: [`<table><thead><tr><th>#</th><th>Nombre</th><th>Cédula</th><th>Grado</th><th>Destino</th><th>Desde</th><th>Hasta</th><th>Días</th><th>Obs</th></tr></thead><tbody>${tableRows}</tbody></table>`],
        headerImg: '/html/REPORTE(COMISION)_archivos/image002.png'
      });
      if (!puppeteer) return res.type('text/html').send(html);
      const result = await renderPdfFromHtml(puppeteer, html, 'comisiones');
      if (!result.pdfBuffer) return res.type('text/html').send(result.html);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="comisiones.pdf"`);
      return res.send(result.pdfBuffer);
    });
  });

  app.get('/api/reports/personal.template', (req, res) => {
    try {
      let template;
      try {
        template = fs.readFileSync(path.join(__dirname, 'templates', 'LISTADOGENERAL.html'), 'utf8');
      } catch (e) {
        template = fs.readFileSync(path.join(__dirname, 'templates', 'personal_report.html'), 'utf8');
      }
      return res.type('text/html').send(template);
    } catch (e) {
      console.error('Failed to read personal report template', e && e.message);
      return res.status(500).json({ success: false, error: 'Could not load template' });
    }
  });

  return app;
};

module.exports.getPuppeteerLaunchOptions = getPuppeteerLaunchOptions;
module.exports.readTemplate = readTemplate;
module.exports.buildSimpleReport = buildSimpleReport;
module.exports.buildCommissionRows = buildCommissionRows;
module.exports.buildPermitReportHtml = buildPermitReportHtml;
module.exports.applyPlaceholders = applyPlaceholders;
module.exports.escapeHtml = escapeHtml;
