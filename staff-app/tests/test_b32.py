# Copyright (c) 2026 Jack van Wyngaardt. All rights reserved.
# Proprietary and confidential. Licensed to Van Wyngaardt Global Ltd. See LICENSE.txt.
# Build 32 browser tests: SOS, emergency services finder, route recce.
# Playwright (Python), demo mode + a mocked Supabase; OpenStreetMap services (Overpass, OSRM, Nominatim) are mocked.
#   cd staff-app && python -m http.server 8792
#   python tests/test_b32.py http://127.0.0.1:8792/ <screenshot folder>
import sys, json, re, datetime, base64, urllib.parse
from playwright.sync_api import sync_playwright

BASE = sys.argv[1]
SHOTS = sys.argv[2] if len(sys.argv) > 2 else '.'
DEMO_CONFIG = "window.VWG_CONFIG = { company: 'Van Wyngaardt Global', shortName: 'VWG Staff', supportPhone: '+44 1', supabaseUrl: '', supabaseAnonKey: '' };"
CLOUD_CONFIG = "window.VWG_CONFIG = { company: 'Van Wyngaardt Global', shortName: 'VWG Staff', supportPhone: '+44 1', supabaseUrl: 'https://example.supabase.co', supabaseAnonKey: 'test-key' };"
KEY = 'vwg-staff-v2'

GEO_MOCK = """
(() => {
  const st = window.__geo = { lat: 51.51040, lng: -0.12040, acc: 12, deny: false, watches: {}, next: 1, calls: 0 };
  const pos = () => ({ coords: { latitude: st.lat, longitude: st.lng, accuracy: st.acc }, timestamp: Date.now() });
  const err = () => ({ code: 1, message: 'denied', PERMISSION_DENIED: 1 });
  const geo = {
    getCurrentPosition(ok, bad) { st.calls++; setTimeout(() => st.deny ? bad && bad(err()) : ok(pos()), 10); },
    watchPosition(ok, bad) { const id = st.next++; st.watches[id] = { ok, bad }; setTimeout(() => st.deny ? bad && bad(err()) : ok(pos()), 10); return id; },
    clearWatch(id) { delete st.watches[id]; },
  };
  st.move = (dLat, dLng) => { st.lat += dLat; st.lng += dLng; Object.values(st.watches).forEach((w) => w.ok(pos())); };
  Object.defineProperty(navigator, 'geolocation', { get: () => geo, configurable: true });
  const nomT = window.__nomT = []; const f0 = window.fetch;
  window.fetch = function (u, o) { if (String(u).includes('nominatim')) nomT.push(Date.now()); return f0.apply(this, arguments); };
  const vib = window.__vib = [];
  navigator.vibrate = (p) => { vib.push(p); return true; };
})();
"""
SB_MOCK = """
(() => {
  const S = window.__sb = { rows: window.__sbSeed || [], upserts: [], invokes: [], email: 'daniel@vanwyngaardtglobal.com' };
  const q = () => { const b = {
    select() { return b; }, order() { return b; }, eq() { return b; },
    limit() { return Promise.resolve({ data: [], error: null }); },
    range(a, z) { return Promise.resolve({ data: S.rows.slice(a, z + 1), error: null }); },
    in(col, ids) { return Promise.resolve({ data: S.rows.filter((r) => ids.includes(r.id)), error: null }); },
    upsert(rows) { rows.forEach((r) => { S.upserts.push({ collection: r.collection, id: r.id, data: JSON.parse(JSON.stringify(r.data)) }); const i = S.rows.findIndex((x) => x.collection === r.collection && x.id === r.id); if (i >= 0) S.rows[i] = r; else S.rows.push(r); }); return Promise.resolve({ error: null }); },
    delete() { return { match(m) { S.rows = S.rows.filter((x) => !(x.collection === m.collection && x.id === m.id)); return Promise.resolve({ error: null }); }, eq() { return Promise.resolve({ error: null }); } }; },
  }; return b; };
  window.VWG_TEST_SUPABASE = () => ({
    auth: { onAuthStateChange() {}, getSession: async () => ({ data: { session: { user: { email: S.email } } } }), signOut: async () => ({}) },
    from: q, channel() { const c = { on() { return c; }, subscribe() { return c; } }; return c; }, removeChannel() {},
    functions: { invoke: async (name, o) => { S.invokes.push({ name, body: o && o.body, at: Date.now() }); return { data: { sent: 1 }, error: null }; } },
  });
})();
"""

# ---------- OpenStreetMap mocks ----------
ROUTE_PTS = [(51.5104, -0.1204), (51.5080, -0.0900), (51.5060, -0.0600), (51.5040, -0.0300), (51.5030, 0.0030)]
def coords(pts, dlat=0.0):
    return [[lng, lat + dlat] for lat, lng in pts]
OSRM_ROUTE = {'code': 'Ok', 'routes': [
    {'distance': 12400.4, 'duration': 1500.2, 'legs': [{'summary': 'The Strand, A3211'}], 'geometry': {'type': 'LineString', 'coordinates': coords(ROUTE_PTS)}},
    {'distance': 13900.0, 'duration': 1700.0, 'legs': [{'summary': 'A3, A200'}], 'geometry': {'type': 'LineString', 'coordinates': coords(ROUTE_PTS, -0.006)}},
    {'distance': 15100.0, 'duration': 1900.0, 'legs': [{'summary': 'A501, A13'}], 'geometry': {'type': 'LineString', 'coordinates': coords(ROUTE_PTS, 0.008)}}]}
NOMINATIM = {'savoy hotel, london': (51.5104, -0.1204, 'The Savoy, Strand, London WC2R 0EZ'), 'o2 arena, london': (51.5030, 0.0030, 'The O2, Peninsula Square, London SE10 0DX'),
             'sw1a 1aa': (51.5010, -0.1416, 'Buckingham Palace, London SW1A 1AA'), 'rome': (41.8933, 12.4829, 'Roma, Lazio, Italia')}

class Net:
    def __init__(self):
        self.overpass = []; self.osrm = []; self.nominatim = []; self.list = 'ok'; self.fail_table = False
    def handle(self, r):
        u = r.request.url
        if 'uk-services.json' in u and self.list != 'ok':
            if self.list == 'down': r.fulfill(status=504, body='Gateway Timeout')
            else: r.fulfill(status=200, content_type='application/json', body=json.dumps({'date': '2026-12-12', 'ae': [], 'police': [], 'fire': [], 'uk': []}))
            return True
        if not any(k in u for k in ('overpass', 'router.project-osrm.org', 'nominatim')): return None
        self._handle(r); return True
    def _handle(self, r):
        u = r.request.url
        if 'overpass' in u:
            self.overpass.append(u); return r.abort()
        if 'router.project-osrm.org' in u:
            self.osrm.append(u)
            if '/table/' in u:
                if self.fail_table: return r.abort()
                n = len(u.split('/table/v1/driving/')[1].split('?')[0].split(';'))
                return r.fulfill(status=200, content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}, body=json.dumps({'code': 'Ok', 'durations': [[0] + [240 + 60 * i for i in range(n - 1)]], 'distances': [[0] + [1500 + 400 * i for i in range(n - 1)]]}))
            return r.fulfill(status=200, content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}, body=json.dumps(OSRM_ROUTE))
        if 'nominatim' in u:
            q = urllib.parse.parse_qs(urllib.parse.urlparse(u).query).get('q', [''])[0].lower()
            self.nominatim.append({'q': q, 't': datetime.datetime.now().timestamp()})
            hit = NOMINATIM.get(q)
            return r.fulfill(status=200, content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}, body=json.dumps([{'lat': str(hit[0]), 'lon': str(hit[1]), 'display_name': hit[2]}] if hit else []))
        return None

results = []
def check(name, cond, extra=''):
    results.append((name, bool(cond)))
    print(('PASS ' if cond else 'FAIL ') + name + (('  ' + str(extra)[:600]) if extra and not cond else ''))

def stored(pg, key=KEY):
    return json.loads(pg.evaluate("(k) => localStorage.getItem(k)", key))
def sos_list(pg, key=KEY):
    return stored(pg, key).get('sosAlerts') or []
def login(pg, email):
    pg.evaluate("document.querySelector('[data-action=finish-onboard]') && document.querySelector('[data-action=finish-onboard]').click()")
    pg.wait_for_selector('#email', timeout=5000)
    pg.fill('#email', email); pg.fill('#password', 'Password1'); pg.click('#login-form button[type=submit]')
    pg.clock.run_for(800); pg.wait_for_timeout(300)
def logout(pg):
    for _ in range(4):
        if pg.query_selector('[data-action=open-drawer]'): break
        pg.evaluate("document.querySelector('[data-action=back]').click()"); pg.clock.run_for(100); pg.wait_for_timeout(100)
    pg.evaluate("document.querySelector('[data-action=open-drawer]').click()"); pg.wait_for_timeout(100)
    pg.evaluate("document.querySelector('[data-action=logout]').click()"); pg.clock.run_for(300); pg.wait_for_timeout(200)
def nav(pg, route):
    for _ in range(4):
        if pg.query_selector('[data-action=open-drawer]'): break
        pg.evaluate("document.querySelector('[data-action=back]').click()"); pg.clock.run_for(100); pg.wait_for_timeout(100)
    pg.evaluate("document.querySelector('[data-action=open-drawer]') && document.querySelector('[data-action=open-drawer]').click()"); pg.wait_for_timeout(100)
    pg.evaluate("(r) => document.querySelector('[data-nav=\"' + r + '\"]').click()", route); pg.clock.run_for(200); pg.wait_for_timeout(200)
def hold(pg, sel, ms):
    b = pg.query_selector(sel).bounding_box()
    pg.mouse.move(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2); pg.mouse.down()
    pg.clock.run_for(ms); pg.wait_for_timeout(50)
    pg.mouse.up(); pg.wait_for_timeout(50)
def visible(pg, sel):
    el = pg.query_selector(sel); return bool(el and el.is_visible())

def make_png(w=320, h=240):
    import zlib, struct
    raw = b''.join(b'\x00' + bytes([(x * 255 // w), (y * 255 // h), 90] * 1) * 1 if False else b'\x00' + b''.join(bytes([(x * 255 // w), (y * 255 // h), 90]) for x in range(w)) for y in range(h))
    chunk = lambda k, d: struct.pack('>I', len(d)) + k + d + struct.pack('>I', zlib.crc32(k + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b'')
PNG = make_png()

with sync_playwright() as p:
    browser = p.chromium.launch()
    errors = []
    net = Net()
    def route_demo(r):
        if r.request.url.split('?')[0].endswith('/config.js'):
            return r.fulfill(status=200, content_type='application/javascript', body=DEMO_CONFIG)
        if 'supabase' in r.request.url: return r.abort()
        if net.handle(r) is None: return r.continue_()
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=False)
    ctx.grant_permissions(['geolocation'], origin=BASE.rstrip('/'))
    ctx.route('**/*', route_demo); ctx.add_init_script(GEO_MOCK)
    page = ctx.new_page()
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.clock.install()
    page.goto(BASE + 'index.html'); page.clock.run_for(500); page.wait_for_timeout(300)
    login(page, 'daniel@vanwyngaardtglobal.com')

    # Demo data: Liam joins Daniel's job today (same-site team), and the job gets a run sheet.
    d = stored(page)
    ids = {s['email'].split('@')[0]: s['id'] for s in d['staff']}
    today = datetime.date.today().isoformat()
    dsite = [s for s in d['shifts'] if s['staffId'] == ids['daniel']][0]['siteId']
    d['shifts'].append({'id': 'liam-today', 'staffId': ids['liam'], 'siteId': dsite, 'date': today, 'start': '07:00', 'end': '19:00', 'notes': '', 'status': 'confirmed'})
    d['shifts'].append({'id': 'dan-today', 'staffId': ids['daniel'], 'siteId': dsite, 'date': today, 'start': '00:00', 'end': '23:59', 'notes': '', 'status': 'confirmed'})
    for s in d['sites']:
        if s['id'] == dsite: s['movements'] = [{'date': today, 'time': '09:00', 'from': 'Savoy Hotel, London', 'to': 'O2 Arena, London', 'notes': 'Principal + 1'}]
    page.evaluate("(s) => localStorage.setItem('vwg-staff-v2', s)", json.dumps(d))
    page.reload(); page.clock.run_for(800); page.wait_for_timeout(300)
    page.evaluate("document.querySelector('[data-action=open-drawer]').click()"); page.wait_for_timeout(100)
    check('build 32 shown in menu', 'build 32' in page.inner_text('.menu-version'))
    check('menu has SOS & Emergency and Route Recce', page.query_selector('[data-nav=sos]') and page.query_selector('.menu [data-nav=recces]'))
    page.evaluate("document.querySelector('[data-action=close-drawer]').click()"); page.wait_for_timeout(100)

    # ---------- SOS: accidental tap / short hold do nothing ----------
    check('SOS button on the start page', visible(page, '.sos-fab'))
    page.click('.sos-fab'); page.clock.run_for(3000); page.wait_for_timeout(100)
    check('a tap on SOS does nothing (no countdown, no alert)', not page.query_selector('.sos-cd') and not sos_list(page))
    hold(page, '.sos-fab', 1200); page.clock.run_for(7000); page.wait_for_timeout(100)
    check('a 1.2 s hold does nothing', not page.query_selector('.sos-cd') and not sos_list(page))
    # hold ring shows while holding
    b = page.query_selector('.sos-fab').bounding_box(); page.mouse.move(b['x'] + 30, b['y'] + 30); page.mouse.down(); page.clock.run_for(1000); page.wait_for_timeout(50)
    check('hold shows progress (ring + "Keep holding")', page.evaluate("document.querySelector('.sos-fab').classList.contains('holding') && +getComputedStyle(document.querySelector('.sos-fab')).getPropertyValue('--hold') > 0.3") and 'Keep holding' in page.inner_text('.sos-fab'))
    page.screenshot(path=SHOTS + '/01_sos_holding.png')
    page.mouse.up(); page.clock.run_for(100)
    # ---------- hold 2 s -> 5 s cancel window -> cancel ----------
    hold(page, '.sos-fab', 2100)
    check('2 s hold opens the 5-second cancel window', visible(page, '.sos-cd') and 'CANCEL' in page.inner_text('.sos-cd'))
    page.clock.run_for(1100); page.wait_for_timeout(50)
    check('countdown counts down', page.inner_text('#sos-cd-n').strip() in ('3', '4'), page.inner_text('#sos-cd-n'))
    page.screenshot(path=SHOTS + '/02_sos_cancel_window.png')
    page.click('[data-action=sos-cancel]'); page.clock.run_for(8000); page.wait_for_timeout(100)
    check('Cancel in the window: nothing sent', not page.query_selector('.sos-cd') and not sos_list(page))
    # ---------- hold 2 s -> let it send ----------
    hold(page, '.sos-fab', 2100); page.clock.run_for(5500); page.wait_for_timeout(200); page.clock.run_for(500); page.wait_for_timeout(200)
    al = sos_list(page)
    check('after 5 s: one SOS alert record', len(al) == 1 and 'type' not in al[0] and al[0]['status'] == 'open' and al[0]['staffId'] == ids['daniel'], al)
    a1 = al[0]
    check('alert has site, time, position, log', a1.get('siteId') == dsite and a1.get('createdAt') and a1.get('geo') and abs(a1['geo']['lat'] - 51.5104) < 1e-4 and a1['log'][0]['ev'] == 'SOS raised', a1)
    shares = [s for s in stored(page)['liveShares'] if s.get('sos') == a1['id']]
    check('SOS starts a 60-min live share in the job group', len(shares) == 1 and shares[0]['thread'] == 'site:' + dsite and abs((datetime.datetime.fromisoformat(shares[0]['expiresAt'].replace('Z', '+00:00')) - datetime.datetime.fromisoformat(shares[0]['startedAt'].replace('Z', '+00:00'))).total_seconds() - 3600) < 2 and a1['liveShareId'] == shares[0]['id'], shares)
    check('location watch running for the SOS share', page.evaluate("Object.keys(window.__geo.watches).length") >= 1)
    msgs = [m for m in stored(page)['messages'] if m.get('sos') == a1['id']]
    check('SOS live card posted in the job group', len(msgs) == 1 and msgs[0]['thread'] == 'site:' + dsite and msgs[0]['live'] == shares[0]['id'])
    txt = page.inner_text('#app')
    check('sender lands on the SOS screen: active + demo status + 999', 'SOS ACTIVE' in txt and 'Call 999' in txt and "I'm safe" in txt, txt[:400])
    check('sender sees no alarm overlay for their own SOS', not page.query_selector('.sos-alarm'))
    page.screenshot(path=SHOTS + '/03_sos_sender_sent.png')
    nav(page, 'shifts')
    check('red strip on other pages while SOS is open', 'Your SOS is active' in page.inner_text('.sos-strip'))
    page.screenshot(path=SHOTS + '/04_sos_sender_strip.png')

    # ---------- recipients ----------
    logout(page); login(page, 'emma@vanwyngaardtglobal.com'); page.clock.run_for(300); page.wait_for_timeout(200)
    check('staff on another job: no alarm', not page.query_selector('.sos-alarm'))
    logout(page); login(page, 'liam@vanwyngaardtglobal.com'); page.clock.run_for(300); page.wait_for_timeout(300)
    check('teammate on the same job: full-screen alarm', visible(page, '.sos-alarm') and 'SOS – Daniel Okafor' in page.inner_text('.sos-alarm'))
    check('alarm: tone + vibration', page.evaluate("window.vwgSosTones || 0") >= 1 and page.evaluate("window.__vib.some((v) => Array.isArray(v) && v[0] === 600)"))
    check('alarm: Call Daniel (tel) + Call 999 + Acknowledge', page.query_selector('.sos-alarm a.sa-call[href^="tel:07700"]') and page.query_selector('.sos-alarm a[href="tel:999"]') and page.query_selector('.sos-alarm [data-action=sos-ack]'))
    page.clock.run_for(1500); page.wait_for_timeout(1500); page.clock.run_for(500); page.wait_for_timeout(300)
    # (demo mode: switching user signs Daniel out, which ends his share, so the marker shows his last known spot)
    check('alarm: map with the sender\'s marker', page.query_selector('.sos-alarm .live-map.lm-ready .lm-pin') is not None, page.evaluate("(() => { const m = document.querySelector('.sos-alarm #sa-mapbox'); return m ? [...m.querySelectorAll('.lm-pin, .leaflet-marker-icon')].map((x) => x.outerHTML).join(' ') + ' tiles=' + m.querySelectorAll('.leaflet-tile').length : 'no box'; })()"))
    page.screenshot(path=SHOTS + '/05_sos_recipient_alarm.png')
    t0 = page.evaluate("window.vwgSosTones")
    page.clock.run_for(4100); page.wait_for_timeout(100)
    check('alarm tone repeats until acknowledged', page.evaluate("window.vwgSosTones") > t0)
    page.click('.sos-alarm [data-action=sos-ack]'); page.clock.run_for(300); page.wait_for_timeout(200)
    a = [x for x in sos_list(page) if x['id'] == a1['id']][0]
    check('teammate acknowledge: alarm closes, ack recorded, status acknowledged', not page.query_selector('.sos-alarm') and a['acks'][0]['by'] == ids['liam'] and a['status'] == 'acknowledged' and a['log'][-1]['ev'] == 'acknowledged', a)
    check('teammate cannot resolve', not page.query_selector('[data-action=sos-resolve][data-id="%s"]' % a1['id']))
    logout(page); login(page, 'jack@vanwyngaardtglobal.com'); page.clock.run_for(300); page.wait_for_timeout(300)
    check('manager: alarm too (not yet acked by them)', visible(page, '.sos-alarm') and 'Seen by Liam Patel' in page.inner_text('.sos-alarm'))
    page.click('.sos-alarm [data-action=sos-ack]'); page.clock.run_for(300); page.wait_for_timeout(200)
    a = [x for x in sos_list(page) if x['id'] == a1['id']][0]
    check('manager acknowledge recorded (who + when)', [k['by'] for k in a['acks']] == [ids['liam'], ids['jack']] and all(k.get('at') for k in a['acks']))
    logout(page); login(page, 'daniel@vanwyngaardtglobal.com'); page.clock.run_for(300); page.wait_for_timeout(200)
    nav(page, 'sos')
    check('sender sees "HQ has seen your SOS – Jack van Wyngaardt at HH:MM"', re.search(r'HQ has seen your SOS – Jack van Wyngaardt at \d\d:\d\d', page.inner_text('.sos-mine')), page.inner_text('.sos-mine'))
    page.screenshot(path=SHOTS + '/06_sos_sender_acknowledged.png')
    # ---------- sender resolves with a note ----------
    page.click('.sos-mine [data-action=sos-resolve]'); page.wait_for_timeout(100)
    page.fill('#sheet-root textarea[name=note]', "I'm safe. Crowd moved away."); page.click('#sheet-root button[type=submit]'); page.clock.run_for(300); page.wait_for_timeout(200)
    a = [x for x in sos_list(page) if x['id'] == a1['id']][0]
    sh = [s for s in stored(page)['liveShares'] if s['id'] == a1['liveShareId']][0]
    check('resolve: status, who, when, note logged', a['status'] == 'resolved' and a['resolvedBy'] == ids['daniel'] and a['resolvedAt'] and a['resolution'].startswith("I'm safe") and a['log'][-1]['ev'] == 'resolved', a)
    check('resolve: SOS live share stopped, trail emptied', sh.get('stoppedAt') and sh.get('trail') == [], sh)
    check('resolve: SOS screen back to the hold button, no strip', page.query_selector('.sos-big') and not page.query_selector('.sos-strip'))

    # ---------- Welfare Check: exactly as before build 32 (a tap and a long press are the same normal OK) ----------
    nav(page, 'welfare')
    wb = page.query_selector('.welfare-btn')
    check('welfare: plain button, only its action', page.evaluate("(b) => Object.keys(b.dataset).join()", wb) == 'action')
    nsos = len(sos_list(page)); nsh = len(stored(page)['liveShares'])
    for label, act in (('tap', lambda: page.click('.welfare-btn')), ('3 s press', lambda: hold(page, '.welfare-btn', 3100)), ('6 s press', lambda: hold(page, '.welfare-btn', 6000))):
        nw = len(stored(page)['welfare']); no = len(stored(page)['occurrences'])
        act(); page.clock.run_for(1000); page.wait_for_timeout(200)
        w = stored(page)['welfare']; oc = stored(page)['occurrences']
        check(f'welfare {label}: one OK record with position, one log line, normal message', len(w) == nw + 1 and w[-1]['status'] == 'ok' and w[-1]['geo'] and sorted(w[-1]) == ['geo', 'id', 'staffId', 'status', 'time'] and len(oc) == no + 1 and 'Welfare check: OK' in [o['text'] for o in oc] and 'Welfare check recorded' in page.inner_text('#toast'), w[-1])
    check('welfare: no alert, no live share from any of them', len(sos_list(page)) == nsos and len(stored(page)['liveShares']) == nsh and not page.query_selector('.sos-cd, .sos-alarm, .sos-strip'))
    page.clock.run_for(6000); page.wait_for_timeout(400); page.screenshot(path=SHOTS + '/07_welfare_check.png')

    # ---------- a manager ends an SOS ----------
    hold(page, '.sos-fab', 2100); page.clock.run_for(5600); page.wait_for_timeout(300); page.clock.run_for(300)
    m1 = [x for x in sos_list(page) if x['status'] == 'open'][0]
    logout(page); login(page, 'jack@vanwyngaardtglobal.com'); page.clock.run_for(300); page.wait_for_timeout(300)
    check('manager: SOS alarm with Call button', 'SOS – Daniel Okafor' in page.inner_text('.sos-alarm') and page.query_selector('.sos-alarm a.sa-call'))
    page.clock.run_for(1500); page.wait_for_timeout(1200); page.screenshot(path=SHOTS + '/08_manager_alarm.png')
    page.click('.sos-alarm [data-action=sos-hide]'); page.clock.run_for(200); page.wait_for_timeout(100)
    check('Hide: alarm closes, red strip stays until acknowledged', not page.query_selector('.sos-alarm') and 'SOS' in page.inner_text('.sos-strip'))
    page.click('.sos-strip'); page.clock.run_for(200); page.wait_for_timeout(200)
    page.click('[data-action=sos-ack][data-id="%s"]' % m1['id']); page.clock.run_for(200); page.wait_for_timeout(100)
    page.click('[data-action=sos-resolve][data-id="%s"]' % m1['id']); page.wait_for_timeout(100)
    page.fill('#sheet-root textarea[name=note]', 'Called police, Daniel safe'); page.click('#sheet-root button[type=submit]'); page.clock.run_for(300); page.wait_for_timeout(100)
    m1 = [x for x in sos_list(page) if x['id'] == m1['id']][0]
    check('manager acknowledges + resolves, logged', m1['status'] == 'resolved' and m1['resolvedBy'] == ids['jack'] and [l['ev'] for l in m1['log']] == ['SOS raised', 'acknowledged', 'resolved'], m1['log'])

    # ---------- one more open SOS for the HQ console ----------
    logout(page); login(page, 'daniel@vanwyngaardtglobal.com')
    hold(page, '.sos-fab', 2100); page.clock.run_for(5600); page.wait_for_timeout(300); page.clock.run_for(300)
    a2 = [x for x in sos_list(page) if x['status'] == 'open'][0]
    store = page.evaluate("localStorage.getItem('vwg-staff-v2')")

    # ---------- Emergency services finder ----------
    def find(act, want='.em-item, .em-err, .em-google'):
        act(); page.clock.run_for(300)
        for _ in range(25):
            page.wait_for_timeout(100); page.clock.run_for(200)
            if page.query_selector(want) and not page.query_selector('.em-busy'): break
        page.wait_for_timeout(200); page.clock.run_for(200); return page.inner_text('#app')
    def at(lat, lng): page.evaluate("([a, b]) => { window.__geo.lat = a; window.__geo.lng = b; }", [lat, lng])
    here = lambda: page.click('.pad > [data-action=em-here]')
    nav(page, 'sos'); txt = find(lambda: page.click('.sos-links [data-action=em-here]'))
    check('finder: 999 and 112 at the top', page.query_selector('.em-calls a[href="tel:999"]') and page.query_selector('.em-calls a[href="tel:112"]'))
    check('finder: A&E, then police, then fire, 5 of each', txt.index('24-hour A&E') < txt.index('Police stations') < txt.index('Fire stations') and len(page.query_selector_all('.em-item')) == 15)
    check('finder (Strand): right places', all(k in txt for k in ("St Thomas' Hospital", 'SE1 7EH', 'University College Hospital', 'Charing Cross Police Station', 'Soho Fire Station')), txt[:1500])
    check('finder: distance + drive time', re.search(r'\d+(\.\d)? (km|m) straight line · ~\d+ min drive', txt))
    check('finder: Navigate by name + postcode for A&E, by position for police/fire', page.query_selector('.em-item a[href*="destination=St%20Thomas"][href*="SE1%207EH"]') and page.query_selector('.em-item a[href*="maps.apple.com"]') and page.evaluate("[...document.querySelectorAll('.em-item')].slice(5).every((e) => /destination=-?\\d+\\.\\d+,-?\\d/.test(e.querySelector('a').href))"))
    check('finder: list date, police hours warning, credits', 'List dated 12 December 2026' in txt and 'Check opening hours before you travel' in txt and 'Open Government Licence' in txt and '© OpenStreetMap contributors' in txt)
    check('finder: Google Maps search buttons for UK users too', len(page.query_selector_all('.em-google a[href*="google.com/maps/search/?api=1"]')) == 2)
    check('finder: fits the phone', page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
    check('finder: drive times from one OSRM table request', len([u for u in net.osrm if '/table/' in u]) == 1)
    page.clock.run_for(6000); page.wait_for_timeout(300); page.screenshot(path=SHOTS + '/09_finder_phone.png'); page.screenshot(path=SHOTS + '/09_finder_results.png', full_page=True)
    net.fail_table = True; txt = find(here); net.fail_table = False
    check('finder: no drive times -> list still there', len(page.query_selector_all('.em-item')) == 15 and 'min drive' not in txt and 'not across water' in txt)
    at(54.5973, -5.9301); txt = find(here)
    check('finder (Belfast): Belfast A&E and police, hours shown, no Scottish stations, fire gap said', 'Royal Victoria Hospital, Belfast' in txt and 'Published front desk hours' in txt and 'no fire stations in Northern Ireland' in txt and len(page.query_selector_all('.em-item')) == 10 and 'Stranraer' not in txt, txt[:1500])
    at(60.155, -1.145); txt = find(here)
    check('finder (Shetland): nearest shown however far', 'Gilbert Bain' in txt and len(page.query_selector_all('.em-item')) == 15)
    for name, la, ln in (('Rome', 41.9028, 12.4964), ('Paris', 48.8566, 2.3522), ('Calais', 50.9513, 1.8587), ('Dublin', 53.3498, -6.2603), ('New York', 40.7128, -74.006)):
        at(la, ln); txt = find(here)
        gb = page.query_selector_all('.em-google a')
        check(f'finder ({name}): 112 first and only, Google buttons at the spot, never "none"', page.get_attribute('.em-calls a', 'href') == 'tel:112' and len(page.query_selector_all('.em-calls a')) == 1 and len(gb) == 2 and f'near%20{la}' in gb[0].get_attribute('href') and not page.query_selector('.em-item') and not re.search(r'none|not found|no hospital', txt, re.I), txt[:600])
        if name == 'Rome': page.screenshot(path=SHOTS + '/09_finder_rome.png')
    check('finder: Google link is the documented search form', re.match(r'https://www\.google\.com/maps/search/\?api=1&query=hospital%20emergency%20department%20near%20', gb[0].get_attribute('href')))
    at(51.5104, -0.1204)
    # a failed or damaged list is an error, never "none", and is never remembered
    page.reload(); page.clock.run_for(800); page.wait_for_timeout(400)
    for kind in ('down', 'broken'):
        net.list = kind; nav(page, 'sos'); txt = find(lambda: page.click('.sos-links [data-action=em-here]'))
        check(f'finder (list {kind}): error with 999/112 + Google buttons, no "none"', page.query_selector('.em-err') and 'Call 999 or 112' in txt and len(page.query_selector_all('.em-google a')) == 2 and not page.query_selector('.em-item') and not re.search(r'none|not on our list', txt, re.I), txt[:500])
        check(f'finder (list {kind}): nothing saved on the phone about it', not re.search(r'svc:', page.evaluate("localStorage.getItem('vwg-osm-cache') || ''")))
    nav(page, 'runsheet'); page.click('.leg [data-action=rc-new]'); page.clock.run_for(200); page.wait_for_timeout(100)
    page.click('[data-action=rc-plan]')
    for _ in range(40):
        page.clock.run_for(400); page.wait_for_timeout(100)
        if page.query_selector('.rc-route') and not page.query_selector('.em-busy'): break
    txt = page.inner_text('#app'); check('recce (list broken): "not checked", never "none"', 'were not checked for this route' in txt and 'within 1 km of this route' not in txt, txt[:900])
    page.click('[data-action=rc-save]'); page.clock.run_for(300); page.wait_for_timeout(200)
    bad = stored(page)['recces'][0]
    check('recce (list broken): saved as not checked', all(r['svc'] == 'failed' and r['services'] == [] for r in bad['routes']))
    page.click('[data-action=rc-print]'); page.clock.run_for(800); page.wait_for_timeout(300)
    check('recce (list broken): print says not checked', 'were not checked for this route' in page.inner_text('.print-doc') and 'None on our list' not in page.inner_text('.print-doc'))
    page.evaluate("(id) => { const d = JSON.parse(localStorage.getItem('vwg-staff-v2')); d.recces = d.recces.filter((r) => r.id !== id); localStorage.setItem('vwg-staff-v2', JSON.stringify(d)); const c = JSON.parse(localStorage.getItem('vwg-osm-cache') || '{}'); for (const k in c) if (k.startsWith('geo:')) delete c[k]; localStorage.setItem('vwg-osm-cache', JSON.stringify(c)); }", bad['id'])
    net.list = 'ok'; page.reload(); page.clock.run_for(800); page.wait_for_timeout(400)
    nav(page, 'sos'); txt = find(lambda: page.click('.sos-links [data-action=em-here]'))
    check('finder: works again straight after a failure', len(page.query_selector_all('.em-item')) == 15)
    page.fill('#em-q', 'SW1A 1AA'); txt = find(lambda: page.press('#em-q', 'Enter'))
    check('finder: typed address found, shows what was found', net.nominatim[-1]['q'] == 'sw1a 1aa' and 'Nearest to SW1A 1AA' in txt and 'Found: Buckingham Palace' in txt and 'St Thomas' in txt)
    page.fill('#em-q', 'Rome'); txt = find(lambda: page.press('#em-q', 'Enter'))
    check('finder: typed foreign city -> outside the UK', 'Rome is outside the UK' in txt and len(page.query_selector_all('.em-google a')) == 2, txt[:400])
    page.fill('#em-q', 'zzz nowhere'); txt = find(lambda: page.press('#em-q', 'Enter'))
    check('finder: unknown address -> error + Google buttons', 'could not find' in txt and len(page.query_selector_all('.em-google a')) == 2)
    check('finder: never calls Overpass', not net.overpass, net.overpass)

    # ---------- Route recce from a run-sheet leg ----------
    nav(page, 'runsheet')
    check('run sheet leg has A&E/police + Route recce buttons', page.query_selector('.leg [data-action=em-for]') and page.query_selector('.leg [data-action=rc-new]'))
    page.click('.leg [data-action=rc-new]'); page.clock.run_for(200); page.wait_for_timeout(100)
    check('recce prefilled from the leg', page.input_value('[data-rc-place=start]') == 'Savoy Hotel, London' and page.input_value('[data-rc-place=end]') == 'O2 Arena, London')
    nom0 = len(net.nominatim)
    page.click('[data-action=rc-plan]')
    for _ in range(40):
        page.clock.run_for(400); page.wait_for_timeout(100)
        if page.query_selector('.rc-route') and not page.query_selector('.em-busy'): break
    gq = net.nominatim[nom0:]; nt = page.evaluate("window.__nomT.slice(-2)")
    check('recce: both ends geocoded, >= 1 s apart (Nominatim policy)', len(gq) == 2 and nt[1] - nt[0] >= 1000, (gq, nt))
    check('recce: OSRM asked for alternatives + full geojson', any('alternatives=true' in u and 'geometries=geojson' in u and 'overview=full' in u for u in net.osrm))
    check('recce: 3 routes listed with distance + time', len(page.query_selector_all('.rc-route')) == 3 and '12 km · 25 min' in page.inner_text('.rc-route.main'), repr(page.inner_text('.rc-route.main')[:300]) if page.query_selector('.rc-route.main') else '')
    page.clock.run_for(1500); page.wait_for_timeout(1500); page.clock.run_for(500); page.wait_for_timeout(500)
    check('recce map: main route (gold) + 2 alternates drawn', len(page.query_selector_all('#rc-map path.rc-line-main')) == 1 and len(page.query_selector_all('#rc-map path.rc-line-alt')) == 2 and page.get_attribute('#rc-map path.rc-line-main', 'stroke').lower() == '#c4a36a', [x.get_attribute('stroke') for x in page.query_selector_all('#rc-map path.rc-line')])
    main_txt = page.inner_text('.rc-route.main')
    check('recce: stations within 1 km listed with distance along the route, far ones left out', 'Soho Fire Station' in main_txt and 'Lambeth' not in main_txt and 'University College' not in main_txt and 'Charing Cross Police Station' in main_txt and re.search(r'at \d+(\.\d)? km', main_txt) and 'List dated 12 December 2026' in main_txt and not page.query_selector('.rc-route .em-err'), main_txt[:900])
    check('recce map: service dots for the main route', len(page.query_selector_all('#rc-map path.rc-svc-dot')) > 0)
    page.fill('[data-rc-note="0:choke"]', 'Strand roadworks near Charing Cross')
    page.fill('[data-rc-note="0:drop"]', 'Drop-off at Entrance D, Peninsula Square')
    page.fill('[data-rc-note="0:haven"]', "Guy's A&E; Wapping police")
    page.evaluate("document.querySelectorAll('.rc-route')[1].querySelectorAll('details').forEach((d) => d.open = true)")
    page.fill('[data-rc-note="1:parking"]', 'NCP under the arena')
    page.set_input_files('#rc-photo', files=[{'name': 'gate.png', 'mimeType': 'image/png', 'buffer': PNG}])
    for _ in range(20):
        page.clock.run_for(300); page.wait_for_timeout(100)
        if page.query_selector('.rc-photos img'): break
    check('recce: photo added with time + GPS caption', page.query_selector('.rc-photos img') and re.search(r'\d\d/\d\d/\d{4} \d\d:\d\d · 51\.5104, -0\.1204', page.inner_text('.rc-photos')), page.inner_text('.rc-photos'))
    page.screenshot(path=SHOTS + '/10_recce_planned.png', full_page=True)
    page.click('[data-action=rc-save]'); page.clock.run_for(300); page.wait_for_timeout(200)
    rc = (stored(page).get('recces') or [{}])[0]
    check('recce saved: linked to job + leg, 3 routes, notes, photo stamped', rc.get('siteId') == dsite and rc.get('leg') and len(rc.get('routes', [])) == 3 and rc['routes'][0]['notes']['choke'].startswith('Strand') and rc['routes'][1]['notes']['parking'] == 'NCP under the arena' and rc['photos'][0]['lat'] == 51.5104 and rc['photos'][0]['t'] and rc['photos'][0]['data'].startswith('data:image/jpeg'), {k: rc.get(k) for k in ('siteId', 'leg', 'title')})
    check('recce saved: route lines simplified + services stored', all(len(r['line']) <= 400 for r in rc['routes']) and rc['routes'][0]['line'][0] == [51.5104, -0.1204] and rc['routes'][2]['line'][0] == [51.5184, -0.1204] and rc['routes'][0]['services'])
    page.click('[data-action=rc-main][data-i="1"]'); page.clock.run_for(200); page.wait_for_timeout(200)
    check('make an alternate the main route', 'Route B · main' in page.inner_text('.rc-route.main'))
    page.click('[data-action=rc-save]'); page.clock.run_for(300); page.wait_for_timeout(100)
    check('main route choice saved', stored(page)['recces'][0]['main'] == 1)
    # print view
    page.click('[data-action=rc-print]'); page.clock.run_for(1500); page.wait_for_timeout(1500); page.clock.run_for(500); page.wait_for_timeout(500)
    ptxt = page.inner_text('.print-doc')
    check('print view: VWG logo, ROUTE RECCE, title, meta', page.query_selector('.print-doc .pd-head img.logo-img[src="logo.png"]') and 'ROUTE RECCE' in ptxt and 'Savoy Hotel' in ptxt and 'Daniel Okafor' in ptxt)
    check('print view: routes, services table, notes, photo, footer', 'Route B (main)' in ptxt and 'Emergency services list dated 12 December 2026' in ptxt and 'station' in ptxt and 'Strand roadworks' in ptxt and page.query_selector('.pd-photos img') and '© Van Wyngaardt Global' in ptxt and 'OpenStreetMap contributors' in ptxt)
    check('print view: map drawn', len(page.query_selector_all('.print-doc #rc-map path.rc-line')) == 3)
    check('print view: Print / Save as PDF button (hidden when printing)', page.query_selector('.no-print [data-action=print]'))
    page.emulate_media(media='print')
    check('print media: toolbar, SOS button and app chrome hidden', not page.is_visible('.pd-bar') and not page.is_visible('.sos-fab'))
    page.screenshot(path=SHOTS + '/11_recce_print_view.png', full_page=True)
    page.pdf(path=SHOTS + '/11_recce_print.pdf', format='A4', print_background=True)
    page.emulate_media(media='screen')
    page.click('.pd-bar [data-action=back]'); page.clock.run_for(200); page.wait_for_timeout(100)
    # teammate sees the recce read-only; another job does not
    store = page.evaluate("localStorage.getItem('vwg-staff-v2')")
    logout(page); login(page, 'liam@vanwyngaardtglobal.com'); page.clock.run_for(300); page.wait_for_timeout(100)
    page.evaluate("document.querySelector('.sos-alarm [data-action=sos-hide]') && document.querySelector('.sos-alarm [data-action=sos-hide]').click()")
    nav(page, 'recces')
    check('teammate on the job sees the recce', 'Savoy Hotel → O2 Arena' in page.inner_text('#app'))
    page.click('[data-action=rc-open]'); page.clock.run_for(300); page.wait_for_timeout(200)
    check('teammate: read-only (no Save / Plan)', not page.query_selector('[data-action=rc-save]') and not page.query_selector('[data-action=rc-plan]') and page.query_selector('[data-action=rc-print]'))
    logout(page); login(page, 'emma@vanwyngaardtglobal.com'); nav(page, 'recces')
    check('staff on another job: recce not listed', 'Savoy Hotel → O2 Arena' not in page.inner_text('#app'))

    # ---------- HQ console ----------
    hq = ctx.new_page(); hq.on('pageerror', lambda e: errors.append(str(e))); hq.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    hq.set_viewport_size({'width': 1400, 'height': 900})
    hq.goto(BASE + 'hq.html'); hq.evaluate("(s) => localStorage.setItem('vwg-hq-demo', s)", store); hq.reload(); hq.wait_for_timeout(800)
    hq.fill('#email', 'jack@vanwyngaardtglobal.com'); hq.fill('#password', 'Password1'); hq.click('#login-form button[type=submit]'); hq.wait_for_timeout(1200)
    check('HQ: alarm overlay for the open SOS', hq.query_selector('.sos-alarm') and 'SOS – Daniel Okafor' in hq.inner_text('.sos-alarm'))
    hq.click('.sos-alarm [data-action=sos-hide]'); hq.wait_for_timeout(300)
    check('HQ overview: red SOS banner + title count', 'SOS – Daniel Okafor' in hq.inner_text('.hq-alerts') and hq.title().startswith('(1) SOS'), hq.title())
    check('HQ nav: SOS Alerts with badge', hq.query_selector('.hq-link[data-nav=hq-sos] em.alert'))
    hq.click('.hq-link[data-nav=hq-sos]'); hq.wait_for_timeout(2500)
    check('HQ SOS page: active card with map pin', hq.query_selector('.hq-sos-grid .sos-card.open') and hq.query_selector('.hq-sos-grid .live-map.lm-ready .lm-pin.live'))
    check('HQ SOS page: last 30 days table has the resolved SOS', 'Called police, Daniel safe' in hq.inner_text('.hq-table'))
    hq.screenshot(path=SHOTS + '/12_hq_sos.png', full_page=True)
    hq.click('.hq-sos-grid [data-action=sos-ack]'); hq.wait_for_timeout(300)
    hq.click('.hq-sos-grid [data-action=sos-resolve]'); hq.wait_for_timeout(200)
    hq.fill('#sheet-root textarea[name=note]', 'HQ: checked in by phone, all fine'); hq.click('#sheet-root button[type=submit]'); hq.wait_for_timeout(300)
    a = [x for x in sos_list(hq, 'vwg-hq-demo') if x['id'] == a2['id']][0]
    check('HQ acknowledge + resolve recorded', a['status'] == 'resolved' and a['acks'][0]['by'] == ids['jack'] and a['resolvedBy'] == ids['jack'])
    hq.click('.hq-link[data-nav=recces]'); hq.wait_for_timeout(300)
    check('HQ: route recces listed', 'Savoy Hotel → O2 Arena' in hq.inner_text('#app'))
    hq.close()
    ctx.close()

    # ---------- cloud mode (mocked Supabase): vwg-push 'sos' alarm + 60 s re-alert ----------
    seed = json.loads(store)
    SYNCED = ['staff', 'sites', 'shifts', 'entries', 'leave', 'incidents', 'occurrences', 'documents', 'docReads', 'messages', 'register', 'welfare', 'trainingDone', 'training', 'support', 'staffDocs', 'onboarding', 'receipts', 'positions']
    rows = [{'collection': c, 'id': it['id'], 'data': it} for c in SYNCED for it in (seed.get(c) or []) if isinstance(it, dict) and it.get('id')]
    def route_cloud(r):
        if r.request.url.split('?')[0].endswith('/config.js'):
            return r.fulfill(status=200, content_type='application/javascript', body=CLOUD_CONFIG)
        if 'supabase' in r.request.url: return r.abort()
        if net.handle(r) is None: return r.continue_()
    c2 = browser.new_context(viewport={'width': 390, 'height': 844})
    c2.grant_permissions(['geolocation'], origin=BASE.rstrip('/'))
    c2.route('**/*', route_cloud); c2.add_init_script(GEO_MOCK)
    c2.add_init_script('window.__sbSeed = ' + json.dumps(rows) + ';'); c2.add_init_script(SB_MOCK)
    nc = c2.new_page(); nc.on('pageerror', lambda e: errors.append(str(e))); nc.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    nc.clock.install()
    nc.goto(BASE + 'index.html'); nc.clock.run_for(800); nc.wait_for_timeout(500)
    nc.evaluate("document.querySelector('[data-action=finish-onboard]') && document.querySelector('[data-action=finish-onboard]').click()"); nc.clock.run_for(500); nc.wait_for_timeout(500)
    check('cloud: signed in from the mock session', nc.query_selector('.sos-fab') is not None)
    inv = lambda: nc.evaluate("window.__sb.invokes.filter((i) => i.body && i.body.topic === 'sos')")
    hold(nc, '.sos-fab', 2100); nc.clock.run_for(5600); nc.wait_for_timeout(300); nc.clock.run_for(1000); nc.wait_for_timeout(300); nc.clock.run_for(1000); nc.wait_for_timeout(300)
    ups = nc.evaluate("window.__sb.upserts.filter((u) => u.collection === 'sosAlerts')")
    check('cloud: SOS saved to the server', len(ups) >= 1 and ups[0]['data']['status'] == 'open' and 'type' not in ups[0]['data'])
    sid = ups[0]['id'] if ups else ''
    check('cloud: vwg-push called once with topic sos + alertId (no text, no recipients)', len(inv()) == 1 and inv()[0]['name'] == 'vwg-push' and inv()[0]['body'] == {'topic': 'sos', 'alertId': sid}, inv())
    check('cloud: no separate message alert for the SOS card', not nc.evaluate("window.__sb.invokes.filter((i) => i.body && i.body.topic === 'message').length"))
    check('cloud: sender sees "SOS sent" once on the server', 'SOS sent at' in nc.inner_text('.sos-mine'), nc.inner_text('.sos-mine'))
    nc.clock.run_for(30000); nc.wait_for_timeout(100)
    check('cloud: no repeat within 60 s', len(inv()) == 1)
    nc.clock.run_for(35000); nc.wait_for_timeout(200)
    check('cloud: re-alert after 60 s while not acknowledged', len(inv()) == 2, len(inv()))
    # HQ acknowledges on the server; the sender's phone pulls it (as on a push)
    nc.evaluate("""(id) => { const r = window.__sb.rows.find((x) => x.collection === 'sosAlerts' && x.id === id); const d = JSON.parse(JSON.stringify(r.data));
      d.status = 'acknowledged'; d.acks = [{ by: window.__jack, at: new Date().toISOString() }]; d.log.push({ t: new Date().toISOString(), by: window.__jack, ev: 'acknowledged' }); r.data = d; }""".replace('window.__jack', json.dumps(ids['jack'])), sid)
    nc.evaluate("window.vwgOnPushMessage({ type: 'push', kind: 'sos', title: 'x' })"); nc.clock.run_for(500); nc.wait_for_timeout(300); nc.clock.run_for(500); nc.wait_for_timeout(200)
    check('cloud: sender sees the acknowledgement', 'HQ has seen your SOS – Jack van Wyngaardt' in nc.inner_text('#app'), nc.inner_text('#app')[:300])
    check('cloud: sender phone buzzes + toast on acknowledgement', nc.evaluate("window.__vib.some((v) => Array.isArray(v) && v[0] === 150)"))
    n = len(inv()); nc.clock.run_for(130000); nc.wait_for_timeout(200)
    check('cloud: no more re-alerts once acknowledged', len(inv()) == n, len(inv()))
    # somebody else acknowledges and the phone has not heard yet: "I'm safe" must still get through, and keep their acknowledgement
    nc.evaluate("(id) => { const r = window.__sb.rows.find((x) => x.collection === 'sosAlerts' && x.id === id); const d = JSON.parse(JSON.stringify(r.data)); d.acks.push({ by: 'colleague', at: new Date().toISOString() }); d.log.push({ t: new Date().toISOString(), by: 'colleague', ev: 'acknowledged' }); r.data = d; }", sid)
    nav(nc, 'sos'); nc.click('.sos-mine [data-action=sos-resolve]'); nc.wait_for_timeout(100); nc.click('#sheet-root button[type=submit]')
    for _ in range(5): nc.clock.run_for(600); nc.wait_for_timeout(200)
    srv = nc.evaluate("(id) => window.__sb.rows.find((x) => x.collection === 'sosAlerts' && x.id === id).data", sid)
    check("cloud: \"I'm safe\" and somebody else's acknowledgement at the same moment are both kept", srv['status'] == 'resolved' and srv['resolvedBy'] == ids['daniel'] and {k['by'] for k in srv['acks']} == {ids['jack'], 'colleague'} and [l['ev'] for l in srv['log']].count('acknowledged') == 2, srv)
    check('cloud: the alert is over on the sender phone', not nc.query_selector('.sos-strip') and nc.query_selector('.sos-big'))
    # Welfare Check in cloud mode: a long press is a normal OK, nothing else is sent
    nav(nc, 'welfare'); ns = nc.evaluate("window.__sb.upserts.filter((u) => u.collection === 'sosAlerts').length"); n = len(inv())
    hold(nc, '.welfare-btn', 6000); nc.clock.run_for(5000); nc.wait_for_timeout(300); nc.clock.run_for(2000); nc.wait_for_timeout(300)
    check('cloud welfare: long press saves one OK record, no alert, no push', nc.evaluate("new Set(window.__sb.upserts.filter((u) => u.collection === 'welfare').map((u) => u.id)).size") == 1 and nc.evaluate("window.__sb.upserts.filter((u) => u.collection === 'sosAlerts').length") == ns and len(inv()) == n)
    c2.close()

    # ---------- Privacy page: Profile > Privacy, every staff role, small phone ----------
    for role, email in (('officer', 'daniel'), ('job-only', 'liam'), ('manager', 'jack')):
        c3 = browser.new_context(viewport={'width': 360, 'height': 740}, device_scale_factor=2)
        c3.route('**/*', route_demo); c3.add_init_script(GEO_MOCK)
        pp = c3.new_page(); pp.on('pageerror', lambda e: errors.append(str(e))); pp.clock.install()
        pp.goto(BASE + 'index.html'); pp.clock.run_for(500); pp.wait_for_timeout(300)
        login(pp, email + '@vanwyngaardtglobal.com')
        if role == 'job-only':
            dj = stored(pp); [x for x in dj['staff'] if x['email'].startswith('liam')][0]['jobOnly'] = True
            pp.evaluate("(s) => localStorage.setItem('vwg-staff-v2', s)", json.dumps(dj)); pp.reload(); pp.clock.run_for(800); pp.wait_for_timeout(300)
        nav(pp, 'profile')
        check(f'privacy ({role}): link on My Profile', visible(pp, '.pf [data-nav=privacy]'))
        pp.click('.pf [data-nav=privacy]'); pp.clock.run_for(200); pp.wait_for_timeout(200)
        html = pp.inner_html('.privacy-notice'); t = pp.inner_text('.privacy-notice')
        check(f'privacy ({role}): page shows with every section', 'Privacy' in pp.inner_text('.topbar') and all(k in t for k in ('309A High Road', 'While you are on shift:', 'every few minutes', 'Only you and managers can see it', 'It stops when you clock out', 'deleted 90 days after the shift', 'Clocking in, clocking out and welfare checks:', 'Live location sharing:', 'SOS:', 'Route recces:', 'legitimate interests', 'OpenStreetMap', '90 days', '6 years', '12 months', 'ico.org.uk')), t[:300])
        check(f'privacy ({role}): old untrue sentence gone', 'We do not use the app to track you' not in t and 'never for performance monitoring' not in t)
        check(f'privacy ({role}): fits a 360 px phone, text 16 px', pp.evaluate("document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.privacy-notice *')].every((e) => e.getBoundingClientRect().right <= innerWidth) && parseFloat(getComputedStyle(document.querySelector('.privacy-notice li')).fontSize) >= 16"))
        if role == 'officer':
            pp.clock.run_for(6000); pp.wait_for_timeout(500)  # welcome message gone
            pp.screenshot(path=SHOTS + '/14_privacy_phone.png'); pp.screenshot(path=SHOTS + '/14_privacy_phone_full.png', full_page=True)
        pp.click('[data-action=back]'); pp.clock.run_for(200); pp.wait_for_timeout(100)
        check(f'privacy ({role}): Back returns to My Profile', 'My Profile' in pp.inner_text('.topbar'))
        c3.close()

    errs = [e for e in errors if 'supabase' not in e.lower() and 'ERR_FAILED' not in e and '504' not in e and 'Failed to load resource' not in e]
    check('no console errors', not errs, errs)
    browser.close()

print('\n%d/%d passed' % (sum(1 for _, ok in results if ok), len(results)))
