'use strict';
const http = require('http');
const { randomUUID } = require('crypto');
const SERVICE = 'payment';
const PORT = Number(process.env.PORT || 4003);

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

const payments = new Map();
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname === '/health' && req.method === 'GET') return health(res);
    if (url.pathname === '/payments' && req.method === 'GET') {
      return sendJson(res, 200, { payments: [...payments.values()] });
    }
    if (url.pathname === '/payments' && req.method === 'POST') {
      const { bookingId, amountInr, method = 'card' } = await readJsonBody(req);
      if (!bookingId || typeof amountInr !== 'number' || amountInr <= 0) {
        return sendJson(res, 400, { error: 'bookingId and a positive amountInr are required' });
      }
      // Demo gateway: every well-formed request succeeds. A real service
      // would call a payment provider and handle webhooks/idempotency here.
      const payment = {
        id: randomUUID(), bookingId, amountInr, method,
        status: 'CAPTURED', createdAt: new Date().toISOString(),
      };
      payments.set(payment.id, payment);
      return sendJson(res, 201, { payment });
    }
    const match = url.pathname.match(/^\/payments\/([\w-]+)$/);
    if (match && req.method === 'GET') {
      const payment = payments.get(match[1]);
      if (!payment) return sendJson(res, 404, { error: 'Payment not found' });
      return sendJson(res, 200, { payment });
    }
    return sendJson(res, 404, { error: 'Unknown route' });
  } catch (err) {
    console.error(err);
    return sendJson(res, 500, { error: 'Internal server error' });
  }
});
server.listen(PORT, () => console.log(`${SERVICE} listening on port ${PORT}`));
