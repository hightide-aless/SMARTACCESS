const jwt = require('jsonwebtoken');
const JWT_SECRET = require('./jwt-config');
const { state: dbState } = require('./db');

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
        // invalid token -> allow access to public page
      }
    }
    console.log(`[htmlAuth] public page requested: ${urlPath}`);
    return next();
  }

  const token = getTokenFromRequest(req);
  console.log(`[htmlAuth] protected page requested: ${urlPath}, token present: ${Boolean(token)}`);
  if (!token) {
    console.log('[htmlAuth] no token, redirecting to login');
    return res.redirect(302, '/html/login.html');
  }
  try {
    jwt.verify(token, JWT_SECRET);
    console.log('[htmlAuth] token valid, allowing access');
    return next();
  } catch (e) {
    console.log('[htmlAuth] token invalid or expired, redirecting to login');
    return res.redirect(302, '/html/login.html');
  }
}

function authMiddleware(req, res, next) {
  const token = getTokenFromRequest(req);
  if (!token) return res.status(401).json({ success: false, error: 'Authentication required' });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    if (!payload || !payload.id) return res.status(401).json({ success: false, error: 'Invalid authentication token' });
    return dbState.db.get('SELECT id, role FROM users WHERE id = ?', [payload.id], (err, user) => {
      if (err) return res.status(500).json({ success: false, error: 'Unable to verify account permissions' });
      if (!user) return res.status(401).json({ success: false, error: 'Account is no longer active' });
      req.user = Object.assign({}, payload, { id: user.id, role: user.role });
      return next();
    });
  } catch (e) {
    return res.status(401).json({ success: false, error: 'Invalid or expired authentication token' });
  }
}

const PUBLIC_API_ROUTES = new Set([
  'POST /api/login',
  'POST /api/signup',
  'POST /api/password-reset/request',
  'POST /api/password-reset/validate',
  'POST /api/password-reset/confirm',
  'GET /api/invite/validate',
  'GET /api/session',
  'POST /api/logout',
]);

function apiAuthMiddleware(req, res, next) {
  const pathname = (req.originalUrl || req.path || '').split('?')[0];
  const routeKey = `${req.method.toUpperCase()} ${pathname}`;
  const origin = req.get('Origin');
  if (origin) {
    try {
      if (new URL(origin).host !== req.get('host')) {
        return res.status(403).json({ success: false, error: 'Cross-origin API requests are not allowed' });
      }
    } catch (e) {
      return res.status(403).json({ success: false, error: 'Invalid request origin' });
    }
  }
  if (routeKey === 'POST /api/invite' && !getTokenFromRequest(req)) return next();
  if (PUBLIC_API_ROUTES.has(routeKey)) return next();
  return authMiddleware(req, res, next);
}

function requireAdmin(req, res, next) {
  if (req.user && req.user.role === 'admin') return next();
  if (!req.user) return res.status(401).json({ success: false, error: 'Authentication required' });
  return res.status(403).json({ success: false, error: 'Admin privileges required' });
}

module.exports = {
  JWT_SECRET,
  getTokenFromRequest,
  apiAuthMiddleware,
  htmlAuthMiddleware,
  authMiddleware,
  requireAdmin,
  state: dbState,
};
