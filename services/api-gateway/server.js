'use strict';
const http = require('http');
const { randomUUID } = require('crypto');
const SERVICE = 'api-gateway';
const PORT = Number(process.env.PORT || 4000);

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

// Route table: public prefix -> downstream service base URL. In Compose
// these are service names; in Kubernetes they are Service DNS names,
// injected through environment variables either way.
const ROUTES = [
  { prefix: '/auth', target: process.env.AUTH_URL || 'http://auth:4001', strip: '/auth' },
  { prefix: '/flights', target: process.env.BOOKING_URL || 'http://booking:4002', strip: '' },
  { prefix: '/bookings', target: process.env.BOOKING_URL || 'http://booking:4002', strip: '' },
  { prefix: '/payments', target: process.env.PAYMENT_URL || 'http://payment:4003', strip: '' },
  { prefix: '/notifications', target: process.env.NOTIFICATION_URL || 'http://notification:4004', strip: '' },
];
function proxy(req, res, route, pathname, search) {
  const downstreamPath = (route.strip ? pathname.slice(route.strip.length) || '/' : pathname) + search;
  const target = new URL(downstreamPath, route.target);
  const chunks = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    const downstream = http.request(target, {
      method: req.method,
      headers: { ...req.headers, host: target.host, 'content-length': body.length },
      timeout: 5000,
    }, (downstreamRes) => {
      res.writeHead(downstreamRes.statusCode || 502, downstreamRes.headers);
      downstreamRes.pipe(res);
    });
    downstream.on('error', (err) => {
      console.error(`Proxy error to ${route.target}: ${err.message}`);
      if (!res.headersSent) sendJson(res, 502, { error: 'Downstream service unavailable' });
    });
    downstream.on('timeout', () => downstream.destroy(new Error('Downstream timeout')));
    downstream.end(body);
  });
}
const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname === '/health' && req.method === 'GET') return health(res);
  if (url.pathname === '/' && req.method === 'GET') {
    return sendJson(res, 200, {
      service: SERVICE, routes: ROUTES.map((r) => r.prefix),
      docs: 'See README.md for example requests',
    });
  }
  const route = ROUTES.find((r) => url.pathname === r.prefix || url.pathname.startsWith(`${r.prefix}/`));
  if (!route) return sendJson(res, 404, { error: 'Unknown route' });
  return proxy(req, res, route, url.pathname, url.search);
});
server.listen(PORT, () => console.log(`${SERVICE} listening on port ${PORT}`));
