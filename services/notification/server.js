'use strict';
const http = require('http');
const { randomUUID } = require('crypto');
const SERVICE = 'notification';
const PORT = Number(process.env.PORT || 4004);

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

const notifications = [];
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname === '/health' && req.method === 'GET') return health(res);
    if (url.pathname === '/notifications' && req.method === 'GET') {
      return sendJson(res, 200, { notifications });
    }
    if (url.pathname === '/notifications' && req.method === 'POST') {
      const { to, channel = 'email', subject, message } = await readJsonBody(req);
      if (!to || !message) return sendJson(res, 400, { error: 'to and message are required' });
      // Stored instead of sent: wiring a real email/SMS provider is a
      // deployment concern, kept out of this learning codebase.
      const notification = {
        id: randomUUID(), to, channel,
        subject: subject || 'Flight reservation update', message,
        status: 'QUEUED', createdAt: new Date().toISOString(),
      };
      notifications.push(notification);
      return sendJson(res, 202, { notification });
    }
    return sendJson(res, 404, { error: 'Unknown route' });
  } catch (err) {
    console.error(err);
    return sendJson(res, 500, { error: 'Internal server error' });
  }
});
server.listen(PORT, () => console.log(`${SERVICE} listening on port ${PORT}`));
