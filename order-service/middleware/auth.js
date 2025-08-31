const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'dev_secret_change_me';
const JWT_ISSUER = process.env.JWT_ISSUER || 'mini-project-issuer';
const JWT_AUDIENCE = process.env.JWT_AUDIENCE || 'mini-project-audience';

function isPublicPath(path) {
  return (
    path === '/health' ||
    path === '/openapi.json' ||
    path.startsWith('/docs')
  );
}

function requireAuth() {
  return (req, res, next) => {
    if (isPublicPath(req.path)) return next();
    const header = req.headers['authorization'] || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing bearer token' });
    try {
      const decoded = jwt.verify(token, JWT_SECRET, { issuer: JWT_ISSUER, audience: JWT_AUDIENCE });
      req.user = decoded;
      return next();
    } catch (err) {
      return res.status(401).json({ error: 'Invalid token' });
    }
  };
}

module.exports = { requireAuth };


