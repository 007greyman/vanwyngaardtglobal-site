// Unit tests for routes_core.js. Run: node --test staff-app/supabase/functions/vwg-routes/routes_core.test.mjs
// All answers here are made up; nothing is copied from Google.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GOOGLE_MATRIX, GOOGLE_ROUTES, LIMITS, MATRIX_FIELDS, MAX_DESTINATIONS, ROUTES_FIELDS, googleFailure, googleRequest, parseRequest, shapeMatrix, shapeRoutes } from './routes_core.js';

const A = { lat: 51.5081, lng: -0.1281 }; const B = { lat: 51.5081, lng: -0.0760 };
const NOW = Date.parse('2026-12-14T08:00:00Z');
const ok = (body) => parseRequest(body, NOW).req;

test('routes: positions are checked, rounded and nothing else is kept', () => {
  const r = ok({ op: 'routes', origin: { lat: 51.50812345, lng: -0.12812345, name: 'Someone' }, destination: B, staffId: 'x', address: 'secret' });
  assert.deepEqual(r, { op: 'routes', origin: { lat: 51.50812, lng: -0.12812 }, destination: B, departAt: null, units: 1 });
});
test('bad requests are refused', () => {
  for (const b of [null, 'x', {}, { op: 'nope', origin: A, destination: B }, { op: 'routes', origin: A }, { op: 'routes', origin: { lat: 91, lng: 0 }, destination: B },
    { op: 'routes', origin: { lat: '51', lng: 0 }, destination: B }, { op: 'routes', origin: { lat: NaN, lng: 0 }, destination: B }, { op: 'routes', origin: { address: 'London' }, destination: B },
    { op: 'routes', origin: A, destination: B, departAt: 'soon' }, { op: 'routes', origin: A, destination: B, departAt: 5 }, { op: 'routes', origin: A, destination: B, departAt: '2029-01-01T00:00:00Z' },
    { op: 'drive', origin: A, destinations: [] }, { op: 'drive', origin: A, destinations: Array(MAX_DESTINATIONS + 1).fill(B) }, { op: 'drive', origin: A, destinations: [B, null] }]) {
    const p = parseRequest(b, NOW); assert.ok(p.error && !p.req, JSON.stringify(b));
  }
});
test('departure: future kept, past means leave now', () => {
  assert.equal(ok({ op: 'routes', origin: A, destination: B, departAt: '2026-12-14T09:30:00+00:00' }).departAt, '2026-12-14T09:30:00.000Z');
  assert.equal(ok({ op: 'routes', origin: A, destination: B, departAt: '2026-12-14T07:00:00Z' }).departAt, null);
  assert.equal(ok({ op: 'routes', origin: A, destination: B, departAt: '2026-12-14T08:00:10Z' }).departAt, null);
});
test('google request: live traffic, alternatives, en-GB, nothing that costs more', () => {
  const g = googleRequest(ok({ op: 'routes', origin: A, destination: B, departAt: '2026-12-14T09:30:00Z' }));
  assert.equal(g.url, GOOGLE_ROUTES); assert.equal(g.body.routingPreference, 'TRAFFIC_AWARE'); assert.equal(g.body.computeAlternativeRoutes, true);
  assert.equal(g.body.departureTime, '2026-12-14T09:30:00.000Z'); assert.equal(g.body.languageCode, 'en-GB');
  assert.ok(!('extraComputations' in g.body)); assert.ok(!/travelAdvisory|\*/.test(ROUTES_FIELDS + MATRIX_FIELDS));
  assert.ok(!('departureTime' in googleRequest(ok({ op: 'routes', origin: A, destination: B })).body));
  const m = googleRequest(ok({ op: 'drive', origin: A, destinations: [B, A] }));
  assert.equal(m.url, GOOGLE_MATRIX); assert.equal(m.body.destinations.length, 2); assert.equal(m.body.origins.length, 1);
});
test('routes answer: trimmed to what is shown, at most 3', () => {
  const r = { duration: '1114s', staticDuration: '1080.6s', distanceMeters: 4664, description: 'A1', polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC' }, legs: [{ steps: [{ distanceMeters: 12, navigationInstruction: { instructions: 'Head east' } }, { distanceMeters: 5 }] }], extra: 1 };
  const out = shapeRoutes({ routes: [r, r, r, r] });
  assert.equal(out.length, 3);
  assert.deepEqual(out[0], { s: 1114, typ: 1081, m: 4664, label: 'A1', warnings: [], line: '_p~iF~ps|U_ulLnnqC', steps: [{ m: 12, t: 'Head east' }] });
  assert.deepEqual(shapeRoutes({}), []); assert.deepEqual(shapeRoutes({ routes: [{ distanceMeters: 1 }] }), []);
});
test('matrix answer: by destination, missing ones are null', () => {
  const d = [{ destinationIndex: 2, duration: '300s', staticDuration: '240s', distanceMeters: 1500, condition: 'ROUTE_EXISTS', status: {} },
    { duration: '60s', staticDuration: '60s', distanceMeters: 200, condition: 'ROUTE_EXISTS' }, { destinationIndex: 1, condition: 'ROUTE_NOT_FOUND' }];
  assert.deepEqual(shapeMatrix(d, 3), [{ s: 60, typ: 60, m: 200 }, null, { s: 300, typ: 240, m: 1500 }]);
  assert.deepEqual(shapeMatrix({ error: {} }, 1), [null]);
});
test('google refusals are named, not passed on', () => {
  assert.deepEqual([429, 403, 401, 500, 400].map((s) => googleFailure(s).reason), ['quota', 'config', 'config', 'google', 'google']);
});
test('daily totals stay inside 5,000 free events in a 31-day month', () => {
  assert.ok(LIMITS.routesPerDay * 31 <= 5000 && LIMITS.elementsPerDay * 31 <= 5000);
});
