/* Copyright (c) 2026 Jack van Wyngaardt. All rights reserved.
 * Proprietary and confidential. Licensed to Van Wyngaardt Global Ltd. See LICENSE.txt. */
// Pure logic for SOS / duress alarms (topic 'sos', build 32), kept free of Deno/DB code so it can be
// unit-tested with plain node (sos_alert.test.mjs). vwg-push/index.ts loads the rows and calls these.
import { resolveRecipients } from './message_alert.js';

export const SOS_ALERT = {
  ttl: 3600,                 // seconds the push service keeps it for an offline phone
  urgency: 'high',
  repeatSeconds: 55,         // the sender's app asks every 60 s while nobody has acknowledged; never more often than this
  repeatForMinutes: 60,      // no repeats after an hour
  maxAgeMinutes: 120,        // an alert older than this (e.g. synced very late) doesn't alarm at all
  newPerSenderPer10Min: 10,  // more NEW alerts than this from one person in 10 minutes are refused (abuse guard only;
                             // the first alarm of a genuine alert is otherwise never dropped)
};

/**
 * Who gets the alarm, never the sender:
 *   'sos'    -> active managers + the team on the same job (site:<siteId> rules, as for that site's group chat:
 *               shift there from yesterday onwards, onboarding approved, job-only people within 24 h of the shift);
 *   'duress' -> active managers only (colleagues on site might react and give it away).
 * Mirrors the read rules in sos_recce.sql.
 */
export function resolveSosRecipients({ type, siteId, senderId, staff, siteShifts = [] }) {
  const t = type === 'duress' ? 'duress' : 'sos';
  if (t === 'sos' && siteId) return resolveRecipients({ thread: 'site:' + siteId, senderId, staff, siteShifts });
  return (staff || []).filter((s) => s && s.active !== false && s.isAdmin && s.id !== senderId).map((s) => s.id).sort();
}

/** Lock-screen text: who and what only. The location is only ever shown inside the app. */
export function sosPayload({ alert, senderName, repeat = false }) {
  const duress = alert.type === 'duress';
  const who = String(senderName || 'A staff member').trim();
  return {
    title: `${duress ? 'DURESS (silent)' : 'SOS'} – ${who}`.slice(0, 120),
    body: duress ? 'Silent alarm: do NOT call or message them. Open VWG Staff / HQ now.'
      : `${repeat ? 'Still not acknowledged. ' : ''}Tap to open VWG Staff and acknowledge.`,
    url: './index.html?open=sos&id=' + encodeURIComponent(alert.id),
    tag: ('sos-' + alert.id).slice(0, 64),
    kind: 'sos',
    sos: duress ? 'duress' : 'sos',
  };
}

/**
 * Whether to send now. `sent` is private.sos_sent's row for this alert (or null): {n, last_at}.
 * @returns {{ok: boolean, why?: string, repeat?: boolean}}
 */
export function sosDecision({ alert, callerId, sent, newBySenderLast10Min = 0, now = Date.now() }) {
  if (!alert) return { ok: false, why: 'no such alert' };
  if (alert.staffId !== callerId) return { ok: false, why: 'forbidden' };
  if (alert.status === 'resolved') return { ok: false, why: 'resolved' };
  const created = Date.parse(alert.createdAt || '');
  if (!Number.isFinite(created) || created > now + 5 * 60000 || now - created > SOS_ALERT.maxAgeMinutes * 60000) return { ok: false, why: 'old alert' };
  if (!sent) {
    if (newBySenderLast10Min >= SOS_ALERT.newPerSenderPer10Min) return { ok: false, why: 'rate limited' };
    return { ok: true, repeat: false };
  }
  if (alert.status !== 'open') return { ok: false, why: 'acknowledged' };
  if (now - created > SOS_ALERT.repeatForMinutes * 60000) return { ok: false, why: 'repeats ended' };
  const last = Date.parse(sent.last_at || '');
  if (Number.isFinite(last) && now - last < SOS_ALERT.repeatSeconds * 1000) return { ok: false, why: 'too soon' };
  return { ok: true, repeat: true };
}
