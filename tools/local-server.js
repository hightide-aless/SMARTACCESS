const http = require('http');
const fs = require('fs');
const path = require('path');
const root = process.cwd();
const mime = {
  js: 'application/javascript',
  css: 'text/css',
  html: 'text/html',
  json: 'application/json',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  svg: 'image/svg+xml',
  woff: 'font/woff',
  woff2: 'font/woff2',
  eot: 'application/vnd.ms-fontobject',
  ttf: 'font/ttf',
  txt: 'text/plain'
};

const server = http.createServer((req, res) => {
  const requestUrl = decodeURIComponent(req.url.split('?')[0]);
  let filePath = requestUrl === '/' ? '/index.html' : requestUrl;
  filePath = path.join(root, filePath);

  if (!filePath.startsWith(root)) {
    res.statusCode = 403;
    return res.end('Forbidden');
  }

  fs.stat(filePath, (err, stats) => {
    if (err) {
      res.statusCode = 404;
      return res.end('Not found');
    }
    if (stats.isDirectory()) {
      const indexPath = path.join(filePath, 'index.html');
      return fs.stat(indexPath, (err2) => {
        if (err2) {
          res.statusCode = 404;
          return res.end('Not found');
        }
        const ext = path.extname(indexPath).slice(1);
        res.setHeader('Content-Type', mime[ext] || 'application/octet-stream');
        fs.createReadStream(indexPath).pipe(res);
      });
    }
    const ext = path.extname(filePath).slice(1);
    res.setHeader('Content-Type', mime[ext] || 'application/octet-stream');
    fs.createReadStream(filePath).pipe(res);
  });
});

const port = 8000;
server.listen(port, () => {
  console.log(`Local server running at http://127.0.0.1:${port}`);
});
