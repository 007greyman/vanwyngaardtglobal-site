/* Copyright (c) 2026 Jack van Wyngaardt. All rights reserved.
 * Proprietary and confidential. Licensed to Van Wyngaardt Global Ltd. See LICENSE.txt. */
// Pure logic for "new message" phone alerts (topic 'message'), kept free of Deno/DB code so it
// can be unit-tested with plain node (staff-app/supabase/functions/vwg-push/message_alert.test.mjs).
// vwg-push/index.ts loads the rows from the database with the service connection and calls these.

// What a message alert shows on a lock screen. VWG is a security company: by default the message
// text is NEVER put in the push, only who wrote and in which conversation. Change it here only.
export const MESSAGE_ALERT = {
  showText: false,                  // true = put the first 120 characters of the message in the alert
  body: 'New message',
  liveBody: 'Shared live location',
  ttl: 3600,                        // seconds the push service keeps it for an offline phone
  urgency: 'high',
  maxAgeHours: 12,                  // older messages (e.g. synced late from a phone that was offline) don't alert
  perSenderPerMinute: 30,           // more alerts than this from one person in a minute are dropped
};

const isActive = (s) => s && s.active !== false;
const approved = (s) => !s.onboarding || s.onboarding === 'approved';

/**
 * Who may read a conversation, minus the sender: the people who get the alert.
 * Mirrors the read rules in need_to_know.sql (records_select, collection 'messages'):
 *   'all'          -> every active staff member;
 *   'dm:<a>:<b>'   -> the other person (only if the sender is part of it);
 *   'site:<id>'    -> active managers, plus anyone with a shift on that site from yesterday onwards
 *                     whose onboarding is approved and, for job-only people, within 24 h of a shift
 *                     (my_site_ids(), onboarding_gate + job_only_24h_window migrations).
 * @param {{thread: string, senderId: string,
 *          staff: {id: string, active?: boolean, isAdmin?: boolean, onboarding?: string|null, jobOnly?: boolean}[],
 *          siteShifts?: {staffId: string, within24: boolean}[]}} a
 * @returns {string[]} staff ids, sorted, never the sender
 */
export function resolveRecipients({ thread, senderId, staff, siteShifts = [] }) {
  const t = thread || 'all';
  const active = (staff || []).filter(isActive);
  const byId = new Map(active.map((s) => [s.id, s]));
  let ids = [];
  if (t === 'all') {
    ids = active.map((s) => s.id);
  } else if (t.startsWith('dm:')) {
    const parts = t.slice(3).split(':');
    if (!parts.includes(senderId)) return [];
    ids = parts.filter((id) => byId.has(id));
  } else if (t.startsWith('site:')) {
    ids = active.filter((s) => s.isAdmin).map((s) => s.id);
    for (const sh of siteShifts) {
      const s = byId.get(sh.staffId);
      if (s && approved(s) && (!s.jobOnly || sh.within24)) ids.push(s.id);
    }
  }
  return [...new Set(ids)].filter((id) => id !== senderId).sort();
}

/** Conversation name as the recipient sees it. */
export function conversationName(thread, siteName) {
  const t = thread || 'all';
  if (t === 'all') return 'All Staff';
  if (t.startsWith('site:')) return siteName || 'Site group';
  return 'Direct message';
}

/** Tag per conversation, so alerts stack per thread (renotify on each new one). Max 64 chars. */
export const threadTag = (thread) => ('msg-' + (thread || 'all')).slice(0, 64);

/** Where tapping the alert goes: the app, opened on that conversation. */
export const threadUrl = (thread) => './index.html?open=thread&id=' + encodeURIComponent(thread || 'all');

/**
 * The push payload (before encryption) for one message.
 * @param {{message: {thread?: string, text?: string, live?: string}, senderName: string, siteName?: string}} a
 */
export function messagePayload({ message, senderName, siteName }) {
  const thread = message.thread || 'all';
  const who = String(senderName || 'VWG Staff').trim();
  const body = message.live ? MESSAGE_ALERT.liveBody
    : MESSAGE_ALERT.showText && message.text ? String(message.text).slice(0, 120) : MESSAGE_ALERT.body;
  return { title: `${who} · ${conversationName(thread, siteName)}`.slice(0, 120), body, url: threadUrl(thread), tag: threadTag(thread), thread, kind: 'message' };
}

/** True if the message is recent enough to alert (not in the future by more than 5 min either). */
export function freshEnough(timeIso, now = Date.now()) {
  const t = Date.parse(timeIso || '');
  if (!Number.isFinite(t)) return false;
  return t <= now + 5 * 60000 && now - t <= MESSAGE_ALERT.maxAgeHours * 3600000;
}
