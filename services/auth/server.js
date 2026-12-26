'use strict';
const http = require('http');
const { randomUUID } = require('crypto');
const SERVICE = 'auth';
const PORT = Number(process.env.PORT || 4001);

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) reject(new Error('Request body too large'));
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { reject(new Error('Invalid JSON body')); }
    });
    req.on('error', reject);
  });
}
function health(res) {
  sendJson(res, 200, { status: 'ok', service: SERVICE, uptimeSeconds: Math.round(process.uptime()) });
}

// Demo-only auth, in memory. Use a proper identity provider in production.
const crypto = require('crypto');
const users = new Map();
// No committed default secret: use AUTH_SECRET from the environment, or an
// ephemeral per-process secret for local demo runs (tokens die on restart).
const AUTH_SECRET = process.env.AUTH_SECRET || crypto.randomBytes(32).toString('hex');
if (!process.env.AUTH_SECRET) {
  console.warn('AUTH_SECRET not set - using an ephemeral local-dev secret');
}
function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 32).toString('hex');
}
function issueToken(user) {
  const payload = Buffer.from(JSON.stringify(
    { sub: user.id, email: user.email, exp: Date.now() + 60 * 60 * 1000 })).toString('base64url');
  const signature = crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname === '/health' && req.method === 'GET') return health(res);
    if (url.pathname === '/register' && req.method === 'POST') {
      const { name, email, password } = await readJsonBody(req);
      if (!name || !email || !password) {
        return sendJson(res, 400, { error: 'name, email and password are required' });
      }
      if (users.has(email)) return sendJson(res, 409, { error: 'Email already registered' });
      const salt = crypto.randomBytes(16).toString('hex');
      const user = { id: randomUUID(), name, email, salt, passwordHash: hashPassword(password, salt) };
      users.set(email, user);
      return sendJson(res, 201, { user: { id: user.id, name, email }, token: issueToken(user) });
    }
    if (url.pathname === '/login' && req.method === 'POST') {
      const { email, password } = await readJsonBody(req);
      const user = users.get(email);
      if (!user || hashPassword(password || '', user.salt) !== user.passwordHash) {
        return sendJson(res, 401, { error: 'Invalid email or password' });
      }
      return sendJson(res, 200, { user: { id: user.id, name: user.name, email }, token: issueToken(user) });
    }
    return sendJson(res, 404, { error: 'Unknown route' });
  } catch (err) {
    console.error(err);
    return sendJson(res, 500, { error: 'Internal server error' });
  }
});
server.listen(PORT, () => console.log(`${SERVICE} listening on port ${PORT}`));
