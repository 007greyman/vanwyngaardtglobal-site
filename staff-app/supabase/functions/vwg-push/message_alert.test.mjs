// Unit tests for message_alert.js. Run: node --test staff-app/supabase/functions/vwg-push/message_alert.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { MESSAGE_ALERT, resolveRecipients, messagePayload, conversationName, threadTag, threadUrl, freshEnough } from './message_alert.js';

const staff = [
  { id: 'jack', isAdmin: true },
  { id: 'mgr2', isAdmin: true },
  { id: 'oldmgr', isAdmin: true, active: false },
  { id: 'daniel', onboarding: 'approved' },
  { id: 'ana' },                                        // no onboarding record = approved (older staff)
  { id: 'gone', active: false },
  { id: 'pending', onboarding: 'submitted' },
  { id: 'driver', jobOnly: true, onboarding: 'approved' },
  { id: 'other' },
];

test('All Staff -> every active staff member except the sender', () => {
  assert.deepEqual(resolveRecipients({ thread: 'all', senderId: 'daniel', staff }),
    ['ana', 'driver', 'jack', 'mgr2', 'other', 'pending']);
  assert.deepEqual(resolveRecipients({ thread: undefined, senderId: 'daniel', staff }),
    resolveRecipients({ thread: 'all', senderId: 'daniel', staff }), 'missing thread means All Staff');
});

test('DM -> only the other person', () => {
  assert.deepEqual(resolveRecipients({ thread: 'dm:daniel:jack', senderId: 'daniel', staff }), ['jack']);
  assert.deepEqual(resolveRecipients({ thread: 'dm:daniel:jack', senderId: 'jack', staff }), ['daniel']);
});

test('DM -> nobody if the sender is not part of it, or the other person is inactive', () => {
  assert.deepEqual(resolveRecipients({ thread: 'dm:ana:jack', senderId: 'daniel', staff }), []);
  assert.deepEqual(resolveRecipients({ thread: 'dm:daniel:gone', senderId: 'daniel', staff }), []);
});

test('site group -> managers + the site team (approved, job-only within 24 h), never the sender', () => {
  const siteShifts = [
    { staffId: 'daniel', within24: true },
    { staffId: 'ana', within24: false },
    { staffId: 'pending', within24: true },     // onboarding not approved: not on the team yet
    { staffId: 'driver', within24: false },     // job-only, shift more than 24 h away
    { staffId: 'gone', within24: true },        // inactive
  ];
  assert.deepEqual(resolveRecipients({ thread: 'site:s1', senderId: 'daniel', staff, siteShifts }), ['ana', 'jack', 'mgr2']);
  const later = siteShifts.map((s) => (s.staffId === 'driver' ? { ...s, within24: true } : s));
  assert.deepEqual(resolveRecipients({ thread: 'site:s1', senderId: 'jack', staff, siteShifts: later }), ['ana', 'daniel', 'driver', 'mgr2']);
});

test('site group with no team -> managers only; unknown thread kinds -> nobody', () => {
  assert.deepEqual(resolveRecipients({ thread: 'site:s9', senderId: 'daniel', staff }), ['jack', 'mgr2']);
  assert.deepEqual(resolveRecipients({ thread: 'weird:x', senderId: 'daniel', staff }), []);
});

test('payload: sender + conversation, no message text by default', () => {
  const p = messagePayload({ message: { thread: 'site:s1', text: 'Principal moving to car 2 now' }, senderName: 'Daniel', siteName: 'Op HOLLY' });
  assert.equal(MESSAGE_ALERT.showText, false);
  assert.equal(p.title, 'Daniel · Op HOLLY');
  assert.equal(p.body, 'New message');
  assert.ok(!JSON.stringify(p).includes('Principal'), 'message text must not be in the push');
  assert.equal(p.tag, 'msg-site:s1');
  assert.equal(p.url, './index.html?open=thread&id=site%3As1');
  assert.equal(p.thread, 'site:s1');
});

test('payload: live location card, DM and All Staff names', () => {
  assert.equal(messagePayload({ message: { thread: 'dm:a:b', text: '📍 Live location until 14:00', live: 'live-1' }, senderName: 'Daniel' }).body, 'Shared live location');
  assert.equal(messagePayload({ message: { thread: 'dm:a:b', text: 'x' }, senderName: 'Daniel' }).title, 'Daniel · Direct message');
  assert.equal(messagePayload({ message: { text: 'x' }, senderName: 'Jack' }).title, 'Jack · All Staff');
  assert.equal(conversationName('site:zz'), 'Site group');
});

test('tag max 64 chars, url round-trips the thread id', () => {
  const long = 'dm:' + 'a'.repeat(40) + ':' + 'b'.repeat(40);
  assert.equal(threadTag(long).length, 64);
  assert.equal(decodeURIComponent(new URL(threadUrl(long), 'https://x/').searchParams.get('id')), long);
});

test('freshness: recent alerts, old or bad times do not', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  assert.equal(freshEnough('2026-12-10T11:59:00Z', now), true);
  assert.equal(freshEnough('2026-12-09T23:00:00Z', now), false);
  assert.equal(freshEnough('2026-12-10T13:00:00Z', now), false);
  assert.equal(freshEnough('nonsense', now), false);
});
