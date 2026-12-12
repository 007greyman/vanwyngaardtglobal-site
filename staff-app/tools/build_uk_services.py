# Copyright (c) 2026 Jack van Wyngaardt. All rights reserved.
# Proprietary and confidential. Licensed to Van Wyngaardt Global Ltd. See LICENSE.txt.
#
# Builds ../uk-services.json: UK 24-hour A&E departments (adults), police stations and fire stations for the
# emergency services finder and the route recce. Run it on a laptop about every 6 months (and whenever an A&E
# is known to open, close or change its hours), then raise the app build number so phones fetch the new file:
#
#   python -I build_uk_services.py <folder with the downloads> <YYYY-MM-DD, the day the sources were checked>
#
# Downloads, saved in that folder under these names (all free; licences in brackets):
#   eng_t1.xlsx     NHS England "List of A&E Type 1 Departments" [OGL v3]
#                   england.nhs.uk/statistics/statistical-work-areas/supplementary-information/
#   scot.csv        Public Health Scotland "A&E sites" [OGL v3]  opendata.nhs.scot
#   ni_police.json  data.police.uk neighbourhood "locations" for force northern-ireland [OGL v3]
#   cpo.zip         OS Code-Point Open, CSV [OGL v3]             api.os.uk/downloads/v1/products/CodePointOpen
#   oml.zip         OS OpenMap - Local, GB, ESRI shapefile [OGL v3] api.os.uk/downloads/v1/products/OpenMapLocal
#   uk.json         ONS "Countries (December 2025) Boundaries UK BUC" as GeoJSON, WGS84, offset 0.01 degrees [OGL v3]
# Wales and Northern Ireland A&E are short lists, kept by hand below from StatsWales and NI Direct.
# Needs: openpyxl. Nothing is fetched by this script.
import collections, csv, io, json, math, os, re, struct, sys, zipfile
import openpyxl

SRC, DATE = sys.argv[1], sys.argv[2]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'uk-services.json')
p = lambda n: os.path.join(SRC, n)

# --- A&E: official list minus the sites below. Every one left sees adults 24 hours a day. ---
AE_OUT = {
    # children only
    'RQ301': 'children only', 'RCUEF': 'children only', 'RBS25': 'children only', 'R0A03': 'children only',
    'G0W1C': 'children only', 'RA723': 'children only', 'RBN52': 'children only',
    'N121H': 'children only', 'G513H': 'children only', 'S319H': 'children only',
    # not open 24 hours / not a full A&E at night
    'RTE01': 'A&E 8am-8pm; minor injuries only overnight', 'RA7C2': 'closed overnight', 'RJE09': '8am-10pm',
    'RXN01': '8am-8pm', 'RBL20': 'no A&E (urgent treatment centre)',
}
AE_NAME = {  # site code -> the name people know, with the town where several hospitals share a name
    'RC979': 'Bedford Hospital', 'RGT01': "Addenbrooke's Hospital, Cambridge", 'RAJ32': 'Broomfield Hospital, Chelmsford', 'RCX70': "Queen Elizabeth Hospital, King's Lynn",
    'RF4DG': 'King George Hospital, Ilford', 'RF4QH': "Queen's Hospital, Romford", 'R1HNH': 'Newham University Hospital', 'RJ122': "St Thomas' Hospital",
    'RJZ01': "King's College Hospital", 'RJZ30': 'Princess Royal University Hospital, Orpington', 'RJ231': 'Queen Elizabeth Hospital, Woolwich',
    'RYJ01': "St Mary's Hospital, Paddington", 'RAL27': 'North Middlesex University Hospital', 'RRK15': 'Queen Elizabeth Hospital, Birmingham',
    'RBK02': 'Walsall Manor Hospital', 'RLT01': 'George Eliot Hospital, Nuneaton', 'RWP01': 'Alexandra Hospital, Redditch', 'RX1RA': "Queen's Medical Centre, Nottingham",
    'RXWAT': 'Princess Royal Hospital, Telford', 'RJL30': 'Diana, Princess of Wales Hospital, Grimsby', 'RXPCP': 'University Hospital of North Durham',
    'RR7EN': 'Queen Elizabeth Hospital, Gateshead', 'RTD02': 'Royal Victoria Infirmary, Newcastle', 'RR813': "St James's University Hospital, Leeds",
    'RMC01': 'Royal Bolton Hospital', 'R1FAA': "St Mary's Hospital, Isle of Wight", 'RHU03': 'Queen Alexandra Hospital, Portsmouth',
    'RVV09': 'Queen Elizabeth The Queen Mother Hospital, Margate', 'RXC01': 'Conquest Hospital, Hastings', 'N6J7V': 'Princess Royal Hospital, Haywards Heath',
    'RN325': 'Great Western Hospital, Swindon', 'REF12': 'Royal Cornwall Hospital (Treliske), Truro', 'RH801': 'Royal Devon and Exeter Hospital (Wonford)',
    'RK950': 'Derriford Hospital, Plymouth', 'RTE03': 'Gloucestershire Royal Hospital', 'RYR16': "St Richard's Hospital, Chichester",
    'RQWG0': 'Princess Alexandra Hospital, Harlow', 'RK5BC': "King's Mill Hospital, Mansfield", 'C418H': 'Royal Alexandra Hospital, Paisley',
    'F704H': 'Victoria Hospital, Kirkcaldy', 'G405H': 'Queen Elizabeth University Hospital, Glasgow', 'S308H': "St John's Hospital, Livingston",
    'R103H': 'Balfour Hospital, Orkney', 'Z102H': 'Gilbert Bain Hospital, Shetland', 'T101H': 'Ninewells Hospital, Dundee',
}
AE_NOTE = {}
AE_AT = {'T101H': (56.46285, -3.0395)}  # its postcode's official position is a mail centre 3 km away: the OS hospital building instead
WALES = [  # StatsWales, major emergency departments with attendances in the latest month
    ('The Grange University Hospital, Cwmbran', 'NP44 8YN'), ('Wrexham Maelor Hospital', 'LL13 7TD'),
    ('Ysbyty Glan Clwyd, Bodelwyddan', 'LL18 5UJ'), ('Ysbyty Gwynedd, Bangor', 'LL57 2PW'),
    ('Bronglais General Hospital, Aberystwyth', 'SY23 1ER'), ('Glangwili General Hospital, Carmarthen', 'SA31 2AF'),
    ('Withybush General Hospital, Haverfordwest', 'SA61 2PZ'), ('Morriston Hospital, Swansea', 'SA6 6NL'),
    ('University Hospital of Wales, Cardiff', 'CF14 4XW'), ('Prince Charles Hospital, Merthyr Tydfil', 'CF47 9DT'),
    ('Royal Glamorgan Hospital, Llantrisant', 'CF72 8XR'), ('Princess of Wales Hospital, Bridgend', 'CF31 1RQ'),
]
NI_AE = [  # NI Direct, "Emergency Department ... open 24 hours every day" (Royal Children's left out: children only).
    # Positions from Wikidata (CC0).
    ('Royal Victoria Hospital, Belfast', 'BT12 6BA', 54.594, -5.953), ('Mater Hospital, Belfast', 'BT14 6AB', 54.609, -5.94),
    ('Ulster Hospital, Dundonald', 'BT16 1RH', 54.597, -5.812), ('Antrim Area Hospital', 'BT41 2RL', 54.73263, -6.18902),
    ('Causeway Hospital, Coleraine', 'BT52 1HS', 55.1233, -6.6512), ('Altnagelvin Area Hospital, Londonderry', 'BT47 6SB', 54.985, -7.295),
    ('Craigavon Area Hospital', 'BT63 5QQ', 54.4349, -6.4103), ('South West Acute Hospital, Enniskillen', 'BT74 6DN', 54.3657, -7.6414),
    ('Daisy Hill Hospital, Newry', 'BT35 8DR', 54.18, -6.351),
]
# Northern Ireland police positions (OS data has none): looked up by address once, OpenStreetMap contributors (ODbL).
NI_POLICE_AT = {
    'Antrim': (54.71705, -6.21982), 'Armagh': (54.34558, -6.64928), 'Ballymena': (54.86422, -6.28131), 'Castlereagh': (54.58092, -5.89197),
    'Coleraine': (55.13014, -6.66622), 'Crossmaglen': (54.07600, -6.60874), 'Downpatrick': (54.32603, -5.69641), 'Dungannon': (54.50845, -6.76927),
    'Enniskillen': (54.34897, -7.64381), 'Larne': (54.85086, -5.81239), 'Limavady': (55.05067, -6.94828), 'Lisburn': (54.50893, -6.04493),
    'Lisburn Road': (54.57724, -5.95219), 'Lisnaskea': (54.24813, -7.44168), 'Lurgan': (54.46470, -6.33341), 'Magherafelt': (54.75357, -6.60553),
    'Newry': (54.18526, -6.33177), 'Newtownabbey': (54.66923, -5.90248), 'Newtownards': (54.59133, -5.69880), 'Omagh': (54.60318, -7.30888),
    'Strabane': (54.82601, -7.45982), 'Strand Road': (55.00214, -7.32328), 'Strandtown': (54.59965, -5.88027), 'Tennent Street': (54.60789, -5.95553),
    'Woodbourne': (54.56764, -6.01217),
}


def osgb_to_wgs84(E, N):
    """British National Grid -> WGS84 lat/lng (Airy TM inverse + Helmert; within about 5 m)."""
    a, b, F0, la0, lo0, N0, E0 = 6377563.396, 6356256.909, 0.9996012717, math.radians(49), math.radians(-2), -100000, 400000
    e2 = 1 - b * b / (a * a); n = (a - b) / (a + b); la, M = la0, 0
    while True:
        la = (N - N0 - M) / (a * F0) + la; d, s = la - la0, la + la0
        M = b * F0 * ((1 + n + 5 / 4 * n**2 + 5 / 4 * n**3) * d - (3 * n + 3 * n**2 + 21 / 8 * n**3) * math.sin(d) * math.cos(s)
                      + (15 / 8 * n**2 + 15 / 8 * n**3) * math.sin(2 * d) * math.cos(2 * s) - 35 / 24 * n**3 * math.sin(3 * d) * math.cos(3 * s))
        if N - N0 - M < 1e-5: break
    sl, cl, t = math.sin(la), math.cos(la), math.tan(la)
    nu = a * F0 / math.sqrt(1 - e2 * sl * sl); rho = a * F0 * (1 - e2) / (1 - e2 * sl * sl) ** 1.5; eta = nu / rho - 1; D = E - E0
    lat = la - t / (2 * rho * nu) * D**2 + t / (24 * rho * nu**3) * (5 + 3 * t**2 + eta - 9 * t**2 * eta) * D**4 - t / (720 * rho * nu**5) * (61 + 90 * t**2 + 45 * t**4) * D**6
    lon = lo0 + D / (cl * nu) - D**3 / (6 * cl * nu**3) * (nu / rho + 2 * t**2) + D**5 / (120 * cl * nu**5) * (5 + 28 * t**2 + 24 * t**4)
    nu = a / math.sqrt(1 - e2 * math.sin(lat) ** 2)
    x, y, z = nu * math.cos(lat) * math.cos(lon), nu * math.cos(lat) * math.sin(lon), (1 - e2) * nu * math.sin(lat)
    s = 1 - 20.4894e-6; rx, ry, rz = (math.radians(v / 3600) for v in (0.1502, 0.2470, 0.8421))
    X, Y, Z = 446.448 + s * x - rz * y + ry * z, -125.157 + rz * x + s * y - rx * z, 542.060 - ry * x + rx * y + s * z
    a2, b2 = 6378137.0, 6356752.3142; e2 = 1 - b2 * b2 / (a2 * a2); r = math.hypot(X, Y); la = math.atan2(Z, r * (1 - e2))
    for _ in range(6): la = math.atan2(Z + e2 * a2 / math.sqrt(1 - e2 * math.sin(la) ** 2) * math.sin(la), r)
    return round(math.degrees(la), 5), round(math.degrees(math.atan2(Y, X)), 5)


def dbf(b):
    cnt, hl, rl = struct.unpack('<IHH', b[4:12]); cols, o = [], 1
    for i in range(32, hl - 1, 32): cols.append((b[i:i + 11].split(b'\0')[0].decode(), o, b[i + 16])); o += b[i + 16]
    for k in range(cnt):
        r = b[hl + k * rl:hl + (k + 1) * rl]; yield {n: r[s:s + L].decode('utf8', 'replace').strip() for n, s, L in cols}


def shp_centres(b):
    """Centre of each record: the point itself, or the middle of the bounding box."""
    i = 100
    while i < len(b):
        L = struct.unpack('>i', b[i + 4:i + 8])[0] * 2; r = b[i + 8:i + 8 + L]; kind = struct.unpack('<i', r[:4])[0]
        if kind in (1, 11, 21): yield struct.unpack('<2d', r[4:20])
        elif kind: x0, y0, x1, y1 = struct.unpack('<4d', r[4:36]); yield (x0 + x1) / 2, (y0 + y1) / 2
        else: yield None
        i += 8 + L


def layer(z, name):
    for n in z.namelist():
        if n.endswith('_' + name + '.dbf'): yield from zip(dbf(z.read(n)), shp_centres(z.read(n[:-3] + 'shp')))


class Grid:
    def __init__(self, size): self.size, self.d = size, collections.defaultdict(list)
    def add(self, x, y, v): self.d[int(x // self.size), int(y // self.size)].append((x, y, v))
    def nearest(self, x, y, rings=6):
        i, j = int(x // self.size), int(y // self.size); best = None
        for r in range(rings):
            for a in range(i - r, i + r + 1):
                for b in range(j - r, j + r + 1):
                    if max(abs(a - i), abs(b - j)) != r: continue
                    for X, Y, v in self.d.get((a, b), ()):
                        d = math.hypot(X - x, Y - y)
                        if best is None or d < best[0]: best = (d, v)
            if best and best[0] <= r * self.size: break
        return best


norm = lambda s: re.sub(r'\s+', '', s or '').upper()
pretty = lambda s: norm(s)[:-3] + ' ' + norm(s)[-3:]
post, pgrid = {}, Grid(1000)
z = zipfile.ZipFile(p('cpo.zip'))
for n in z.namelist():
    if n.endswith('.csv') and '/CSV/' in n:
        for r in csv.reader(io.TextIOWrapper(z.open(n), 'utf8')):
            if int(r[2]): post[norm(r[0])] = (int(r[2]), int(r[3])); pgrid.add(int(r[2]), int(r[3]), pretty(r[0]))

ae, log = [], []
def add_ae(code, name, pc):
    if code in AE_OUT: log.append(f'left out: {code} {name}: {AE_OUT[code]}'); return
    if norm(pc) not in post: sys.exit(f'no position for {code} {name} {pc}')
    lat, lng = AE_AT.get(code) or osgb_to_wgs84(*post[norm(pc)]); ae.append([AE_NAME.get(code, name), lat, lng, pretty(pc)] + ([AE_NOTE[code]] if code in AE_NOTE else []))
eng = [r for r in openpyxl.load_workbook(p('eng_t1.xlsx'), data_only=True).active.iter_rows(min_row=8, values_only=True) if r[6]]
for r in eng: add_ae(r[6].strip(), r[7].strip(), r[9])
sco = [r for r in csv.DictReader(open(p('scot.csv'), encoding='utf-8-sig')) if r['CurrentDepartmentType'] == 'Type 1' and r['Status'] == 'Open']
for r in sco: add_ae(r['TreatmentLocationCode'], r['TreatmentLocationName'], r['TreatmentLocationPostcode'])
for n, pc in WALES: add_ae('', n, pc)
ae += [[n, la, ln, pc] for n, pc, la, ln in NI_AE]

tidy = lambda s: (lambda t: t if t != t.upper() else re.sub(r"[A-Za-z']+", lambda m: m[0].capitalize(), t))(s.split(' / ')[-1].split(' OR ')[0])  # 'LONDON' -> 'London'
z = zipfile.ZipFile(p('oml.zip')); places = Grid(2000)
for r, c in layer(z, 'NamedPlace'):
    if c and r.get('CLASSIFICA') == 'Populated Place': places.add(*c, tidy(r['DISTNAME']))
kinds = {'Police Station': [], 'Fire Station': []}; hosp = Grid(1000)
for r, c in layer(z, 'ImportantBuilding'):
    if c and r['CLASSIFICA'] in kinds: kinds[r['CLASSIFICA']].append((c, '' if r['DISTNAME'] == 'Unknown' else r['DISTNAME']))
    elif c and r['CLASSIFICA'] == 'Hospital': hosp.add(*c, r['DISTNAME'])
NOT_PUBLIC = re.compile(r'airport|airfield|aerodrome|heliport|\bRAF\b|\bMOD\b|museum|^(?!.*fire station).*training|former|disused|\bworks\b|refinery|^(?!.*(division|district|house)).*headquarters', re.I)
def stations(kind):
    out, seen = [], Grid(250)
    for (x, y), name in sorted(kinds[kind], key=lambda v: not v[1]):  # named buildings first
        if NOT_PUBLIC.search(name): log.append(f'left out: {name}'); continue
        if kind.split()[0].lower() not in name.lower(): name = ''  # a shared building named after something else
        near = seen.nearest(x, y, 2)
        if near and near[0] < 250: continue  # several buildings of one station
        seen.add(x, y, 1); pc = pgrid.nearest(x, y); at = places.nearest(x, y)
        area = at[1] if at and at[0] < 6000 else ''
        out.append([name or (f'{kind.capitalize()}, {area}' if area else kind.capitalize()), *osgb_to_wgs84(x, y), ', '.join(v for v in (area if name and area.lower() not in name.lower() else '', ('near ' + pc[1]) if pc and pc[0] < 3000 else '') if v)])
    return out
police, fire = stations('Police Station'), stations('Fire Station')
for o in json.load(open(p('ni_police.json'), encoding='utf8')):
    for l in o['loc'] or []:
        hours = re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', l['description'] or '').replace('&amp;', '&')).strip()
        if 'not open to the public' in hours: log.append(f"left out: {l['name']} police: not open to the public"); continue
        police.append([l['name'] + ' Police Station', *NI_POLICE_AT[l['name']], re.sub(r', County \w+', '', l['address']), 'Published front desk hours: ' + hours if hours else ''])

# UK outline: rings as [lat, lng] to about 1 km (the app allows 3 km).
rings = []
for f in json.load(open(p('uk.json')))['features']:
    g = f['geometry']
    for poly in (g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]): 
        ring = [[round(y, 2), round(x, 2)] for x, y in poly[0]]; rings.append([q for i, q in enumerate(ring) if not i or q != ring[i - 1]])

for v in (ae, police, fire): v.sort()
json.dump({'date': DATE, 'ae': ae, 'police': police, 'fire': fire, 'uk': rings}, open(OUT, 'w', encoding='utf8', newline='\n'), ensure_ascii=False, separators=(',', ':'))
print('\n'.join(log))
for a in ae:  # cross-check: every GB A&E postcode should be beside a hospital building on the OS map
    if not a[3].startswith('BT'):
        h = hosp.nearest(*post[norm(a[3])])
        if not h or h[0] > 500: print('CHECK position:', a, h)
print(f'A&E {len(ae)} (England list {len(eng)}, Scotland {len(sco)}, Wales {len(WALES)}, NI {len(NI_AE)}), police {len(police)}, fire {len(fire)}, outline rings {len(rings)}, {os.path.getsize(OUT) // 1024} KB')
