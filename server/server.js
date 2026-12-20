const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const rateLimit = require('express-rate-limit');
const helmet = require('helmet');
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const nodemailer = require('nodemailer');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const iconv = require('iconv-lite');
const { exec } = require('child_process');
const os = require('os');
// Load .env before local modules capture JWT/database configuration.
try {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
} catch (e) {
  try {
    const envPath = path.join(__dirname, '..', '.env');
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, 'utf8');
      content.split(/\r?\n/).forEach(line => {
        const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
        if (match && typeof process.env[match[1]] === 'undefined') {
          let value = match[2] || '';
          if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
          process.env[match[1]] = value;
        }
      });
    }
  } catch (ex) { /* ignore manual .env parsing errors */ }
}

const JWT_SECRET = require('./jwt-config');
if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
  const missingMailSettings = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM'].filter(name => !process.env[name]);
  if (missingMailSettings.length || !/^https:\/\//i.test(process.env.PUBLIC_URL || '')) {
    throw new Error('Production password reset requires SMTP_HOST, SMTP_USER, SMTP_PASS, SMTP_FROM, and an HTTPS PUBLIC_URL.');
  }
}

const jwt = require('jsonwebtoken');
const { state: dbState, openDbWithRetry, openPostgresDb, getTableInfo, setDatabase, setUseSupabaseDb } = require('./db');
const { getTokenFromRequest, htmlAuthMiddleware } = require('./page-protection');
const { apiAuthMiddleware, requireAdmin } = require('./auth');
const { normalizeStatus, slugifyName, normalizeDescriptor, getOrCreateCategoryId } = require('./helpers');
const { cleanupOldActivity } = require('./activity');
const { initializeDatabase, checkStatusColumnFor, checkColumnExists, hasColumn, hasStatusColumn } = require('./db-bootstrap');
const {
  validateSignup,
  validateLogin,
  validatePasswordResetRequest,
  validatePasswordResetConfirm,
  validatePersonal,
  validateAttendance,
  validateInviteCreation,
  validateInviteValidation,
  validatePersonalSearch
} = require('./validation');
const registerPersonalRoutes = require('./routes/personal');
const registerRequestRoutes = require('./routes/requests');
const registerReportRoutes = require('./reports');
const { RANKS_BY_SUBSECTION } = require('../config/ranks.json');
// Puppeteer used for server-side PDF generation
let puppeteer = null;
try { puppeteer = require('puppeteer'); } catch (e) { console.warn('Puppeteer not installed; PDF generation will not work until installed'); }
const ExcelJS = require('exceljs');
const SUPABASE_DATABASE_URL = process.env.SUPABASE_DATABASE_URL || process.env.DATABASE_URL;
let useSupabaseDb = Boolean(SUPABASE_DATABASE_URL) || Boolean(dbState.useSupabaseDb);
let db = dbState.db;
let pgClient = dbState.pgClient;

const app = express();
const legacyReportRoute = () => {};
app.use(cors());
app.use(bodyParser.json());
app.use(helmet({ contentSecurityPolicy: false }));
app.use('/html', htmlAuthMiddleware);
// Default-deny API access: only explicitly public authentication endpoints bypass JWT auth.
app.use('/api', apiAuthMiddleware);
app.use('/api', (req, res, next) => {
  const route = req.path || '';
  if (!/^\/(personal|reports|attendance|deleted-personal|requests)(\/|$)/.test(route)) return next();

  res.on('finish', () => {
    const match = route.match(/\/(?:personal|attendance|deleted-personal|requests)\/(\d+)(?:\/|$)/);
    console.info(JSON.stringify({
      event: 'sensitive_api_access',
      actorId: req.user && req.user.id || null,
      actorRole: req.user && req.user.role || null,
      method: req.method,
      resource: route.split('/').slice(1, 3).join('/'),
      recordId: match ? Number(match[1]) : null,
      status: res.statusCode,
      timestamp: new Date().toISOString()
    }));
  });
  next();
});
app.use(['/api/personal', '/api/reports', '/api/attendance', '/api/deleted-personal'], requireAdmin);
app.use('/api/requests', (req, res, next) => {
  if (req.method === 'POST' && req.path === '/') return next();
  return requireAdmin(req, res, next);
});
app.use('/api/signup', (req, res, next) => {
  if (String(process.env.NODE_ENV || '').toLowerCase() === 'production' && process.env.ALLOW_PUBLIC_SIGNUP !== 'true') {
    return res.status(403).json({ success: false, error: 'Account registration is disabled. Contact an administrator.' });
  }
  next();
});

app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

app.get('/', (req, res) => res.redirect(302, '/html/login.html'));

// Expose only browser-required assets. Never serve the repository root: it contains
// the SQLite database, server source, templates, temporary reports, and project files.
const projectRoot = path.join(__dirname, '..');
const staticOptions = { dotfiles: 'deny', index: false, fallthrough: true, maxAge: 0 };
for (const directory of ['css', 'js', 'img', 'fonts', 'vendor', 'models']) {
  app.use(`/${directory}`, express.static(path.join(projectRoot, directory), staticOptions));
}
app.use('/html', express.static(path.join(projectRoot, 'html'), staticOptions));
app.get('/robots.txt', (req, res) => res.sendFile(path.join(projectRoot, 'robots.txt')));

const authLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  message: 'Muchas peticiones. Por favor, intente más tarde.'
});
app.use(['/api/login', '/api/signup', '/api/password-reset/request', '/api/password-reset/validate', '/api/password-reset/confirm'], authLimiter);

// Helper: render server-side template by replacing simple placeholders
// Read template file and decode according to declared charset (handles Windows-1252 exports)
function readTemplate(name) {
  const file = path.join(__dirname, 'templates', name);
  try {
    const buf = fs.readFileSync(file);
    // Inspect header for charset declaration (usually present in Word-exported HTML)
    const ascii = buf.toString('ascii');
    const m = ascii.match(/charset\s*=\s*['\"]?([^'\"\s>]+)/i);
    const encoding = (m && m[1]) ? m[1].toLowerCase() : 'utf8';
    let decoded = null;
    if (encoding === 'windows-1252' || encoding === 'cp1252' || encoding === 'win1252' || encoding === 'iso-8859-1' || encoding === 'latin1') {
      decoded = iconv.decode(buf, 'windows-1252');
    } else {
      try { decoded = buf.toString(encoding); } catch (e) { decoded = buf.toString('utf8'); }
    }
    // Normalize template charset to UTF-8 so the browser/puppeteer parses characters correctly
    decoded = decoded.replace(/<meta[^>]*charset=[^>]*>/i, '<meta http-equiv="Content-Type" content="text/html; charset=utf-8">');
    // Inject print CSS for A4 landscape and responsive logo sizing if not already present.
    if (!/\.report-injected-css\b/i.test(decoded)) {
      const css = `\n<style class="report-injected-css">\n@page { size: A4 landscape; margin: 10mm; }\n@media print { body { -webkit-print-color-adjust: exact; } }\nbody { box-sizing: border-box; }\nimg { max-width: 120px; height: auto; display: block; }\nspan[style*="position:absolute"] img, img[v\\:shapes], v\\:imagedata { max-width: 120px !important; height: auto !important; }\n.report-wrapper { width: 297mm; box-sizing: border-box; }\n</style>\n`;
      decoded = decoded.replace(/<head(.*?)>/i, `<head$1>` + css);
    }
    return decoded;
  } catch (e) {
    throw new Error('Template not found: ' + name);
  }
}

// Helper: build a simple, printable HTML report when Word template lacks placeholders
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
    ${tablesHtml.join('\n')}
    <div class="footer">Generado: ${new Date().toLocaleString()}</div>
  `;
  return `<!doctype html><html><head><meta charset="utf-8">${css}</head><body>${body}</body></html>`;
}

function buildPermitEntryCard(it, idx) {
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
  const cardsHtml = (rows || []).map((it, idx) => buildPermitEntryCard(it, idx)).join('\n');
  const content = cardsHtml ? `<div class="report-entry-list">${cardsHtml}</div>` : '<div class="report-empty-state">No hay registros</div>';
  return buildSimpleReport({ title, subtitle, tablesHtml: [content], headerImg });
}

// Replace placeholders in template HTML.
// values: map of placeholder -> string. rawHtmlKeys: list of keys whose values are raw HTML (not escaped).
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

// Build table rows for commissions similar to client-side builder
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
    } catch(e) {}
    // days diff
    let days = '';
    try {
      const f = from ? new Date(from) : null;
      const t = to ? new Date(to) : null;
      if (f && t) {
        const diff = Math.round((t - f) / (1000*60*60*24)) + 1;
        days = String(diff);
      }
    } catch(e) {}
    const obs = '';
    return `<tr><td class="center">${idx+1}</td><td>${escapeHtml(leader)}</td><td>${escapeHtml(it.cedula||'')}</td><td>${escapeHtml(it.grado||'')}</td><td>${escapeHtml(destino)}</td><td>${escapeHtml(from)}</td><td>${escapeHtml(to)}</td><td class="center">${escapeHtml(days)}</td><td>${escapeHtml(obs)}</td></tr>`;
  }).join('\n');
}

function escapeHtml(input) {
  if (!input) return '';
  return String(input).replace(/[&<>\"]+/g, function(s) { return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[s]); });
}

// POST generate commissions report: returns HTML (preview) or PDF stream when puppeteer available
legacyReportRoute('/api/reports/comisiones', async (req, res) => {
  try {
    const body = req.body || {};
    const limit = Number(body.limit || 200);
    const preview = !!body.preview;
    // fetch comision requests
    const rows = await new Promise((resolve, reject) => db.all('SELECT * FROM requests WHERE type = ? ORDER BY COALESCE(from_date, created_at) DESC LIMIT ?', ['comision', limit], (err, rows) => err ? reject(err) : resolve(rows)));
    // categorize into recent / inprogress / scheduled similar to client
    const now = new Date();
    const recentWindowDays = 30;
    const recentSince = new Date(now.getTime() - (recentWindowDays * 24 * 60 * 60 * 1000));
    const recent = [], inprogress = [], scheduled = [];
    for (const it of (rows || [])) {
      let f = null, t = null;
      try { f = it.from_date ? new Date(it.from_date) : null; } catch(e) { f = null; }
      try { t = it.to_date ? new Date(it.to_date) : null; } catch(e) { t = null; }
      const isInProgress = f && t && f <= now && now <= t;
      const isScheduled = f && f > now;
      const isRecent = (t && t < now && t >= recentSince) || (it.created_at && new Date(it.created_at) >= recentSince) || (!f && !t && it.created_at && new Date(it.created_at) >= recentSince);
      if (isInProgress) inprogress.push(it);
      else if (isScheduled) scheduled.push(it);
      else recent.push(it);
    }
    let tmpl;
    try { tmpl = readTemplate('REPORTE(COMISION).html'); } catch (e) { try { tmpl = readTemplate('comision_report.html'); } catch (e2) { tmpl = null; } }
    const recentHtml = buildCommissionRows(recent);
    const inprogressHtml = buildCommissionRows(inprogress);
    const scheduledHtml = buildCommissionRows(scheduled);
    // If the Word template contains expected placeholders, replace them. Otherwise fall back to a simple generated report.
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

    // Apply common placeholders (date, number, logo, and table bodies)
    tmpl = applyPlaceholders(tmpl, {
      REPORT_DATE: new Date().toLocaleString(),
      REPORT_NUMBER: String(Date.now()),
      LOGO_SRC: '/html/REPORTE(COMISION)_archivos/image002.png',
      TABLE_RECENT: recentHtml,
      TABLE_INPROGRESS: inprogressHtml,
      TABLE_SCHEDULED: scheduledHtml
    }, ['TABLE_RECENT','TABLE_INPROGRESS','TABLE_SCHEDULED']);

    if (preview || !puppeteer) {
      return res.json({ success: true, html: tmpl, note: puppeteer ? 'preview' : 'puppeteer_not_installed' });
    }

    // generate PDF via puppeteer
    let browser;
    try {
      browser = await puppeteer.launch(getPuppeteerLaunchOptions());
    } catch (e) {
      console.error('Puppeteer launch failed (comisiones)', e && e.message);
      return res.json({ success: true, html: tmpl, note: 'puppeteer_launch_failed', error: e && e.message });
    }
    const page = await browser.newPage();
    // Set a larger viewport so templates exported from Word scale correctly
    await page.setViewport({ width: 1400, height: 900 });
    await page.setContent(tmpl, { waitUntil: 'networkidle0' });
    const pdfBuffer = await page.pdf({
      format: 'A4',
      landscape: true,
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: '8mm', bottom: '10mm', left: '10mm', right: '10mm' }
    });
    await browser.close();
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="reporte_comisiones_${new Date().toISOString().slice(0,10)}.pdf"`);
    res.send(pdfBuffer);
  } catch (e) {
    console.error('Failed to generate commissions report', e);
    return res.status(500).json({ success: false, error: e && e.message });
  }
});

// POST generate permits report (uses a simple template built server-side or returns HTML for preview)
legacyReportRoute('/api/reports/permisos', async (req, res) => {
  try {
    const body = req.body || {};
    const limit = Number(body.limit || 200);
    const preview = !!body.preview;
    const requestType = body.requestType === 'reposo' ? 'reposo' : (body.requestType === 'permiso' ? 'permiso' : null);
    // By default, when generating an actual PDF we include only currently active permisos/reposos.
    // The client can override by sending { activeOnly: false } in the request body.
    const activeOnly = (typeof body.activeOnly === 'undefined') ? true : !!body.activeOnly;
    let rows = [];
    if (activeOnly) {
      // Select requests whose date range includes 'now' (or that have from_date <= now when to_date is null)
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
      rows = await new Promise((resolve, reject) => db.all(sql, params, (err, r) => err ? reject(err) : resolve(r)));
    }
    // Build simple rows similar to client generatePermitsReport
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
            if (Array.isArray(details.personnel) && details.personnel.length) personnel = details.personnel.map(p => ((p.grado||'') + ' ' + (p.nombre||p.nombres||p.name||'')).trim()).join('; ');
            else if (details.leader) personnel = ((details.leader.grado||'') + ' ' + (details.leader.nombre || details.leader.name || '')).trim();
          }
        } catch(e) { personnel = it.person_name || ''; }
        const destino = (function(){ try { const d = (typeof it.details === 'string') ? JSON.parse(it.details) : it.details || {}; return d.destination || d.destino || d.lugar || it.title || ''; } catch(e) { return it.title || ''; } })();
        let estado = '';
        try {
          const now = new Date();
          const fdt = from ? new Date(from) : null;
          const tdt = to ? new Date(to) : null;
          if (fdt && tdt && fdt <= now && now <= tdt) estado = 'En Curso';
          else if (fdt && fdt > now) estado = 'Programada';
          else estado = 'Finalizada';
        } catch(e) { estado = ''; }
        return `<tr><td>${idx+1}</td><td>${escapeHtml(from)}</td><td>${escapeHtml(to)}</td><td>${escapeHtml(personnel)}</td><td>${escapeHtml(destino)}</td><td>${escapeHtml(estado)}</td></tr>`;
      }).join('\n');
    };
    const rowsHtml = buildRows(rows);
    // assemble a minimal HTML using server template if present or a basic wrapper
    let tmpl = '';
    try { tmpl = readTemplate('REPORTE(PERMISOS).html'); } catch(e) { tmpl = null; }
    if (tmpl && /<!--TABLE_RECENT-->/.test(tmpl)) {
      // keep the TABLE_RECENT marker so we can inject structured blocks via applyPlaceholders below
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
    tmpl = buildPermitReportHtml(rows, {
      title: reportTitle,
      subtitle: reportSubtitle,
      headerImg: '/html/REPORTE(PERMISOS)_archivos/image001.png'
    });

    if (preview || !puppeteer) return res.json({ success: true, html: tmpl, note: puppeteer ? 'preview' : 'puppeteer_not_installed' });

    let browser;
    try {
      browser = await puppeteer.launch(getPuppeteerLaunchOptions());
    } catch (e) {
      console.error('Puppeteer launch failed (permisos)', e && e.message);
      return res.json({ success: true, html: tmpl, note: 'puppeteer_launch_failed', error: e && e.message });
    }
    const page = await browser.newPage();
    await page.setViewport({ width: 1400, height: 900 });
    await page.setContent(tmpl, { waitUntil: 'networkidle0' });
    const pdfBuffer = await page.pdf({
      format: 'A4',
      landscape: true,
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: '8mm', bottom: '10mm', left: '10mm', right: '10mm' }
    });
    await browser.close();
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="reporte_permisos_${new Date().toISOString().slice(0,10)}.pdf"`);
    res.send(pdfBuffer);
  } catch (e) {
    console.error('Failed to generate permits report', e);
    return res.status(500).json({ success: false, error: e && e.message });
  }
});

// POST generate personal listing report
legacyReportRoute('/api/reports/personal', async (req, res) => {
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
      // Main divisions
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
      if (['personal-g-1','g-1','personal','plana-mayor'].includes(slug)) {
        return { slugs: g1, label: 'PERSONAL (G-1)' };
      }
      // Subcategories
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

    // Function to get display rank
    function getDisplayRank(grado) {
      const map = {
        'lic': 'Licenciado',
        'ing': 'Ingeniero',
        'mtro': 'Maestro',
        'dr': 'Doctor'
      };
      return map[grado] || grado; // if custom or other, use as is
    }

    // Map to personnelData format
    const personnelData = rows.map(p => ({
      rank: getDisplayRank(p.grado) || '',
      fullName: (p.nombres || '') + ' ' + (p.apellidos || ''),
      idNumber: p.cedula || ''
    }));

    // Modify the last entry (admin) to remove "V-" from ID
    if (personnelData.length > 0) {
      const lastIndex = personnelData.length - 1;
      personnelData[lastIndex].idNumber = personnelData[lastIndex].idNumber.replace(/^V-/, '');
    }

    // Generate Excel report
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(path.join(__dirname, 'templates', 'LISTADOGENERAL.xlsx'));
    const sheet = workbook.getWorksheet(1);
    sheet.headerFooter = sheet.headerFooter || {};
    sheet.headerFooter.oddFooter = '&LGenerado: &D &T&CInformación Confidencial - Uso Interno&RPágina &P de &N';

    // Handle the Header Date
    const today = new Date();
    const day = String(today.getDate()).padStart(2, '0');
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const year = today.getFullYear();
    const cityDate = `PUNTO FIJO, ${day}-${month}-${year}`;
    const titleRow = sheet.getRow(10);
    titleRow.getCell(1).value = reportHeader;
    sheet.mergeCells('A10:H10');
    titleRow.font = { name: 'Times New Roman', size: 14, bold: true };
    titleRow.alignment = { horizontal: 'center' };
    titleRow.height = 24;

    // Find and replace the placeholder
    sheet.eachRow((row) => {
      row.eachCell((cell) => {
        if (cell.value === '{{CITY_DATE}}') {
          cell.value = cityDate;
        }
      });
    });

    // Insert the Personnel List
    // Start at Row 12
    let startRow = 12;
    const extraRows = Math.max(0, personnelData.length - 4);
    if (extraRows > 0) sheet.spliceRows(16, 0, ...Array(extraRows).fill([]));
    const lastReportRow = Math.max(19 + extraRows, startRow + personnelData.length - 1);
    sheet.pageSetup.printArea = `A1:I${lastReportRow}`;
    sheet.pageSetup.paperSize = 1;
    sheet.pageSetup.orientation = 'portrait';
    sheet.pageSetup.margins = {
      left: 0.3,
      right: 0,
      top: 0.5,
      bottom: 0.5,
      header: 0.2,
      footer: 0.2
    };
    sheet.pageSetup.horizontalCentered = true;
    sheet.pageSetup.fitToPage = true;
    sheet.pageSetup.fitToWidth = 1;
    sheet.pageSetup.fitToHeight = 0;

    // Get the template row for styling
    const templateRow = sheet.getRow(12);

    personnelData.forEach((person, index) => {
      const currentRow = startRow + index;
      const row = sheet.getRow(currentRow);

      row.getCell(1).value = ''; // Column A (empty)
      row.getCell(2).value = index + 1; // Column B: NRO
      row.getCell(3).value = person.rank; // Column C: GRADO (will merge with D)
      row.getCell(5).value = person.fullName; // Column E: NOMBRE (will merge with F,G)
      row.getCell(8).value = person.idNumber; // Column H: CÉDULA

      // Merge cells
      try { sheet.mergeCells(`C${currentRow}:D${currentRow}`); } catch (e) {}
      try { sheet.mergeCells(`E${currentRow}:G${currentRow}`); } catch (e) {}

      // Set font and alignment
      row.font = { name: 'Times New Roman', size: 12 };
      row.alignment = { horizontal: 'center' };
      row.height = templateRow.height || 15.75;

      // Copy borders and fill for each cell (adjust for merged)
      row.eachCell((cell, colNumber) => {
        const templateCell = templateRow.getCell(colNumber);
        cell.border = templateCell.border;
        cell.fill = templateCell.fill;
      });
    });

    // For preview, generate PDF using LibreOffice if available, else HTML, else send Excel
    if (preview) {
      // Write to buffer
      const buffer = await workbook.xlsx.writeBuffer();
      try {
        // Save to temp file
        const tempDir = os.tmpdir();
        const timestamp = Date.now();
        const excelFile = path.join(tempDir, `personal_${timestamp}.xlsx`);
        const pdfFile = path.join(tempDir, `personal_${timestamp}.pdf`);
        fs.writeFileSync(excelFile, buffer);
        // Convert using LibreOffice
        const sofficePath = process.platform === 'win32' ? '"C:\\Program Files\\LibreOffice\\program\\soffice.exe"' : 'soffice';
        await new Promise((resolve, reject) => {
          exec(`${sofficePath} --headless --convert-to pdf --outdir "${tempDir}" "${excelFile}"`, (error, stdout, stderr) => {
            if (error) {
              console.error('LibreOffice conversion error:', error, stderr);
              reject(error);
            } else {
              resolve();
            }
          });
        });
        // Check if PDF was created successfully
        if (!fs.existsSync(pdfFile) || fs.statSync(pdfFile).size === 0) {
          throw new Error('PDF file not created or empty');
        }
        // Read PDF
        const pdfBuffer = fs.readFileSync(pdfFile);
        // Cleanup
        try { fs.unlinkSync(excelFile); fs.unlinkSync(pdfFile); } catch(e) {}
        // Return PDF
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="reporte_personal_preview.pdf"`);
        res.send(pdfBuffer);
      } catch (conversionError) {
        console.warn('LibreOffice not available, falling back to HTML generation', conversionError);
        // Fallback: Generate HTML table
        let html = `
          <html>
          <head>
            <style>
              body { font-family: 'Times New Roman', serif; font-size: 12px; margin: 20px; }
              table { border-collapse: collapse; width: 100%; }
              th, td { border: 1px solid #000; padding: 4px; text-align: center; }
              .header { font-weight: bold; }
            </style>
          </head>
          <body>
            <div style="text-align: center; margin-bottom: 20px;">
              <strong>${reportHeader}</strong><br>
              ${cityDate}
            </div>
            <table>
              <thead>
                <tr>
                  <th>NRO</th>
                  <th>GRADO</th>
                  <th>NOMBRE</th>
                  <th>CÉDULA</th>
                </tr>
              </thead>
              <tbody>
        `;
        personnelData.forEach((person, index) => {
          html += `
                <tr>
                  <td>${index + 1}</td>
                  <td>${person.rank}</td>
                  <td>${person.fullName}</td>
                  <td>${person.idNumber}</td>
                </tr>
          `;
        });
        html += `
              </tbody>
            </table>
          </body>
          </html>
        `;
        res.setHeader('Content-Type', 'text/html');
        res.send(html);
      }
    } else {
      // Write to buffer
      const buffer = await workbook.xlsx.writeBuffer();
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="reporte_personal_${new Date().toISOString().slice(0,10)}.xlsx"`);
      res.send(buffer);
    }
  } catch (e) {
    console.error('Failed to generate personal report', e);
    return res.status(500).json({ success: false, error: e && e.message });
  }
});

// Expose grades for client-side forms (reads from `grades` table if present)
app.get('/api/grades', (req, res) => {
  db.all('SELECT id, slug, name FROM grades ORDER BY name ASC', [], (err, rows) => {
    if (err) return res.status(500).json({ success: false, error: err.message });
    return res.json(rows || []);
  });
});

// Better support fallback: allow passing the raw category string (e.g. 'OFICIALES SUPERIORES') as param
app.get('/api/personal/category/:category/raw', (req, res) => {
  const catRaw = req.params.category || '';
  const normalized = catRaw.toUpperCase().replace(/[-_]/g, ' ').replace(/\s+/g, ' ').trim();
  const sql = "SELECT p.* FROM personal p WHERE p.categoria_id IN (SELECT id FROM categories WHERE slug = ?) OR UPPER(REPLACE(REPLACE(TRIM(COALESCE(p.categoria, '')), '-', ' '), '_', ' ')) = ? ORDER BY p.id ASC";
  db.all(sql, [catRaw, normalized], (err, rows) => {
    if (err) return res.status(500).json({ success: false, error: err.message });
    res.json(rows);
  });
});

// Attendance endpoints: store and retrieve check-in/check-out logs for each person
app.get('/api/personal/:id/attendance', (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ success: false, error: 'Invalid person id' });
  db.all('SELECT * FROM attendance WHERE person_id = ? ORDER BY timestamp DESC', [id], (err, rows) => {
    if (err) return res.status(500).json({ success: false, error: err.message });
    res.json({ success: true, rows });
  });
});

app.post('/api/personal/:id/attendance', validateAttendance, (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ success: false, error: 'Invalid person id' });
  const type = (req.body.type || '').toString().toLowerCase();
  if (!['in', 'out', 'entrada', 'salida'].includes(type)) return res.status(400).json({ success: false, error: 'type must be "in" or "out"' });
  const normalizedType = (type === 'entrada' || type === 'salida') ? (type === 'entrada' ? 'in' : 'out') : type;
  const note = req.body.note || null;
  const timestamp = req.body.timestamp || new Date().toISOString();
  db.run('INSERT INTO attendance (person_id, type, timestamp, note) VALUES (?, ?, ?, ?)', [id, normalizedType, timestamp, note], function (err) {
    if (err) return res.status(500).json({ success: false, error: err.message });
    res.json({ success: true, id: this.lastID });
  });
});

// General attendance endpoint
app.get('/api/attendance', (req, res) => {
  const date = req.query.date;
  let query = 'SELECT a.*, p.nombres, p.apellidos FROM attendance a JOIN personal p ON a.person_id = p.id';
  let params = [];
  if (date) {
    query += ' WHERE DATE(a.timestamp) = ?';
    params.push(date);
  }
  query += ' ORDER BY a.timestamp DESC';
  db.all(query, params, (err, rows) => {
    if (err) return res.status(500).json({ success: false, error: err.message });
    res.json({ success: true, rows });
  });
});

// Search personal by cedula
app.get('/api/personal/by-cedula', (req, res) => {
  const cedula = req.query.cedula;
  if (!cedula) return res.status(400).json({ success: false, error: 'Cedula required' });
  db.get('SELECT * FROM personal WHERE cedula = ?', [cedula], (err, row) => {
    if (err) return res.status(500).json({ success: false, error: err.message });
    res.json({ success: true, row });
  });
});

// Register face descriptor
app.post('/api/personal/:id/face', (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ success: false, error: 'Invalid person id' });
  const raw = req.body.descriptor;
  const descriptor = normalizeDescriptor(raw);
  if (!descriptor) return res.status(400).json({ success: false, error: 'Invalid descriptor: must be an array of 128 numbers' });
  db.run('UPDATE personal SET face_descriptor = ? WHERE id = ?', [JSON.stringify(descriptor), id], function (err) {
    if (err) return res.status(500).json({ success: false, error: err.message });
    res.json({ success: true });
  });
});


app.get('/api/personal/search', validatePersonalSearch, (req, res) => {
  const q = `%${(req.query.q || '').toUpperCase()}%`;
  db.all("SELECT * FROM personal WHERE UPPER(nombres || ' ' || apellidos) LIKE ? OR cedula LIKE ?", [q, q], (err, rows) => {
    if (err) return res.status(500).json({ success: false, error: err.message });
    res.json(rows);
  });
});

app.post('/api/personal', validatePersonal, async (req, res) => {
  const { grado, nombres, apellidos, cedula, direccion, categoria, categoria_id, status, face_descriptor } = req.body;
  // Normalize/validate descriptor early so we can reject bad payloads before DB ops
  const normalizedDescriptor = (typeof face_descriptor !== 'undefined' && face_descriptor !== null) ? normalizeDescriptor(face_descriptor) : null;
  if (typeof face_descriptor !== 'undefined' && face_descriptor !== null && !normalizedDescriptor) {
    return res.status(400).json({ success: false, error: 'Invalid face_descriptor: must be an array of 128 numbers' });
  }
  // Validate and normalize status if present
  let normalizedStatus = null;
  if (hasStatusColumn['personal']) {
    if (typeof status !== 'undefined') {
      normalizedStatus = normalizeStatus(status);
      if (!normalizedStatus) return res.status(400).json({ success: false, error: 'Invalid status value' });
    }
  }

  // Resolve categoria_id if needed (best effort)
  let resolvedCategoriaId = categoria_id || null;
  if (hasColumn['personal_categoria_id'] && !resolvedCategoriaId && categoria) {
    try { resolvedCategoriaId = await getOrCreateCategoryId(categoria); } catch (e) { console.warn('failed to resolve categoria id', e && e.message); }
  }

  try {
    const columns = ['grado', 'nombres', 'apellidos', 'cedula', 'direccion', 'categoria'];
    const placeholders = ['?', '?', '?', '?', '?', '?'];
    const params = [grado, nombres, apellidos, cedula, direccion, categoria];
    if (hasColumn['personal_categoria_id']) { columns.push('categoria_id'); placeholders.push('?'); params.push(resolvedCategoriaId); }
    if (hasStatusColumn['personal']) { columns.push('status'); placeholders.push('?'); params.push(normalizedStatus || 'active'); }
    if (normalizedDescriptor) { columns.push('face_descriptor'); placeholders.push('?'); params.push(JSON.stringify(normalizedDescriptor)); }
    const sql = `INSERT INTO personal (${columns.join(', ')}) VALUES (${placeholders.join(', ')})`;
    db.run(sql, params, function (err) {
      const handleInsertError = (insertErr) => {
        console.error('DB Insert Error:', insertErr, req.body);
        // If duplicate cedula, try to find existing row and update descriptor instead of failing
        const msg = insertErr && insertErr.message ? insertErr.message : String(insertErr);
        if (msg.indexOf('UNIQUE constraint failed: personal.cedula') !== -1 || (insertErr && insertErr.code === 'SQLITE_CONSTRAINT')) {
          // Find existing person by cedula
          db.get('SELECT id FROM personal WHERE cedula = ?', [cedula], (getErr, row) => {
            if (getErr) return res.status(500).json({ success: false, error: getErr.message });
            if (!row || !row.id) return res.status(500).json({ success: false, error: insertErr.message });
            const existingId = row.id;
            // If a normalized descriptor is present, update it
            if (normalizedDescriptor) {
              try {
                db.run('UPDATE personal SET face_descriptor = ? WHERE id = ?', [JSON.stringify(normalizedDescriptor), existingId], function (uErr) {
                  if (uErr) console.warn('Failed to update face_descriptor for existing person', uErr && uErr.message);
                  return res.json({ success: true, id: existingId, note: 'existing_person_updated' });
                });
              } catch (e) {
                console.warn('Exception updating descriptor for existing person', e && e.message);
                return res.json({ success: true, id: existingId, note: 'existing_person' });
              }
            } else {
              return res.json({ success: true, id: existingId, note: 'existing_person' });
            }
          });
          return;
        }
        return res.status(500).json({ success: false, error: insertErr.message });
      };

      if (err) { handleInsertError(err); return; }
      const newId = this.lastID;
      // If a face_descriptor was provided, try to persist it separately.
      if (typeof face_descriptor !== 'undefined' && face_descriptor !== null && normalizedDescriptor) {
        // Update the inserted row with the descriptor (column may already exist)
        db.run('UPDATE personal SET face_descriptor = ? WHERE id = ?', [JSON.stringify(normalizedDescriptor), newId], function (uErr) {
          if (uErr) console.warn('Failed to persist face_descriptor after insert', uErr && uErr.message);
          // Log this addition into requests/activity so the dashboard can show recent additions
          try {
            const activityDetails = JSON.stringify({ categoria: categoria || null, grado: grado || null });
            const insertActSql = 'INSERT INTO requests (person_id, type, title, details, created_by, created_at) VALUES (?, ?, ?, ?, ?, datetime("now"))';
            db.run(insertActSql, [newId, 'add_person', `Agregado a ${categoria || ''}`.trim(), activityDetails, null], function (actErr) {
              if (actErr) console.warn('Failed to insert activity request for new person', actErr && actErr.message);
              return res.json({ success: true, id: newId });
            });
          } catch (e) {
            return res.json({ success: true, id: newId });
          }
        });
      } else {
        // Also log addition into requests/activity so the dashboard picks it up
        try {
          cleanupOldActivity();
          cleanupOldActivity();
          const activityDetails = JSON.stringify({ categoria: categoria || null, grado: grado || null });
          const insertActSql = 'INSERT INTO requests (person_id, type, title, details, created_by, created_at) VALUES (?, ?, ?, ?, ?, datetime("now"))';
          db.run(insertActSql, [newId, 'add_person', `Agregado a ${categoria || ''}`.trim(), activityDetails, null], function (actErr) {
            if (actErr) console.warn('Failed to insert activity request for new person', actErr && actErr.message);
            return res.json({ success: true, id: newId });
          });
        } catch (e) {
          return res.json({ success: true, id: newId });
        }
      }
    });
  } catch (e) {
    console.error('Error in /api/personal', e);
    return res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// Password reset request: send token to email (if user exists)
app.post('/api/password-reset/request', validatePasswordResetRequest, async (req, res) => {
  const rawEmail = req.body && req.body.email ? String(req.body.email) : '';
  const email = rawEmail.trim();
  if (!email) return res.status(400).json({ success: false, error: 'Email required' });

  const genericResponse = {
    success: true,
    message: 'Si el correo corresponde a una cuenta, recibirá instrucciones para restablecer su contraseña.'
  };
  db.get('SELECT id, email FROM users WHERE LOWER(email) = LOWER(?)', [email], async (err, user) => {
    if (err) {
      console.error('[password-reset] Account lookup failed');
      return res.status(500).json({ success: false, error: 'Unable to process password reset request' });
    }
    if (!user) return res.json(genericResponse);

    const token = String(crypto.randomInt(10000000, 100000000));
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString(); // 1 hour from now

    db.run('INSERT INTO reset_tokens (user_id, token, expires_at) VALUES (?, ?, ?)', [user.id, tokenHash, expiresAt], async function (err2) {
      if (err2) {
        console.error('[password-reset] Failed to create reset record');
        return res.status(500).json({ success: false, error: 'Unable to process password reset request' });
      }
      const sendResult = await sendResetEmail(user.email, token);
      if (!sendResult.sent) {
        db.run('UPDATE reset_tokens SET used = 1 WHERE id = ?', [this.lastID], revokeErr => {
          if (revokeErr) console.error('[password-reset] Failed to revoke undelivered reset record');
        });
      }
      return res.json(genericResponse);
    });
  });
});

// Password reset token validation: check email + token without changing password
app.post('/api/password-reset/validate', (req, res) => {
  const { email } = req.body;
  const rawToken = req.body && req.body.token ? String(req.body.token) : '';
  const token = rawToken.trim();
  if (!email || !token) return res.status(400).json({ success: false, error: 'Email and token required' });
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  db.get('SELECT id, email FROM users WHERE LOWER(email) = LOWER(?)', [email], (err, user) => {
    if (err) return res.status(500).json({ success: false, error: err.message });
    if (!user) return res.status(400).json({ success: false, error: 'Invalid token or email' });
    db.get('SELECT id, expires_at, used FROM reset_tokens WHERE user_id = ? AND token = ?', [user.id, tokenHash], (err2, row) => {
      if (err2) return res.status(500).json({ success: false, error: err2.message });
      if (!row) return res.status(400).json({ success: false, error: 'Invalid token' });
      if (row.used) return res.status(400).json({ success: false, error: 'Token already used' });
      const now = new Date();
      const expires = new Date(row.expires_at);
      if (expires < now) return res.status(400).json({ success: false, error: 'Token expired' });
      return res.json({ success: true });
    });
  });
});

// Send reset email helper (best-effort). Renders an HTML template via Handlebars when available.
async function sendResetEmail(toEmail, token) {
  try {
    const origin = process.env.PUBLIC_URL;
    const resetUrl = origin ? `${origin.replace(/\/$/, '')}/html/reset-pass.html#${new URLSearchParams({ email: toEmail, token }).toString()}` : '';
    const isNumericCode = /^[0-9]{6,8}$/.test(String(token));

    // Attempt to render Handlebars template if available
    let htmlBody = null;
    let textBody = null;
    try {
      const Handlebars = require('handlebars');
      const tplPath = path.join(__dirname, 'templates', 'reset_email.html');
      if (fs.existsSync(tplPath)) {
        const src = fs.readFileSync(tplPath, 'utf8');
        const tpl = Handlebars.compile(src);
        htmlBody = tpl({ name: toEmail, token, resetUrl, isNumeric: isNumericCode });
      }
    } catch (e) {
      // Use the safe built-in template below; never log reset-related message content.
    }

    // Fall back to plain text if template not rendered
    if (!htmlBody) {
      if (isNumericCode) {
        textBody = `Su código de verificación es: ${token}${resetUrl ? `\n\nRestablecer contraseña: ${resetUrl}` : ''}`;
        htmlBody = `<p>Su código de verificación es: <strong>${token}</strong></p>${resetUrl ? `<p><a href="${resetUrl}">Restablecer contraseña</a></p>` : ''}`;
      } else {
        textBody = `El código de verificación solicitado es: ${token}${resetUrl ? `\n\nRestablecer contraseña: ${resetUrl}` : ''}`;
        htmlBody = `<p>El código de verificación solicitado es: <strong>${token}</strong></p>${resetUrl ? `<p><a href="${resetUrl}">Continuar</a></p>` : ''}`;
      }
    }

    if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS || !process.env.SMTP_FROM) {
      console.error('[password-reset] SMTP delivery is not configured');
      return { sent: false };
    }
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_SECURE || 'false') === 'true',
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      requireTLS: String(process.env.SMTP_SECURE || 'false') !== 'true'
    });
    await transporter.sendMail({
      from: process.env.SMTP_FROM,
      to: toEmail,
      subject: 'Restablecimiento de contraseña - código de verificación',
      text: textBody || '',
      html: htmlBody
    });
    return { sent: true };
  } catch (e) {
    console.error('[password-reset] SMTP delivery failed');
    return { sent: false };
  }
}

// Password reset confirm: accept email, token and new password
app.post('/api/password-reset/confirm', validatePasswordResetConfirm, (req, res) => {
  const { email, newPassword } = req.body;
  const rawToken = req.body && req.body.token ? String(req.body.token) : '';
  const token = rawToken.trim();
  if (!email || !token || !newPassword) return res.status(400).json({ success: false, error: 'Email, token and newPassword are required' });
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

  db.get('SELECT id, email FROM users WHERE LOWER(email) = LOWER(?)', [email], (err, user) => {
    if (err) return res.status(500).json({ success: false, error: err.message });
    if (!user) return res.status(400).json({ success: false, error: 'Invalid token or email' });

    db.get('SELECT id, expires_at, used FROM reset_tokens WHERE user_id = ? AND token = ?', [user.id, tokenHash], async (err2, row) => {
      if (err2) return res.status(500).json({ success: false, error: err2.message });
      if (!row) return res.status(400).json({ success: false, error: 'Invalid token' });
      if (row.used) return res.status(400).json({ success: false, error: 'Token already used' });
      const now = new Date();
      const expires = new Date(row.expires_at);
      if (expires < now) return res.status(400).json({ success: false, error: 'Token expired' });

      try {
        const hashed = await bcrypt.hash(newPassword, 10);
        db.run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', [hashed, new Date().toISOString(), user.id], function (err3) {
          if (err3) return res.status(500).json({ success: false, error: err3.message });
          db.run('UPDATE reset_tokens SET used = 1 WHERE id = ?', [row.id]);
          return res.json({ success: true });
        });
      } catch (err4) {
        return res.status(500).json({ success: false, error: err4.message });
      }
    });
  });
});

// Invite endpoints limiter
const inviteLimiter = rateLimit({ windowMs: 60 * 1000, max: 30, message: 'Too many invite-related requests, please wait.' });

// Create a new invite token (protected by env var INVITE_CREATOR_SECRET OR allowed only from localhost or admin)
app.post('/api/invite', inviteLimiter, validateInviteCreation, (req, res) => {
  const providedSecret = req.get('x-invite-secret') || req.body.secret;
  const creatorIP = (req.ip || req.connection.remoteAddress || '').toString();
  const isAdmin = req.user && req.user.role === 'admin';
  // Permission: allow when admin OR secret provided OR localhost caller
  if (process.env.INVITE_CREATOR_SECRET) {
    if (!isAdmin && (!providedSecret || providedSecret !== process.env.INVITE_CREATOR_SECRET)) {
      return res.status(403).json({ success: false, error: 'Forbidden' });
    }
  } else {
    if (!isAdmin && !(creatorIP === '127.0.0.1' || creatorIP === '::1' || creatorIP === '::ffff:127.0.0.1')) {
      return res.status(403).json({ success: false, error: 'Invite creation not allowed' });
    }
  }

  const ttlMinutes = parseInt(req.body.ttlMinutes || req.query.ttlMinutes || '10080', 10); // default 7 days
  const idOfCreator = req.user && req.user.id ? req.user.id : (req.body.created_by || null);
  const token = crypto.randomBytes(16).toString('hex');
  const expiresAt = new Date(Date.now() + Math.max(60, ttlMinutes) * 60 * 1000).toISOString();
  db.run('INSERT INTO invites (token, created_by, expires_at) VALUES (?, ?, ?)', [token, idOfCreator, expiresAt], function (err) {
    if (err) return res.status(500).json({ success: false, error: err.message });
    res.json({ success: true, token, expiresAt });
  });
});

// List invites (admin only)
app.get('/api/invite/list', inviteLimiter, requireAdmin, async (req, res) => {
  try {
    const rowsInfo = await new Promise((resolve, reject) => getTableInfo('invites', (err, rows) => err ? reject(err) : resolve(rows)));
    const cols = rowsInfo.map(r => r.name);
    const selectParts = ['id', 'token', 'used'];
    if (cols.includes('created_by')) selectParts.push('created_by'); else if (cols.includes('creado_por')) selectParts.push('creado_por AS created_by');
    if (cols.includes('used_by')) selectParts.push('used_by'); else if (cols.includes('usado_por')) selectParts.push('usado_por AS used_by');
    if (cols.includes('created_at')) selectParts.push('created_at'); else if (cols.includes('creado')) selectParts.push('creado AS created_at');
    if (cols.includes('expires_at')) selectParts.push('expires_at'); else if (cols.includes('expira_en')) selectParts.push('expira_en AS expires_at');
    if (cols.includes('used_at')) selectParts.push('used_at'); else if (cols.includes('usado_en')) selectParts.push('usado_en AS used_at');
    const orderBy = cols.includes('created_at') ? 'created_at' : (cols.includes('creado') ? 'creado' : 'id');
    const sql = `SELECT ${selectParts.join(', ')} FROM invites ORDER BY ${orderBy} DESC`;
    db.all(sql, [], (err, rows) => {
      if (err) return res.status(500).json({ success: false, error: err.message });
      res.json({ success: true, invites: rows });
    });
  } catch (e) {
    return res.status(500).json({ success: false, error: e && e.message });
  }
});

// Revoke an invite (admin only) — mark as used
app.put('/api/invite/:token/revoke', inviteLimiter, requireAdmin, (req, res) => {
  const token = req.params.token;
  db.run('UPDATE invites SET used = 1, used_at = ? WHERE token = ?', [new Date().toISOString(), token], function(err) {
    if (err) return res.status(500).json({ success: false, error: err.message });
    return res.json({ success: true, changes: this.changes });
  });
});

// Extend an invite (admin only)
app.put('/api/invite/:token/extend', inviteLimiter, requireAdmin, (req, res) => {
  const token = req.params.token;
  const ttlMinutes = parseInt(req.body.ttlMinutes || req.query.ttlMinutes || '0', 10);
  if (ttlMinutes <= 0 && !req.body.expires_at) return res.status(400).json({ success: false, error: 'ttlMinutes or expires_at required' });
  const newExpiresAt = req.body.expires_at ? new Date(req.body.expires_at).toISOString() : new Date(Date.now() + ttlMinutes * 60 * 1000).toISOString();
  db.run('UPDATE invites SET expires_at = ? WHERE token = ?', [newExpiresAt, token], function(err) {
    if (err) return res.status(500).json({ success: false, error: err.message });
    return res.json({ success: true, changes: this.changes, expires_at: newExpiresAt });
  });
});

// Validate an invite token without using it
app.get('/api/invite/validate', validateInviteValidation, (req, res) => {
  const token = req.query.token;
  if (!token) return res.status(400).json({ success: false, error: 'Token required' });
  db.get('SELECT id, token, used, expires_at FROM invites WHERE token = ?', [token], (err, row) => {
    if (err) return res.status(500).json({ success: false, error: err.message });
    if (!row) return res.status(404).json({ success: false, error: 'Invalid token' });
    const expires = row.expires_at ? new Date(row.expires_at) : null;
    const now = new Date();
    if (row.used) return res.json({ valid: false, reason: 'used' });
    if (expires && expires < now) return res.json({ valid: false, reason: 'expired' });
    return res.json({ valid: true, token: row.token, id: row.id, expires_at: row.expires_at });
  });
});

app.put('/api/personal/:id', validatePersonal, async (req, res) => {
  const id = req.params.id;
  const { grado, nombres, apellidos, cedula, direccion, categoria, categoria_id, status } = req.body;
  const existingPerson = await new Promise((resolve, reject) => {
    db.get('SELECT direccion FROM personal WHERE id = ?', [id], (err, row) => err ? reject(err) : resolve(row));
  }).catch(err => {
    console.error('Failed to load existing personal data:', err);
    return null;
  });
  const preservedDireccion = (typeof direccion === 'string' && direccion.trim())
    ? direccion.trim()
    : (existingPerson && existingPerson.direccion) || '';
  // Validate status if present
  let normalizedStatus = null;
  if (hasStatusColumn['personal'] && typeof status !== 'undefined') {
    normalizedStatus = normalizeStatus(status);
    if (!normalizedStatus) return res.status(400).json({ success: false, error: 'Invalid status value' });
  }

  // Resolve categoria_id if needed
  let resolvedCategoriaId = categoria_id || null;
  if (hasColumn['personal_categoria_id'] && !resolvedCategoriaId && categoria) {
    try { resolvedCategoriaId = await getOrCreateCategoryId(categoria); } catch (e) { console.warn('failed to resolve categoria id', e && e.message); }
  }

  // Build UPDATE dynamically
  const fields = ['grado = ?', 'nombres = ?', 'apellidos = ?', 'cedula = ?', 'direccion = ?', 'categoria = ?'];
  const params = [grado, nombres, apellidos, cedula, preservedDireccion, categoria];
  if (hasColumn['personal_categoria_id']) { fields.push('categoria_id = ?'); params.push(resolvedCategoriaId); }
  if (hasStatusColumn['personal']) { fields.push('status = ?'); params.push(normalizedStatus || 'active'); }
  const sql = `UPDATE personal SET ${fields.join(', ')} WHERE id = ?`;
  params.push(id);
  db.run(sql, params, function (err) {
    if (err) {
      console.error('DB Update Error:', err, req.body);
      return res.status(500).json({ success: false, error: err.message });
    }
    res.json({ success: true, changes: this.changes });
  });
  
});

app.delete('/api/personal/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ success: false, error: 'Invalid person id' });
  db.get('SELECT * FROM personal WHERE id = ?', [id], (selectErr, person) => {
    if (selectErr) return res.status(500).json({ success: false, error: selectErr.message });
    if (!person) return res.status(404).json({ success: false, error: 'Not found' });
    const deletedAt = new Date();
    const expiresAt = new Date(deletedAt);
    expiresAt.setFullYear(expiresAt.getFullYear() + 1);
    db.run('INSERT INTO deleted_personal (original_id, person_data, deleted_at, expires_at, deleted_by) VALUES (?, ?, ?, ?, ?)', [id, JSON.stringify(person), deletedAt.toISOString(), expiresAt.toISOString(), req.user && req.user.id || null], (archiveErr) => {
      if (archiveErr) return res.status(500).json({ success: false, error: archiveErr.message });
      db.run('DELETE FROM personal WHERE id = ?', [id], function (deleteErr) {
        if (deleteErr) return res.status(500).json({ success: false, error: deleteErr.message });
        res.json({ success: true, changes: this.changes });
      });
    });
  });
});

app.get('/api/deleted-personal', (req, res) => {
  const purgeSql = useSupabaseDb
    ? "DELETE FROM deleted_personal WHERE expires_at <= NOW()"
    : "DELETE FROM deleted_personal WHERE datetime(expires_at) <= datetime('now')";
  db.run(purgeSql, [], (purgeErr) => {
    if (purgeErr) return res.status(500).json({ success: false, error: purgeErr.message });
    db.all('SELECT * FROM deleted_personal ORDER BY datetime(deleted_at) DESC', [], (err, rows) => {
      if (err) return res.status(500).json({ success: false, error: err.message });
      res.json((rows || []).map(row => {
        let person = {};
        try { person = JSON.parse(row.person_data || '{}'); } catch (e) {}
        return Object.assign({}, row, { person });
      }));
    });
  });
});

// Get inactive personal details
app.get('/api/personal/inactive', (req, res) => {
  db.all("SELECT grado, nombres || ' ' || apellidos as nombre_completo, condicion, ubicacion FROM personal WHERE status != 'active'", (err, rows) => {
    if (err) return res.status(500).json({ success: false, error: err.message });
    res.json(rows || []);
  });
});

// Server-side PDF report generation for comisiones
legacyReportRoute('/api/reports/comisiones.pdf', async (req, res) => {
  try {
    // Fetch all comision requests
    db.all("SELECT r.*, p.nombres || ' ' || p.apellidos as person_name FROM requests r LEFT JOIN personal p ON r.person_id = p.id WHERE LOWER(r.type) = 'comision' ORDER BY datetime(r.created_at) DESC", [], async (err, rows) => {
      if (err) return res.status(500).json({ success: false, error: err.message });
      const items = rows || [];

      // categorize: recent (last 30 days), in-progress, scheduled
      const now = new Date();
      const recentWindowDays = 30;
      const recentSince = new Date(now.getTime() - (recentWindowDays * 24 * 60 * 60 * 1000));

      const recent = [];
      const inprogress = [];
      const scheduled = [];

      for (const it of items) {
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

      function formatDate(d) {
        if (!d) return '';
        const dt = new Date(d);
        if (isNaN(dt)) return String(d);
        const dd = String(dt.getDate()).padStart(2, '0');
        const mm = String(dt.getMonth() + 1).padStart(2, '0');
        const yyyy = String(dt.getFullYear());
        return `${dd}/${mm}/${yyyy}`;
      }

      function escapeHtml(str) {
        if (!str) return '';
        return String(str).replace(/[&<>\"]/g, function (s) { return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[s]); });
      }

      function buildRows(arr) {
        if (!arr || arr.length === 0) return '<tr><td colspan="7" style="text-align:center; color:#666;">No hay registros</td></tr>';
        return arr.map((it, idx) => {
          let from = it.from_date || '';
          let to = it.to_date || '';
          let leader = it.person_name || '';
          let destino = it.title || '';
          let personnelHtml = '';
          try {
            const details = (typeof it.details === 'string') ? JSON.parse(it.details) : (it.details || {});
            if (details) {
              if (details.leader) leader = details.leader.nombre || details.leader.name || leader;
              destino = details.destination || details.destino || details.location || details.lugar || destino || '';
              if (Array.isArray(details.personnel) && details.personnel.length) {
                personnelHtml = '<ul style="margin:0; padding-left:14px;">' + details.personnel.map(p => '<li>' + escapeHtml(((p.grado || '') + ' ' + (p.nombre || p.nombres || p.name || '')).trim() + (p.cedula ? (' — ' + escapeHtml(p.cedula)) : '')) + '</li>').join('') + '</ul>';
              } else if (details.leader) {
                const l = details.leader;
                personnelHtml = escapeHtml(((l.grado || '') + ' ' + (l.nombre || l.name || '')).trim()) + (l.cedula ? (' — ' + escapeHtml(l.cedula)) : '');
              }
            }
          } catch (e) { /* ignore parse errors */ }

          let estado = '';
          try {
            const n = new Date();
            const fdt = from ? new Date(from) : null;
            const tdt = to ? new Date(to) : null;
            const inR = fdt && tdt && fdt <= n && n <= tdt;
            const scheduledFlag = fdt && fdt > n;
            estado = inR ? 'En Curso' : (scheduledFlag ? 'Programada' : 'Finalizada');
          } catch (e) { estado = ''; }

          return '<tr>' +
            '<td>' + String(idx + 1) + '</td>' +
            '<td>' + escapeHtml(formatDate(from)) + '</td>' +
            '<td>' + escapeHtml(formatDate(to)) + '</td>' +
            '<td>' + escapeHtml(leader) + '</td>' +
            '<td>' + (personnelHtml || '') + '</td>' +
            '<td>' + escapeHtml(destino || '') + '</td>' +
            '<td>' + escapeHtml(estado) + '</td>' +
            '</tr>';
        }).join('\n');
      }

      const recentRows = buildRows(recent);
      const inprogressRows = buildRows(inprogress);
      const scheduledRows = buildRows(scheduled);

      // Load the Word-style template and inject one page per commission
      let tmpl = fs.readFileSync(path.join(__dirname, 'templates', 'REPORTE(COMISION).html'), 'utf8');

      // Build a structured table of commissions and inject into the template.
      function buildCommissionRow(it, idx) {
        let from = it.from_date || '';
        let to = it.to_date || '';
        let destino = it.title || '';
        let order = it.order || '';
        let observaciones = '';
        let leader = '';
        let personnel = [];
        try {
          const details = (typeof it.details === 'string') ? JSON.parse(it.details) : (it.details || {});
          if (details) {
            leader = (details.leader && (details.leader.nombre || details.leader.name)) || leader;
            destino = details.destination || details.destino || details.location || details.lugar || destino || '';
            observaciones = details.observaciones || details.observacion || '';
            if (Array.isArray(details.personnel)) personnel = details.personnel;
          }
        } catch (e) { /* ignore parse errors */ }
        const esc = escapeHtml;
        const fd = formatDate(from);
        const td = formatDate(to);
        const personnelText = personnel.length ? ('<ul style="margin:0;padding-left:14px;">' + personnel.map(p => '<li>' + esc(((p.grado||'') + ' ' + (p.nombre||p.nombres||p.name||'')).trim()) + (p.cedula ? (' — ' + esc(p.cedula)) : '') + '</li>').join('') + '</ul>') : '';

        return '<tr>' +
          '<td style="padding:6px;vertical-align:top;border:1px solid #000;">' + esc(order || String(idx + 1)) + '</td>' +
          '<td style="padding:6px;vertical-align:top;border:1px solid #000;">' + esc(fd) + '</td>' +
          '<td style="padding:6px;vertical-align:top;border:1px solid #000;">' + esc(td) + '</td>' +
          '<td style="padding:6px;vertical-align:top;border:1px solid #000;">' + esc(leader || '') + '</td>' +
          '<td style="padding:6px;vertical-align:top;border:1px solid #000;">' + personnelText + '</td>' +
          '<td style="padding:6px;vertical-align:top;border:1px solid #000;">' + esc(destino || '') + '</td>' +
          '<td style="padding:6px;vertical-align:top;border:1px solid #000;">' + esc(observaciones || '') + '</td>' +
        '</tr>';
      }

      const rowsHtml = (items || []).map((it, i) => buildCommissionRow(it, i)).join('\n') || '<tr><td colspan="7" style="text-align:center;color:#666;padding:6px;border:1px solid #000;">No hay registros</td></tr>';

      const tableHtml = `
        <table style="width:100%;border-collapse:collapse;font-family:'Times New Roman',serif;margin-top:12px;" cellspacing="0" cellpadding="0">
          <thead>
            <tr>
              <th style="padding:6px;border:1px solid #000;background:#f0f0f0;">Orden</th>
              <th style="padding:6px;border:1px solid #000;background:#f0f0f0;">Fecha Inicio</th>
              <th style="padding:6px;border:1px solid #000;background:#f0f0f0;">Fecha Fin</th>
              <th style="padding:6px;border:1px solid #000;background:#f0f0f0;">Líder</th>
              <th style="padding:6px;border:1px solid #000;background:#f0f0f0;">Personal</th>
              <th style="padding:6px;border:1px solid #000;background:#f0f0f0;">Destino</th>
              <th style="padding:6px;border:1px solid #000;background:#f0f0f0;">Observaciones</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      `;

      tmpl = tmpl.replace('<!--COMMISSION_PAGES-->', tableHtml);

      // set a report date in the header if present (replace the example XX-XX-XXXX)
      tmpl = tmpl.replace(/XX-XX-XXXX/g, escapeHtml(new Date().toLocaleDateString('es-ES')));

      // If puppeteer is available, render HTML to PDF and return it, otherwise return HTML
      if (puppeteer) {
        let browser = null;
        try {
          try {
            browser = await puppeteer.launch(getPuppeteerLaunchOptions());
          } catch (e) {
            console.error('Puppeteer launch failed (generic render)', e && e.message);
            return res.json({ success: true, html: tmpl, note: 'puppeteer_launch_failed', error: e && e.message });
          }
          const page = await browser.newPage();

          // Write assembled HTML into templates folder so relative asset paths resolve
          try {
            const outPath = path.join(__dirname, 'templates', '_render_comisiones.html');
            fs.writeFileSync(outPath, tmpl, 'utf8');
            console.log('[reports] wrote assembled HTML to', outPath);
            const fileUrl = pathToFileURL(outPath).href;
            await page.goto(fileUrl, { waitUntil: 'networkidle0' });
          } catch (wfErr) {
            // fallback to setContent if writing fails
            await page.setContent(tmpl, { waitUntil: 'networkidle0' });
          }

          const pdfBuffer = await page.pdf({ format: 'A4', printBackground: true });
          await browser.close();
          res.setHeader('Content-Type', 'application/pdf');
          res.setHeader('Content-Disposition', 'attachment; filename="comisiones.pdf"');
          return res.send(pdfBuffer);
        } catch (err) {
          try { if (browser) await browser.close(); } catch (e) {}
          console.error('PDF generation failed', err && err.message ? err.message : err);
          // fall back to returning HTML so user can preview
          res.type('text/html').send(tmpl + '<!-- PDF generation failed: ' + (err && err.message ? err.message : String(err)) + ' -->');
          return;
        }
      }

      // Puppeteer not available: return assembled HTML for preview
      res.type('text/html').send(tmpl);
    });
  } catch (e) {
    console.error('Error generating comisiones PDF', e && e.message);
    return res.status(500).json({ success: false, error: 'Error generando PDF' });
  }
});

const COMMISION_REPORT_TEMPLATE = path.join(__dirname, 'templates', 'REPORTE(COMISION).xlsx');
const PERMIT_REPORT_TEMPLATE = path.join(__dirname, 'templates', 'REPORTE(PERMISOS).xlsx');

function formatDateForReport(value) {
  if (!value) return '';
  const date = new Date(value);
  if (isNaN(date)) return String(value);
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}

function normalizeCedula(value) {
  return String(value || '').replace(/\D+/g, '');
}

function classifyCategory(value) {
  const text = String(value || '').toUpperCase().replace(/[\-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  if (text.includes('SUPERIORES') || text.includes('SUPERIOR')) return 'oficialesSuperiores';
  if (text.includes('SUBALTERNOS') || text.includes('SUBALTERNO')) return 'oficialesSubalternos';
  if (text.includes('PROFESIONAL')) return 'tropasProfesionales';
  if (text.includes('ALISTADA')) return 'tropasAlistadas';
  return null;
}

function countComisionCategories(personnelList) {
  const categoryCounts = {
    oficialesSuperiores: 0,
    oficialesSubalternos: 0,
    tropasProfesionales: 0,
    tropasAlistadas: 0
  };
  if (!Array.isArray(personnelList)) return categoryCounts;
  personnelList.forEach((p) => {
    const catText = p.categoria || p.categoria_name || p.category || '';
    const key = classifyCategory(catText);
    if (key) categoryCounts[key] += 1;
  });
  return categoryCounts;
}

async function buildComisionWorkbook(row, details, categoryCounts) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(COMMISION_REPORT_TEMPLATE);
  const sheet = workbook.getWorksheet(1);

  const leaderName = ((details.leader && ((details.leader.nombre || details.leader.name || '') + ' ' + (details.leader.apellidos || '')).trim()) || details.leader && details.leader.name || details.leader && details.leader.nombre || '').trim() || row.person_name || '';
  const fromDate = formatDateForReport(row.from_date || '');
  const toDate = formatDateForReport(row.to_date || '');
  const destination = details.destination || details.destino || details.location || details.lugar || row.title || '';
  const observaciones = details.observaciones || details.observacion || details.observ || '';

  const today = new Date();
  const cityDate = `PUNTO FIJO, ${String(today.getDate()).padStart(2, '0')}-${String(today.getMonth() + 1).padStart(2, '0')}-${today.getFullYear()}`;
  for (let col = 2; col <= 10; col += 1) {
    sheet.getRow(8).getCell(col).value = cityDate;
  }

  // Write into the template's dedicated content cells (do not overwrite label cells)
  sheet.getCell('B13').value = leaderName;
  sheet.getCell('E13').value = fromDate;
  sheet.getCell('G13').value = toDate;
  sheet.getCell('J13').value = destination;

  const formatCountCell = (cell, value) => {
    const count = Number.isFinite(Number(value)) ? Number(value) : 0;
    cell.value = count;
    cell.numFmt = '00';
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  };

  formatCountCell(sheet.getCell('C15'), categoryCounts.oficialesSuperiores);
  formatCountCell(sheet.getCell('C16'), categoryCounts.oficialesSubalternos);
  formatCountCell(sheet.getCell('C17'), categoryCounts.tropasProfesionales);
  formatCountCell(sheet.getCell('C18'), categoryCounts.tropasAlistadas);
  formatCountCell(sheet.getCell('C19'), Object.values(categoryCounts).reduce((sum, value) => sum + Number(value || 0), 0));

  // Observations go into the cell to the right of the label
  const observCell = sheet.getCell('E16');
  observCell.value = observaciones;
  observCell.alignment = { wrapText: true, vertical: 'top', horizontal: 'left' };

  // Ensure content cells are centered vertically/horizontally where appropriate
  ['B13', 'E13', 'J13'].forEach((address) => {
    const cell = sheet.getCell(address);
    if (cell && !cell.alignment) {
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    }
  });

  // Force landscape layout and fit the report to one page width for PDF export
  sheet.pageSetup = sheet.pageSetup || {};
  sheet.pageSetup.orientation = 'landscape';
  sheet.pageSetup.paperSize = 9; // A4
  sheet.pageSetup.fitToWidth = 1;
  sheet.pageSetup.fitToHeight = 0;
  sheet.pageSetup.fitToPage = true;
  sheet.pageSetup.horizontalCentered = true;
  sheet.pageSetup.verticalCentered = false;
  sheet.pageSetup.margins = {
    left: 0.25,
    right: 0.35,
    top: 0.35,
    bottom: 0.35,
    header: 0.2,
    footer: 0.2
  };

  return workbook;
}

function copyComisionWorksheet(source, target) {
  target.pageSetup = Object.assign({}, source.pageSetup || {});
  target.properties = Object.assign({}, source.properties || {});
  target.views = Array.isArray(source.views) ? source.views.map(view => Object.assign({}, view)) : [];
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
  Object.keys(source._merges || {}).forEach(range => {
    try { target.mergeCells(range); } catch (e) {}
  });
}

legacyReportRoute('/api/reports/comisiones.xlsx', async (req, res) => {
  const limit = Math.min(1000, parseInt(req.query.limit, 10) || 1000);
  db.all("SELECT r.*, p.nombres || ' ' || p.apellidos as person_name FROM requests r LEFT JOIN personal p ON r.person_id = p.id WHERE LOWER(r.type) = 'comision' ORDER BY datetime(r.created_at) ASC LIMIT ?", [limit], async (err, rows) => {
    if (err) return res.status(500).json({ success: false, error: err.message });
    if (!rows || rows.length === 0) return res.status(404).json({ success: false, error: 'No hay comisiones para exportar' });
    try {
      let workbook = null;
      for (let index = 0; index < rows.length; index += 1) {
        const row = rows[index];
        let details = row.details;
        if (typeof details === 'string') {
          try { details = JSON.parse(details || '{}'); } catch (e) { details = {}; }
        }
        details = details || {};
        const personnelList = Array.isArray(details.personnel) ? details.personnel : [];
        const categoryCounts = await createComisionReportCounts(personnelList);
        const sourceWorkbook = await buildComisionWorkbook(row, details, categoryCounts);
        const sourceSheet = sourceWorkbook.getWorksheet(1);
        if (!workbook) {
          workbook = sourceWorkbook;
          sourceSheet.name = `Comision ${index + 1}`;
        } else {
          const targetSheet = workbook.addWorksheet(`Comision ${index + 1}`);
          copyComisionWorksheet(sourceSheet, targetSheet);
        }
      }
      const buffer = await workbook.xlsx.writeBuffer();
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="reporte_comisiones_${new Date().toISOString().slice(0, 10)}.xlsx"`);
      return res.send(buffer);
    } catch (writeErr) {
      return res.status(500).json({ success: false, error: writeErr.message || 'Failed to create Excel file' });
    }
  });
});

async function buildPermisoWorkbook(row, details) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(PERMIT_REPORT_TEMPLATE);
  const sheet = workbook.getWorksheet(1);

  const personName = row.person_name || ((details && (details.nombre || details.name)) ? ((details.nombre || details.name) + ' ' + (details.apellidos || '')).trim() : '');
  const fromDate = formatDateForReport(row.from_date || '');
  const toDate = formatDateForReport(row.to_date || '');
  const destination = details && (details.destination || details.destino || details.lugar || details.location) ? (details.destination || details.destino || details.lugar || details.location) : (row.title || '');
  const observaciones = details && (details.observaciones || details.observacion || details.observ) ? (details.observaciones || details.observacion || details.observ) : '';

  const today = new Date();
  const cityDate = `PUNTO FIJO, ${String(today.getDate()).padStart(2,'0')}-${String(today.getMonth()+1).padStart(2,'0')}-${today.getFullYear()}`;
  for (let col = 2; col <= 10; col += 1) {
    try { sheet.getRow(8).getCell(col).value = cityDate; } catch(e) {}
  }

  // Try to populate known cells used in templates.
  try { sheet.getCell('B13').value = personName; } catch (e) {}
  try { sheet.getCell('E13').value = fromDate; } catch (e) {}
  try { sheet.getCell('G13').value = toDate; } catch (e) {}
  try { sheet.getCell('J13').value = destination; } catch (e) {}
  try { const obsCell = sheet.getCell('E16'); obsCell.value = observaciones; obsCell.alignment = { wrapText: true }; } catch (e) {}

  // Mark reason checkbox cells: C16 - Vacacional, C17 - Especial, C18 - Extraordinario, C19 - Fuera de la ZODI
  try {
    const reasonRaw = (details && (details.reason || details.motivo || details.tipo)) ? String(details.reason || details.motivo || details.tipo).toLowerCase() : '';
    // normalize common values
    const r = reasonRaw.normalize ? reasonRaw.normalize('NFD').replace(/\p{Diacritic}/gu, '') : reasonRaw;
    const setX = (cellAddr) => { try { const c = sheet.getCell(cellAddr); c.value = 'X'; c.alignment = { vertical: 'middle', horizontal: 'center' }; } catch(e) {} };
    const clearCell = (cellAddr) => { try { const c = sheet.getCell(cellAddr); c.value = ''; } catch(e) {} };
    ['C16','C17','C18','C19'].forEach(clearCell);
    if (!r) {
      // nothing to mark
    } else if (r.indexOf('vacacion') !== -1 || r.indexOf('vacaciones') !== -1 || r.indexOf('vacacional') !== -1) {
      setX('C16');
    } else if (r.indexOf('especial') !== -1) {
      setX('C17');
    } else if (r.indexOf('extraordinario') !== -1) {
      setX('C18');
    } else if (r.indexOf('fuera') !== -1 || r.indexOf('zodi') !== -1 || r.indexOf('zodi') !== -1) {
      setX('C19');
    }
  } catch (e) { /* ignore */ }

  sheet.pageSetup = sheet.pageSetup || {};
  sheet.pageSetup.orientation = 'landscape';
  sheet.pageSetup.paperSize = 9;
  sheet.pageSetup.fitToWidth = 1;
  sheet.pageSetup.fitToHeight = 0;
  sheet.pageSetup.fitToPage = true;
  sheet.pageSetup.margins = { left:0.25, right:0.35, top:0.35, bottom:0.35, header:0.2, footer:0.2 };

  return workbook;
}

async function createComisionReportCounts(personnelList) {
  const baseCounts = countComisionCategories(personnelList);
  const uniqueCedulas = Array.from(new Set(personnelList.map(p => normalizeCedula(p.cedula)).filter(Boolean)));
  if (uniqueCedulas.length === 0) return baseCounts;

  const placeholders = uniqueCedulas.map(() => '?').join(',');
  const sql = `SELECT DISTINCT p.cedula,
      UPPER(TRIM(COALESCE(c.slug, c.name, p.categoria, ''))) as cat_text
      FROM personal p
      LEFT JOIN categories c ON p.categoria_id = c.id
      WHERE REPLACE(REPLACE(REPLACE(REPLACE(p.cedula, '-', ''), '.', ''), ' ', ''), '/', '') IN (${placeholders})`;

  return new Promise((resolve) => {
    db.all(sql, uniqueCedulas, (err, rows) => {
      if (err) {
        console.warn('[reports] Failed to lookup personal categories for Excel export:', err.message || err);
        return resolve(baseCounts);
      }
      const counts = {
        oficialesSuperiores: 0,
        oficialesSubalternos: 0,
        tropasProfesionales: 0,
        tropasAlistadas: 0
      };
      const foundCedulas = new Set();
      (rows || []).forEach((r) => {
        const ced = normalizeCedula(r.cedula);
        if (!ced) return;
        foundCedulas.add(ced);
        const key = classifyCategory(r.cat_text);
        if (key) counts[key] += 1;
      });
      const missingCedulas = uniqueCedulas.filter(ced => !foundCedulas.has(ced));
      if (missingCedulas.length > 0) {
        Object.keys(baseCounts).forEach((k) => { counts[k] += baseCounts[k]; });
      }
      resolve(counts);
    });
  });
}

legacyReportRoute('/api/reports/comision/:id.xlsx', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ success: false, error: 'Invalid comisión id' });

  db.get("SELECT r.*, p.nombres || ' ' || p.apellidos as person_name FROM requests r LEFT JOIN personal p ON r.person_id = p.id WHERE r.id = ? AND LOWER(r.type) = 'comision'", [id], async (err, row) => {
    if (err) return res.status(500).json({ success: false, error: err.message });
    if (!row) return res.status(404).json({ success: false, error: 'Comisión not found' });

    let details = row.details;
    if (typeof details === 'string') {
      try { details = JSON.parse(details || '{}'); } catch (e) { details = {}; }
    }
    details = details || {};
    const personnelList = Array.isArray(details.personnel) ? details.personnel : [];
    const categoryCounts = await createComisionReportCounts(personnelList);

    try {
      const workbook = await buildComisionWorkbook(row, details, categoryCounts);
      const buffer = await workbook.xlsx.writeBuffer();
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="comision_${id}.xlsx"`);
      return res.send(buffer);
    } catch (writeErr) {
      return res.status(500).json({ success: false, error: writeErr.message || 'Failed to create Excel file' });
    }
  });
});

legacyReportRoute('/api/reports/comision/:id.pdf', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ success: false, error: 'Invalid comisión id' });

  db.get("SELECT r.*, p.nombres || ' ' || p.apellidos as person_name FROM requests r LEFT JOIN personal p ON r.person_id = p.id WHERE r.id = ? AND LOWER(r.type) = 'comision'", [id], async (err, row) => {
    if (err) return res.status(500).json({ success: false, error: err.message });
    if (!row) return res.status(404).json({ success: false, error: 'Comisión not found' });

    let details = row.details;
    if (typeof details === 'string') {
      try { details = JSON.parse(details || '{}'); } catch (e) { details = {}; }
    }
    details = details || {};
    const personnelList = Array.isArray(details.personnel) ? details.personnel : [];
    const categoryCounts = await createComisionReportCounts(personnelList);

    try {
      const workbook = await buildComisionWorkbook(row, details, categoryCounts);
      const buffer = await workbook.xlsx.writeBuffer();
      const tempDir = os.tmpdir();
      const timestamp = Date.now();
      const xlsxFile = path.join(tempDir, `comision_${id}_${timestamp}.xlsx`);
      const pdfFile = path.join(tempDir, `comision_${id}_${timestamp}.pdf`);
      fs.writeFileSync(xlsxFile, buffer);
      const sofficeBin = process.platform === 'win32' ? 'C:\\Program Files\\LibreOffice\\program\\soffice.exe' : 'soffice';
      const command = `"${sofficeBin}" --headless --convert-to pdf --outdir "${tempDir}" "${xlsxFile}"`;

      await new Promise((resolve, reject) => {
        exec(command, (error, stdout, stderr) => {
          if (error) {
            console.error('LibreOffice conversion error:', error, stderr);
            return reject(error);
          }
          return resolve();
        });
      });

      if (!fs.existsSync(pdfFile) || fs.statSync(pdfFile).size === 0) {
        throw new Error('PDF conversion failed or empty PDF created');
      }

      const pdfBuffer = fs.readFileSync(pdfFile);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="comision_${id}.pdf"`);
      res.send(pdfBuffer);
      try { fs.unlinkSync(xlsxFile); fs.unlinkSync(pdfFile); } catch (e) {}
    } catch (convertErr) {
      console.error('Failed to generate comision PDF:', convertErr && convertErr.message ? convertErr.message : convertErr);
      return res.status(500).json({ success: false, error: 'Failed to generate PDF. Ensure LibreOffice is installed and available.' });
    }
  });
});

// XLSX for single permiso/repo
legacyReportRoute('/api/reports/permiso/:id.xlsx', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ success: false, error: 'Invalid permiso id' });

  db.get("SELECT r.*, p.nombres || ' ' || p.apellidos as person_name FROM requests r LEFT JOIN personal p ON r.person_id = p.id WHERE r.id = ? AND LOWER(r.type) IN ('permiso','reposo')", [id], async (err, row) => {
    if (err) return res.status(500).json({ success: false, error: err.message });
    if (!row) return res.status(404).json({ success: false, error: 'Permiso not found' });

    let details = row.details;
    if (typeof details === 'string') {
      try { details = JSON.parse(details || '{}'); } catch (e) { details = {}; }
    }
    details = details || {};

    try {
      const workbook = await buildPermisoWorkbook(row, details);
      const buffer = await workbook.xlsx.writeBuffer();
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="permiso_${id}.xlsx"`);
      return res.send(buffer);
    } catch (writeErr) {
      return res.status(500).json({ success: false, error: writeErr.message || 'Failed to create Excel file' });
    }
  });
});

// PDF for single permiso/repo (requires LibreOffice for xlsx->pdf conversion)
legacyReportRoute('/api/reports/permiso/:id.pdf', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ success: false, error: 'Invalid permiso id' });

  db.get("SELECT r.*, p.nombres || ' ' || p.apellidos as person_name FROM requests r LEFT JOIN personal p ON r.person_id = p.id WHERE r.id = ? AND LOWER(r.type) IN ('permiso','reposo')", [id], async (err, row) => {
    if (err) return res.status(500).json({ success: false, error: err.message });
    if (!row) return res.status(404).json({ success: false, error: 'Permiso not found' });

    let details = row.details;
    if (typeof details === 'string') {
      try { details = JSON.parse(details || '{}'); } catch (e) { details = {}; }
    }
    details = details || {};

    try {
      const workbook = await buildPermisoWorkbook(row, details);
      const buffer = await workbook.xlsx.writeBuffer();
      const tempDir = os.tmpdir();
      const timestamp = Date.now();
      const xlsxFile = path.join(tempDir, `permiso_${id}_${timestamp}.xlsx`);
      const pdfFile = path.join(tempDir, `permiso_${id}_${timestamp}.pdf`);
      fs.writeFileSync(xlsxFile, buffer);
      const sofficeBin = process.platform === 'win32' ? 'C:\\Program Files\\LibreOffice\\program\\soffice.exe' : 'soffice';
      const command = `"${sofficeBin}" --headless --convert-to pdf --outdir "${tempDir}" "${xlsxFile}"`;

      await new Promise((resolve, reject) => {
        exec(command, (error, stdout, stderr) => {
          if (error) {
            console.error('LibreOffice conversion error:', error, stderr);
            return reject(error);
          }
          return resolve();
        });
      });

      if (!fs.existsSync(pdfFile) || fs.statSync(pdfFile).size === 0) {
        throw new Error('PDF conversion failed or empty PDF created');
      }

      const pdfBuffer = fs.readFileSync(pdfFile);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="permiso_${id}.pdf"`);
      res.send(pdfBuffer);
      try { fs.unlinkSync(xlsxFile); fs.unlinkSync(pdfFile); } catch (e) {}
    } catch (convertErr) {
      console.error('Failed to generate permiso PDF:', convertErr && convertErr.message ? convertErr.message : convertErr);
      return res.status(500).json({ success: false, error: 'Failed to generate PDF. Ensure LibreOffice is installed and available.' });
    }
  });
});

// Serve personnel report HTML template for client-side PDF exports
legacyReportRoute('/api/reports/personal.template', (req, res) => {
  try {
    // Prefer the general listing template if available
    let tmpl = null;
    try { tmpl = fs.readFileSync(path.join(__dirname, 'templates', 'LISTADOGENERAL.html'), 'utf8'); } catch (e) { /* fallback */ }
    if (!tmpl) tmpl = fs.readFileSync(path.join(__dirname, 'templates', 'personal_report.html'), 'utf8');
    res.type('text/html').send(tmpl);
  } catch (e) {
    console.error('Failed to read personal report template', e && e.message);
    res.status(500).json({ success: false, error: 'Could not load template' });
  }
});

// Get current user info
app.get('/api/user/me', (req, res) => {
  const token = getTokenFromRequest(req);
  if (!token) return res.status(401).json({ success: false, error: 'No token provided' });
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    db.get('SELECT id, name, email, role FROM users WHERE id = ?', [decoded.id], (err, user) => {
      if (err) return res.status(500).json({ success: false, error: err.message });
      if (!user) return res.status(404).json({ success: false, error: 'User not found' });
      res.json({ success: true, user });
    });
  } catch (e) {
    res.status(401).json({ success: false, error: 'Invalid token' });
  }
});

// Update current user info (name, email, optional password)
app.put('/api/user/me', (req, res) => {
  const token = getTokenFromRequest(req);
  if (!token) return res.status(401).json({ success: false, error: 'No token provided' });
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const userId = decoded.id;
    const { name, email, password } = req.body;
    if (!name || !email) return res.status(400).json({ success: false, error: 'Name and email are required' });

    // If password provided, hash it first
    const proceedUpdate = (passwordHash) => {
      const params = [name, email];
      let sql = 'UPDATE users SET name = ?, email = ?';
      if (passwordHash) { sql += ', password_hash = ?'; params.push(passwordHash); }
      sql += ' WHERE id = ?';
      params.push(userId);
      db.run(sql, params, function(err) {
        if (err) return res.status(500).json({ success: false, error: err.message });
        return res.json({ success: true });
      });
    };

    if (password && password.length > 0) {
      bcrypt.hash(password, 10, (err, hash) => {
        if (err) return res.status(500).json({ success: false, error: err.message });
        proceedUpdate(hash);
      });
    } else {
      proceedUpdate(null);
    }
  } catch (e) {
    return res.status(401).json({ success: false, error: 'Invalid token' });
  }
});

// Simple login endpoint (POST /api/login)
app.post('/api/login', validateLogin, (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ success: false, error: 'Se requieren correo y contraseña' });
  if (!db) {
    console.error('[login] DB is not initialized yet');
    return res.status(503).json({ success: false, error: 'Database not ready' });
  }
  db.get('SELECT id, name, email, password_hash, role FROM users WHERE LOWER(email) = LOWER(?)', [email], async (err, user) => {
    if (err) return res.status(500).json({ success: false, error: err.message });
    if (!user) return res.status(401).json({ success: false, error: 'Correo y/o contraseña incorrectos!' });
    try {
      const match = await bcrypt.compare(password, user.password_hash);
      if (!match) return res.status(401).json({ success: false, error: 'Correo y/o contraseña incorrectos!' });
      // Remove password_hash before returning
      delete user.password_hash;
      // Issue a JWT token if JWT_SECRET is configured
      let token = null;
      try {
        token = jwt.sign({ id: user.id, role: user.role }, JWT_SECRET, { expiresIn: '2h' });
      } catch (e) { token = null; }
      // Set an HTTP-only cookie so browser navigation to protected HTML will include the token
      try {
        if (token) {
          const cookieOptions = {
            httpOnly: true,
            sameSite: 'lax',
            secure: String(process.env.NODE_ENV || '').toLowerCase() === 'production',
            path: '/',
            maxAge: 2 * 60 * 60 * 1000 // 2 hours
          };
          res.cookie('auth_token', token, cookieOptions);
        }
      } catch (e) { /* ignore cookie set errors */ }
      return res.json({ success: true, user });
    } catch (err2) {
      return res.status(500).json({ success: false, error: err2.message });
    }
  });
});

// Logout endpoint: clears auth cookie
app.post('/api/logout', (req, res) => {
  try {
    res.clearCookie('auth_token');
  } catch (e) {}
  return res.json({ success: true });
});

// Session check endpoint: returns current user if auth_token cookie or Authorization header is valid
app.get('/api/session', (req, res) => {
  const token = getTokenFromRequest(req);
  if (!token) return res.json({ authenticated: false });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    // fetch user info from DB
    db.get('SELECT id, name, email, role FROM users WHERE id = ?', [payload.id], (err, user) => {
      if (err) return res.status(500).json({ authenticated: false, error: err.message });
      if (!user) return res.json({ authenticated: false });
      return res.json({ authenticated: true, user });
    });
  } catch (e) {
    return res.json({ authenticated: false });
  }
});

// Signup endpoint: create a new user in the users table
app.post('/api/signup', validateSignup, async (req, res) => {
  // Accept name optional; derive from firstName+lastName or email local part
  let { name, email, password, firstName, lastName, grado, cedula, sexo, telefono, direccion, categoria } = req.body;
  if (!name) {
    if (firstName && lastName) name = `${firstName} ${lastName}`;
    else name = email ? (email.split('@')[0]) : 'User';
  }

  try {
    // Check for existing email
    db.get('SELECT id FROM users WHERE LOWER(email) = LOWER(?)', [email], async (err, row) => {
      if (err) return res.status(500).json({ success: false, error: err.message });
      if (row) return res.status(409).json({ success: false, error: 'Email already registered' });
      db.all('SELECT cedula FROM personal WHERE cedula IS NOT NULL', [], async (cedulaErr, people) => {
        if (cedulaErr) return res.status(500).json({ success: false, error: cedulaErr.message });
        const requestedCedula = String(cedula || '').replace(/\D+/g, '');
        const cedulaExists = requestedCedula && (people || []).some(person => String(person.cedula || '').replace(/\D+/g, '') === requestedCedula);
        if (cedulaExists) {
          return res.status(409).json({ success: false, error: 'La cédula ingresada ya está registrada en el sistema' });
        }
        try {
          const hashed = await bcrypt.hash(password, 10);
          db.run('INSERT INTO users (name, email, password_hash, role, creado, actualizado) VALUES (?, ?, ?, ?, ?, ?)',
            [name, email, hashed, 'admin', new Date().toISOString(), new Date().toISOString()], function (err2) {
              if (err2) {
                console.error('Failed to create user', err2);
                if (err2.code === 'SQLITE_CONSTRAINT') return res.status(409).json({ success: false, error: 'Email already registered' });
                return res.status(500).json({ success: false, error: 'Failed to create user' });
              }
              const newUserId = this.lastID;
              // Insert into 'personal' table for dashboard listing (best-effort; ignore failure)
              try {
                const rawCategoria = (categoria || '').toString();
                if (hasColumn['personal_categoria_id'] && rawCategoria) {
                  // Create or find category id and insert including categoria_id
                  getOrCreateCategoryId(rawCategoria).then(catId => {
                    db.run('INSERT INTO personal (grado, nombres, apellidos, cedula, direccion, categoria, categoria_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
                      [grado || null, firstName || name || '', lastName || '', cedula || '', direccion || '', rawCategoria.toUpperCase(), catId], function (err3) {
                        if (err3) console.warn('Failed to create personal row:', err3 && err3.message);
                      });
                  }).catch(err => console.warn('Failed to resolve category id:', err && err.message));
                } else {
                  db.run('INSERT INTO personal (grado, nombres, apellidos, cedula, direccion, categoria) VALUES (?, ?, ?, ?, ?, ?)',
                    [grado || null, firstName || name || '', lastName || '', cedula || '', direccion || '', rawCategoria.toUpperCase()], function (err3) {
                      if (err3) console.warn('Failed to create personal row:', err3 && err3.message);
                    });
                }
              } catch (ex) { console.warn('Personal insert failed', ex && ex.message); }
              return res.json({ success: true, id: newUserId });
            });
        } catch (hashErr) {
          return res.status(500).json({ success: false, error: hashErr.message });
        }
      });
    });
  } catch (e) {
    return res.status(500).json({ success: false, error: e.message });
  }
});

// Start the server once DB has initialized successfully
const port = process.env.PORT || 3000;
function startServer() {
  app.listen(port, () => console.log('API server listening on http://localhost:' + port));
}

// When the process exits gracefully, close DB
process.on('SIGINT', () => { db.close(() => process.exit(0)); });

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
  try { db.close(() => process.exit(1)); } catch(e) { process.exit(1); }
});
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Rejection:', reason);
});

// Ensure data folder exists and open the database; then initialize DB and start server
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'control_acceso.db');
const DB_DIR = path.dirname(DB_PATH);
try { fs.mkdirSync(DB_DIR, { recursive: true }); } catch (e) { /* ignore */ }

const openDatabase = useSupabaseDb
  ? openPostgresDb(SUPABASE_DATABASE_URL).catch(err => {
      console.warn('Supabase/Postgres connection failed:', err && err.message ? err.message : err);
      console.warn('Falling back to local SQLite database at', DB_PATH);
      useSupabaseDb = false;
      setUseSupabaseDb(false);
      return openDbWithRetry(DB_PATH, sqlite3.OPEN_READWRITE | sqlite3.OPEN_CREATE);
    })
  : openDbWithRetry(DB_PATH, sqlite3.OPEN_READWRITE | sqlite3.OPEN_CREATE);

openDatabase.then(database => {
  db = database;
  setDatabase(database);
  if (useSupabaseDb) {
    console.log('Connected to Supabase/Postgres database');
  } else {
    console.log('Connected to local SQLite database:', DB_PATH);
  }
  return initializeDatabase({
    db,
    useSupabaseDb,
    getTableInfo,
    bcrypt,
    crypto,
    RANKS_BY_SUBSECTION,
  });
}).then(() => {
  return new Promise((resolve, reject) => {
    db.run("UPDATE users SET role = 'admin' WHERE role IS NULL OR role != 'admin'", [], err => {
      if (err) return reject(err);
      resolve();
    });
  });
}).then(() => {
  registerPersonalRoutes(app, { db, hasColumn, hasStatusColumn });
  registerRequestRoutes(app, { db, jwt, JWT_SECRET, getTokenFromRequest, cleanupOldActivity });
  registerReportRoutes(app, { db, puppeteer });

  // Add test endpoint after db is initialized
  app.get('/api/test/personal.xlsx', async (req, res) => {
    console.log('Test endpoint called');
    try {
      // Dummy data for testing
      const personnelData = [
        { rank: 'Sargento', fullName: 'Juan Perez', idNumber: '12345678' },
        { rank: 'Cabo', fullName: 'Maria Lopez', idNumber: '87654321' }
      ];

      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.readFile(path.join(__dirname, 'templates', 'LISTADOGENERAL.xlsx'));
      const sheet = workbook.getWorksheet(1);

      const today = new Date();
      const day = String(today.getDate()).padStart(2, '0');
      const month = String(today.getMonth() + 1).padStart(2, '0');
      const year = today.getFullYear();
      const cityDate = `PUNTO FIJO, ${day}-${month}-${year}`;

      sheet.eachRow((row) => {
        row.eachCell((cell) => {
          if (cell.value === '{{CITY_DATE}}') {
            cell.value = cityDate;
          }
        });
      });

      let startRow = 13;
      const templateRow = sheet.getRow(13);

      personnelData.forEach((person, index) => {
        const currentRow = startRow + index;
        const row = sheet.getRow(currentRow);

        row.getCell(1).value = ''; // Column A (empty)
        row.getCell(2).value = index + 1; // Column B: NRO
        row.getCell(3).value = person.rank; // Column C: GRADO (will merge with D)
        row.getCell(5).value = person.fullName; // Column E: NOMBRE (will merge with F,G)
        row.getCell(8).value = person.idNumber; // Column H: CÉDULA

        // Merge cells
        try { sheet.mergeCells(`C${currentRow}:D${currentRow}`); } catch (e) {}
        try { sheet.mergeCells(`E${currentRow}:G${currentRow}`); } catch (e) {}

        // Set font and alignment
        row.font = { name: 'Times New Roman', size: 12 };
        row.alignment = { horizontal: 'center' };
        row.height = templateRow.height;

        // Copy borders and fill for each cell (adjust for merged)
        row.eachCell((cell, colNumber) => {
          const templateCell = templateRow.getCell(colNumber);
          cell.border = templateCell.border;
          cell.fill = templateCell.fill;
        });
      });

      const buffer = await workbook.xlsx.writeBuffer();
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="test_personal.xlsx"`);
      res.send(buffer);
    } catch (e) {
      console.error('Test failed', e);
      res.status(500).send(e.message);
    }
  });
  checkStatusColumnFor('personal', (err) => {
    if (err) console.error('Failed to check status column', err);
    checkColumnExists('personal', 'categoria_id', (categoryErr) => {
      if (categoryErr) console.error('Failed to check personal category column', categoryErr);
      startServer();
    });
  });
}).catch(err => {
  console.error('Failed to open or initialize database:', err && err.message ? err.message : err);
  console.error('The server cannot continue without a working database connection. Please fix the database configuration or remove SUPABASE_DATABASE_URL / DATABASE_URL from your environment to use local SQLite.');
  process.exit(1);
});

process.on('SIGTERM', () => { try { db && db.close(() => process.exit(0)); } catch(e) { process.exit(0); } });