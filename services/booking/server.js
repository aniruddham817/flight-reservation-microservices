'use strict';
const http = require('http');
const { randomUUID } = require('crypto');
const SERVICE = 'booking';
const PORT = Number(process.env.PORT || 4002);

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

const flights = [
  { id: 'FL100', from: 'PNQ', to: 'DEL', departsAt: '2026-01-10T06:30:00+05:30', seatsAvailable: 42, priceInr: 5499 },
  { id: 'FL204', from: 'BOM', to: 'BLR', departsAt: '2026-01-10T09:15:00+05:30', seatsAvailable: 18, priceInr: 6299 },
  { id: 'FL317', from: 'DEL', to: 'HYD', departsAt: '2026-01-10T13:45:00+05:30', seatsAvailable: 7, priceInr: 7199 },
];
const bookings = new Map();
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname === '/health' && req.method === 'GET') return health(res);
    if (url.pathname === '/flights' && req.method === 'GET') return sendJson(res, 200, { flights });
    if (url.pathname === '/bookings' && req.method === 'GET') {
      return sendJson(res, 200, { bookings: [...bookings.values()] });
    }
    if (url.pathname === '/bookings' && req.method === 'POST') {
      const { flightId, passengerName, seats = 1 } = await readJsonBody(req);
      const flight = flights.find((f) => f.id === flightId);
      if (!flight) return sendJson(res, 404, { error: 'Flight not found' });
      if (!passengerName) return sendJson(res, 400, { error: 'passengerName is required' });
      if (!Number.isInteger(seats) || seats < 1) {
        return sendJson(res, 400, { error: 'seats must be a positive integer' });
      }
      if (flight.seatsAvailable < seats) return sendJson(res, 409, { error: 'Not enough seats available' });
      flight.seatsAvailable -= seats;
      const booking = {
        id: randomUUID(), flightId, passengerName, seats,
        amountInr: flight.priceInr * seats, status: 'PENDING_PAYMENT',
        createdAt: new Date().toISOString(),
      };
      bookings.set(booking.id, booking);
      return sendJson(res, 201, { booking });
    }
    const match = url.pathname.match(/^\/bookings\/([\w-]+)$/);
    if (match && req.method === 'GET') {
      const booking = bookings.get(match[1]);
      if (!booking) return sendJson(res, 404, { error: 'Booking not found' });
      return sendJson(res, 200, { booking });
    }
    return sendJson(res, 404, { error: 'Unknown route' });
  } catch (err) {
    console.error(err);
    return sendJson(res, 500, { error: 'Internal server error' });
  }
});
server.listen(PORT, () => console.log(`${SERVICE} listening on port ${PORT}`));
