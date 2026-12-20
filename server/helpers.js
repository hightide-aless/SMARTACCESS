const fs = require('fs');
const path = require('path');
const iconv = require('iconv-lite');

function normalizeStatus(input) {
  if (!input || typeof input !== 'string') return null;
  const s = input.trim().toLowerCase();
  if (s === '') return null;
  const map = {
    activo: 'active', active: 'active', a: 'active',
    inactivo: 'inactive', inactive: 'inactive', i: 'inactive',
    retirado: 'retired', retired: 'retired', r: 'retired', ret: 'retired',
  };
  return map[s] || null;
}

function normalizeDescriptor(input) {
  if (typeof input === 'undefined' || input === null) return null;
  let arr = input;
  if (typeof input === 'string') {
    try { arr = JSON.parse(input); } catch (e) { return null; }
  }
  if (!Array.isArray(arr)) return null;
  if (arr.length !== 128) return null;
  for (const v of arr) {
    if (typeof v !== 'number' || !isFinite(v)) return null;
  }
  return arr;
}

function slugifyName(input) {
  if (!input) return '';
  return input.toString().toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9\-]/g, '').replace(/\-+/g, '-');
}

function getOrCreateCategoryId(nameOrSlug, dbInstance) {
  const effectiveDb = dbInstance || require('./db').state.db;
  if (!nameOrSlug || !effectiveDb) return Promise.resolve(null);
  const slug = slugifyName(nameOrSlug);
  return new Promise((resolve, reject) => {
    effectiveDb.get('SELECT id FROM categories WHERE slug = ? OR UPPER(name) = UPPER(?)', [slug, nameOrSlug], (err, row) => {
      if (err) return reject(err);
      if (row && row.id) return resolve(row.id);
      effectiveDb.run('INSERT OR IGNORE INTO categories (slug, name) VALUES (?, ?)', [slug, nameOrSlug], function(err2) {
        if (err2) return reject(err2);
        if (this.lastID && this.lastID > 0) return resolve(this.lastID);
        effectiveDb.get('SELECT id FROM categories WHERE slug = ? OR UPPER(name) = UPPER(?)', [slug, nameOrSlug], (err3, row3) => {
          if (err3) return reject(err3);
          resolve(row3 ? row3.id : null);
        });
      });
    });
  });
}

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
    </style>
  `;
  return `<!DOCTYPE html><html><head><meta charset="utf-8">${css}</head><body><div class="report-header">${headerImageTag}<div class="report-title">${title || ''}</div><div class="report-subtitle">${subtitle || ''}</div></div>${tablesHtml || ''}</body></html>`;
}

module.exports = {
  normalizeStatus,
  normalizeDescriptor,
  slugifyName,
  getOrCreateCategoryId,
  getPuppeteerLaunchOptions,
  readTemplate,
  buildSimpleReport,
};
