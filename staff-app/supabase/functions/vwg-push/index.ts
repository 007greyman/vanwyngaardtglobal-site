/* Copyright (c) 2026 Jack van Wyngaardt. All rights reserved.
 * Proprietary and confidential. Licensed to Van Wyngaardt Global Ltd. See LICENSE.txt. */
// vwg-push: sends VWG phone alerts (Web Push) to devices in public.push_subscriptions.
//
// Two callers:
//  1. VWG Intel (laptop now, AWS later): header `x-vwg-push-key: <sender secret>`, any topic.
//     Only the secret's SHA-256 is stored (private.push_config.send_secret_sha256).
//  2. A signed-in staff member in the Staff app: Authorization: Bearer <user JWT>, topic "test"
//     (to that person's own devices), "onboarding" (to the managers) or "message" (below).
//  3. "message" (build 31): after the app has saved a chat message, the SENDER calls
//     {topic: "message", messageId}. Everything else is looked up here with the service connection:
//     the message itself (the caller must be its sender), the conversation, and who may read it
//     (message_alert.js). Text and recipients from the caller are never used. Each message alerts
//     once (private.push_sent, see message_alerts.sql); the alert shows sender + conversation only.
//  4. "sos" (build 32): the SENDER's app calls {topic: "sos", alertId} once the alert record is saved, and
//     again every 60 s while nobody has acknowledged it. The alert is looked up here (caller must be its
//     sender); recipients are resolved here (sos_alert.js: managers + the same job's team for SOS, managers
//     only for duress). First alarm always goes (abuse guard on new alerts only); repeats at most every 55 s,
//     only while status is 'open', for an hour (private.sos_sent, see sos_recce.sql). Lock screen shows
//     "SOS – <name>" / "DURESS (silent) – <name>" only; the location is only ever shown in the app.
// Each alert is encrypted for the receiving device (RFC 8291) by web-push, so the push service
// (Apple/Google/Mozilla) only carries ciphertext. Dead subscriptions (404/410) are removed.
// Keys come from schema `private` over the direct DB connection; nothing secret is in this file.
import webpush from "npm:web-push@3.6.7";
import postgres from "npm:postgres@3.4.5";
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { MESSAGE_ALERT, freshEnough, messagePayload, resolveRecipients } from "./message_alert.js";
import { SOS_ALERT, resolveSosRecipients, sosDecision, sosPayload } from "./sos_alert.js";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 2, prepare: false });
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-vwg-push-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

let cfg: Record<string, string> | null = null;
async function config() {
  if (!cfg) {
    const rows = await sql`select key, value from private.push_config`;
    cfg = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    webpush.setVapidDetails(cfg.vapid_subject, cfg.vapid_public, cfg.vapid_private);
  }
  return cfg;
}

async function sha256hex(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function sameHex(a: string, b: string) {
  if (a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

// The staff id of the caller's JWT, if they are active staff (managers and operators).
async function callerStaffId(req: Request): Promise<string | null> {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!);
  const { data, error } = await sb.auth.getUser(token);
  if (error || !data.user?.email || !data.user.email_confirmed_at) return null;
  const rows = await sql`select id from public.records where collection = 'staff'
    and lower(data->>'email') = lower(${data.user.email})
    and coalesce((data->>'active')::boolean, true) limit 1`;
  return rows[0]?.id ?? null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let msg: { topic?: string; title?: string; body?: string; url?: string; tag?: string; area?: string; messageId?: string; alertId?: string };
  try { msg = await req.json(); } catch { return json({ error: "bad json" }, 400); }
  const topic = String(msg.topic || "");
  if (!/^(intel|brief|test|onboarding|message|sos)$/.test(topic)) return json({ error: "unknown topic" }, 400);

  const c = await config();
  const key = req.headers.get("x-vwg-push-key");
  if (topic === "message") {
    if (key) return json({ error: "message alerts come from the sender's app" }, 403);
    return await messageAlert(req, String(msg.messageId || ""));
  }
  if (topic === "sos") {
    if (key) return json({ error: "SOS alarms come from the sender's app" }, 403);
    return await sosAlert(req, String(msg.alertId || ""));
  }
  let onlyStaff: string | null = null;
  if (key) {
    if (!sameHex(await sha256hex(key), c.send_secret_sha256)) return json({ error: "forbidden" }, 403);
  } else {
    onlyStaff = await callerStaffId(req);
    if (!onlyStaff || (topic !== "test" && topic !== "onboarding")) return json({ error: "forbidden" }, 403);
  }
  // A staff member's "I've submitted my onboarding" goes to the managers, with text set here
  // (never the caller's), and only if their onboarding really is submitted.
  if (topic === "onboarding" && onlyStaff) {
    const [me] = await sql`select data->>'name' as name, data->'onboarding'->>'status' as st from public.records
      where collection = 'staff' and id = ${onlyStaff}`;
    if (!me || me.st !== "submitted") return json({ error: "nothing submitted" }, 400);
    msg = { title: "VWG Staff · onboarding submitted", body: `${me.name} has uploaded their documents and signed the NDA. Review and approve in the Staff app.`, url: "./index.html", tag: `onb-${onlyStaff}` };
    onlyStaff = null;
  }

  // Intel goes to active managers only. A brief goes to managers and to operators deployed
  // (shift from yesterday onwards) at a site in the brief's area (Jack 2026-11-22), never to
  // chauffeurs (staff role 'Chauffeur…', Jack 22 Nov). Tests go to the caller's own devices.
  const area = msg.area ? String(msg.area).toLowerCase().slice(0, 40) : null;
  const subs = await sql`select s.endpoint, s.p256dh, s.auth from public.push_subscriptions s
    join public.records r on r.collection = 'staff' and r.id = s.staff_id
    where ${topic} = any(s.topics)
      and coalesce((r.data->>'active')::boolean, true)
      and ((${topic} = 'test') or coalesce((r.data->>'isAdmin')::boolean, false)
           or (${topic} = 'brief' and ${area}::text is not null
               and lower(coalesce(r.data->>'role', '')) not like 'chauffeur%'
               and exists (
                select 1 from public.records sh join public.records si
                  on si.collection = 'sites' and si.id = sh.data->>'siteId'
                where sh.collection = 'shifts' and sh.owner = r.id
                  and (sh.data->>'date')::date >= current_date - 1
                  and lower(si.data->>'area') = ${area}
                  -- onboarding approved, and job-only people only within 24 h of the shift
                  and coalesce(r.data->'onboarding'->>'status', 'approved') = 'approved'
                  and (not coalesce((r.data->>'jobOnly')::boolean, false)
                       or now() >= ((sh.data->>'date') || ' ' || coalesce(nullif(sh.data->>'start', ''), '00:00'))::timestamp
                                   at time zone 'Europe/London' - interval '24 hours'))))
      and (${onlyStaff}::text is null or s.staff_id = ${onlyStaff})`;

  const payload = JSON.stringify({
    title: String(msg.title || "VWG").slice(0, 120),
    body: String(msg.body || "").slice(0, 1500),
    url: msg.url ? String(msg.url).slice(0, 500) : undefined,
    tag: msg.tag ? String(msg.tag).slice(0, 64) : undefined,
  });
  return json(await deliver(subs as unknown as Sub[], payload, { TTL: topic === "intel" ? 6 * 3600 : 24 * 3600, urgency: topic === "intel" ? "high" : "normal" }));
});

type Sub = { endpoint: string; p256dh: string; auth: string };
async function deliver(subs: readonly Sub[], payload: string, opts: { TTL: number; urgency: string }) {
  let sent = 0, removed = 0, failed = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, opts);
      sent++;
      await sql`update public.push_subscriptions set last_ok = now(), fails = 0 where endpoint = ${s.endpoint}`;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) {
        removed++;
        await sql`delete from public.push_subscriptions where endpoint = ${s.endpoint}`;
      } else {
        failed++;
        await sql`update public.push_subscriptions set fails = fails + 1 where endpoint = ${s.endpoint}`;
      }
    }
  }));
  return { sent, removed, failed, devices: subs.length };
}

// ---------- New chat message (topic "message") ----------
async function messageAlert(req: Request, messageId: string) {
  const me = await callerStaffId(req);
  if (!me) return json({ error: "forbidden" }, 403);
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(messageId)) return json({ error: "bad messageId" }, 400);
  const [row] = await sql`select data from public.records where collection = 'messages' and id = ${messageId}`;
  if (!row) return json({ error: "no such message" }, 404);
  const m = row.data as { staffId?: string; thread?: string; text?: string; live?: string; time?: string };
  if (m.staffId !== me) return json({ error: "forbidden" }, 403);          // only the sender can trigger it
  if (!freshEnough(m.time)) return json({ skipped: "old message" });

  // Flood guard per sender, then claim the message: one alert per message, ever (atomic).
  const [{ n }] = await sql`select count(*)::int as n from private.push_sent
    where staff_id = ${me} and sent_at > now() - interval '1 minute'`;
  if (n >= MESSAGE_ALERT.perSenderPerMinute) return json({ skipped: "rate limited" }, 429);
  const claimed = await sql`insert into private.push_sent (message_id, staff_id) values (${messageId}, ${me})
    on conflict (message_id) do nothing returning message_id`;
  if (!claimed.length) return json({ skipped: "already sent" });
  if (Math.random() < 0.05) await sql`delete from private.push_sent where sent_at < now() - interval '7 days'`;

  const thread = m.thread || "all";
  const staff = await sql`select id, data->>'name' as name,
      coalesce((data->>'active')::boolean, true) as active,
      coalesce((data->>'isAdmin')::boolean, false) as "isAdmin",
      data->'onboarding'->>'status' as onboarding,
      coalesce((data->>'jobOnly')::boolean, false) as "jobOnly"
    from public.records where collection = 'staff'`;
  let siteShifts: { staffId: string; within24: boolean }[] = [];
  let siteName: string | undefined;
  if (thread.startsWith("site:")) {
    const siteId = thread.slice(5);
    const [site] = await sql`select data->>'name' as name from public.records where collection = 'sites' and id = ${siteId}`;
    siteName = site?.name ?? undefined;
    // Same window as my_site_ids(): shifts from yesterday onwards; job-only people from 24 h before the shift.
    siteShifts = (await sql`select owner as "staffId",
        now() >= ((data->>'date') || ' ' || coalesce(nullif(data->>'start', ''), '00:00'))::timestamp
                 at time zone 'Europe/London' - interval '24 hours' as within24
      from public.records where collection = 'shifts' and owner is not null
        and data->>'siteId' = ${siteId} and (data->>'date')::date >= current_date - 1`) as unknown as { staffId: string; within24: boolean }[];
  }
  const recipients = resolveRecipients({ thread, senderId: me, staff: staff as never, siteShifts });
  if (!recipients.length) return json({ sent: 0, removed: 0, failed: 0, devices: 0, recipients: 0 });
  const subs = await sql`select endpoint, p256dh, auth from public.push_subscriptions
    where 'message' = any(topics) and staff_id in ${sql(recipients)}`;
  const sender = staff.find((s) => s.id === me);
  const payload = JSON.stringify(messagePayload({ message: m, senderName: sender?.name, siteName }));
  const r = await deliver(subs as unknown as Sub[], payload, { TTL: MESSAGE_ALERT.ttl, urgency: MESSAGE_ALERT.urgency });
  return json({ ...r, recipients: recipients.length });
}

// ---------- SOS / duress alarm (topic "sos", build 32) ----------
type SiteShift = { staffId: string; within24: boolean };
async function siteTeam(siteId: string): Promise<SiteShift[]> {
  // Same window as my_site_ids(): shifts from yesterday onwards; job-only people from 24 h before the shift.
  return (await sql`select owner as "staffId",
      now() >= ((data->>'date') || ' ' || coalesce(nullif(data->>'start', ''), '00:00'))::timestamp
               at time zone 'Europe/London' - interval '24 hours' as within24
    from public.records where collection = 'shifts' and owner is not null
      and data->>'siteId' = ${siteId} and (data->>'date')::date >= current_date - 1`) as unknown as SiteShift[];
}
async function sosAlert(req: Request, alertId: string) {
  const me = await callerStaffId(req);
  if (!me) return json({ error: "forbidden" }, 403);
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(alertId)) return json({ error: "bad alertId" }, 400);
  const [row] = await sql`select data from public.records where collection = 'sosAlerts' and id = ${alertId}`;
  const alert = row?.data as { id: string; staffId?: string; type?: string; status?: string; createdAt?: string; siteId?: string | null } | undefined;
  const [sent] = await sql`select n, last_at from private.sos_sent where alert_id = ${alertId}`;
  const [{ n: fresh }] = await sql`select count(*)::int as n from private.sos_sent
    where staff_id = ${me} and first_at > now() - interval '10 minutes'`;
  const d = sosDecision({ alert, callerId: me, sent: sent ? { n: sent.n, last_at: new Date(sent.last_at).toISOString() } : null, newBySenderLast10Min: fresh });
  if (!d.ok) return json({ skipped: d.why }, d.why === "forbidden" ? 403 : d.why === "rate limited" ? 429 : d.why === "no such alert" ? 404 : 200);
  // Claim this send atomically (two calls at once send once).
  const claimed = d.repeat
    ? await sql`update private.sos_sent set n = n + 1, last_at = now()
        where alert_id = ${alertId} and last_at < now() - make_interval(secs => ${SOS_ALERT.repeatSeconds}) returning n`
    : await sql`insert into private.sos_sent (alert_id, staff_id) values (${alertId}, ${me})
        on conflict (alert_id) do nothing returning n`;
  if (!claimed.length) return json({ skipped: "already sent" });
  if (Math.random() < 0.05) await sql`delete from private.sos_sent where last_at < now() - interval '30 days'`;

  const staff = await sql`select id, data->>'name' as name,
      coalesce((data->>'active')::boolean, true) as active,
      coalesce((data->>'isAdmin')::boolean, false) as "isAdmin",
      data->'onboarding'->>'status' as onboarding,
      coalesce((data->>'jobOnly')::boolean, false) as "jobOnly"
    from public.records where collection = 'staff'`;
  const type = alert!.type === "duress" ? "duress" : "sos";
  const siteId = alert!.siteId || null;
  const siteShifts = type === "sos" && siteId ? await siteTeam(siteId) : [];
  const recipients = resolveSosRecipients({ type, siteId, senderId: me, staff: staff as never, siteShifts });
  if (!recipients.length) return json({ sent: 0, removed: 0, failed: 0, devices: 0, recipients: 0 });
  const subs = await sql`select endpoint, p256dh, auth from public.push_subscriptions
    where 'sos' = any(topics) and staff_id in ${sql(recipients)}`;
  const sender = staff.find((s) => s.id === me);
  const payload = JSON.stringify(sosPayload({ alert: alert as never, senderName: sender?.name, repeat: d.repeat }));
  const r = await deliver(subs as unknown as Sub[], payload, { TTL: SOS_ALERT.ttl, urgency: SOS_ALERT.urgency });
  return json({ ...r, recipients: recipients.length, repeat: !!d.repeat });
}
