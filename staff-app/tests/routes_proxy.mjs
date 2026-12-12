/* Copyright (c) 2026 Jack van Wyngaardt. All rights reserved.
 * Proprietary and confidential. Licensed to Van Wyngaardt Global Ltd. See LICENSE.txt. */
// Local stand-in for the vwg-routes function, for trying real Google answers on this computer only. It uses the
// same rules (routes_core.js) but has no sign-in, so it only listens on 127.0.0.1 and stops after MAX calls.
//   GOOGLE_KEY_FILE=<file outside the repo> MAX=20 node tests/routes_proxy.mjs 8795
// The key is read from that file when needed and never printed. DRIVE_AS_ROUTES=1 answers "drive" with one
// computeRoutes call per place, for a test key that has no matrix.
import http from 'node:http';
import fs from 'node:fs';
import { googleFailure, googleRequest, parseRequest, shapeMatrix, shapeRoutes } from '../supabase/functions/vwg-routes/routes_core.js';

const port = +(process.argv[2] || 8795); const max = +(process.env.MAX || 20); let used = 0;
const key = () => fs.readFileSync(process.env.GOOGLE_KEY_FILE, 'utf8').trim();
async function google(r) {
  if (++used > max) return { status: 429 };
  const g = googleRequest(r);
  const res = await fetch(g.url, { method: 'POST', body: JSON.stringify(g.body), headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key(), 'X-Goog-FieldMask': g.fields } });
  console.log(`call ${used}/${max} ${r.op} -> ${res.status}`);
  return { status: res.status, data: res.ok ? await res.json() : null };
}
http.createServer(async (req, res) => {
  const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
  if (req.method !== 'POST') { send(200, {}); return; }
  let raw = ''; for await (const c of req) raw += c;
  let body = null; try { body = JSON.parse(raw); } catch (e) { /* refused below */ }
  const { req: r, error } = parseRequest(body); if (!r) { send(400, { reason: 'bad', error }); return; }
  try {
    if (r.op === 'drive' && process.env.DRIVE_AS_ROUTES) {
      const all = await Promise.all(r.destinations.map((d) => google({ op: 'routes', origin: r.origin, destination: d, departAt: null })));
      send(200, { drive: all.map((x) => { const [a] = shapeRoutes(x.data); return a ? { s: a.s, typ: a.typ, m: a.m } : null; }) }); return;
    }
    const x = await google(r);
    if (!x.data) { const f = googleFailure(x.status); send(f.status, { reason: f.reason }); return; }
    send(200, r.op === 'routes' ? { routes: shapeRoutes(x.data) } : { drive: shapeMatrix(x.data, r.units) });
  } catch (e) { send(502, { reason: 'google' }); }
}).listen(port, '127.0.0.1', () => console.log('routes proxy on 127.0.0.1:' + port));
