# Copyright (c) 2026 Jack van Wyngaardt. All rights reserved.
# Proprietary and confidential. Licensed to Van Wyngaardt Global Ltd. See LICENSE.txt.
# Build 33 browser tests: live routing with Google (route recce + emergency finder), and falling back without it.
# Playwright (Python). Everything is mocked: the Google answers and the Google map here are made up, no key is used.
#   cd staff-app && python -m http.server 8793
#   python tests/test_b33.py http://127.0.0.1:8793/ <screenshot folder>
import sys, json, re, datetime, subprocess, pathlib, urllib.parse
from playwright.sync_api import sync_playwright

BASE = sys.argv[1]
SHOTS = sys.argv[2] if len(sys.argv) > 2 else '.'
KEY = 'vwg-staff-v2'
FAKE_KEY = 'TEST-MAPS-KEY'
def config(gkey='', cloud=False):
    return "window.VWG_CONFIG = " + json.dumps({'company': 'Van Wyngaardt Global', 'shortName': 'VWG Staff', 'supportPhone': '+44 1', 'googleMapsKey': gkey,
        'supabaseUrl': 'https://example.supabase.co' if cloud else '', 'supabaseAnonKey': 'test-key' if cloud else ''}) + ";"

GEO_MOCK = """
(() => {
  const st = window.__geo = { lat: 51.508061, lng: -0.128063, acc: 12, deny: false, watches: {}, next: 1 };
  const pos = () => ({ coords: { latitude: st.lat, longitude: st.lng, accuracy: st.acc }, timestamp: Date.now() });
  const geo = {
    getCurrentPosition(ok, bad) { setTimeout(() => st.deny ? bad && bad({ code: 1 }) : ok(pos()), 10); },
    watchPosition(ok, bad) { const id = st.next++; st.watches[id] = ok; setTimeout(() => st.deny ? bad && bad({ code: 1 }) : ok(pos()), 10); return id; },
    clearWatch(id) { delete st.watches[id]; },
  };
  Object.defineProperty(navigator, 'geolocation', { get: () => geo, configurable: true });
  Object.defineProperty(document, 'hidden', { get: () => !!window.__hidden, configurable: true });
})();
"""
# A stand-in for the Maps JavaScript API: records what is drawn.
MAPS_MOCK = """
(() => {
  const S = window.__maps = { maps: 0, lines: new Set(), pins: new Set(), traffic: false, fits: 0 };
  class LatLng { constructor(a, b) { this.a = a; this.b = b; } }
  class LatLngBounds { extend() { return this; } }
  class Map { constructor(el) { S.maps++; this.el = el; el.innerHTML = '<div class="mock-gmap" style="height:100%;background:#dfe7df;position:relative"><span style="position:absolute;left:6px;bottom:4px">Google (mock map)</span></div>'; } fitBounds() { S.fits++; } panTo(p) { S.pan = p; } }
  class Polyline { constructor(o) { this.o = o; } setMap(m) { m ? S.lines.add(this) : S.lines.delete(this); } }
  class TrafficLayer { setMap(m) { S.traffic = !!m; } }
  class OverlayView { setMap(m) { if (m) { this.m = m; S.pins.add(this); this.onAdd(); this.draw(); } else if (this.m) { S.pins.delete(this); this.onRemove(); this.m = null; } } getPanes() { return { overlayMouseTarget: this.m.el.firstChild }; } getProjection() { return { fromLatLngToDivPixel: () => ({ x: 50, y: 50 }) }; } }
  window.google = { maps: { importLibrary: async () => ({}), LatLng, LatLngBounds, Map, Polyline, TrafficLayer, OverlayView } };
  window.vwgMapsReady();
})();
"""
def enc(pts):
    out = []; pa = pb = 0
    for a, b in pts:
        a, b = round(a * 1e5), round(b * 1e5)
        for v in (a - pa, b - pb):
            v = ~(v << 1) if v < 0 else v << 1
            while v >= 0x20: out.append(chr((0x20 | (v & 0x1f)) + 63)); v >>= 5
            out.append(chr(v + 63))
        pa, pb = a, b
    return ''.join(out)
def line(bulge):
    return [(51.50806 + bulge * (1 - abs(i - 10) / 10), -0.12806 + i * 0.0026) for i in range(21)]
# Made-up roads and figures. Unusual numbers so they are easy to look for in what gets stored.
G = {'s': [1141, 1267, 1511], 'typ': [1021, 1247, 1517], 'm': [4687, 4829, 5753], 'label': ['Quillfeather Embankment', 'Marlowby Road/B9971', 'Upper Zennor Way'], 'bulge': [0, 0.012, -0.014]}
def groute(i, add=0):
    return {'s': G['s'][i] + add, 'typ': G['typ'][i], 'm': G['m'][i], 'label': G['label'][i], 'warnings': ['This route has tolls.'] if i == 0 else [], 'line': enc(line(G['bulge'][i])),
            'steps': [{'m': 90, 't': 'Head east on Trafalgar Square'}, {'m': G['m'][i] - 190, 't': 'Turn left onto %s\nEntering toll zone' % G['label'][i]}, {'m': 100, 't': 'Turn right onto Tower Hill'}]}
ROUTES_MOCK = """
(() => { const S = window.__g = { calls: [], order: [0, 1, 2], add: 0, fail: '', data: %s };
  window.VWG_TEST_ROUTES = async (body) => { S.calls.push(JSON.parse(JSON.stringify(body))); await new Promise((r) => setTimeout(r, 5));
    if (S.fail) return { data: null, error: { name: 'FunctionsHttpError', context: { json: async () => ({ reason: S.fail }) } } };
    if (body.op === 'routes') return { data: { routes: S.order.map((i) => ({ ...S.data[i], s: S.data[i].s + S.add })) }, error: null };
    return { data: { drive: body.destinations.map((_, i) => ({ s: 433 + 60 * i + S.add, typ: 313 + 60 * i, m: 2417 + 400 * i })) }, error: null }; }; })();
""" % json.dumps([groute(i) for i in range(3)])
SB_MOCK = """
(() => { const S = window.__sb = { rows: window.__sbSeed || [], upserts: [], invokes: [] };
  const q = () => { const b = { select() { return b; }, order() { return b; }, eq() { return b; }, limit() { return Promise.resolve({ data: [], error: null }); },
    range(a, z) { return Promise.resolve({ data: S.rows.slice(a, z + 1), error: null }); }, in(c, ids) { return Promise.resolve({ data: S.rows.filter((r) => ids.includes(r.id)), error: null }); },
    upsert(rows) { rows.forEach((r) => S.upserts.push({ collection: r.collection, id: r.id, data: JSON.parse(JSON.stringify(r.data)) })); return Promise.resolve({ error: null }); },
    delete() { return { match() { return Promise.resolve({ error: null }); }, eq() { return Promise.resolve({ error: null }); } }; } }; return b; };
  const real = window.VWG_TEST_ROUTES; delete window.VWG_TEST_ROUTES;
  window.VWG_TEST_SUPABASE = () => ({ auth: { onAuthStateChange() {}, getSession: async () => ({ data: { session: { user: { email: 'daniel@vanwyngaardtglobal.com' } } } }), signOut: async () => ({}) },
    from: q, channel() { const c = { on() { return c; }, subscribe() { return c; } }; return c; }, removeChannel() {},
    functions: { invoke: async (name, o) => { S.invokes.push({ name, body: o && o.body }); return name === 'vwg-routes' ? real(o.body) : { data: { sent: 1 }, error: null }; } } }); })();
"""
WHERE = {'trafalgar square, london': (51.50806, -0.12806, 'Trafalgar Square, London'), 'tower of london': (51.50806, -0.07606, 'Tower of London'), 'big ben, london': (51.50070, -0.12460, 'Big Ben, London'),
         'colosseum, rome': (41.89020, 12.49220, 'Colosseum, Rome'), 'trevi fountain, rome': (41.90090, 12.48330, 'Trevi Fountain, Rome')}

class Net:
    def __init__(self): self.overpass = []; self.osrm = []; self.no_table = False; self.list_down = False; self.tiles = 0; self.mapsjs = []; self.maps_fail = False; self.google = []
    def handle(self, r):
        u = r.request.url; ok = lambda d: r.fulfill(status=200, content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}, body=json.dumps(d))
        if 'maps.googleapis.com/maps/api/js' in u:
            self.mapsjs.append(u)
            return r.abort() if self.maps_fail else r.fulfill(status=200, content_type='application/javascript', body=MAPS_MOCK)
        if 'google' in urllib.parse.urlparse(u).netloc: self.google.append(u); return r.abort()
        if 'overpass' in u: self.overpass.append(u); return r.abort()
        if 'uk-services.json' in u and self.list_down: return r.fulfill(status=504, body='Gateway Timeout')
        if '/table/' in u and self.no_table: return r.abort()
        if '/table/' in u:
            self.osrm.append(u); n = u.split('/driving/')[1].split('?')[0].count(';'); return ok({'code': 'Ok', 'durations': [[0] + [240 + 60 * i for i in range(n)]], 'distances': [[0] + [1500 + 400 * i for i in range(n)]]})
        if 'router.project-osrm.org' in u:
            self.osrm.append(u); return ok({'code': 'Ok', 'routes': [{'distance': 4900 + 300 * i, 'duration': 900 + 120 * i, 'legs': [{'summary': 'Free Road %d' % i}], 'geometry': {'type': 'LineString', 'coordinates': [[b, a] for a, b in line([0, 0.012][i])]}} for i in range(2)]})
        if 'nominatim' in u:
            h = WHERE.get(urllib.parse.parse_qs(urllib.parse.urlparse(u).query).get('q', [''])[0].lower()); return ok([{'lat': str(h[0]), 'lon': str(h[1]), 'display_name': h[2]}] if h else [])
        if 'tile.openstreetmap.org' in u: self.tiles += 1; return r.abort()
        if 'supabase' in u: return r.abort()
        return r.continue_()

results = []
def check(name, cond, extra=''):
    results.append((name, bool(cond))); print(('PASS ' if cond else 'FAIL ') + name + (('  ' + str(extra)[:700]) if extra and not cond else ''))
def run(pg, ms=300, n=1):
    for _ in range(n): pg.clock.run_for(ms); pg.wait_for_timeout(40)
def until(pg, sel, gone='.em-busy', n=60):
    for _ in range(n):
        run(pg, 400)
        if pg.query_selector(sel) and not (gone and pg.query_selector(gone)): run(pg, 200, 2); return True
    return False
def stored(pg): return json.loads(pg.evaluate("(k) => localStorage.getItem(k)", KEY))
def login(pg, email):
    pg.evaluate("document.querySelector('[data-action=finish-onboard]') && document.querySelector('[data-action=finish-onboard]').click()")
    pg.wait_for_selector('#email', timeout=5000); pg.fill('#email', email); pg.fill('#password', 'Password1'); pg.click('#login-form button[type=submit]'); run(pg, 800); pg.wait_for_timeout(300)
def home(pg):
    for _ in range(5):
        if pg.query_selector('[data-action=open-drawer]'): return
        pg.evaluate("document.querySelector('[data-action=back]').click()"); run(pg, 100)
def nav(pg, route):
    home(pg); pg.evaluate("document.querySelector('[data-action=open-drawer]').click()"); run(pg, 100)
    pg.evaluate("(r) => document.querySelector('[data-nav=\"' + r + '\"]').click()", route); run(pg, 200, 2)
def note(pg, key, text): # notes of an alternate are folded away until opened
    pg.evaluate("(k) => { document.querySelector(`[data-rc-note=\"${k}\"]`).closest('details').open = true; }", key); pg.fill(f'[data-rc-note="{key}"]', text)
def hold(pg, sel, ms):
    b = pg.query_selector(sel).bounding_box(); pg.mouse.move(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2); pg.mouse.down(); run(pg, ms); pg.mouse.up(); run(pg, 50)
def plan(pg, a='Trafalgar Square, London', b='Tower of London'):
    nav(pg, 'recces'); pg.click('[data-action=rc-new]'); run(pg, 200); pg.fill('[data-rc-place=start]', a); pg.fill('[data-rc-place=end]', b); pg.click('[data-action=rc-plan]'); return until(pg, '.rc-route')
def calls(pg, op='routes'): return [c for c in pg.evaluate("window.__g.calls") if c['op'] == op]
def everything_stored(pg):
    return pg.evaluate("""async () => { const o = [JSON.stringify(localStorage), JSON.stringify(sessionStorage)]; for (const n of await caches.keys()) { const c = await caches.open(n); for (const r of await c.keys()) o.push('CACHED ' + r.url); }
      if (indexedDB.databases) o.push(JSON.stringify(await indexedDB.databases())); return o.join('\\n'); }""")
# Anything from the made-up Google answers that could have been kept: names, lines, times, distances, turns.
def google_traces(text, adds=(0,)):
    marks = [w for l in G['label'] for w in re.split(r'[ /]', l) if len(w) > 4 and w not in ('Road', 'Upper')] + [groute(i)['line'] for i in range(3)] + ['Entering toll zone', 'Turn left onto', 'This route has tolls'] + [str(x) for x in G['m']]
    marks += [str(s + a) for s in G['s'] for a in adds] + [str(s) for s in G['typ']] + ['2417', '433']
    # Numbers count as whole numbers only: any 4 digits turn up by chance inside time stamps and ids. Text around a hit is shown.
    hit = lambda m: re.search(r'(?<![0-9A-Za-z])' + m + r'(?![0-9A-Za-z])', text) if m.isdigit() else re.search(re.escape(m), text)
    return [(m, text[max(0, h.start() - 30):h.end() + 30]) for m in marks for h in [hit(m)] if h]

with sync_playwright() as p:
    browser = p.chromium.launch(); errors = []; net = Net()
    def context(gkey, cloud=False, routes=True, seed=None):
        ctx = browser.new_context(viewport={'width': 390, 'height': 844}); ctx.grant_permissions(['geolocation'], origin=BASE.rstrip('/'))
        ctx.route('**/*', lambda r: r.fulfill(status=200, content_type='application/javascript', body=config(gkey, cloud)) if r.request.url.split('?')[0].endswith('/config.js') else net.handle(r))
        ctx.add_init_script(GEO_MOCK)
        if routes: ctx.add_init_script(ROUTES_MOCK)
        if cloud: ctx.add_init_script('window.__sbSeed = ' + json.dumps(seed or []) + ';'); ctx.add_init_script(SB_MOCK)
        pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        pg.clock.install(); pg.goto(BASE + 'index.html'); run(pg, 500); pg.wait_for_timeout(300); return ctx, pg

    # ================= 1. Live view =================
    ctx, pg = context(FAKE_KEY); login(pg, 'daniel@vanwyngaardtglobal.com')
    pg.evaluate("document.querySelector('[data-action=open-drawer]').click()"); run(pg, 100)
    check('build 33 shown in menu', 'build 33' in pg.inner_text('.menu-version')); pg.evaluate("document.querySelector('[data-action=close-drawer]').click()"); run(pg, 100)
    check('nothing from Google is loaded until a route is planned', not net.mapsjs and not pg.evaluate("window.__g.calls.length"))
    check('plan shows 3 live routes', plan(pg) and len(pg.query_selector_all('.rc-route')) == 3)
    c = calls(pg)
    check('one request, positions only (no names, ids or addresses)', len(c) == 1 and c[0] == {'op': 'routes', 'origin': {'lat': 51.50806, 'lng': -0.12806}, 'destination': {'lat': 51.50806, 'lng': -0.07606}}, c)
    main = pg.inner_text('.rc-route.main')
    check('live time, typical time, delay, miles, arrival', '19 min' in main and 'Live' in main and 'Typical 17 min' in main and '2 min delay' in main and '2.9 mi' in main and re.search(r'arrive \d\d:\d\d', main), main[:400])
    check('no delay when live is as quick as typical', 'no delay' in pg.query_selector_all('.rc-route')[2].inner_text())
    check('status bar: Live traffic + updated HH:MM + Refresh', re.search(r'Live traffic\s+updated \d\d:\d\d', pg.inner_text('#gl-bar')) and pg.query_selector('#gl-bar [data-action=gl-refresh]'), pg.inner_text('#gl-bar'))
    check('Google warnings are shown', 'This route has tolls.' in main)
    pg.evaluate("document.querySelector('.rc-route.main details').open = true"); run(pg, 50)
    turns = [x.inner_text() for x in pg.query_selector_all('.rc-route.main .gl-turns li')]
    check('every turn listed with road name and distance', len(turns) == 3 and 'Quillfeather Embankment' in turns[1] and '2.8 mi' in turns[1] and '100 yd' in turns[0] and '110 yd' in turns[2], turns)
    check('Google map used, no Leaflet map or OSM tiles on the screen', pg.query_selector('#rc-gmap .mock-gmap') and not pg.query_selector('.leaflet-container') and not pg.query_selector('#rc-map') and net.tiles == 0)
    lines = pg.evaluate("[...window.__maps.lines].map((l) => [l.o.strokeColor, l.o.strokeWeight])")
    check('map: main gold on dark edge, alternates blue and grey', ['#C4A36A', 6] in lines and ['#0d0d0d', 9] in lines and ['#1E88E5', 5] in lines and ['#8a8a8a', 5] in lines and len(lines) == 4, lines)
    check('OSRM not asked when Google answers', not [u for u in net.osrm if '/route/' in u])
    svc = pg.inner_text('[data-gl-svc="0"]')
    check('emergency services near the main route: from the list in the app, in miles, with its date', 'Charing Cross Police Station' in svc and 'Dowgate Fire Station' in svc and 'Shoreditch' not in svc and re.search(r'at \d\.\d mi', svc) and 'List dated' in svc and 'km' not in svc, svc)
    check('services: nothing sent to a listing service', not net.overpass, net.overpass)
    check('services marked on the map + start / end', pg.evaluate("[...window.__maps.pins].filter((x) => x.div.className.includes('gl-svc')).length") >= 4 and pg.evaluate("[...window.__maps.pins].filter((x) => x.div.querySelector('.rc-pin')).length") == 2)
    check('Google Maps credited, with Terms and Privacy links', pg.inner_text('.em-credit .gl-gm') == 'Google Maps' and pg.get_attribute('.em-credit .gl-gm', 'translate') == 'no' and pg.query_selector('.em-credit a[href="https://policies.google.com/privacy"]') and pg.query_selector('.em-credit a[href="https://maps.google.com/help/terms_maps/"]'))
    # Navigate
    hrefs = [a.get_attribute('href') for a in pg.query_selector_all('[data-gl-nav]')]; ways = [urllib.parse.parse_qs(urllib.parse.urlparse(h).query).get('waypoints', [''])[0].split('|') for h in hrefs]
    check('Navigate: Google Maps to the destination with 1 to 3 via points', all(h.startswith('https://www.google.com/maps/dir/?api=1&destination=51.50806,-0.07606&travelmode=driving&waypoints=') for h in hrefs) and all(1 <= len(w) <= 3 for w in ways), hrefs)
    check('via points lie on the chosen route (northern one is north)', all(float(x.split(',')[0]) > 51.511 for x in ways[1]) and all(float(x.split(',')[0]) < 51.505 for x in ways[2]), ways)
    check('Waze kept, Apple Maps not next to the Google map', pg.query_selector('.gl-nav a[href="https://waze.com/ul?ll=51.50806,-0.07606&navigate=yes"]') and not pg.query_selector('a[href*="maps.apple.com"]'))
    check('no voice and no moving turn banner', pg.evaluate("!document.querySelector('[aria-live=assertive]')") and 'speechSynthesis' not in pathlib.Path(__file__).parent.parent.joinpath('app.js').read_text('utf8'))
    pg.screenshot(path=SHOTS + '/mock_live_top.png')
    # tools
    pg.click('[data-action=gl-traffic]'); run(pg, 100)
    check('traffic layer on / off', pg.evaluate("window.__maps.traffic") and 'Traffic on' in pg.inner_text('.gl-tools')); pg.click('[data-action=gl-traffic]'); run(pg, 100); check('traffic layer off again', not pg.evaluate("window.__maps.traffic"))
    pg.click('[data-action=gl-me]'); run(pg, 100, 2)
    check('own position dot on the map', pg.query_selector('.gl-me') and len(pg.evaluate("Object.keys(window.__geo.watches)")) == 1)
    pg.click('[data-action=gl-me]'); run(pg, 100); check('own position off: dot gone, location watch stopped', not pg.query_selector('.gl-me') and not pg.evaluate("Object.keys(window.__geo.watches).length"))
    pg.click('[data-action=rc-main][data-i="1"]'); run(pg, 200)
    check('alternate made main: gold line moves', 'Route B · main' in pg.inner_text('.rc-route.main') and pg.evaluate("[...window.__maps.lines].find((l) => l.o.strokeWeight === 6).o.path[10].lat") > 51.515)
    check('one Google map for the whole visit (each new one is billed)', pg.evaluate("window.__maps.maps") == 1, pg.evaluate("window.__maps.maps"))

    # ----- refresh -----
    n = len(calls(pg)); pg.evaluate("window.__g.add = 300"); run(pg, 60000, 2); check('no refresh before 3 minutes', len(calls(pg)) == n, len(calls(pg)))
    run(pg, 62000); run(pg, 500, 2)
    check('refreshes after 3 minutes and shows the new time', len(calls(pg)) == n + 1 and '26 min' in pg.inner_text('.rc-route.main'), pg.inner_text('.rc-route.main')[:200])
    pg.evaluate("window.__hidden = true"); run(pg, 60000, 12); check('no refresh while the app is hidden', len(calls(pg)) == n + 1)
    pg.evaluate("window.__hidden = false"); run(pg, 1500, 2); check('back on screen: one refresh, not one per missed turn', len(calls(pg)) == n + 2, len(calls(pg)))
    note(pg, '1:choke', 'Roadworks by the bri'); pg.evaluate("window.__g.order = [1, 0, 2]")
    run(pg, 61000, 3); run(pg, 500, 2)
    check('while typing: new times wait, text and focus kept', 'finish typing' in pg.inner_text('#gl-bar') and pg.input_value('[data-rc-note="1:choke"]') == 'Roadworks by the bri' and pg.evaluate("document.activeElement.dataset.rcNote") == '1:choke', pg.inner_text('#gl-bar'))
    pg.evaluate("document.activeElement.blur()"); run(pg, 1200, 2)
    check('Google changed the order: routes keep their place, notes stay with their road', 'Marlowby' in pg.inner_text('.rc-route.main') and pg.input_value('[data-rc-note="1:choke"]') == 'Roadworks by the bri' and not pg.query_selector('.gl-check'), pg.inner_text('.rc-route.main')[:200])
    pg.evaluate("window.__g.order = [0, 1, 2]"); run(pg, 60000, 60); m = len(calls(pg))
    check('automatic refresh stops after 10 (cap)', m <= 1 + 10 + 1 and 'have paused' in pg.inner_text('#gl-bar'), (m, pg.inner_text('#gl-bar')))
    check('old times are no longer called live', 'Not live now' in pg.inner_text('#gl-bar') and not any(x.inner_text() == 'Live' for x in pg.query_selector_all('.gl-chip')), pg.inner_text('#gl-bar'))
    pg.click('[data-action=gl-refresh]'); run(pg, 500, 2); check('Refresh button: live again', len(calls(pg)) == m + 1 and 'Live traffic' in pg.inner_text('#gl-bar') and 'paused' not in pg.inner_text('#gl-bar'))
    pg.evaluate("window.__g.fail = 'quota'"); pg.click('[data-action=gl-refresh]'); run(pg, 500, 2); k = len(calls(pg)); bar = pg.inner_text('#gl-bar')
    check('refresh refused (quota): says so and from when the times are', 'allowance is used up' in bar and re.search(r'Times are from \d\d:\d\d', bar), bar)
    run(pg, 60000, 10); check('quota: no more automatic tries', len(calls(pg)) == k, (k, len(calls(pg)))); pg.evaluate("window.__g.fail = ''; window.__g.add = 0")

    # ----- saving: the person's own data only -----
    pg.click('[data-action=gl-refresh]'); run(pg, 500, 2)
    pg.fill('[data-rc-name="1"]', 'Marlowby'); note(pg, '0:parking', 'Bays by the square'); pg.fill('[data-rc=dep]', ''); pg.click('[data-action=rc-save]'); run(pg, 300, 2)
    rec = stored(pg)['recces'][0]
    check('saved recce: only the allowed fields', set(rec) <= {'id', 'staffId', 'siteId', 'date', 'leg', 'title', 'start', 'end', 'dep', 'live', 'routes', 'main', 'photos', 'createdAt', 'updatedAt', 'updatedBy'} and all(set(r) == {'n', 'name', 'notes'} for r in rec['routes']), rec)
    check('saved recce: names, notes, main route kept', rec['routes'][rec['main']] == {'n': 2, 'name': 'Marlowby', 'notes': {'choke': 'Roadworks by the bri'}} and rec['routes'][0]['notes']['parking'] == 'Bays by the square', rec)
    check('still live on screen after saving (no new request)', pg.query_selector('#rc-gmap .mock-gmap') and 'Live traffic' in pg.inner_text('#gl-bar'))
    keep = everything_stored(pg).replace('"name":"Marlowby"', '').replace('\\"name\\":\\"Marlowby\\"', ''); tr = google_traces(keep, (0, 300))
    check('nothing from Google in localStorage, sessionStorage, offline cache or IndexedDB', not tr and 'googleapis' not in keep and FAKE_KEY not in keep, tr)
    sw = pathlib.Path(__file__).parent.parent.joinpath('sw.js').read_text('utf8'); check('offline cache never takes other websites (only our own files + jsdelivr)', 'if (!cacheable) return;' in sw and 'google' not in sw.lower() and 'vwg-staff-v33' in sw)

    # ----- print -----
    pg.click('[data-action=rc-print]'); run(pg, 500, 3); t = pg.inner_text('.print-doc')
    check("print: the person's own data only, no map, times or turns", not pg.query_selector('.print-doc .rc-map') and not google_traces(t.replace('Marlowby', ''), (0, 300)) and 'min' not in re.sub(r'live traffic', '', t).replace('minute', '') and 'Roadworks by the bri' in t and 'Marlowby (main)' in t and 'not printed' in t, t)
    check('leaving the recce clears the live routes', pg.evaluate("window.__maps.lines.size") == 0); pg.screenshot(path=SHOTS + '/mock_print.png', full_page=True)
    b4 = len(calls(pg)); pg.click('.pd-bar [data-action=back]'); until(pg, '.rc-route'); check('coming back works the routes out again', len(calls(pg)) == b4 + 1 and 'Marlowby' in pg.inner_text('.rc-route.main'))

    # ----- reopening a saved recce -----
    pg.evaluate("window.__g.order = [1, 2, 0]"); nav(pg, 'recces'); check('list says routes are worked out when opened', 'worked out when opened' in pg.inner_text('#app')); pg.click('[data-action=rc-open]'); until(pg, '.rc-route')
    r0 = pg.inner_text('.rc-route.main')
    check('reopened, new order: main route found by the name they typed', 'Marlowby Road' in r0 and 'Route A · main' in r0 and pg.input_value('[data-rc-note="0:choke"]') == 'Roadworks by the bri', r0[:200])
    check('reopened: notes without a name are flagged to check, or shown apart', pg.query_selector('.gl-check, .gl-lost') and 'Bays by the square' in pg.evaluate("document.querySelector('.rc').innerText + [...document.querySelectorAll('textarea')].map((x) => x.value).join()"))
    pg.screenshot(path=SHOTS + '/mock_reopened_check.png', full_page=True)
    pg.evaluate("window.__g.order = [0, 2, 1]"); nav(pg, 'recces'); pg.click('[data-action=rc-open]'); until(pg, '.rc-route')
    check('reopened: unnamed notes on the old number, with a question', pg.input_value('[data-rc-note="0:parking"]') == 'Bays by the square' and 'do these notes belong to this road' in pg.inner_text('.gl-check'))
    pg.click('.gl-check [data-action=rc-move][data-j="1"]'); run(pg, 200)
    check('notes can be moved to another route', pg.input_value('[data-rc-note="1:parking"]') == 'Bays by the square' and pg.input_value('[data-rc-note="0:parking"]') == '' and not pg.query_selector('.gl-check'))
    pg.evaluate("window.__g.order = [0]"); nav(pg, 'recces'); pg.click('[data-action=rc-open]'); until(pg, '.rc-route')
    check('route no longer offered: notes are kept and the person is told', 'isn’t offered now' in pg.inner_text('.gl-lost') and 'Roadworks by the bri' in pg.inner_text('.gl-lost') and 'was the main route' in pg.inner_text('.gl-lost'), pg.inner_text('.rc')[-900:])
    pg.click('[data-action=rc-save]'); run(pg, 300); rec = stored(pg)['recces'][0]; check('saving then loses nothing', 'Roadworks by the bri' in json.dumps(rec) and 'Bays by the square' in json.dumps(rec) and rec['routes'][rec['main']]['name'] == 'Marlowby', rec); pg.evaluate("window.__g.order = [0, 1, 2]")

    # ----- departure time -----
    nav(pg, 'recces'); pg.click('[data-action=rc-new]'); run(pg, 200); tm = datetime.date.today() + datetime.timedelta(days=2); pg.fill('[data-rc=date]', tm.isoformat()); pg.fill('[data-rc-place=start]', 'Trafalgar Square, London'); pg.fill('[data-rc-place=end]', 'Tower of London')
    pg.click('[data-action=rc-plan]'); until(pg, '.rc-route'); check('later date without a time: leave now, and says so', 'departAt' not in calls(pg)[-1] and 'Times are for leaving now' in pg.inner_text('#gl-bar'), pg.inner_text('#gl-bar'))
    pg.fill('[data-rc=dep]', '08:15'); pg.evaluate("document.querySelector('[data-rc=dep]').blur()"); run(pg, 500, 4); want = pg.evaluate("(d) => new Date(d + 'T08:15').toISOString()", tm.isoformat())
    check('departure time sent as a future time', calls(pg)[-1].get('departAt') == want, calls(pg)[-1])
    card = pg.inner_text('.rc-route.main'); check('planned time: marked Expected, not Live; arrival from the departure time', 'Expected' in card and 'Live' not in card.split('\n')[0:8] and 'arrive 08:34' in card and 'Traffic expected for leaving' in pg.inner_text('#gl-bar') and 'at 08:15' in pg.inner_text('#gl-bar'), (card[:200], pg.inner_text('#gl-bar')))
    pg.screenshot(path=SHOTS + '/mock_departure.png'); n = len(calls(pg)); run(pg, 60000, 8); check('planned time: no automatic refresh', len(calls(pg)) == n)
    now = datetime.datetime.fromtimestamp(pg.evaluate("Date.now()") / 1000); pg.fill('[data-rc=date]', now.date().isoformat()); pg.fill('[data-rc=dep]', '00:00'); pg.evaluate("document.activeElement.blur()"); run(pg, 500, 4)
    check('today but already past: leave now, and says so', 'departAt' not in calls(pg)[-1] and 'has already passed' in pg.inner_text('#gl-bar') and 'Live traffic' in pg.inner_text('#gl-bar'), pg.inner_text('#gl-bar'))

    # ----- start changed but not planned again -----
    pg.fill('[data-rc-place=start]', 'Big Ben, London'); pg.click('[data-action=rc-save]'); run(pg, 200); check('changed start must be planned again before saving', 'Plan again' in pg.inner_text('.em-err'))
    pg.click('[data-action=rc-plan]'); until(pg, '.rc-route'); check('new start used', calls(pg)[-1]['origin'] == {'lat': 51.5007, 'lng': -0.1246}, calls(pg)[-1])

    # ----- leaving while a request is running -----
    nav(pg, 'recces'); pg.click('[data-action=rc-open]'); run(pg, 1); pg.evaluate("document.querySelector('[data-action=back]').click()"); run(pg, 500, 3); check('left before the answer: nothing drawn elsewhere, no error', not pg.query_selector('#gl-bar') and 'Route Recce' in pg.inner_text('.topbar'))

    # ================= 2. Emergency finder =================
    n_osrm = len(net.osrm); nav(pg, 'sos'); pg.click('[data-action=em-here]'); until(pg, '.em-item .gl-chip')
    d = calls(pg, 'drive')
    check('finder: one request for the nearest 2 of each kind', len(d) == 1 and len(d[0]['destinations']) == 6 and set(d[0]) == {'op', 'origin', 'destinations'}, d)
    check("finder: the phone's own position goes out rounded (about 10 m), without accuracy or name", d[0]['origin'] == {'lat': 51.5081, 'lng': -0.1281}, d[0]['origin'])
    items = [x.inner_text() for x in pg.query_selector_all('.em-item')]
    check('finder: live drive time + typical + delay + miles', re.search(r'\d+ min drive\s+Live\s+1\.\d mi · typical \d+ min · 2 min delay', items[0]), items[0])
    third = pg.evaluate("document.querySelector('.em-h.em-police ~ .em-item ~ .em-item ~ .em-item').innerText"); check('finder: places without a live time say typical, no live traffic', 'typical time, no live traffic' in third and 'Live' not in third, third)
    check('finder: no map on the screen, Google Maps credited, 999 / 112 on top', not pg.query_selector('.rc-map, .live-map, .leaflet-container') and pg.inner_text('#em-live .gl-gm') == 'Google Maps' and pg.query_selector('.em-999'))
    pg.screenshot(path=SHOTS + '/mock_finder.png'); tr = google_traces(everything_stored(pg).replace('Marlowby', '')); check('finder: no Google times kept on the phone', not tr, tr)
    run(pg, 60000, 10); check('finder: never refreshes by itself; old times not called live', len(calls(pg, 'drive')) == 1 and 'Not live now' in pg.inner_text('#em-live') and not any(x.inner_text() == 'Live' for x in pg.query_selector_all('.gl-chip')), pg.inner_text('#em-live'))
    pg.evaluate("window.__g.fail = 'quota'"); pg.click('[data-action=em-live]'); run(pg, 500, 2)
    check('finder quota: typical times, labelled, nothing called live', 'Typical times, no live traffic' in pg.inner_text('#em-live') and 'used up' in pg.inner_text('#em-live') and not pg.query_selector('.em-item .gl-chip') and all(TYP in x for x in [y.inner_text() for y in pg.query_selector_all('.em-item')] for TYP in ['typical time, no live traffic']))

    # Typical times missing (that server is down) while Google works, then both missing
    pg.evaluate("window.__g.fail = ''"); net.no_table = True; pg.click('[data-action=em-here]'); until(pg, '.em-item .gl-chip')
    check('finder: live times still come when the typical ones do not', 'Live drive times' in pg.inner_text('#em-live') and 'No drive times' not in pg.inner_text('#app') and len(pg.query_selector_all('.em-item .gl-chip')) == 6)
    pg.evaluate("window.__g.fail = 'google'"); pg.click('[data-action=em-here]'); until(pg, '#em-live .small'); t = pg.inner_text('#app')
    check('finder: no drive times at all: the list is still shown, and says so', 'No live drive times' in t and 'No drive times (no connection)' in t and 'straight line' in pg.inner_text('.em-item') and not pg.query_selector('.em-item .gl-chip') and len(pg.query_selector_all('.em-item')) == 15, t[:600])
    pg.evaluate("window.__g.fail = ''"); net.no_table = False
    # Outside the UK
    n = len(calls(pg)); pg.fill('#em-q', 'Colosseum, Rome'); pg.click('#em-form button'); until(pg, '.em-google'); t = pg.inner_text('#app')
    check('finder outside the UK: 112 first, Google Maps buttons, no list, no live bar, Google not asked', 'is outside the UK' in t and 'Call 112' in t and 'Call 999' not in t and len(pg.query_selector_all('.em-google a')) == 2 and not pg.query_selector('.em-item, #em-live') and len(calls(pg)) == n, t[:500])
    pg.evaluate("window.__g.data.forEach((r) => { r.keep = r.line; r.line = %s; })" % json.dumps(enc([(41.89020, 12.49220), (41.89600, 12.48800), (41.90090, 12.48330)])))
    plan(pg, 'Colosseum, Rome', 'Trevi Fountain, Rome'); t = pg.inner_text('.rc-route.main')
    check('live recce outside the UK: says the list does not cover it, 112, never "none"', 'outside the UK' in t and '112' in t and len(pg.query_selector_all('.rc-route.main .em-google a')) == 2 and 'No 24-hour' not in t and pg.inner_text('[data-gl-sn="0"]') == '–', t[-700:])
    pg.evaluate("window.__g.data.forEach((r) => { r.line = r.keep; delete r.keep; })")

    # ================= 3. Falling back =================
    for why, words in (('quota', 'allowance is used up'), ('google', 'Google did not answer'), ('config', 'not switched on'), ('busy', 'many live requests')):
        pg.evaluate("(w) => { window.__g.fail = w; }", why); ok = plan(pg); txt = pg.inner_text('.rc')
        check(f'fallback ({why}): typical routes on the Leaflet map, labelled, reason given', ok and pg.query_selector('#rc-map') and not pg.query_selector('#rc-gmap') and 'Typical time, no live traffic' in pg.inner_text('#gl-typical') and words in txt and len(pg.query_selector_all('.rc-route')) == 2 and all('typical time, no live traffic' in x.inner_text() for x in pg.query_selector_all('.rc-route')), txt[:500])
        check(f'fallback ({why}): nothing called live, no Google content or credit', not pg.query_selector('.gl-chip, .gl-turns, .gl-gm, #gl-bar') and not google_traces(txt))
    run(pg, 500, 4); pg.wait_for_timeout(500); pg.screenshot(path=SHOTS + '/mock_fallback.png')
    pg.evaluate("window.__g.fail = ''"); pg.click('#gl-typical [data-action=rc-plan]'); until(pg, '#gl-bar'); check('"Try live traffic" goes back to live: only the Google map on screen', pg.query_selector('#rc-gmap') and not pg.query_selector('#rc-map') and not pg.query_selector('.leaflet-container'))
    # Google recce opened when Google is down
    pg.evaluate("window.__g.fail = 'google'"); nav(pg, 'recces'); pg.click('[data-action=rc-open] >> nth=-1'); until(pg, '.rc-route'); t = pg.evaluate("document.querySelector('.rc').innerText + [...document.querySelectorAll('textarea,input')].map((x) => x.value).join()")
    check('saved live recce opens without Google: typical routes, all notes still there', pg.query_selector('#rc-map') and 'Roadworks by the bri' in t and 'Bays by the square' in t, t[-900:])
    pg.evaluate("window.__g.fail = ''")
    # key refused by Google after the map has started
    plan(pg); n = len(calls(pg)); pg.evaluate("window.gm_authFailure()"); until(pg, '#gl-typical'); check('map key refused: switches to the typical-time map and says why', pg.query_selector('#rc-map') and not pg.query_selector('#rc-gmap') and 'did not accept the map' in pg.inner_text('#gl-typical'))
    plan(pg); check('map key refused: Google not asked again this visit', len(calls(pg)) == n and pg.query_selector('#gl-typical'))

    # ----- SOS with and without Google: identical, never touched -----
    g0 = len(pg.evaluate("window.__g.calls")); home(pg); nav(pg, 'recces'); hold(pg, '.sos-fab', 2100); run(pg, 5600, 2); pg.wait_for_timeout(300)
    a = stored(pg)['sosAlerts'][-1]; check('SOS works with Google refused', a['status'] == 'open' and a['geo']['lat'] == 51.50806)
    check('SOS asks Google nothing', len(pg.evaluate("window.__g.calls")) == g0 and 'google' not in json.dumps(a).lower()); ctx.close()

    # ----- the list in the app can't be loaded -----
    net.list_down = True; ctx, pg = context(FAKE_KEY); login(pg, 'daniel@vanwyngaardtglobal.com'); nav(pg, 'sos'); pg.click('[data-action=em-here]'); until(pg, '.em-err'); t = pg.inner_text('#app')
    check('finder: list not loaded: says so, 999 / 112, Google Maps buttons, no live request', 'list did not load' in t and '999 or 112' in t and len(pg.query_selector_all('.em-google a')) == 2 and not pg.query_selector('.em-item, #em-live') and not calls(pg), t[:400])
    plan(pg); t = pg.inner_text('.rc'); check('live recce: list not loaded: routes shown, services marked not checked, never "none"', pg.query_selector('#rc-gmap') and 'were not checked' in pg.inner_text('[data-gl-svc="0"]') and 'No 24-hour' not in t and pg.inner_text('[data-gl-sn="0"]') == '–', t[-900:])
    net.list_down = False; pg.click('[data-action=rc-plan]'); until(pg, '.rc-route'); check('live recce: Plan again loads the list', 'Dowgate Fire Station' in pg.inner_text('[data-gl-svc="0"]') and 'were not checked' not in pg.inner_text('.rc'))
    nav(pg, 'profile'); pg.click('[data-nav=privacy]'); run(pg, 200); t = pg.inner_text('.privacy-notice'); check('Privacy page names Google when it is switched on', 'Live traffic (Google)' in t and 'not your name' in t, t[-900:]); ctx.close()

    # ----- Maps library can't load -----
    net.maps_fail = True; ctx, pg = context(FAKE_KEY); login(pg, 'daniel@vanwyngaardtglobal.com'); plan(pg)
    check('Google map blocked: no routes asked for, typical view', not calls(pg) and pg.query_selector('#rc-map') and 'map could not load' in pg.inner_text('#gl-typical')); net.maps_fail = False
    # ----- SOS while live routes are on screen -----
    pg.click('#gl-typical [data-action=rc-plan]'); until(pg, '#gl-bar'); n = len(calls(pg)); check('library loads on the next try', n == 1 and pg.query_selector('#rc-gmap'))
    hold(pg, '.sos-fab', 2100); run(pg, 5600, 2); pg.wait_for_timeout(300); check('SOS can be raised from the live route screen', stored(pg).get('sosAlerts') and stored(pg)['sosAlerts'][-1]['status'] == 'open' and 'SOS' in pg.inner_text('#app'))
    check('no Google map next to the SOS / live-location map', not (pg.query_selector('.leaflet-container') and pg.query_selector('.gl-map')))
    ctx.close()

    # ================= 4. Not configured (as delivered) =================
    js = len(net.mapsjs); ctx, pg = context('', routes=False); login(pg, 'daniel@vanwyngaardtglobal.com'); plan(pg)
    check('no key in config: Google never loaded, typical view labelled, no Google buttons', len(net.mapsjs) == js and pg.query_selector('#rc-map') and 'Typical time, no live traffic' in pg.inner_text('#gl-typical') and not pg.query_selector('#gl-typical button, [data-rc=dep], .gl-gm'))
    pg.click('[data-action=rc-save]'); run(pg, 300); rec = stored(pg)['recces'][0]; check('typical recce still saves its (free) routes for offline use', rec['routes'][0]['line'] and rec['routes'][0]['distance'] == 4900 and 'live' not in rec)
    pg.click('[data-action=rc-print]'); run(pg, 500, 3); check('typical print keeps the map and says typical', pg.query_selector('.print-doc #rc-map') and 'typical time, no live traffic' in pg.inner_text('.print-doc'))
    nav(pg, 'sos'); pg.click('[data-action=em-here]'); until(pg, '.em-item'); check('finder without Google: typical times labelled, no live bar', not pg.query_selector('#em-live') and 'typical time, no live traffic' in pg.inner_text('.em-item'))
    nav(pg, 'profile'); pg.click('[data-nav=privacy]'); run(pg, 200); check('Privacy page: no word about live traffic while Google is off', 'Live traffic' not in pg.inner_text('.privacy-notice') and 'OpenStreetMap' in pg.inner_text('.privacy-notice')); ctx.close()

    # ================= 5. Shared database: goes through the vwg-routes function =================
    ctx, pg = context('', routes=False); login(pg, 'daniel@vanwyngaardtglobal.com'); seed = stored(pg); ctx.close()
    rows = [{'collection': c, 'id': it['id'], 'data': it} for c in ('staff', 'sites', 'shifts') for it in seed[c]]
    ctx, pg = context(FAKE_KEY, cloud=True, seed=rows); run(pg, 800, 3); pg.evaluate("document.querySelector('[data-action=finish-onboard]') && document.querySelector('[data-action=finish-onboard]').click()"); run(pg, 500, 3); pg.wait_for_timeout(300)
    ok = plan(pg); inv = pg.evaluate("window.__sb.invokes"); check('cloud: live routes through the vwg-routes function', ok and [i for i in inv if i['name'] == 'vwg-routes' and i['body']['op'] == 'routes'] and pg.query_selector('#rc-gmap .mock-gmap'), inv)
    note(pg, '0:drop', 'North gate'); pg.click('[data-action=rc-save]'); run(pg, 1000, 4); up = [u for u in pg.evaluate("window.__sb.upserts") if u['collection'] == 'recces']
    check('cloud: the saved record on the server has nothing from Google', up and up[-1]['data']['routes'] == [{'n': 1, 'name': '', 'notes': {'drop': 'North gate'}}] and not google_traces(json.dumps(up)), up)
    hold(pg, '.sos-fab', 2100); run(pg, 5600); run(pg, 1000, 3); inv = pg.evaluate("window.__sb.invokes"); check('cloud: SOS alarm as before (vwg-push), no Google', any(i['name'] == 'vwg-push' and i['body'].get('topic') == 'sos' for i in inv) and len([i for i in inv if i['name'] == 'vwg-routes']) == 1, inv); ctx.close()

    check('no other Google address was called', not net.google, net.google)
    errs = [e for e in errors if 'supabase' not in e.lower() and 'ERR_FAILED' not in e and 'Failed to load resource' not in e]; check('no console errors', not errs, errs)
    browser.close()

# ================= 6. No key in the repository =================
root = pathlib.Path(__file__).resolve().parents[2]; sh = lambda *a: subprocess.run(['git', *a], cwd=root, capture_output=True, text=True, encoding='utf8', errors='replace').stdout
base = next((b for b in ('origin/feature/sos-recce', 'origin/main') if sh('rev-parse', '--verify', '-q', b)), None)
text = (sh('diff', base) if base else '') + ''.join((root / f).read_text('utf8', 'ignore') for f in sh('ls-files', '--others', '--exclude-standard').splitlines() if f.endswith(('.js', '.mjs', '.ts', '.py', '.sql', '.md', '.html', '.css', '.json')))
check('no Google key in the changes (AIza… / AQ.… patterns)', len(text) > 1000 and not re.search(r'AIza[0-9A-Za-z_\-]{30,}|AQ\.[0-9A-Za-z_\-]{30,}', text))
check('config.js ships with an empty Google key', re.search(r"googleMapsKey: ''", (root / 'staff-app/config.js').read_text('utf8')))

print('\n%d/%d passed' % (sum(1 for _, ok in results if ok), len(results)))
sys.exit(0 if all(ok for _, ok in results) else 1)
