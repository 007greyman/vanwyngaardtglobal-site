/* Copyright (c) 2026 Jack van Wyngaardt. All rights reserved.
 * Proprietary and confidential. Licensed to Van Wyngaardt Global Ltd. See LICENSE.txt. */
// vwg-routes (build 33): live driving times and routes from the Google Routes API for the Staff app.
//
// Called by a signed-in, active staff member (Authorization: Bearer <user JWT>, checked as in vwg-push):
//   {op: "routes", origin: {lat, lng}, destination: {lat, lng}, departAt?: ISO time}
//        up to 3 routes with live traffic.   Google SKU: Routes: Compute Routes Pro, 1 per call.
//   {op: "drive", origin, destinations: [{lat, lng}, ... up to 6]}
//        drive time to each place.           Google SKU: Routes: Compute Route Matrix Pro, 1 per destination.
//
// The Google key is the function secret GOOGLE_ROUTES_KEY (never in the repo or the app). Google gets
// positions and a departure time only: no name, staff id, job or address, and not the phone's IP address.
// Limits (private.routes_take, see vwg_routes.sql): per person per minute and per day, and a daily total for
// everyone. Optional secrets VWG_ROUTES_DAILY and VWG_ROUTES_ELEMENTS_DAILY change the daily totals.
// Google's answers are passed straight on and never stored or logged (Google Maps Platform Terms 3.2.3).
// On any error the app falls back to the free typical-time route, so errors only say why.
import postgres from "npm:postgres@3.4.5";
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { LIMITS, googleFailure, googleRequest, parseRequest, shapeMatrix, shapeRoutes } from "./routes_core.js";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 2, prepare: false });
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const cap = (name: string, dflt: number) => { const n = parseInt(Deno.env.get(name) || "", 10); return n >= 0 ? n : dflt; };

// The staff id of the caller's JWT, if they are active staff (same check as vwg-push).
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
  if (req.method !== "POST") return json({ reason: "bad", error: "POST only" }, 405);
  try {
    const staff = await callerStaffId(req);
    if (!staff) return json({ reason: "signin", error: "forbidden" }, 403);
    let body: unknown;
    try { body = await req.json(); } catch { return json({ reason: "bad", error: "bad json" }, 400); }
    const parsed = parseRequest(body);
    if (!parsed.req) return json({ reason: "bad", error: parsed.error }, 400);
    const r = parsed.req;
    const key = Deno.env.get("GOOGLE_ROUTES_KEY");
    if (!key) return json({ reason: "config" }, 503);

    const dayCap = r.op === "routes" ? cap("VWG_ROUTES_DAILY", LIMITS.routesPerDay) : cap("VWG_ROUTES_ELEMENTS_DAILY", LIMITS.elementsPerDay);
    const [{ ok }] = await sql`select private.routes_take(${staff}, ${r.op}, ${r.units}::int, ${LIMITS.userPerMinute}::int, ${LIMITS.userPerDay}::int, ${dayCap}::int) as ok`;
    if (ok !== "ok") return json({ reason: ok === "user_minute" ? "busy" : "quota" }, 429);

    const g = googleRequest(r);
    const res = await fetch(g.url, {
      method: "POST", body: JSON.stringify(g.body), signal: AbortSignal.timeout(12000),
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": g.fields },
    });
    if (!res.ok) {
      await res.body?.cancel();
      console.error(`google ${r.op} answered ${res.status}`);
      const f = googleFailure(res.status);
      return json({ reason: f.reason }, f.status);
    }
    const d = await res.json();
    return json(r.op === "routes" ? { routes: shapeRoutes(d) } : { drive: shapeMatrix(d, r.units) });
  } catch (e) {
    console.error("vwg-routes failed:", (e as Error)?.name || "error"); // no request details in the logs
    return json({ reason: "google" }, 502);
  }
});
