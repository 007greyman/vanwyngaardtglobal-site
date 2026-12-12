/* Copyright (c) 2026 Jack van Wyngaardt. All rights reserved.
 * Proprietary and confidential. Licensed to Van Wyngaardt Global Ltd. See LICENSE.txt. */
// vwg-routes: the parts with no I/O (checking the request, building the Google request, trimming the answer,
// naming errors), so they can be tested with `node --test routes_core.test.mjs`.
export const GOOGLE_ROUTES = "https://routes.googleapis.com/directions/v2:computeRoutes";
export const GOOGLE_MATRIX = "https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix";

// Daily totals are for the whole company and keep a 31-day month inside Google's monthly no-cost amount
// (5,000 events each for "Compute Routes Pro" and "Compute Route Matrix Pro", checked 12 Dec 2026).
export const LIMITS = { userPerMinute: 8, userPerDay: 60, routesPerDay: 150, elementsPerDay: 150 };
export const MAX_DESTINATIONS = 6;
export const MAX_ROUTES = 3;

// Only what the app shows. Live traffic (TRAFFIC_AWARE) makes both calls "Pro"; traffic colours on the line
// (TRAFFIC_ON_POLYLINE) are deliberately not asked for: the map's own traffic layer shows them.
export const ROUTES_FIELDS = ["duration", "staticDuration", "distanceMeters", "description", "warnings", "polyline.encodedPolyline",
  "legs.steps.navigationInstruction.instructions", "legs.steps.distanceMeters"].map((f) => "routes." + f).join(",");
export const MATRIX_FIELDS = "originIndex,destinationIndex,duration,staticDuration,distanceMeters,condition,status";

const YEAR = 366 * 86400000;
function point(p) {
  if (!p || typeof p !== "object" || typeof p.lat !== "number" || typeof p.lng !== "number") return null;
  if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180) return null;
  return { lat: +p.lat.toFixed(5), lng: +p.lng.toFixed(5) };
}

// Positions only: an address, a name or anything else in the request is refused or ignored, never passed on.
export function parseRequest(body, now = Date.now()) {
  if (!body || typeof body !== "object") return { error: "bad request" };
  const origin = point(body.origin);
  if (body.op === "routes") {
    const destination = point(body.destination);
    if (!origin || !destination) return { error: "origin and destination must be positions" };
    let departAt = null;
    if (body.departAt != null) {
      const t = typeof body.departAt === "string" ? Date.parse(body.departAt) : NaN;
      if (Number.isNaN(t) || t > now + YEAR) return { error: "bad departure time" };
      if (t > now + 30000) departAt = new Date(t).toISOString(); // already past (or right now): leave now
    }
    return { req: { op: "routes", origin, destination, departAt, units: 1 } };
  }
  if (body.op === "drive") {
    const list = Array.isArray(body.destinations) ? body.destinations : [];
    if (!origin || !list.length || list.length > MAX_DESTINATIONS) return { error: `origin and 1 to ${MAX_DESTINATIONS} destinations needed` };
    const destinations = list.map(point);
    if (destinations.some((p) => !p)) return { error: "destinations must be positions" };
    return { req: { op: "drive", origin, destinations, units: destinations.length } };
  }
  return { error: "unknown op" };
}

const waypoint = (p) => ({ location: { latLng: { latitude: p.lat, longitude: p.lng } } });
export function googleRequest(req) {
  const base = { travelMode: "DRIVE", routingPreference: "TRAFFIC_AWARE", languageCode: "en-GB", units: "IMPERIAL" };
  if (req.op === "routes") {
    const body = { origin: waypoint(req.origin), destination: waypoint(req.destination), ...base, computeAlternativeRoutes: true };
    if (req.departAt) body.departureTime = req.departAt;
    return { url: GOOGLE_ROUTES, fields: ROUTES_FIELDS, body };
  }
  return { url: GOOGLE_MATRIX, fields: MATRIX_FIELDS, body: { origins: [{ waypoint: waypoint(req.origin) }], destinations: req.destinations.map((p) => ({ waypoint: waypoint(p) })), ...base } };
}

const secs = (s) => { const n = parseFloat(s); return Number.isFinite(n) ? Math.round(n) : null; };
// s = live seconds, typ = seconds without traffic, m = metres.
export function shapeRoutes(d) {
  return ((d && d.routes) || []).slice(0, MAX_ROUTES).map((r) => ({
    s: secs(r.duration), typ: secs(r.staticDuration), m: r.distanceMeters || 0, label: r.description || "", warnings: r.warnings || [],
    line: (r.polyline && r.polyline.encodedPolyline) || "",
    steps: (r.legs || []).flatMap((l) => l.steps || []).map((x) => ({ m: x.distanceMeters || 0, t: (x.navigationInstruction && x.navigationInstruction.instructions) || "" })).filter((x) => x.t),
  })).filter((r) => r.s != null && r.line);
}
export function shapeMatrix(d, n) {
  const out = Array(n).fill(null);
  (Array.isArray(d) ? d : []).forEach((e) => {
    const i = e.destinationIndex || 0;
    if (i < n && e.condition === "ROUTE_EXISTS" && !(e.status && e.status.code) && secs(e.duration) != null) out[i] = { s: secs(e.duration), typ: secs(e.staticDuration), m: e.distanceMeters || 0 };
  });
  return out;
}
// What the app is told when Google refuses (Google's own text stays out of the answer and the logs).
export function googleFailure(status) {
  if (status === 429) return { status: 429, reason: "quota" };
  if (status === 401 || status === 403) return { status: 503, reason: "config" };
  return { status: 502, reason: "google" };
}
