// Unit tests for sos_alert.js. Run: node --test staff-app/supabase/functions/vwg-push/sos_alert.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { SOS_ALERT, resolveSosRecipients, sosPayload, sosDecision } from './sos_alert.js';

const staff = [
  { id: 'jack', isAdmin: true },
  { id: 'mgr2', isAdmin: true },
  { id: 'oldmgr', isAdmin: true, active: false },
  { id: 'daniel', onboarding: 'approved' },
  { id: 'ana' },
  { id: 'pending', onboarding: 'submitted' },
  { id: 'driver', jobOnly: true, onboarding: 'approved' },
  { id: 'other' },
];
const siteShifts = [
  { staffId: 'daniel', within24: true }, { staffId: 'ana', within24: false },
  { staffId: 'pending', within24: true }, { staffId: 'driver', within24: false },
];

test('SOS on a job -> active managers + that job team, never the sender', () => {
  assert.deepEqual(resolveSosRecipients({ type: 'sos', siteId: 's1', senderId: 'daniel', staff, siteShifts }), ['ana', 'jack', 'mgr2']);
});
test('SOS off a job -> managers only', () => {
  assert.deepEqual(resolveSosRecipients({ type: 'sos', siteId: null, senderId: 'other', staff }), ['jack', 'mgr2']);
});
test('duress -> managers only, even on a job', () => {
  assert.deepEqual(resolveSosRecipients({ type: 'duress', siteId: 's1', senderId: 'daniel', staff, siteShifts }), ['jack', 'mgr2']);
});
test('a manager raising SOS is not alarmed themselves', () => {
  assert.deepEqual(resolveSosRecipients({ type: 'sos', siteId: null, senderId: 'jack', staff }), ['mgr2']);
});

test('payload: lock screen shows who + type only, never a location', () => {
  const p = sosPayload({ alert: { id: 'sos-1', type: 'sos', geo: { lat: 51.5, lng: -0.1 } }, senderName: 'Daniel Okafor' });
  assert.equal(p.title, 'SOS – Daniel Okafor');
  assert.equal(p.kind, 'sos'); assert.equal(p.tag, 'sos-sos-1'); assert.equal(p.url, './index.html?open=sos&id=sos-1');
  assert.ok(!/51\.5|-0\.1/.test(JSON.stringify(p)));
  const d = sosPayload({ alert: { id: 'sos-2', type: 'duress' }, senderName: 'Daniel Okafor' });
  assert.equal(d.title, 'DURESS (silent) – Daniel Okafor'); assert.match(d.body, /do NOT call/); assert.equal(d.sos, 'duress');
  assert.match(sosPayload({ alert: { id: 'x', type: 'sos' }, senderName: 'A', repeat: true }).body, /Still not acknowledged/);
});

const now = Date.parse('2026-12-11T12:00:00Z');
const alert = (o = {}) => ({ id: 'sos-1', staffId: 'daniel', type: 'sos', status: 'open', createdAt: '2026-12-11T11:59:00Z', ...o });
test('first alarm: only the sender can trigger it; never for old or resolved alerts', () => {
  assert.deepEqual(sosDecision({ alert: alert(), callerId: 'daniel', sent: null, now }), { ok: true, repeat: false });
  assert.equal(sosDecision({ alert: alert(), callerId: 'jack', sent: null, now }).why, 'forbidden');
  assert.equal(sosDecision({ alert: alert({ status: 'resolved' }), callerId: 'daniel', sent: null, now }).why, 'resolved');
  assert.equal(sosDecision({ alert: alert({ createdAt: '2026-12-11T08:00:00Z' }), callerId: 'daniel', sent: null, now }).why, 'old alert');
  assert.equal(sosDecision({ alert: null, callerId: 'daniel', sent: null, now }).why, 'no such alert');
});
test('first alarm of an acknowledged alert still goes (never drop a genuine SOS)', () => {
  assert.equal(sosDecision({ alert: alert({ status: 'acknowledged' }), callerId: 'daniel', sent: null, now }).ok, true);
});
test('repeats: every 55 s+ while open, none once acknowledged or after an hour', () => {
  const sent = (sAgo) => ({ n: 1, last_at: new Date(now - sAgo * 1000).toISOString() });
  assert.equal(sosDecision({ alert: alert(), callerId: 'daniel', sent: sent(30), now }).why, 'too soon');
  assert.deepEqual(sosDecision({ alert: alert(), callerId: 'daniel', sent: sent(60), now }), { ok: true, repeat: true });
  assert.equal(sosDecision({ alert: alert({ status: 'acknowledged' }), callerId: 'daniel', sent: sent(60), now }).why, 'acknowledged');
  assert.equal(sosDecision({ alert: alert({ createdAt: '2026-12-11T10:30:00Z' }), callerId: 'daniel', sent: sent(60), now }).why, 'repeats ended');
});
test('abuse guard on NEW alerts only', () => {
  assert.equal(sosDecision({ alert: alert(), callerId: 'daniel', sent: null, newBySenderLast10Min: SOS_ALERT.newPerSenderPer10Min, now }).why, 'rate limited');
  assert.equal(sosDecision({ alert: alert(), callerId: 'daniel', sent: { n: 1, last_at: new Date(now - 70000).toISOString() }, newBySenderLast10Min: 99, now }).ok, true);
});
