const jwt = require('jsonwebtoken');
const JWT_SECRET = require('./jwt-config');

function getTokenFromRequest(req) {
  const cookieHeader = req.get('Cookie') || req.get('cookie') || '';
  if (cookieHeader) {
    const m = cookieHeader.match(/(?:^|; )auth_token=([^;]+)/);
    if (m) return m[1];
  }
  return null;
}

function htmlAuthMiddleware(req, res, next) {
  const urlPath = req.originalUrl.split('?')[0];
  const publicPages = new Set(['/html/login.html', '/html/reset-pass.html', '/html/reset-pass-confirm.html', '/html/signup.html', '/html/index.html']);

  if (publicPages.has(urlPath)) {
    const token = getTokenFromRequest(req);
    if (token) {
      try {
        jwt.verify(token, JWT_SECRET);
        console.log(`[htmlAuth] authenticated user requested public page ${urlPath}, redirecting to dashboard`);
        return res.redirect(302, '/html/dashboard.html');
      } catch (e) {
        // ignore invalid token; allow public page access
      }
    }
    return next();
  }

  const token = getTokenFromRequest(req);
  if (!token) {
    return res.redirect(302, '/html/login.html');
  }
  try {
    jwt.verify(token, JWT_SECRET);
    return next();
  } catch (e) {
    return res.redirect(302, '/html/login.html');
  }
}

module.exports = {
  JWT_SECRET,
  getTokenFromRequest,
  htmlAuthMiddleware,
};
