/* Copyright (c) 2026 Jack van Wyngaardt. All rights reserved.
 * Proprietary and confidential. Licensed to Van Wyngaardt Global Ltd. See LICENSE.txt. */
/* Van Wyngaardt Global — Staff app
 * Single-page, offline-first. Data is kept in this device's localStorage and, when
 * Supabase is configured in config.js, shared live between all staff phones.
 */
(function () {
  'use strict';

  // Defaults; config.js (window.VWG_CONFIG) overrides any of these.
  const CONFIG = Object.assign({
    company: 'Van Wyngaardt Global',
    shortName: 'VWG Staff',
    domain: 'vanwyngaardtglobal.com',
    version: 'v1.2.0(3)',
    currency: '£',
    supportPhone: '',
    supportPhoneOoh: '',
    supportEmail: '',
    emergencyPhone: '999',
    welfareMinutes: 60,
    siteRadiusMetres: 200,
    region: 'UK',
    startPage: 'shifts',
    loginBackground: '',
    supabaseUrl: '',
    supabaseAnonKey: '',
    googleMapsKey: '', // empty = no Google: typical times on the OpenStreetMap map (build 33)
  }, window.VWG_CONFIG || {}, { version: 'v1.2.0(3)' });
  const CLOUD = !!(CONFIG.supabaseUrl && CONFIG.supabaseAnonKey);
  // Shown at the foot of the menu so anyone can tell which version their phone is running.
  const COPYRIGHT = '© 2026 Jack van Wyngaardt. All rights reserved. Licensed to Van Wyngaardt Global Ltd.';
  const BUILD = 33;
  // hq.html sets VWG_HQ: the desktop console for managers. It keeps its own sign-in and
  // saved copy, so it never signs out or mixes with the staff app in the same browser.
  const HQ = !!window.VWG_HQ;
  if (HQ) CONFIG.startPage = 'hq';
  const HQ_ONLY = 'The HQ console is for managers only. Staff should use the VWG Staff app.';
  const STORE_KEY = HQ ? (CLOUD ? 'vwg-hq-cloud' : 'vwg-hq-demo') : CLOUD ? 'vwg-staff-cloud' : 'vwg-staff-v2';
  const COLORS = ['#1a1a1a', '#0b6e0b', '#b86e00', '#6b3fa0', '#b5461b', '#0e7490', '#a3195b', '#4d7c0f'];

  // ---------- Helpers ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const randomPin = () => String(1000 + Math.floor(Math.random() * 9000));
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const startOfWeek = (d) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); return addDays(x, -((x.getDay() + 6) % 7)); };
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dmy = (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  const dayTitle = (s) => { const d = parseYmd(s); return `${DAYS[d.getDay()]} - ${dmy(d)}`; };
  const fmtTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const fmtStamp = (iso) => { const d = new Date(iso); return `${dmy(d)} ${fmtTime(d)}`; };
  const fmtDur = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return `${Math.floor(m / 60)}h ${pad(m % 60)}m`; };
  const fmtClock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`; };
  const hours = (ms) => ms / 3600000;
  const money = (n) => `${CONFIG.currency}${n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
  const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  const shiftMinutes = (s) => { const [a, b] = s.start.split(':').map(Number); const [c, d] = s.end.split(':').map(Number); let m = (c * 60 + d) - (a * 60 + b); if (m <= 0) m += 1440; return m; };
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const slug = (s) => String(s).toLowerCase().replace(/\s+/g, '-');

  async function hashPassword(pw, salt) {
    const data = new TextEncoder().encode(`${salt}:${pw}`);
    if (window.crypto && crypto.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    // Fallback for non-secure contexts (plain http on a LAN).
    let h = 2166136261;
    for (const b of data) { h ^= b; h = Math.imul(h, 16777619); }
    return 'f' + (h >>> 0).toString(16);
  }

  // ---------- Icons ----------
  const ic = (d, size = 22, sw = 2) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const I = {
    menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
    back: '<path d="M15 4l-8 8 8 8"/>',
    left: '<path d="M15 5l-7 7 7 7"/>',
    right: '<path d="M9 5l7 7-7 7"/>',
    refresh: '<path d="M20 11a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/>',
    mail: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M3 6l9 7 9-7"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/><circle cx="12" cy="15.5" r="1"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 5.1A10.8 10.8 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    cal: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/>',
    log: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h7"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/>',
    heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
    send: '<path d="M4 12l16-8-6 16-2-6z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
    qr: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM18 18h3v3h-3zM18 14h3M14 18v3"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  };

  // The company logo (logo.png: transparent background, made for dark backgrounds).
  function logoImg(size = 230) {
    return `<img class="logo-img" src="logo.png" style="width:${size}px" alt="${esc(CONFIG.company)} Limited">`;
  }

  const DEFAULT_AVATAR = `<svg viewBox="0 0 100 100" width="100%" height="100%" aria-hidden="true">
    <rect width="100" height="100" fill="#fff"/>
    <path d="M14 100c2-18 16-26 36-26s34 8 36 26z" fill="#2b2b2b"/>
    <path d="M42 64h16v12a8 8 0 0 1-16 0z" fill="#f2c28f"/>
    <ellipse cx="50" cy="44" rx="19" ry="23" fill="#f7cfa0"/>
    <path d="M30 42c0-16 9-24 20-24s20 8 20 24c-3-8-9-12-20-12s-17 4-20 12z" fill="#a0621e"/>
  </svg>`;

  // ---------- Static content ----------
  const FORM_TYPES = ['Incident Report', 'Near Miss', 'Patrol Report', 'Vehicle Check', 'Lost Property', 'Maintenance Issue'];
  const SLIDES = [
    { icon: I.clock, title: 'Clock in & out', text: 'Start and finish your shift with one tap, or scan the site QR / NFC tag.' },
    { icon: I.cal, title: 'My Shifts', text: 'See your roster week by week, with site address, maps and contacts.' },
    { icon: I.log, title: 'Logs & forms', text: 'Record occurrences, report incidents and sign visitors on site.' },
    { icon: I.heart, title: 'Stay safe', text: 'Welfare checks keep lone workers safe. Help is one tap away.' },
  ];

  // ---------- Data ----------
  const emptyDb = () => ({
    version: 2, staff: [], sites: [], shifts: [], entries: [], leave: [], incidents: [], occurrences: [],
    documents: [], docReads: [], messages: [], register: [], welfare: [], trainingDone: [], resetRequests: [], training: [], support: [], staffDocs: [], onboarding: [], receipts: [], positions: [], liveShares: [], sosAlerts: [], recces: [],
    session: null, onboarded: false, sync: { synced: {}, deleted: {} },
  });
  let db = load();
  function load() {
    let raw = null;
    try {
      raw = localStorage.getItem(STORE_KEY);
      if (raw) { const saved = JSON.parse(raw); const d = migrate(Object.assign(emptyDb(), saved), saved); if (CLOUD && !saved.sync) legacySync(d); return d; }
    } catch (e) {
      // Never start over silently on top of real data: keep a copy so it can be restored.
      console.error('Could not load saved data', e);
      try { if (raw) localStorage.setItem(STORE_KEY + '-backup-' + Date.now(), raw); } catch (e2) { /* storage full */ }
    }
    return emptyDb();
  }
  // Fill in fields added after data was first saved on a device.
  function migrate(d, saved = {}) {
    d.staff.forEach((s) => { if (s.licence === undefined) s.licence = ''; if (s.leaveAllowance === undefined) s.leaveAllowance = 28; if (!s.pin) s.pin = randomPin(); if (!s.compliance) s.compliance = {}; });
    if (CLOUD) { /* training modules come from the database: never rebuild them here, or they would be sent over the server's */ }
    else if (!saved.training) d.training = defaultTraining();
    else if ((saved.trainingVersion || 1) < 2) {
      // Replace the built-in modules with the current set; keep any a manager added.
      d.training = [...defaultTraining(), ...d.training.filter((t) => !/^v\d$/.test(t.id))];
      d.trainingDone = d.trainingDone.filter((x) => !/^v\d$/.test(x.moduleId));
    }
    if (!CLOUD && (saved.trainingVersion || 1) < 3) {
      // Built-in modules gained their walkthrough videos (shared mode gets them from the database).
      const defaults = Object.fromEntries(defaultTraining().map((t) => [t.id, t.video]));
      d.training.forEach((t) => { if (!t.video && defaults[t.id]) t.video = defaults[t.id]; });
    }
    d.trainingVersion = 3;
    d.documents.forEach((x) => { if (!x.scope) { x.scope = 'company'; x.refId = null; x.requireSign = true; } });
    d.messages.forEach((m) => { if (!m.thread) m.thread = 'all'; });
    [...d.docReads, ...d.trainingDone].forEach((x) => { if (!x.id) x.id = uid(); });
    return d;
  }
  // The records and the list of what the server holds (db.sync) are written together in one go, so they
  // can never disagree. If the device is full, uploaded files the server already has are left out: they
  // come back with the next download, and a record missing on the device is never read as a deletion.
  function localSave() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(db)); return; } catch (e) { /* too big: try without the files */ }
    try {
      const unsent = (c) => (db[c] || []).filter((x) => !CLOUD || (db.sync.synced[c] || {})[x.id] !== rowHash(c, x));
      localStorage.setItem(STORE_KEY, JSON.stringify({ ...db, staffDocs: unsent('staffDocs'), onboarding: unsent('onboarding') }));
    } catch (e) { toast('Could not save on this device'); }
  }
  function save() { if (CLOUD) noteDeletes(); localSave(); if (CLOUD) cloudSchedulePush(); }

  async function seed() {
    if (db.staff.length) return;
    const people = [
      ['VWG001', 'Jack van Wyngaardt', 'Managing Director', 'Management', true, 30],
      ['VWG002', 'Sarah Mitchell', 'Operations Manager', 'Operations', true, 20],
      ['VWG003', 'Daniel Okafor', 'Security Supervisor', 'Security', false, 15],
      ['VWG004', 'Emma Clarke', 'Security Officer', 'Security', false, 13],
      ['VWG005', 'Liam Patel', 'Security Officer', 'Security', false, 13],
    ];
    for (let i = 0; i < people.length; i++) {
      const [empNo, name, role, dept, isAdmin, rate] = people[i];
      const salt = uid();
      db.staff.push({
        id: uid(), empNo, name, role, dept, isAdmin, rate, active: true,
        email: name.split(' ')[0].toLowerCase() + '@' + CONFIG.domain,
        phone: '07700 900' + pad(100 + i).slice(-3), startDate: ymd(addDays(new Date(), -200 * (i + 1))),
        color: COLORS[i % COLORS.length], salt, pwHash: await hashPassword('Password1', salt),
        photo: null, emergency: '', address: '', leaveAllowance: 28, pin: randomPin(),
        compliance: isAdmin ? {} : { sia: { ref: '', date: ymd(addDays(new Date(), i === 4 ? 40 : 500)) }, rtw: { ref: '', date: ymd(addDays(new Date(), 900)) }, vetting: { ref: 'BS-' + (2200 + i), date: ymd(addDays(new Date(), -300)) } },
        licence: isAdmin ? '' : '1017' + String(4000000000 + i * 1234567).slice(0, 12),
      });
    }
    db.sites = [
      { id: uid(), customer: 'Northgate Logistics', name: 'Northgate Distribution Centre', address: 'Unit 4 Northgate Way', city: 'Birmingham', region: 'England', country: 'UNITED KINGDOM', code: 'VWG-NG01', lat: 52.4862, lng: -1.8904,
        contacts: [{ name: 'Control Room', role: '24/7', phone: '0121 000 0001' }, { name: 'Mark Evans', role: 'Site Manager', phone: '0121 000 0002' }] },
      { id: uid(), customer: 'Harbour Retail Park', name: 'Harbour Gatehouse', address: '1 Harbour Road', city: 'Manchester', region: 'England', country: 'UNITED KINGDOM', code: 'VWG-HR01', lat: 53.4808, lng: -2.2426,
        contacts: [{ name: 'Gatehouse', role: 'Front desk', phone: '0161 000 0001' }] },
      { id: uid(), customer: 'Crestwood Estates', name: 'Crestwood Tower Reception', address: '22 Crest Street', city: 'London', region: 'England', country: 'UNITED KINGDOM', code: 'VWG-CT01', lat: 51.5074, lng: -0.1278,
        contacts: [{ name: 'Building Manager', role: 'Weekdays', phone: '020 0000 0001' }] },
    ];
    const monday = startOfWeek(new Date());
    const patterns = [['07:00', '19:00'], ['19:00', '07:00'], ['08:00', '16:00']];
    db.staff.forEach((s, i) => {
      if (i < 1) return;
      for (let d = 0; d < 14; d++) {
        if ((d + i) % 3 === 0) continue;
        const date = ymd(addDays(monday, d));
        const [start, end] = patterns[(i + d) % patterns.length];
        db.shifts.push({ id: uid(), staffId: s.id, siteId: db.sites[i % db.sites.length].id, date, start, end, notes: '', status: d < 7 ? 'confirmed' : (d % 2 ? 'confirmed' : 'pending') });
      }
    });
    // Jack also gets a shift today so the demo login has something to clock into.
    db.shifts.push({ id: uid(), staffId: db.staff[0].id, siteId: db.sites[0].id, date: ymd(new Date()), start: '07:00', end: '19:00', notes: '', status: 'confirmed' });
    [2, 4, 9].forEach((d, k) => db.shifts.push({ id: uid(), staffId: null, siteId: db.sites[k % db.sites.length].id, date: ymd(addDays(monday, d)), start: k === 1 ? '19:00' : '07:00', end: k === 1 ? '07:00' : '19:00', notes: 'Cover needed', status: 'offered' }));
    const now = new Date().toISOString();
    db.training = defaultTraining(); db.trainingVersion = 3;
    const [ng, hr, ct] = db.sites;
    db.documents = [
      { id: uid(), title: 'Code of Conduct', scope: 'company', refId: null, requireSign: true, date: now, body: 'All staff must act with honesty, integrity and professionalism.\n\n1. Treat customers, visitors and colleagues with respect.\n2. Follow all lawful instructions from supervisors.\n3. Never consume alcohol or drugs before or during a shift.\n4. Keep all site information confidential.' },
      { id: uid(), title: 'Uniform & Appearance', scope: 'company', refId: null, requireSign: false, date: now, body: 'Full company uniform must be worn on every shift, including your ID badge and hi-vis where required. Uniform must be clean and in good repair.' },
      { id: uid(), title: 'Emergency Procedures', scope: 'company', refId: null, requireSign: true, date: now, body: `In an emergency:\n\n1. Make yourself safe.\n2. Call ${CONFIG.emergencyPhone}.\n3. Inform the site control room.\n4. Record everything in the Occurrence Log as soon as it is safe to do so.` },
      { id: uid(), title: 'Customer Service Standards', scope: 'customer', refId: ng.customer, requireSign: false, date: now, body: 'Greet every driver and visitor. Check paperwork against the delivery schedule before opening any gate.' },
      { id: uid(), title: 'Assignment Instructions', scope: 'site', refId: ng.id, requireSign: true, date: now, body: 'Patrol the perimeter every 2 hours, scanning each checkpoint QR code. Gate 2 is locked from 22:00 to 06:00. All vehicles must be logged on the sign-on register.' },
      { id: uid(), title: 'Site Map', scope: 'site', refId: hr.id, requireSign: false, date: now, body: 'Gatehouse at the main entrance on Harbour Road. Service yard behind Units 3–6. Fire assembly point: car park row A.' },
      { id: uid(), title: 'Reception Camera Systems', scope: 'site', refId: ct.id, requireSign: false, date: now, body: 'CCTV monitors are at the reception desk. Recording is retained for 30 days. Only the building manager may export footage.' },
    ];
    db.messages.push({ id: uid(), staffId: db.staff[1].id, thread: 'all', text: `Morning team 👋 Welcome to the new ${CONFIG.shortName} app. Please check your shifts for the next two weeks.`, time: now });
    save();
  }

  // ---------- Selectors ----------
  const me = () => db.staff.find((s) => s.id === db.session);
  const staffById = (id) => db.staff.find((s) => s.id === id);
  const siteById = (id) => db.sites.find((s) => s.id === id);
  const openEntry = (staffId) => db.entries.find((e) => e.staffId === staffId && !e.clockOut);
  const onBreak = (e) => e && e.breaks.some((b) => !b.end);
  function entryWorkedMs(e, now = Date.now()) {
    let ms = (e.clockOut ? new Date(e.clockOut).getTime() : now) - new Date(e.clockIn).getTime();
    for (const b of e.breaks) ms -= (b.end ? new Date(b.end).getTime() : now) - new Date(b.start).getTime();
    return Math.max(0, ms);
  }
  const entryBreakMs = (e, now = Date.now()) => e.breaks.reduce((t, b) => t + ((b.end ? new Date(b.end).getTime() : now) - new Date(b.start).getTime()), 0);
  const workedBetween = (staffId, from, to) => db.entries.filter((e) => e.staffId === staffId && new Date(e.clockIn) >= from && new Date(e.clockIn) < to).reduce((t, e) => t + entryWorkedMs(e), 0);
  const byStart = (a, b) => (a.date + a.start).localeCompare(b.date + b.start);
  const weekRange = () => { const from = addDays(startOfWeek(new Date()), ui.weekOffset * 7); return [from, addDays(from, 7)]; };
  const inWeek = (s) => { const [from, to] = weekRange(); return s.date >= ymd(from) && s.date < ymd(to); };
  function lastWelfare(staffId) {
    return db.welfare.filter((w) => w.staffId === staffId).sort((a, b) => b.time.localeCompare(a.time))[0];
  }
  function welfareDue(staffId) {
    const e = openEntry(staffId);
    if (!e) return false;
    const last = lastWelfare(staffId);
    const since = Math.max(new Date(e.clockIn).getTime(), last ? new Date(last.time).getTime() : 0);
    return Date.now() - since > CONFIG.welfareMinutes * 60000;
  }

  // ---------- UI state ----------
  const ui = { route: CONFIG.startPage, params: {}, stack: [], drawer: false, slide: 0, weekOffset: 0, tsRange: 'week', adminTab: 'live', showPw: false, supportTyping: false, leaveMonth: 0, formQ: '', docTab: 'site', docQ: '', msgQ: '', regDay: null, regSite: null };
  let ticker = null;
  let scanStop = null;

  function go(route, params = {}, push = true) {
    if (push) ui.stack.push({ route: ui.route, params: ui.params });
    else ui.stack = [];
    ui.route = route; ui.params = params; ui.drawer = false;
    render(); window.scrollTo(0, 0);
  }
  function back() {
    const prev = ui.stack.pop() || { route: CONFIG.startPage, params: {} };
    ui.route = prev.route; ui.params = prev.params; render(); window.scrollTo(0, 0);
  }
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2600);
  }
  function openSheet(html, onSubmit) {
    const root = $('#sheet-root');
    root.innerHTML = `<div class="sheet-backdrop"><div class="sheet" role="dialog" aria-modal="true"><div class="sheet-grip"></div>${html}</div></div>`;
    const bd = root.firstElementChild;
    bd.addEventListener('click', (e) => { if (e.target === bd || e.target.closest('[data-dismiss]')) closeSheet(); });
    const form = root.querySelector('form');
    if (form && onSubmit) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const data = Object.fromEntries(new FormData(form).entries());
        form.querySelectorAll('input[type=checkbox]').forEach((c) => { data[c.name] = c.checked; });
        const err = await onSubmit(data, form);
        if (err) { const el = form.querySelector('.error'); if (el) el.textContent = err; return; }
        closeSheet();
      });
    }
    return root;
  }
  function closeSheet() {
    if (scanStop) { scanStop(); scanStop = null; }
    $('#sheet-root').innerHTML = '';
    if (CLOUD && cloud.renderWanted) { cloud.renderWanted = false; setTimeout(requestRender); }
  }

  // ---------- Chrome ----------
  function topbar(title, { left = 'menu', right = '' } = {}) {
    const l = left === 'back'
      ? `<button class="tb-btn" data-action="back">${ic(I.back, 24)}Back</button>`
      : `<button class="tb-btn tb-menu" data-action="open-drawer" aria-label="Menu">${ic(I.menu, 26)}${me() && attention().total ? '<span class="menu-dot"></span>' : ''}</button>`;
    return `<header class="topbar"><div class="topbar-inner">${l}<h1${title.length > 22 ? ' style="font-size:16px"' : ''}>${esc(title)}</h1><div class="tb-right">${right}</div></div></header>`;
  }
  const refreshBtn = `<button class="tb-btn" data-action="refresh" aria-label="Refresh">${ic(I.refresh, 24, 2.4)}</button>`;
  function weekNav() {
    const [from] = weekRange(); const to = addDays(from, 6);
    return `<div class="weeknav"><button class="arrow" data-action="week-prev" aria-label="Previous week">${ic(I.left, 26, 2.6)}</button>
      <div class="week-pill">${MON[from.getMonth()]} ${pad(from.getDate())} - ${MON[to.getMonth()]} ${pad(to.getDate())}</div>
      <button class="arrow" data-action="week-next" aria-label="Next week">${ic(I.right, 26, 2.6)}</button></div>`;
  }
  const statusPill = (s) => `<span class="status st-${slug(s)}">${esc(cap(s))}</span>`;
  function avatarImg(s) { return s.photo ? `<img src="${s.photo}" alt="">` : DEFAULT_AVATAR; }
  function avatar(s) { return `<div class="avatar" style="background:${s.color}">${s.photo ? `<img src="${s.photo}" alt="">` : initials(s.name)}</div>`; }

  const MENU = [
    ['sos', 'SOS & Emergency'], ['occurrence', 'Occurrence Log'], ['shifts', 'My Shifts'], ['offered', 'Offered Shifts'],
    ['leave', 'Submit Leave'], ['forms', 'Incident / Forms'], ['docs', 'Document Library'], ['messages', 'Team Message'],
    ['register', 'Electronic Sign On Register'], ['welfare', 'Welfare Check'], ['support', 'VWG Support'],
    ['profile', 'My Profile'], ['training', 'Training Module'], ['home', 'Dashboard'], ['timesheet', 'My Timesheet'], ['recces', 'Route Recce'],
  ];
  // Job-only people (a supplier's driver on one task) get operator and driver functions only.
  const JOB_ONLY_HIDDEN = ['offered', 'leave', 'timesheet'];
  function drawer() {
    const u = me(); const e = openEntry(u.id);
    return `<div class="drawer-wrap"><div class="drawer-inner">
      <div class="drawer-shade" data-action="close-drawer"></div>
      <button class="drawer-close" data-action="close-drawer" aria-label="Close menu">${ic(I.menu, 26)}</button>
      <nav class="drawer">
        <div class="drawer-head backdrop-art">
          <div class="avatar-wrap">
            <div class="avatar-big">${avatarImg(u)}</div>
            <label class="cam" aria-label="Change photo">${ic(I.camera, 18)}<input type="file" accept="image/*" id="photo-input" hidden></label>
          </div>
          <div class="head-btns">
            <button class="btn-gold-sq ${e ? 'live' : ''}" data-action="${e ? 'clock-out' : 'clock-in'}">${e ? 'CLOCK OUT' : 'CLOCK IN'}</button>
            <button class="btn-gold-sq" data-action="scan">QR / NFC</button>
          </div>
          <div class="head-status" id="head-status">${e ? `On shift · <span id="drawer-elapsed">${fmtClock(entryWorkedMs(e))}</span>` : esc(u.name)}</div>
        </div>
        <div class="menu">
          ${MENU.filter(([r]) => !(u.jobOnly && JOB_ONLY_HIDDEN.includes(r))).map(([r, label]) => `<button class="menu-item ${ui.route === r ? 'on' : ''}" data-nav="${r}"><span>${label}${dot(attention()[DOT_FOR[r]] || 0)}</span><span class="chev" style="flex:0">${ic(I.right, 22)}</span></button>`).join('')}
          ${db.sites.some((x) => (x.movements || []).length) ? `<button class="menu-item ${ui.route === 'runsheet' ? 'on' : ''}" data-nav="runsheet"><span>Run Sheet</span><span class="chev" style="flex:0">${ic(I.right, 22)}</span></button>` : ''}
          ${CLOUD ? `<button class="menu-item ${ui.route === 'briefs' ? 'on' : ''}" data-nav="briefs"><span>Intel Briefs${dot(attention().briefs)}</span><span class="chev" style="flex:0">${ic(I.right, 22)}</span></button>` : ''}
          ${u.isAdmin ? `<button class="menu-item ${ui.route === 'admin' ? 'on' : ''}" data-nav="admin"><span>Admin Dashboard</span><span class="chev" style="flex:0">${ic(I.right, 22)}</span></button>` : ''}
          <button class="menu-item danger" data-action="logout"><span>Sign Out</span></button>
        </div>
        <div class="menu-version">${CONFIG.version} - ${esc(CONFIG.region)} · build ${BUILD}<br>${COPYRIGHT}</div>
      </nav>
    </div></div>`;
  }

  // ---------- Pre-login screens ----------
  function viewOnboarding() {
    const last = ui.slide === SLIDES.length - 1;
    return `<div class="onboard backdrop-art">
      <div class="onboard-top"><button class="skip" data-action="finish-onboard">Skip</button></div>
      <div class="slides" id="slides"><div class="slides-track" style="transform:translateX(-${ui.slide * 100}%)">
        ${SLIDES.map((s, i) => `<div class="slide">${i === 0 ? logoImg(210) : `<div class="slide-art">${ic(s.icon, 76, 1.6)}</div>`}<h2 style="margin-top:${i === 0 ? 34 : 0}px">${s.title}</h2><p>${s.text}</p></div>`).join('')}
      </div></div>
      <div class="dots">${SLIDES.map((_, i) => `<span class="dot ${i === ui.slide ? 'on' : ''}"></span>`).join('')}</div>
      <button class="btn-pill" data-action="${last ? 'finish-onboard' : 'next-slide'}">${last ? 'Get Started' : 'Next'}</button>
    </div>`;
  }

  function viewLogin() {
    return `<div class="login backdrop-art">
      ${logoImg(230)}
      <h1>Welcome to ${esc(CONFIG.company)}</h1>
      <p class="lead">Sign in below to get started</p>
      <form id="login-form" autocomplete="on">
        <label class="pill-input">${ic(I.mail, 26, 1.4)}<input id="email" name="email" type="email" placeholder="Email Address" autocomplete="username" autocapitalize="off" required></label>
        <label class="pill-input">${ic(I.lock, 24, 1.5)}<input id="password" name="password" type="${ui.showPw ? 'text' : 'password'}" placeholder="Password" autocomplete="current-password" required>
          <button type="button" class="eye" data-action="toggle-pw" aria-label="Show password">${ic(ui.showPw ? I.eye : I.eyeOff, 24, 1.8)}</button></label>
        <div class="error" id="login-error"></div>
        <button class="btn-pill" type="submit">Sign In</button>
      </form>
      <button class="forgot" data-action="forgot">Forgot Password</button>
      <div class="or">OR</div>
      <button class="btn-pill" data-action="domain-login">Log In with Domain</button>
      <div class="version">${CONFIG.version}</div><div class="version copyright">${COPYRIGHT}</div>
      ${CLOUD ? '' : `<div class="demo-hint">Demo: <b>jack@${CONFIG.domain}</b> (admin) or <b>emma@${CONFIG.domain}</b> · password <b>Password1</b></div>`}
    </div>`;
  }

  // ---------- Home ----------
  function viewHome() {
    const u = me(); const e = openEntry(u.id); const now = new Date();
    const today = db.shifts.filter((s) => s.staffId === u.id && s.date === ymd(now)).sort(byStart)[0];
    const next = db.shifts.filter((s) => s.staffId === u.id && s.date >= ymd(now)).sort(byStart).slice(0, 3);
    const wk = startOfWeek(now);
    const offered = db.shifts.filter((s) => s.status === 'offered' && s.date >= ymd(now)).length;
    const due = welfareDue(u.id);
    const status = (!e ? 'Clocked out' : onBreak(e) ? 'On break' : `On shift${e.siteId ? ' · ' + esc(siteById(e.siteId)?.name || '') : ''}`) + (e && CLOUD ? ` · <span class="loc-on">📍 Location ${tracking() ? 'on' : 'starting…'}</span>` : '');
    const att = attention();
    const tile = (r, icon, label) => `<button class="tile" data-nav="${r}"><span class="ti">${ic(icon, 22)}${att[DOT_FOR[r]] ? '<span class="tile-dot"></span>' : ''}</span>${label}</button>`;
    return topbar('Dashboard') + `<div class="page">
      <div class="dash-hero backdrop-art">
        <div class="dash-time" id="live-time">${fmtTime(now)}</div>
        <div class="dash-date">${DAYS[now.getDay()]} - ${dmy(now)}</div>
        <div class="dash-status"><span class="dot-live" style="background:${e ? '#1f9d63' : '#9ca3af'}"></span>${status}${e ? ` · <b id="elapsed">${fmtClock(entryWorkedMs(e))}</b>` : ''}</div>
        <div class="head-btns" style="margin-top:18px">
          ${e ? `<button class="btn-gold-sq" data-action="${onBreak(e) ? 'break-end' : 'break-start'}">${onBreak(e) ? 'END BREAK' : 'BREAK'}</button><button class="btn-gold-sq live" data-action="clock-out">CLOCK OUT</button>`
            : '<button class="btn-gold-sq" data-action="clock-in">CLOCK IN</button>'}
          <button class="btn-gold-sq" data-action="scan">QR / NFC</button>
        </div>
      </div>
      <div class="pad">
        ${(() => { // clock-on prompt from 30 minutes before a rostered shift until it ends
          if (e) return '';
          const soon = db.shifts.filter((x) => x.staffId === u.id && x.date === ymd(now) && x.status !== 'cancelled')
            .find((x) => { const st = shiftStart(x); return now >= st - 30 * 60000 && now < shiftEnd(x); });
          return soon ? `<div class="card clock-prompt"><b>${now >= shiftStart(soon) ? 'Your shift has started' : (soon.timesTbc ? 'Your shift is planned for ' : 'Your shift starts at ') + esc(soon.start) + (soon.timesTbc ? ' (TBC)' : '')}</b>
            <div class="small">${esc(siteById(soon.siteId)?.customer || siteById(soon.siteId)?.name || '')} · clock on now</div>
            <button class="btn btn-red btn-block" style="margin-top:10px" data-action="clock-in" data-id="${soon.id}">CLOCK IN</button></div>` : '';
        })()}
        ${due ? `<button class="card" data-nav="welfare" style="width:100%;text-align:left;border-left:5px solid var(--amber)"><b>Welfare check due</b><div class="small muted">Tap to confirm you are OK</div></button>` : ''}
        <div class="stats">
          <div class="stat"><b>${hours(workedBetween(u.id, wk, addDays(wk, 7))).toFixed(1)}</b><span>Hours this week</span></div>
          <div class="stat"><b>${db.shifts.filter((s) => s.staffId === u.id && s.date >= ymd(wk) && s.date < ymd(addDays(wk, 7))).length}</b><span>Shifts this week</span></div>
          ${u.jobOnly ? `<div class="stat"><b>${legsFor(ymd(now)).length}</b><span>Movements today</span></div>` : `<div class="stat"><b>${offered}</b><span>Offered shifts</span></div>`}
        </div>
        ${today ? `<div class="small muted" style="margin:4px 4px 6px">TODAY</div>${shiftCard(today)}` : ''}
        ${legsFor(ymd(now)).length ? `<button class="card" data-nav="runsheet" style="width:100%;text-align:left;border-left:5px solid var(--gold)"><b>Today's run sheet</b><div class="small muted">${legsFor(ymd(now)).length} movement(s) · tap for navigation</div></button>` : ''}
        <div class="tiles" style="padding:0 0 12px">
          ${tile('shifts', I.cal, 'My Shifts')}${tile('occurrence', I.log, 'Occurrence Log')}${tile('forms', I.shield, 'Incident / Forms')}
          ${tile('messages', I.chat, 'Team Message')}${tile('welfare', I.heart, 'Welfare Check')}${tile('register', I.user, 'Sign On Register')}
          <button class="tile tile-sos" data-nav="sos"><span class="ti">SOS</span>SOS &amp; Emergency</button>${tile('recces', I.pin, 'Route Recce')}<button class="tile" data-action="em-here"><span class="ti">${ic(I.plus, 22)}</span>A&amp;E / Police</button>
        </div>
        <div class="small muted" style="margin:4px 4px 6px">UPCOMING</div>
        ${next.length ? next.map(shiftCard).join('') : `<div class="empty">${u.jobOnly ? 'Your task appears here 24 hours before it starts.' : 'No upcoming shifts'}</div>`}
      </div></div>`;
  }

  // ---------- Shifts ----------
  const ROLE_NAMES = { TL: 'Team leader', CPO: 'CPO', SDD: 'Driver', RST: 'Residence team', Medic: 'Medic', Ops: 'Operations' };
  const shiftTimes = (s) => (s.timesTbc ? `${s.start} - ${s.end} (TBC) · times confirmed daily by the TL` : `${s.start} - ${s.end}`);
  function shiftCard(s) {
    const site = siteById(s.siteId) || {};
    return `<button class="shift-card" data-nav="shift" data-id="${s.id}">
      <div class="body">
        <div class="d">${dayTitle(s.date)}${s.role ? ` · ${esc(ROLE_NAMES[s.role] || s.role)}` : ''}</div>
        <div class="t">${shiftTimes(s)}</div>
        <div class="l">Customer : ${esc(site.customer || '-')}</div>
        <div class="l">Site : ${esc(site.name || '-')}</div>
        <div class="s">Status : ${statusPill(s.status)}</div>
      </div><span class="chev">${ic(I.right, 28, 1.6)}</span></button>`;
  }

  function viewShifts() {
    const list = db.shifts.filter((s) => s.staffId === db.session && inWeek(s)).sort(byStart);
    return topbar('My Shifts') + weekNav() + `<div class="page">${list.length ? `<div class="pad">${list.map(shiftCard).join('')}</div>` : '<div class="empty-state">No Shifts scheduled this week.</div>'}</div>`;
  }

  function viewOffered() {
    const list = db.shifts.filter((s) => s.status === 'offered' && !s.staffId && inWeek(s)).sort(byStart);
    return topbar('Offered Shifts', { right: refreshBtn }) + weekNav() + `<div class="page white">${list.length ? `<div class="pad">${list.map(shiftCard).join('')}</div>` : '<div class="empty-state">No Offered Shifts available right now.</div>'}</div>`;
  }

  function viewShift() {
    const s = db.shifts.find((x) => x.id === ui.params.id);
    if (!s) return topbar('My Roster Detail', { left: 'back' }) + '<div class="page white"><div class="empty-state">This shift is no longer available.</div></div>';
    const site = siteById(s.siteId) || {};
    const u = me();
    const isMine = s.staffId === u.id;
    const isToday = s.date === ymd(new Date());
    const e = openEntry(u.id);
    const q = encodeURIComponent([site.address, site.city, site.region, site.country].filter(Boolean).join(', '));
    let actions = '';
    if (s.status === 'offered' && !s.staffId) actions = `<button class="btn btn-gold btn-block" data-action="accept-shift" data-id="${s.id}">Accept Shift</button>`;
    else if (isMine && isToday && !e) actions = `<button class="btn btn-gold btn-block" data-action="clock-in" data-id="${s.id}">Clock In to this Shift</button>`;
    else if (isMine && e && e.shiftId === s.id) actions = `<button class="btn btn-red btn-block" data-action="clock-out">Clock Out</button>`;
    if (isMine && s.date >= ymd(new Date()) && !(e && e.shiftId === s.id) && !u.jobOnly) actions += `<button class="btn btn-ghost btn-block" data-action="release-shift" data-id="${s.id}" style="margin-top:10px">Offer Shift for Cover</button>`;
    if (u.isAdmin) actions += `<button class="btn btn-gold btn-block" data-action="shift-edit" data-id="${s.id}" style="margin-top:10px">Edit times</button>`;
    return topbar(isMine || s.staffId ? 'My Roster Detail' : 'Offered Shift', { left: 'back' }) + `<div class="page white">
      <div class="section"><div class="body">
        <div class="d">${dayTitle(s.date)}${s.role ? ` · ${esc(ROLE_NAMES[s.role] || s.role)}` : ''}</div>
        <div class="d">${shiftTimes(s)}</div>
        <div class="l">Customer : ${esc(site.customer || '-')}</div>
        <div class="l">Site : ${esc(site.name || '-')}</div>
        <div class="l" style="margin-top:10px">Status : ${statusPill(s.status)}</div>
      </div></div>
      <div class="section"><div class="body"><h3>Notes</h3><p>${esc(s.notes || '-')}</p></div></div>
      ${(site.movements || []).some((m) => m.date === s.date) ? `<button class="section" data-nav="runsheet" data-id="${esc(s.date)}"><div class="body"><h3>Run sheet</h3><p>${(site.movements || []).filter((m) => m.date === s.date).length} movement(s) planned for this day</p></div><span class="chev">${ic(I.right, 28, 1.6)}</span></button>` : ''}
      <a class="section" href="https://www.google.com/maps/search/?api=1&query=${q}" target="_blank" rel="noopener"><div class="body">
        <h3>Open in Maps</h3>
        <p>Address : ${esc(site.address || '-')}</p><p>City : ${esc(site.city || '-')}</p><p>State : ${esc(site.region || '-')}</p><p>Country : ${esc(site.country || '-')}</p>
      </div><span class="chev">${ic(I.right, 28, 1.6)}</span></a>
      <button class="section" data-action="contacts" data-id="${site.id || ''}"><div class="body"><h3>View Contacts</h3><p>Check Available Contacts</p></div><span class="chev">${ic(I.right, 28, 1.6)}</span></button>
      ${actions ? `<div class="pad" style="padding-top:18px">${actions}</div>` : ''}
    </div>`;
  }

  // ---------- Occurrence log ----------
  function viewOccurrence() {
    const list = db.occurrences.slice().sort((a, b) => b.time.localeCompare(a.time)).slice(0, 100);
    return topbar('Occurrence Log', { right: `<button class="tb-btn" data-action="occ-new" aria-label="Add entry">${ic(I.plus, 26)}</button>` }) + `<div class="page"><div class="pad">
      <button class="btn btn-gold btn-block" data-action="occ-new" style="margin-bottom:12px">${ic(I.plus, 18)}New Entry</button>
      ${list.length ? `<div class="card">${list.map((o) => { const s = staffById(o.staffId); const site = siteById(o.siteId); return `<div class="item"><div class="item-main"><div class="item-title">${esc(o.text)}</div><div class="item-sub">${fmtStamp(o.time)} · ${esc(s?.name || 'Unknown')}${site ? ' · ' + esc(site.name) : ''}</div></div>${o.kind !== 'note' ? `<span class="status st-${o.kind === 'checkpoint' ? 'offered' : 'low'}">${cap(o.kind)}</span>` : ''}</div>`; }).join('')}</div>` : '<div class="empty">No entries yet.</div>'}
    </div></div>`;
  }
  function addOccurrence(text, kind = 'note', siteId = null) {
    const e = openEntry(db.session);
    db.occurrences.push({ id: uid(), staffId: db.session, siteId: siteId || e?.siteId || null, time: new Date().toISOString(), text, kind });
  }

  // ---------- Leave ----------
  const leaveDays = (l) => Math.round((parseYmd(l.to) - parseYmd(l.from)) / 86400000) + 1;
  function leaveBalance(u) {
    const year = String(new Date().getFullYear());
    const used = db.leave.filter((l) => l.staffId === u.id && l.status === 'approved' && /annual/i.test(l.type) && l.from.startsWith(year)).reduce((t, l) => t + leaveDays(l), 0);
    return (u.leaveAllowance || 0) - used;
  }
  function viewLeave() {
    const u = me();
    const base = new Date(); base.setDate(1); base.setMonth(base.getMonth() + ui.leaveMonth);
    const y = base.getFullYear(); const m = base.getMonth();
    const lead = (new Date(y, m, 1).getDay() + 6) % 7;
    const count = new Date(y, m + 1, 0).getDate();
    const mine = db.leave.filter((l) => l.staffId === u.id && l.status !== 'declined');
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push('<div class="cal-cell"></div>');
    for (let d = 1; d <= count; d++) {
      const key = ymd(new Date(y, m, d));
      const l = mine.find((x) => key >= x.from && key <= x.to);
      const cls = l ? (l.status === 'approved' ? 'lv-approved' : 'lv-pending') : '';
      cells.push(`<button class="cal-cell" data-action="leave-day" data-date="${key}"><span class="cal-num ${cls} ${key === ymd(new Date()) ? 'today' : ''}">${d}</span></button>`);
    }
    while (cells.length % 7) cells.push('<div class="cal-cell"></div>');
    const rows = [];
    for (let i = 0; i < cells.length; i += 7) rows.push(`<div class="cal-row">${cells.slice(i, i + 7).join('')}</div>`);
    const list = db.leave.filter((l) => l.staffId === u.id).sort((a, b) => b.from.localeCompare(a.from));
    return topbar('Submit Leave', { right: refreshBtn }) + `<div class="page white">
      <div class="cal-head"><button data-action="month-prev">Previous</button><b>${MON[m].toUpperCase()} ${y}</b><button data-action="month-next">Next</button></div>
      <div class="cal-dow">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => `<span>${d}</span>`).join('')}</div>
      ${rows.join('')}
      <div class="legend">
        <h3>Draft / For Approval</h3><div class="lg"><span class="lg-dot"></span>Leave</div>
        <h3>Approved</h3><div class="lg"><span class="lg-dot filled"></span>Leave</div>
        <h3>Fixed Leave Balance</h3><div class="lg">${leaveBalance(u).toFixed(2)} Days</div>
      </div>
      <p class="small muted" style="margin:14px 16px 0">Tap a date to request leave.</p>
      ${list.length ? `<div class="pad" style="padding-top:0"><h3 style="margin:6px 4px">My Requests</h3><div class="card">${list.map((l) => leaveRow(l)).join('')}</div></div>` : ''}
    </div>`;
  }
  function leaveRow(l, admin = false) {
    const who = admin ? staffById(l.staffId) : null;
    const days = leaveDays(l);
    return `<div class="item"><div class="item-main"><div class="item-title">${who ? esc(who.name) + ' · ' : ''}${esc(l.type)} · ${days} day${days > 1 ? 's' : ''}</div>
      <div class="item-sub">${dmy(parseYmd(l.from))} - ${dmy(parseYmd(l.to))}${l.reason ? ' · ' + esc(l.reason) : ''}</div></div>
      ${admin && l.status === 'pending' ? approveBtns('leave', l.id) : statusPill(l.status)}</div>`;
  }
  const approveBtns = (kind, id) => `<div class="row" style="flex:0 0 auto;gap:6px"><button class="btn btn-green btn-sm" data-action="${kind}-approve" data-id="${id}">✓</button><button class="btn btn-red btn-sm" data-action="${kind}-decline" data-id="${id}">✕</button></div>`;
  function sheetLeave(date) {
    const existing = db.leave.find((l) => l.staffId === db.session && l.status !== 'declined' && date >= l.from && date <= l.to);
    if (existing) {
      openSheet(`<h2>${esc(existing.type)}</h2>
        <p style="margin-top:0">${dmy(parseYmd(existing.from))} - ${dmy(parseYmd(existing.to))} · ${leaveDays(existing)} day(s)</p>
        <p>Status : ${statusPill(existing.status)}</p>${existing.reason ? `<p class="muted">${esc(existing.reason)}</p>` : ''}
        ${existing.status === 'pending' ? `<button class="btn btn-red btn-block" data-action="leave-cancel" data-id="${existing.id}">Cancel Request</button>` : ''}
        <button class="btn btn-ghost btn-block" data-dismiss style="margin-top:10px">Close</button>`);
      return;
    }
    openSheet(`<h2>Request Leave</h2><form class="form">
      <div class="field"><label>Leave type</label><select class="input" name="type"><option>Annual Leave</option><option>Sick Leave</option><option>Compassionate Leave</option><option>Unpaid Leave</option><option>Training</option><option>Unavailability</option></select></div>
      <div class="row"><div class="field"><label>From</label><input class="input" type="date" name="from" value="${date}" required></div>
      <div class="field"><label>To</label><input class="input" type="date" name="to" value="${date}" required></div></div>
      <div class="field"><label>Reason</label><textarea class="input" name="reason" placeholder="Optional"></textarea></div>
      <div class="error"></div><button class="btn btn-gold btn-block" type="submit">Submit Leave</button></form>`, (d) => {
      if (d.to < d.from) return 'End date is before start date';
      if (db.leave.some((l) => l.staffId === db.session && l.status !== 'declined' && d.from <= l.to && d.to >= l.from)) return 'You already have leave booked on those dates';
      db.leave.push({ id: uid(), staffId: db.session, type: d.type, from: d.from, to: d.to, reason: d.reason.trim(), status: 'pending', created: new Date().toISOString() });
      save(); render(); toast('Leave request submitted');
    });
  }

  // ---------- Forms ----------
  const formRef = (i) => i.ref || 'F' + String(db.incidents.indexOf(i) + 1).padStart(5, '0');
  function viewForms() {
    const u = me(); const q = ui.formQ.trim().toLowerCase();
    const list = db.incidents.filter((i) => u.isAdmin || i.staffId === u.id)
      .filter((i) => { if (!q) return true; const site = siteById(i.siteId) || {}; return [i.form, i.title, formRef(i), site.name, site.customer, site.city, site.address].join(' ').toLowerCase().includes(q); })
      .sort((a, b) => b.time.localeCompare(a.time));
    return topbar('Incident / Forms', { right: `<button class="tb-btn" data-action="form-pick">Add</button>` }) + `<div class="page white">
      <div class="searchbar">${ic(I.search, 22)}<input id="form-q" placeholder="Location, Site, ID, or Form Name" value="${esc(ui.formQ)}" autocomplete="off"></div>
      <div id="form-list">${list.map((i) => incidentSection(i, u.isAdmin)).join('')}</div>
    </div>`;
  }
  function incidentSection(i, admin) {
    const site = siteById(i.siteId); const who = staffById(i.staffId);
    return `<div class="section"><div class="body">
      <h3>${esc(i.form)}</h3><p>${esc(i.title)}</p>
      <p class="l">ID : ${formRef(i)} · ${fmtStamp(i.time)}</p>
      <p class="l">Site : ${esc(site?.name || '-')}${admin && who ? ` · ${esc(who.name)}` : ''}</p>
      <p class="l">${esc(i.details)}</p>
      <p class="l" style="margin-top:8px">Status : ${statusPill(i.status)} <span class="small muted">${esc(cap(i.severity))} priority</span></p>
    </div>${admin && i.status === 'open' ? `<button class="btn btn-green btn-sm" data-action="incident-resolve" data-id="${i.id}">Resolve</button>` : ''}</div>`;
  }
  function incidentRow(i, admin = false) {
    const site = siteById(i.siteId); const who = admin ? staffById(i.staffId) : null;
    return `<div class="item"><div class="item-main"><div class="item-title">${formRef(i)} · ${esc(i.form)} · ${esc(i.title)}</div>
      <div class="item-sub">${fmtStamp(i.time)}${site ? ' · ' + esc(site.name) : ''}${who ? ' · ' + esc(who.name) : ''} · ${esc(cap(i.severity))} priority</div>
      <div class="small" style="margin-top:4px">${esc(i.details)}</div></div>
      ${admin && i.status === 'open' ? `<button class="btn btn-green btn-sm" data-action="incident-resolve" data-id="${i.id}">Resolve</button>` : statusPill(i.status)}</div>`;
  }
  const siteOptions = (sel) => `<option value="">— None —</option>` + db.sites.map((s) => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
  function sheetFormPick() {
    openSheet(`<h2>Select Form</h2>${FORM_TYPES.map((t) => `<button class="menu-item" data-action="form-new" data-type="${esc(t)}"><span>${esc(t)}</span><span class="chev" style="flex:0">${ic(I.right, 22)}</span></button>`).join('')}
      <button class="btn btn-ghost btn-block" data-dismiss style="margin-top:14px">Cancel</button>`);
  }
  function sheetForm(type) {
    const e = openEntry(db.session);
    const now = new Date();
    openSheet(`<h2>${esc(type)}</h2><form class="form">
      <div class="field"><label>Site</label><select class="input" name="siteId">${siteOptions(e?.siteId)}</select></div>
      <div class="row"><div class="field"><label>Date</label><input class="input" type="date" name="date" value="${ymd(now)}" required></div>
      <div class="field"><label>Time</label><input class="input" type="time" name="time" value="${fmtTime(now)}" required></div></div>
      <div class="field"><label>Title</label><input class="input" name="title" required placeholder="Short summary"></div>
      <div class="field"><label>Priority</label><select class="input" name="severity"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></div>
      <div class="field"><label>Details</label><textarea class="input" name="details" required placeholder="What happened, who was involved, action taken"></textarea></div>
      <div class="error"></div><button class="btn btn-gold btn-block" type="submit">Submit</button></form>`, (d) => {
      const time = new Date(`${d.date}T${d.time}`).toISOString();
      const ref = 'F' + String(db.incidents.length + 1).padStart(5, '0');
      db.incidents.push({ id: uid(), ref, staffId: db.session, form: type, siteId: d.siteId || null, time, title: d.title.trim(), severity: d.severity, details: d.details.trim(), status: 'open' });
      addOccurrence(`${type} ${ref} submitted: ${d.title.trim()}`, 'form', d.siteId || null);
      save(); render(); toast(`${type} ${ref} submitted`);
    });
  }

  // ---------- Documents ----------
  const DOC_TABS = [['shift', 'Shift Docs'], ['company', 'Company'], ['customer', 'Customer'], ['site', 'Site']];
  function docHeading(d) {
    if (d.scope === 'site') return siteById(d.refId)?.name || 'Site';
    if (d.scope === 'customer') return d.refId || 'Customer';
    return CONFIG.company;
  }
  const docSigned = (d) => db.docReads.some((r) => r.docId === d.id && r.staffId === db.session);
  const docStatus = (d) => !d.requireSign ? 'View Only' : docSigned(d) ? 'Signed' : 'Signature Required';
  function docsForTab(tab) {
    if (tab !== 'shift') return db.documents.filter((d) => d.scope === tab);
    // Shift docs: documents for the sites and customers of my shifts from today onwards.
    const today = ymd(new Date());
    const sites = new Set(db.shifts.filter((s) => s.staffId === db.session && s.date >= today).map((s) => s.siteId));
    const customers = new Set([...sites].map((id) => siteById(id)?.customer).filter(Boolean));
    return db.documents.filter((d) => (d.scope === 'site' && sites.has(d.refId)) || (d.scope === 'customer' && customers.has(d.refId)));
  }
  function viewDocs() {
    const u = me(); const q = ui.docQ.trim().toLowerCase();
    const list = docsForTab(ui.docTab).filter((d) => !q || [d.title, docHeading(d), d.body].join(' ').toLowerCase().includes(q));
    return topbar('Document Library', { right: u.isAdmin ? `<button class="tb-btn" data-action="doc-new">Add</button>` : '' }) + `<div class="page white">
      <div class="tabs">${DOC_TABS.map(([k, label]) => `<button class="${ui.docTab === k ? 'on' : ''}" data-doctab="${k}">${label}</button>`).join('')}</div>
      <div class="pad" style="padding-bottom:4px"><input class="keyword" id="doc-q" placeholder="Enter Keyword here..." value="${esc(ui.docQ)}" autocomplete="off"></div>
      <div id="doc-list">${list.length ? list.map((d) => `<button class="section" data-nav="doc" data-id="${d.id}"><div class="body">
        <h3 style="margin:10px 0 12px">${esc(docHeading(d))}</h3><p style="font-size:17px">${esc(d.title)}${u.isAdmin && d.audience && d.audience !== 'all' ? ` <span class="status ${d.audience === 'driver' ? 'st-pending' : 'st-valid'}">${d.audience === 'driver' ? 'Drivers only' : 'Team (not drivers)'}</span>` : ''}</p>
        <p class="l">Status : &nbsp;<b>${docStatus(d)}</b></p></div><span class="chev">${ic(I.right, 22, 1.6)}</span></button>`).join('') : '<div class="empty" style="padding-top:30vh">No documents found.</div>'}</div>
    </div>`;
  }
  function viewDoc() {
    const d = db.documents.find((x) => x.id === ui.params.id);
    if (!d) return topbar('Document', { left: 'back' }) + '<div class="page white"><div class="empty-state">Document not found.</div></div>';
    const u = me();
    const r = db.docReads.find((x) => x.docId === d.id && x.staffId === u.id);
    return topbar('Document', { left: 'back' }) + `<div class="page white"><div class="pad">
      <div class="small muted">${esc(docHeading(d))}</div>
      <h2 style="margin:4px 0 2px">${esc(d.title)}</h2><div class="small muted" style="margin-bottom:14px">Updated ${dmy(new Date(d.date))} · ${docStatus(d)}</div>
      <div class="doc-body">${esc(d.body)}</div>
      ${d.file && CLOUD ? `<button class="btn btn-gold btn-block" style="margin-top:16px" data-action="file-open" data-bucket="${esc(d.file.bucket)}" data-id="${esc(d.file.path)}" data-title="${esc(d.title)}">Open ${esc(d.file.name || 'PDF')}</button>` : ''}
      ${d.requireSign ? `<div style="margin-top:24px">${r ? `<div class="muted small">✓ You signed this on ${fmtStamp(r.time)}</div>` : `<button class="btn btn-gold btn-block" data-action="doc-read" data-id="${d.id}">I have read and understood</button>`}</div>` : ''}
      ${u.isAdmin ? `<div class="small muted" style="margin-top:18px">${d.requireSign ? `Signed by ${db.docReads.filter((x) => x.docId === d.id).length} of ${db.staff.filter((s) => s.active).length} staff` : ''}</div>
        <button class="btn btn-ghost btn-block" style="margin-top:10px;color:var(--red)" data-action="doc-delete" data-id="${d.id}">${ic(I.trash, 18)}Delete document</button>` : ''}
    </div></div>`;
  }
  function sheetDocNew() {
    const customers = [...new Set(db.sites.map((s) => s.customer))];
    openSheet(`<h2>Add Document</h2><form class="form">
      <div class="field"><label>Title</label><input class="input" name="title" required></div>
      <div class="field"><label>Library</label><select class="input" name="scope" id="doc-scope"><option value="company">Company</option><option value="customer">Customer</option><option value="site">Site</option></select></div>
      <div class="field" id="doc-cust" hidden><label>Customer</label><select class="input" name="customer">${customers.map((c) => `<option>${esc(c)}</option>`).join('')}</select></div>
      <div class="field" id="doc-site" hidden><label>Site</label><select class="input" name="siteId">${db.sites.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Content</label><textarea class="input" name="body" style="height:180px" required></textarea></div>
      <label class="check"><input type="checkbox" name="requireSign">Staff must sign "read and understood"</label>
      <div class="error"></div><button class="btn btn-gold btn-block" type="submit">Publish</button></form>`, (d) => {
      const refId = d.scope === 'site' ? d.siteId : d.scope === 'customer' ? d.customer : null;
      if (d.scope !== 'company' && !refId) return 'Choose where this document belongs';
      db.documents.unshift({ id: uid(), title: d.title.trim(), scope: d.scope, refId, requireSign: !!d.requireSign, body: d.body, date: new Date().toISOString() });
      ui.docTab = d.scope; save(); render(); toast('Document published');
    });
    const sel = $('#doc-scope');
    sel.addEventListener('change', () => { $('#doc-cust').hidden = sel.value !== 'customer'; $('#doc-site').hidden = sel.value !== 'site'; });
  }

  // ---------- Team message ----------
  function threadsFor(u) {
    const list = [{ id: 'all', name: `All Staff`, kind: 'group' }];
    db.sites.forEach((s) => list.push({ id: 'site:' + s.id, name: s.name, kind: 'site' }));
    db.staff.filter((s) => s.active && s.id !== u.id).forEach((s) => list.push({ id: 'dm:' + [u.id, s.id].sort().join(':'), name: s.name, kind: 'dm', staff: s }));
    return list.map((t) => {
      const msgs = db.messages.filter((m) => (m.thread || 'all') === t.id);
      return { ...t, last: msgs.sort((a, b) => b.time.localeCompare(a.time))[0], count: msgs.length };
    });
  }
  function threadName(id) {
    if (id === 'all') return 'All Staff';
    if (id.startsWith('site:')) return siteById(id.slice(5))?.name || 'Site';
    const other = id.split(':').slice(1).find((x) => x !== db.session);
    return staffById(other)?.name || 'Direct Message';
  }
  function viewMessages() {
    const u = me(); const q = ui.msgQ.trim().toLowerCase();
    let list = threadsFor(u);
    list = q ? list.filter((t) => t.name.toLowerCase().includes(q) || db.messages.some((m) => (m.thread || 'all') === t.id && m.text.toLowerCase().includes(q)))
      : list.filter((t) => t.count || t.kind !== 'dm');
    list.sort((a, b) => (b.last?.time || '').localeCompare(a.last?.time || ''));
    const icon = (t) => t.kind === 'dm' ? avatar(t.staff) : `<div class="avatar" style="background:var(--brand);color:var(--gold-light)">${ic(t.kind === 'site' ? I.shield : I.chat, 20)}</div>`;
    return topbar('Team Message', { right: refreshBtn }) + `<div class="page white">
      <div class="searchbar flush">${ic(I.search, 22)}<input id="msg-q" value="${esc(ui.msgQ)}" autocomplete="off" aria-label="Search people, sites or messages"></div>
      ${CLOUD ? `<button type="button" class="pf-row msg-alerts" data-action="push-setup"><b>Message alerts on this phone</b><span class="chev">${ic(I.right, 22, 1.6)}</span></button>` : ''}
      <div id="msg-list">${list.map((t) => `<button class="thread" data-nav="thread" data-id="${t.id}">${icon(t)}<div class="item-main"><div class="item-title">${esc(t.name)}${dot(attention().unread[t.id] || 0)}</div>
        <div class="item-sub">${t.last ? esc((t.last.staffId === u.id ? 'You: ' : '') + t.last.text).slice(0, 60) : 'No messages yet'}</div></div>
        <div class="small muted">${t.last ? fmtTime(new Date(t.last.time)) : ''}</div></button>`).join('')}</div>
    </div>`;
  }
  // WhatsApp-style day headers in a conversation: Today, Yesterday, the weekday for the last week, then the date.
  function chatDay(iso) {
    const d = new Date(iso); const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const now = new Date(); const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diff = Math.round((today - day) / 86400000);
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Yesterday';
    if (diff > 1 && diff < 7) return d.toLocaleDateString('en-GB', { weekday: 'long' });
    return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
  }
  function viewThread() {
    const u = me(); const id = ui.params.id || 'all';
    const list = db.messages.filter((m) => (m.thread || 'all') === id).sort((a, b) => a.time.localeCompare(b.time)).slice(-200);
    if (list.length) { markSeen('t:' + id, list[list.length - 1].time); markRead(id, list[list.length - 1].time); }
    return topbar(threadName(id), { left: 'back' }) + `<div class="page"><div class="chat" id="chat">
      ${list.length ? list.map((m, i) => { const s = staffById(m.staffId); const mine = m.staffId === u.id; const day = chatDay(m.time); const sep = i === 0 || chatDay(list[i - 1].time) !== day ? `<div class="day-sep"><span>${day}</span></div>` : ''; return sep + `<div class="bubble ${mine ? 'me' : ''}${m.live ? ' live' : ''}" data-tick="${mine ? 1 : 0}">${mine || id.startsWith('dm:') ? '' : `<div class="who">${esc(s?.name || 'Former staff')}</div>`}${m.live ? liveCard(m) : esc(m.text)}<div class="when">${fmtTime(new Date(m.time))}${mine ? ' ' + tickFor(m) : ''}</div></div>`; }).join('') : '<div class="empty">No messages yet. Say hello!</div>'}
    </div></div>
    <form class="composer" id="composer">${HQ ? '' : '<button type="button" class="composer-sos" data-hold="sos" aria-label="SOS: press and hold for 2 seconds">SOS</button>'}${canShareLive(id) ? `<button type="button" class="composer-live" data-action="live-share" aria-label="Share live location" title="Share live location">${ic(I.pin, 20)}</button>` : ''}<input name="text" placeholder="Type a message" autocomplete="off" aria-label="Message"><button type="submit" aria-label="Send">${ic(I.send, 20)}</button></form>`;
  }

  // ---------- Electronic sign on register ----------
  function registerSite() {
    if (ui.regSite && siteById(ui.regSite)) return ui.regSite;
    const e = openEntry(db.session);
    const today = db.shifts.find((s) => s.staffId === db.session && s.date === ymd(new Date()));
    return e?.siteId || today?.siteId || db.sites[0]?.id || null;
  }
  function registerRows(siteId, day) {
    const ids = new Set();
    db.shifts.filter((s) => s.siteId === siteId && s.date === day && s.staffId && s.status !== 'cancelled').forEach((s) => ids.add(s.staffId));
    const entries = db.entries.filter((e) => e.siteId === siteId && ymd(new Date(e.clockIn)) === day);
    entries.forEach((e) => ids.add(e.staffId));
    return [...ids].map((id) => {
      const mine = entries.filter((e) => e.staffId === id).sort((a, b) => a.clockIn.localeCompare(b.clockIn));
      const last = mine[mine.length - 1];
      return { staff: staffById(id), on: mine[0] ? fmtTime(new Date(mine[0].clockIn)) : '', off: last?.clockOut ? fmtTime(new Date(last.clockOut)) : 'N/A' };
    }).filter((r) => r.staff);
  }
  function viewRegister() {
    const [from] = weekRange();
    const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
    if (!days.some((d) => ymd(d) === ui.regDay)) ui.regDay = days.some((d) => ymd(d) === ymd(new Date())) ? ymd(new Date()) : ymd(days[0]);
    const siteId = registerSite(); const site = siteById(siteId);
    const rows = site ? registerRows(siteId, ui.regDay) : [];
    const visitors = db.register.filter((r) => r.siteId === siteId && ymd(new Date(r.inAt)) === ui.regDay).sort((a, b) => b.inAt.localeCompare(a.inAt));
    const staffPic = (s) => `<div class="reg-pic">${s.photo ? `<img src="${s.photo}" alt="">` : DEFAULT_AVATAR}</div>`;
    return topbar('Electronic Sign On Register', { right: `<button class="tb-btn" data-action="register-share">Share</button>` }) + weekNav() + `<div class="page white">
      <div class="daystrip">${days.map((d) => `<button data-regday="${ymd(d)}"><span>${DAYS[d.getDay()].slice(0, 3)}</span><b class="${ymd(d) === ui.regDay ? 'sel' : ''}">${pad(d.getDate())}</b></button>`).join('')}</div>
      <button class="reg-site" data-action="register-site">Site Name : ${esc(site?.name || 'No sites')}</button>
      ${rows.length ? rows.map((r) => `<div class="reg-row">${staffPic(r.staff)}<div class="reg-main">
          <div><b>Staff Name :</b>&nbsp; ${esc(r.staff.name)}</div><div><b>Licence :</b>&nbsp; ${esc(r.staff.licence || '')}</div>
          <div class="reg-times"><div><b>Sign On Time</b><span>${r.on}</span></div><div><b>Sign Out Time</b><span>${r.on ? r.off : 'N/A'}</span></div></div>
        </div></div>`).join('') : '<div class="empty" style="padding:40px 20px">No staff rostered or signed on for this day.</div>'}
      <div class="pad"><div class="card-head" style="margin:14px 4px 8px"><h3>Visitors</h3><button class="btn btn-gold btn-sm" data-action="visitor-new">${ic(I.plus, 16)}Sign In Visitor</button></div>
        ${visitors.length ? `<div class="card">${visitors.map((r) => `<div class="item"><div class="item-main"><div class="item-title">${esc(r.name)}${r.company ? ' · ' + esc(r.company) : ''}</div>
          <div class="item-sub">${esc(r.purpose || '')}${r.vehicle ? ' · 🚗 ' + esc(r.vehicle) : ''}</div><div class="item-sub">In ${fmtTime(new Date(r.inAt))}${r.outAt ? ' · Out ' + fmtTime(new Date(r.outAt)) : ''}</div></div>
          ${r.outAt ? statusPill('signed out') : `<button class="btn btn-dark btn-sm" data-action="visitor-out" data-id="${r.id}">Sign Out</button>`}</div>`).join('')}</div>` : '<div class="empty">No visitors.</div>'}
      </div>
    </div>`;
  }
  async function shareRegister() {
    const site = siteById(registerSite()); if (!site) return;
    const rows = registerRows(site.id, ui.regDay);
    const text = `Electronic Sign On Register\nSite: ${site.name}\nDate: ${dayTitle(ui.regDay)}\n\n` +
      (rows.map((r) => `${r.staff.name}${r.staff.licence ? ' (Licence ' + r.staff.licence + ')' : ''} — On: ${r.on || '-'}  Off: ${r.on ? r.off : 'N/A'}`).join('\n') || 'No staff signed on.');
    if (navigator.share) { try { await navigator.share({ title: `Sign On Register — ${site.name}`, text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    download(`sign-on-register-${slug(site.name)}-${ui.regDay}.csv`, toCsv([['Site', 'Date', 'Staff name', 'Licence', 'Sign on', 'Sign out'], ...rows.map((r) => [site.name, dmy(parseYmd(ui.regDay)), r.staff.name, r.staff.licence, r.on, r.on ? r.off : 'N/A'])]));
  }

  // ---------- Welfare ----------
  function viewWelfare() {
    const u = me(); const last = lastWelfare(u.id); const due = welfareDue(u.id);
    const hist = db.welfare.filter((w) => w.staffId === u.id).sort((a, b) => b.time.localeCompare(a.time)).slice(0, 10);
    return topbar('Welfare Check') + `<div class="page white"><div class="pad" style="text-align:center">
      <button class="welfare-btn ${due ? 'due' : ''}" data-action="welfare-ok">I'M OK</button>
      <div>${last ? `Last check: <b>${fmtStamp(last.time)}</b>` : 'No welfare checks yet'}</div>
      <div class="small muted" style="margin:6px 0 22px">${openEntry(u.id) ? `While on shift, check in every ${CONFIG.welfareMinutes} minutes.${due ? ' <b style="color:var(--amber)">Check due now.</b>' : ''}` : 'Welfare checks are required while you are on shift.'}</div>
      <button class="btn btn-red btn-block" data-action="welfare-help">I NEED HELP</button>
      <div class="card" style="text-align:left;margin-top:18px"><h3>History</h3>${hist.length ? hist.map((w) => `<div class="item"><div class="item-main">${fmtStamp(w.time)}${w.geo ? ' <span class="small muted">· 📍</span>' : ''}</div>${w.status === 'ok' ? '<span class="status st-confirmed">OK</span>' : '<span class="status st-high">Help</span>'}</div>`).join('') : '<div class="empty">No history</div>'}</div>
    </div></div>`;
  }

  // ---------- Support chat ----------
  const SUPPORT_FAQ = [
    [/password|log ?in|sign ?in/i, 'To reset your password, tap "Forgot Password" on the sign-in screen. A manager will give you a temporary password, which you can change under My Profile.'],
    [/clock|forgot to/i, 'If you forgot to clock in or out, add a note in the Occurrence Log and let your supervisor know. They can correct your times from the Admin Dashboard.'],
    [/qr|nfc|scan|code/i, 'If a QR code won\'t scan, check the app has camera permission, or type the site code printed under the QR code into the QR / NFC screen.'],
    [/leave|holiday|time off/i, 'Open Submit Leave from the menu, tap the first day you want off, and choose the dates. You\'ll see a filled blue circle once it\'s approved.'],
    [/shift|roster|cover/i, 'Your roster is under My Shifts. To pick up extra work, open Offered Shifts and tap Accept Shift. A manager will confirm it.'],
    [/pay|timesheet|hours/i, 'Your hours and estimated pay are under My Timesheet. You can export them to a spreadsheet with the download button.'],
  ];
  const supportTeam = () => db.staff.filter((s) => s.isAdmin && s.active).slice(0, 3);
  function supportWelcome() {
    const tel = (n) => `<a class="tel" href="tel:${n.replace(/\s/g, '')}">${esc(n)}</a>`;
    return `Hi there! 👋 Welcome to ${esc(CONFIG.shortName)} Support. I’m here to help with any questions or issues you may have—just let me know what you need help with.<br><br>
      Prefer to speak to someone? Our telephone support team is also available:<br><br>
      ${CONFIG.supportPhoneOoh
        ? `📞 Weekdays, 9am–5pm: ${tel(CONFIG.supportPhone)}<br>📞 Evenings &amp; weekends: ${tel(CONFIG.supportPhoneOoh)}`
        : `📞 Call us: ${tel(CONFIG.supportPhone)}`}`;
  }
  function viewSupport() {
    markSeen('support');
    const u = me(); const team = supportTeam();
    const msgs = db.support.filter((m) => m.staffId === u.id).sort((a, b) => a.time.localeCompare(b.time));
    const faces = (size) => `<div class="faces">${team.map((s) => `<span class="face" style="width:${size}px;height:${size}px;background:${s.color}">${s.photo ? `<img src="${s.photo}" alt="">` : initials(s.name)}</span>`).join('') || `<span class="face" style="width:${size}px;height:${size}px">${ic(I.user, size / 2)}</span>`}</div>`;
    const bubble = (m) => m.from === 'staff'
      ? `<div class="sp-msg me"><div class="sp-bubble">${m.image ? `<img src="${m.image}" alt="Attachment">` : ''}${m.text ? esc(m.text) : ''}</div></div>`
      : `<div class="sp-msg">${faces(22)}<div class="sp-bubble${m.html ? ' html' : ''}">${m.html || esc(m.text)}${m.authorId ? `<div class="sp-who">${esc(staffById(m.authorId)?.name.split(' ')[0] || 'Support')}</div>` : ''}</div></div>`;
    return topbar(`${CONFIG.shortName} Support`) + `<div class="page white"><div class="sp-frame">
      <div class="sp-head">${faces(48)}<div><b>${esc(team.map((s) => s.name.split(' ')[0]).join(', ') || 'Support Team')}</b><div>We typically reply in a few minutes</div></div></div>
      <div class="sp-body" id="sp-body">${bubble({ from: 'support', html: supportWelcome() })}${msgs.map(bubble).join('')}${ui.supportTyping ? `<div class="sp-msg">${faces(22)}<div class="sp-bubble typing">•••</div></div>` : ''}</div>
      <form class="sp-input" id="support-form">
        <input name="text" placeholder="Ask me anything..." autocomplete="off" aria-label="Message">
        <label class="sp-icon" aria-label="Attach a photo">${ic('<path d="M21 11l-8.5 8.5a5 5 0 0 1-7-7L14 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 7"/>', 24, 1.6)}<input type="file" accept="image/*" id="support-file" hidden></label>
        <button type="submit" class="sp-icon" aria-label="Send">${ic(I.send, 24, 1.6)}</button>
      </form>
    </div></div>`;
  }
  function sendSupport(text, image) {
    db.support.push({ id: uid(), staffId: db.session, from: 'staff', text, image: image || null, time: new Date().toISOString() });
    save(); ui.supportTyping = true; render();
    const hit = SUPPORT_FAQ.find(([re]) => re.test(text || ''));
    const reply = hit ? hit[1] + '\n\nIf that doesn\'t solve it, reply here and a member of the team will pick it up.'
      : `Thanks for your message. A member of the ${CONFIG.company} team will reply shortly. For anything urgent, please call us on ${CONFIG.supportPhone}.`;
    const staffId = db.session;
    setTimeout(() => {
      db.support.push({ id: uid(), staffId, from: 'support', text: reply, authorId: null, time: new Date().toISOString() });
      ui.supportTyping = false; save(); if (ui.route === 'support' && !ui.drawer) render();
    }, 1200);
  }
  function sheetSupportReply(staffId) {
    const s = staffById(staffId);
    const msgs = db.support.filter((m) => m.staffId === staffId).sort((a, b) => a.time.localeCompare(b.time)).slice(-20);
    openSheet(`<h2>Support · ${esc(s?.name || '')}</h2>
      <div class="sp-body" style="max-height:40vh;overflow-y:auto;padding:0 0 10px">${msgs.map((m) => `<div class="sp-msg ${m.from === 'staff' ? '' : 'me'}"><div class="sp-bubble">${m.image ? `<img src="${m.image}" alt="">` : ''}${esc(m.text || '')}<div class="sp-who">${m.from === 'staff' ? esc(s?.name || '') : m.authorId ? esc(staffById(m.authorId)?.name || '') : 'Auto-reply'} · ${fmtStamp(m.time)}</div></div></div>`).join('')}</div>
      <form class="form"><div class="field"><label>Reply</label><textarea class="input" name="text" required></textarea></div><div class="error"></div><button class="btn btn-gold btn-block" type="submit">Send Reply</button></form>`, (d) => {
      db.support.push({ id: uid(), staffId, from: 'support', text: d.text.trim(), authorId: db.session, time: new Date().toISOString() });
      save(); render(); toast('Reply sent');
    });
  }

  // ---------- Read receipts (WhatsApp-style ticks) ----------
  // One record per person per conversation (rc-<staffId>-<thread>) with the newest message
  // delivered to their phone and the newest one they have read.
  function myReceipt(thread) {
    const id = 'rc-' + db.session + '-' + thread;
    let r = db.receipts.find((x) => x.id === id);
    if (!r) { r = { id, staffId: db.session, thread, deliveredAt: '', readAt: '' }; db.receipts.push(r); }
    return r;
  }
  // Called after each draw: marks as delivered everything that has reached this phone.
  function updateDelivered() {
    const u = me(); if (!u || !CLOUD) return;
    let changed = false;
    const newest = {};
    db.messages.forEach((m) => { if (m.staffId !== u.id) { const t = m.thread || 'all'; if (!newest[t] || m.time > newest[t]) newest[t] = m.time; } });
    Object.entries(newest).forEach(([t, time]) => { const r = myReceipt(t); if ((r.deliveredAt || '') < time) { r.deliveredAt = time; changed = true; } });
    if (changed) save();
  }
  function markRead(thread, time) {
    if (!CLOUD || !time) return;
    const r = myReceipt(thread); let changed = false;
    if ((r.readAt || '') < time) { r.readAt = time; changed = true; }
    if ((r.deliveredAt || '') < time) { r.deliveredAt = time; changed = true; }
    if (changed) setTimeout(save, 0);
  }
  function recipientsOf(thread) {
    if (thread.startsWith('dm:')) return thread.slice(3).split(':').filter((x) => x !== db.session);
    return db.staff.filter((x) => x.active && x.id !== db.session).map((x) => x.id);
  }
  function tickFor(m) {
    if (!CLOUD) return '';
    const synced = db.sync.synced.messages && db.sync.synced.messages[m.id];
    if (!synced) return '<span class="ticks" title="Sending">🕓</span>';
    const t = m.thread || 'all';
    const who = recipientsOf(t);
    const rc = (id) => db.receipts.find((x) => x.id === 'rc-' + id + '-' + t) || {};
    const all = (field) => who.length > 0 && who.every((id) => (rc(id)[field] || '') >= m.time);
    if (all('readAt')) return '<span class="ticks read" title="Read">✓✓</span>';
    if (all('deliveredAt')) return '<span class="ticks" title="Delivered">✓✓</span>';
    return '<span class="ticks" title="Sent">✓</span>';
  }

  // ---------- Location while clocked in ----------
  // While someone is clocked in and the app is open, their position is saved every few minutes
  // (or after moving ~150 m) to positions/pos-<entryId>, which only they and managers can see.
  // It stops at clock-out. Phones pause web apps in the background, so this is best effort.
  let geoWatch = null; let lastPoint = null;
  function distM(a, b) { const R = 6371000, r = Math.PI / 180; const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); }
  function startTracking() {
    if (geoWatch !== null || !navigator.geolocation || !CLOUD) return;
    const e = openEntry(db.session); if (!e) return;
    geoWatch = navigator.geolocation.watchPosition((p) => {
      const e2 = openEntry(db.session); if (!e2) { stopTracking(); return; }
      const pt = { t: new Date().toISOString(), lat: +p.coords.latitude.toFixed(5), lng: +p.coords.longitude.toFixed(5), acc: Math.round(p.coords.accuracy) };
      if (lastPoint && Date.now() - Date.parse(lastPoint.t) < 180000 && distM(lastPoint, pt) < 150) return;
      lastPoint = pt;
      const id = 'pos-' + e2.id;
      let rec = db.positions.find((x) => x.id === id);
      if (!rec) { rec = { id, staffId: db.session, entryId: e2.id, points: [] }; db.positions.push(rec); }
      rec.points.push(pt); if (rec.points.length > 600) rec.points.splice(0, rec.points.length - 600);
      rec.last = pt; save();
    }, () => { /* permission refused or no fix: clock-in already flags missing location */ }, { enableHighAccuracy: true, maximumAge: 60000, timeout: 30000 });
    requestRender();
  }
  function stopTracking() { if (geoWatch !== null) { navigator.geolocation.clearWatch(geoWatch); geoWatch = null; lastPoint = null; } }
  const tracking = () => geoWatch !== null;

  // ---------- Live location in a conversation (WhatsApp-style) ----------
  // "Share live location" posts a card in the conversation and keeps liveShares/<id> up to date with the
  // sender's newest position, plus a short route trail (s.trail, the last LIVE_TRAIL_MAX points of this share
  // only, drawn as a line on the maps). The trail is emptied as soon as the share stops or runs out, so a
  // person's route is not kept after sharing ends. While this phone is sharing, the screen is kept awake
  // (Screen Wake Lock, where the browser has it): web apps get no location once the phone locks.
  // An update goes out at most every 5 s when the phone has moved more than 5 m, and about once a minute when it has not. Only the phone that started the share sends
  // updates. Sharing stops when the sender taps Stop, at clock-out or sign-out, and at the chosen end time;
  // a share past its end time shows as ended everywhere even if the sender's phone is off or the app closed.
  // Who can see it: the sender, managers, and the other person in a direct message (or the site's team in a
  // site group). See supabase/live_location.sql.
  const LIVE_CHOICES = [[15, '15 minutes'], [60, '1 hour'], [480, '8 hours']];
  const LIVE_MIN_MS = 5000; const LIVE_MAX_MS = 60000; const LIVE_MIN_M = 5; const LIVE_TRAIL_MAX = 240;
  // The dot moves every 5 s; the trail keeps a point at most every 10 s (or after 50 m) so a share's record stays small.
  const LIVE_TRAIL_MS = 10000; const LIVE_TRAIL_M = 50;
  let liveWatch = null; let liveTimer = null; let liveAsking = false; let liveRefreshAt = 0; const liveHtml = new Map();
  function deviceId() {
    try { let d = localStorage.getItem('vwg-device'); if (!d) { d = uid() + uid(); localStorage.setItem('vwg-device', d); } return d; } catch (e) { return 'device'; }
  }
  const liveOn = (s, now = Date.now()) => !!s && !s.stoppedAt && Date.parse(s.expiresAt) > now;
  const liveEnd = (s) => s.stoppedAt && s.stoppedAt < s.expiresAt ? s.stoppedAt : s.expiresAt;
  const myLiveShares = () => (db.session ? db.liveShares.filter((s) => s.staffId === db.session && liveOn(s)) : []);
  // Direct messages and site groups (everyone on the site, chauffeurs included); never the company-wide "All Staff".
  const canShareLive = (thread) => thread.startsWith('dm:') || thread.startsWith('site:');
  function liveAgo(t) {
    const m = Math.floor((Date.now() - Date.parse(t)) / 60000);
    return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`;
  }
  // Keeps this phone's location watch (and screen wake lock) running exactly while it has a share of its own going.
  function syncLiveWatch() {
    liveClearTrails();
    const mine = myLiveShares().filter((s) => s.device === deviceId());
    if (mine.length && navigator.geolocation) {
      if (liveWatch === null) liveWatch = navigator.geolocation.watchPosition(onLiveFix, onLiveError, { enableHighAccuracy: true, maximumAge: 3000, timeout: 30000 });
      if (liveTimer === null) liveTimer = setInterval(liveHeartbeat, 5000);
      liveWake(true);
    } else {
      if (liveWatch !== null) { navigator.geolocation.clearWatch(liveWatch); liveWatch = null; }
      if (liveTimer !== null) { clearInterval(liveTimer); liveTimer = null; }
      liveWake(false);
    }
  }
  // Screen Wake Lock: keep the screen on while this phone is sharing. Browsers drop the lock whenever the page
  // is hidden, so it is asked for again when the app comes back on screen. No support: nothing happens.
  let wakeLock = null; let wakeWant = false; let wakeAsking = false;
  const wakeSupported = () => !!(navigator.wakeLock && typeof navigator.wakeLock.request === 'function');
  async function liveWake(want) {
    wakeWant = want;
    if (!wakeSupported()) return;
    if (!want) { const l = wakeLock; wakeLock = null; if (l) l.release().catch(() => {}); return; }
    if (wakeLock || wakeAsking || document.hidden) return;
    wakeAsking = true;
    try {
      const l = await navigator.wakeLock.request('screen');
      if (!wakeWant) { l.release().catch(() => {}); return; }
      wakeLock = l;
      l.addEventListener('release', () => { if (wakeLock === l) wakeLock = null; });
    } catch (e) { /* refused (battery saver, page not visible): sharing carries on while the screen is on */ } finally { wakeAsking = false; }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && wakeWant) liveWake(true); });
  // Privacy: a share that has stopped or run out keeps no route. Only the sender can change the record, so
  // each of the sender's devices empties its own ended shares' trails.
  function liveClearTrails() {
    if (!db.session) return;
    let changed = false;
    db.liveShares.forEach((s) => { if (s.staffId === db.session && !liveOn(s) && s.trail && s.trail.length) { s.trail = []; changed = true; } });
    if (changed) save();
  }
  // Points of this share to draw as a route (none once it has ended).
  const liveTrail = (s) => (liveOn(s) && Array.isArray(s.trail) ? s.trail.filter((x) => x.t >= s.startedAt) : []);
  function onLiveFix(p) {
    const now = Date.now();
    const pt = { t: new Date(now).toISOString(), lat: +p.coords.latitude.toFixed(5), lng: +p.coords.longitude.toFixed(5), acc: Math.round(p.coords.accuracy) };
    let changed = false;
    myLiveShares().filter((s) => s.device === deviceId()).forEach((s) => {
      const age = s.last ? now - Date.parse(s.last.t) : Infinity;
      if (age < LIVE_MIN_MS) return;
      if (age < LIVE_MAX_MS && distM(s.last, pt) < LIVE_MIN_M) return;
      s.last = pt; changed = true;
      const tr = (Array.isArray(s.trail) ? s.trail : []).filter((x) => x.t >= s.startedAt);
      const lt = tr[tr.length - 1];
      if (!lt || now - Date.parse(lt.t) >= LIVE_TRAIL_MS || distM(lt, pt) >= LIVE_TRAIL_M) tr.push({ t: pt.t, lat: pt.lat, lng: pt.lng });
      s.trail = tr.slice(-LIVE_TRAIL_MAX);
    });
    if (changed) { save(); refreshLiveCards(); }
  }
  function onLiveError(err) {
    if (err && err.code === 1) { toast('Location is blocked for this app, so live location has stopped updating'); stopMyLiveShares('location blocked'); }
  }
  // Every 5 s: stop at the end time, and ask for a fresh fix if the watch has gone quiet for a minute
  // (phones send nothing while standing still).
  function liveHeartbeat() {
    const mine = myLiveShares().filter((s) => s.device === deviceId());
    if (!mine.length) { syncLiveWatch(); refreshLiveCards(); return; }
    if (liveAsking || document.hidden) return;
    if (mine.some((s) => !s.last || Date.now() - Date.parse(s.last.t) >= LIVE_MAX_MS)) {
      liveAsking = true;
      navigator.geolocation.getCurrentPosition((p) => { liveAsking = false; onLiveFix(p); }, () => { liveAsking = false; }, { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 });
    }
  }
  function stopLiveShare(s, reason) {
    if (!liveOn(s)) return;
    s.stoppedAt = new Date().toISOString(); s.stopReason = reason; s.trail = [];
  }
  function stopMyLiveShares(reason) {
    const mine = myLiveShares(); if (!mine.length) return;
    mine.forEach((s) => stopLiveShare(s, reason)); save(); syncLiveWatch(); refreshLiveCards();
  }
  function sheetLiveShare(thread) {
    if (!canShareLive(thread)) { toast('Live location can be shared in a direct message or your site group'); return; }
    openSheet(`<h2>Share live location</h2>
      <p class="muted" style="margin-top:0">${esc(threadName(thread))} and ${esc(CONFIG.shortName.replace(/ Staff$/, ''))} HQ managers will see where you are until you stop sharing or the time runs out.</p>
      <div class="live-choices">${LIVE_CHOICES.map(([min, label]) => `<button class="btn btn-gold btn-block" data-action="live-go" data-min="${min}">${label}</button>`).join('')}</div>
      <p class="small muted">Your phone will ask to allow location. Keep the app open for best updates: iPhones and most phones pause location when the app is in the background or the screen locks.</p>
      <button class="btn btn-block" data-dismiss>Cancel</button>`);
  }
  async function startLiveShare(thread, minutes) {
    if (!navigator.geolocation) { toast('This device cannot share its location'); return; }
    if (!canShareLive(thread)) return;
    toast('Finding your location…');
    const fix = await new Promise((resolve) => navigator.geolocation.getCurrentPosition((p) => resolve({ p }), (err) => resolve({ err }), { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }));
    if (fix.err) {
      if (fix.err.code === 1) openSheet(`<h2>Location is blocked</h2><p>Live location needs permission to use this phone's location.</p>
        <p class="small muted">iPhone: Settings › Privacy &amp; Security › Location Services › Safari Websites (or the browser you use) › While Using.<br>Android: tap the lock icon next to the address, or Settings › Apps › your browser › Permissions › Location.<br>Then come back and tap Share live location again.</p>
        <button class="btn btn-gold btn-block" data-dismiss>OK</button>`);
      else toast('Could not find your location. Move near a window or outside and try again.');
      return;
    }
    const now = new Date(); const until = new Date(now.getTime() + minutes * 60000); const p = fix.p;
    // One live location per person per conversation: a new one replaces the old.
    myLiveShares().filter((s) => s.thread === thread).forEach((s) => stopLiveShare(s, 'replaced'));
    const id = 'live-' + uid();
    const first = { t: now.toISOString(), lat: +p.coords.latitude.toFixed(5), lng: +p.coords.longitude.toFixed(5), acc: Math.round(p.coords.accuracy) };
    db.liveShares.push({ id, thread, staffId: db.session, device: deviceId(), startedAt: now.toISOString(), expiresAt: until.toISOString(), stoppedAt: null,
      last: first, trail: [{ t: first.t, lat: first.lat, lng: first.lng }] });
    // The text is what older versions of the app, the conversation list and search show.
    const mid = uid();
    db.messages.push({ id: mid, thread, staffId: db.session, text: `📍 Live location until ${fmtTime(until)}`, live: id, time: now.toISOString() });
    queueMessageAlert(mid); save(); render(); syncLiveWatch(); toast(`Sharing live location until ${fmtTime(until)}`);
  }
  const liveLinks = (g) => `<a class="link" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&amp;query=${g.lat},${g.lng}">Google Maps</a> · <a class="link" target="_blank" rel="noopener" href="https://waze.com/ul?ll=${g.lat},${g.lng}&amp;navigate=yes">Waze</a>`;
  function liveCard(m) {
    const s = db.liveShares.find((x) => x.id === m.live);
    if (!s) return `<div class="live-card ended" data-live="${esc(m.live)}" data-msg="${esc(m.id)}"><div class="live-head"><span class="live-pin">📍</span><b>Live location</b></div><div class="live-meta">${esc(m.text.replace(/^📍\s*/, ''))} · not available on this device</div></div>`;
    const on = liveOn(s); const g = s.last; const mine = s.staffId === db.session;
    const stale = on && g && Date.now() - Date.parse(g.t) > 3 * 60000;
    const meta = on
      ? `Live until ${fmtTime(new Date(s.expiresAt))}${g ? ` · updated <span class="live-ago" data-t="${g.t}">${liveAgo(g.t)}</span> · ±${g.acc} m` : ''}`
      : `Ended ${fmtTime(new Date(liveEnd(s)))}${g ? ` · last known spot <span class="live-ago" data-t="${g.t}">${liveAgo(g.t)}</span> · ±${g.acc} m` : ''}`;
    return `<div class="live-card ${on ? 'on' : 'ended'}" data-live="${s.id}" data-msg="${esc(m.id)}">
      <div class="live-head"><span class="live-pin">📍</span><b>${on ? 'Live location' : 'Live location ended'}</b>${on ? '<span class="live-dot" aria-hidden="true"></span>' : ''}</div>
      <div class="live-name">${esc(staffById(s.staffId)?.name || 'Former staff')}</div>
      <div class="live-meta">${meta}</div>
      ${stale ? '<div class="live-warn">No update for a while: their phone may have paused the app.</div>' : ''}
      ${g ? `<div class="live-map-wrap"><div class="live-map" data-share="${s.id}" role="img" aria-label="Map of ${esc(staffById(s.staffId)?.name || 'the')} ${on ? 'live' : 'last known'} location"></div><button class="live-expand" data-action="live-full" data-id="${s.id}" aria-label="Open full-screen map">⤢ Expand</button></div>` : ''}
      ${g ? `<div class="live-links">${liveLinks(g)}</div>` : ''}
      ${on && mine ? `<button class="btn btn-sm live-stop" data-action="live-stop" data-id="${s.id}">Stop sharing</button>
        <div class="live-note">${s.device === deviceId() ? 'Keep the app open on screen so your location keeps updating.' : 'Being shared from your other device.'}</div>` : ''}
    </div>`;
  }
  // Redraw the cards (and "x min ago" labels) in place, without re-drawing the page under the reader.
  function refreshLiveCards() {
    liveRefreshAt = Date.now();
    document.querySelectorAll('.live-card[data-msg]').forEach((el) => {
      const m = db.messages.find((x) => x.id === el.dataset.msg); if (!m) return;
      const html = liveCard(m); if (liveHtml.get(m.id) === html) return;
      liveHtml.set(m.id, html);
      const keep = [...el.querySelectorAll('.live-map.lm-ready')]; el.outerHTML = html; lmRestore(keep);
    });
    document.querySelectorAll('.live-ago[data-t]').forEach((el) => { const t = liveAgo(el.dataset.t); if (el.textContent !== t) el.textContent = t; });
    updateLiveMaps(); lfInfo();
    if (document.querySelector('.live-map:not(.lm-ready):not(.lm-failed)')) mountLiveMaps();
  }
  // ---------- Live location maps ----------
  // Leaflet 1.9.4 is kept in vendor/leaflet (no CDN) and only loaded once a map is on screen, so start-up
  // is not slowed. Tiles: OpenStreetMap standard tiles with the required attribution. Card maps don't
  // capture scrolling or dragging (the chat still scrolls over them); tapping one opens a full-screen map.
  const LM_GOLD = '#C4A36A'; const LM_GREY = '#8a8a8a'; const LM_BLUE = '#1E88E5';
  let leafletP = null; let liveFull = null; const liveMapReg = new Set();
  function loadLeaflet() {
    if (window.L) return Promise.resolve(window.L);
    if (!leafletP) {
      leafletP = new Promise((resolve, reject) => {
        const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'vendor/leaflet/leaflet.css'; document.head.appendChild(css);
        const js = document.createElement('script'); js.src = 'vendor/leaflet/leaflet.js';
        js.onload = () => resolve(window.L); js.onerror = () => { leafletP = null; js.remove(); reject(new Error('map library')); };
        document.head.appendChild(js);
      });
    }
    return leafletP;
  }
  const lmIcon = (L, on) => L.divIcon({ className: 'lm-icon', html: `<div class="lm-pin ${on ? 'live' : 'ended'}"><i></i></div>`, iconSize: [22, 22], iconAnchor: [11, 11] });
  const lmTiles = (L) => L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, detectRetina: true,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors' });
  const lmCircleStyle = (on) => ({ color: on ? LM_GOLD : LM_GREY, fillColor: on ? LM_GOLD : LM_GREY, weight: 1, opacity: 0.9, fillOpacity: 0.15 });
  const lmTrailLL = (s) => liveTrail(s).map((x) => [x.lat, x.lng]);
  function lmAdd(L, entry, s) {
    const on = liveOn(s); const ll = [s.last.lat, s.last.lng];
    const tll = lmTrailLL(s);
    const trail = L.polyline(tll, { color: LM_BLUE, weight: 3, opacity: 0.75, lineCap: 'round', lineJoin: 'round', interactive: false, className: 'lm-trail' }).addTo(entry.map);
    const circle = L.circle(ll, { radius: Math.max(s.last.acc || 0, 1), interactive: false, ...lmCircleStyle(on) }).addTo(entry.map);
    const marker = L.marker(ll, { icon: lmIcon(L, on), keyboard: false, interactive: entry.kind === 'multi', title: staffById(s.staffId)?.name || '' }).addTo(entry.map);
    if (entry.kind === 'multi') marker.on('click', () => openLiveFull(s.id));
    entry.items.set(s.id, { marker, circle, trail, tkey: tll.join(';'), ll, on, raf: 0 });
  }
  function lmFit(entry, zoom = 16) {
    const pts = [...entry.items.values()].map((x) => x.ll); if (!pts.length) return;
    if (pts.length > 1) entry.map.fitBounds(pts, { padding: [36, 36], maxZoom: 16, animate: false });
    else entry.map.setView(pts[0], zoom, { animate: false });
  }
  // Maps already drawn are moved into the redrawn page instead of being built again (no flicker, no re-download).
  const lmKeep = () => [...document.querySelectorAll('#app .live-map.lm-ready')];
  function lmRestore(old) {
    old.forEach((m) => {
      const sel = m.dataset.kind === 'multi' ? '#app .live-map[data-kind="multi"]:not(.lm-ready)' : `#app .live-map[data-share="${m.dataset.share}"]:not(.lm-ready)`;
      const ph = document.querySelector(sel); if (ph) ph.replaceWith(m);
    });
    liveMapReg.forEach((e) => { if (document.body.contains(e.el)) e.map.invalidateSize(false); });
  }
  function lmPrune() { liveMapReg.forEach((e) => { if (!document.body.contains(e.el)) { e.items.forEach((it) => cancelAnimationFrame(it.raf)); e.map.remove(); liveMapReg.delete(e); } }); }
  async function mountLiveMaps() {
    lmPrune();
    const els = [...document.querySelectorAll('.live-map:not(.lm-ready):not(.lm-failed)')]; if (!els.length) return;
    let L;
    try { L = await loadLeaflet(); } catch (e) {
      els.forEach((el) => { el.classList.add('lm-failed'); el.innerHTML = '<span>Map not available offline. Use the links below.</span>'; });
      return;
    }
    els.forEach((el) => {
      if (el.classList.contains('lm-ready') || !document.body.contains(el)) return;
      const kind = el.dataset.kind || 'card'; const full = kind === 'full';
      const shares = kind === 'multi' ? db.liveShares.filter((x) => liveOn(x) && x.last) : [db.liveShares.find((x) => x.id === el.dataset.share)].filter((x) => x && x.last);
      if (!shares.length) return;
      el.classList.add('lm-ready');
      const map = L.map(el, { zoomControl: full, attributionControl: true, dragging: full || kind === 'multi', touchZoom: full, scrollWheelZoom: full,
        doubleClickZoom: full, boxZoom: false, keyboard: full, tap: false, maxZoom: 19 });
      map.attributionControl.setPrefix(false);
      lmTiles(L).addTo(map);
      const entry = { el, map, kind, items: new Map(), follow: true };
      shares.forEach((s) => lmAdd(L, entry, s));
      lmFit(entry, full ? 17 : 16);
      if (kind === 'card') map.on('click', () => openLiveFull(shares[0].id));
      if (full) { map.on('dragstart', () => { entry.follow = false; lfTools(); }); if (liveFull) liveFull.entry = entry; }
      liveMapReg.add(entry);
    });
  }
  // Glide the marker to its new spot over about a second, and pan to follow.
  function lmGlide(entry, it, to) {
    const from = it.marker.getLatLng(); const t0 = performance.now(); it.ll = to; cancelAnimationFrame(it.raf);
    const step = (now) => {
      const k = Math.min(1, (now - t0) / 1000); const e = k < 0.5 ? 2 * k * k : 1 - ((-2 * k + 2) ** 2) / 2;
      const ll = [from.lat + (to[0] - from.lat) * e, from.lng + (to[1] - from.lng) * e];
      it.marker.setLatLng(ll); it.circle.setLatLng(ll);
      if (k < 1) it.raf = requestAnimationFrame(step);
    };
    it.raf = requestAnimationFrame(step);
    if (entry.follow && entry.kind !== 'multi') entry.map.panTo(to, { animate: true, duration: 1 });
  }
  function updateLiveMaps() {
    if (!window.L) return;
    lmPrune();
    liveMapReg.forEach((entry) => {
      if (entry.kind === 'multi') {
        const now = db.liveShares.filter((x) => liveOn(x) && x.last); let changed = false;
        entry.items.forEach((it, id) => { if (!now.some((x) => x.id === id)) { cancelAnimationFrame(it.raf); it.marker.remove(); it.circle.remove(); it.trail.remove(); entry.items.delete(id); changed = true; } });
        now.forEach((s) => { if (!entry.items.has(s.id)) { lmAdd(window.L, entry, s); changed = true; } });
        if (changed) lmFit(entry);
      }
      entry.items.forEach((it, id) => {
        const s = db.liveShares.find((x) => x.id === id); if (!s || !s.last) return;
        const on = liveOn(s); const to = [s.last.lat, s.last.lng];
        if (on !== it.on) { it.on = on; it.marker.setIcon(lmIcon(window.L, on)); it.circle.setStyle(lmCircleStyle(on)); }
        it.circle.setRadius(Math.max(s.last.acc || 0, 1));
        const tll = lmTrailLL(s); const tkey = tll.join(';');
        if (tkey !== it.tkey) { it.tkey = tkey; it.trail.setLatLngs(tll); }
        if (to[0] !== it.ll[0] || to[1] !== it.ll[1]) lmGlide(entry, it, to);
      });
    });
  }
  // Full-screen map: full interaction, follow / recentre, links, and Stop for the sender.
  function openLiveFull(id) {
    closeLiveFull();
    const s = db.liveShares.find((x) => x.id === id); if (!s || !s.last) return;
    const ov = document.createElement('div');
    ov.className = 'live-full'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', 'Live location map');
    ov.innerHTML = `<div class="lf-top"><button class="lf-btn" data-action="live-full-close" aria-label="Close map">✕ Close</button><b class="lf-title">${esc(staffById(s.staffId)?.name || 'Live location')}</b>${HQ ? '<span class="lf-spacer"></span>' : '<span class="lf-spacer"><button class="lf-sos" data-hold="sos" aria-label="SOS: press and hold for 2 seconds">SOS</button></span>'}</div>
      <div class="lf-body"><div class="live-map lf-map" data-kind="full" data-share="${s.id}"></div><div class="lf-tools" id="lf-tools"></div></div>
      <div class="lf-info" id="lf-info"></div>`;
    document.body.appendChild(ov); document.body.classList.add('lf-open');
    liveFull = { id, el: ov, entry: null };
    lfTools(); lfInfo(); mountLiveMaps();
  }
  function closeLiveFull() {
    if (!liveFull) return;
    const e = liveFull.entry; if (e) { e.items.forEach((it) => cancelAnimationFrame(it.raf)); e.map.remove(); liveMapReg.delete(e); }
    liveFull.el.remove(); liveFull = null; document.body.classList.remove('lf-open');
  }
  function lfTools() {
    if (!liveFull) return; const follow = liveFull.entry ? liveFull.entry.follow : true;
    liveFull.el.querySelector('#lf-tools').innerHTML = `<button class="lf-btn ${follow ? 'on' : ''}" data-action="live-follow" aria-pressed="${follow}">${follow ? '● Following' : '○ Follow'}</button><button class="lf-btn" data-action="live-recentre">⌖ Recentre</button>`;
  }
  function lfInfo() {
    if (!liveFull) return;
    const s = db.liveShares.find((x) => x.id === liveFull.id); if (!s) { closeLiveFull(); return; }
    const on = liveOn(s); const g = s.last; const mine = s.staffId === db.session;
    const html = `<div class="lf-status"><span class="lf-state ${on ? 'on' : ''}">${on ? 'Live location' : 'Live location ended'}</span>
      ${on ? `Live until ${fmtTime(new Date(s.expiresAt))}` : `Ended ${fmtTime(new Date(liveEnd(s)))}`} · ${on ? 'updated' : 'last known spot'} <span class="live-ago" data-t="${g.t}">${liveAgo(g.t)}</span> · ±${g.acc} m · ${esc(liveWhere(s))}</div>
      <div class="live-links">${liveLinks(g)}</div>
      ${on && mine ? '<button class="btn btn-sm live-stop" data-action="live-stop" data-id="' + s.id + '">Stop sharing</button>' : ''}`;
    const box = liveFull.el.querySelector('#lf-info'); if (box.dataset.h !== html) { box.dataset.h = html; box.innerHTML = html; }
  }
  function lfRecentre(follow = true) {
    const e = liveFull?.entry; if (!e) return; const it = [...e.items.values()][0]; if (!it) return;
    e.follow = follow; e.map.setView(it.ll, Math.max(e.map.getZoom(), 15), { animate: true }); lfTools();
  }
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && liveFull) closeLiveFull(); });
  function liveWhere(s) {
    if (s.thread.startsWith('site:')) return siteById(s.thread.slice(5))?.name || 'Site group';
    const other = s.thread.slice(3).split(':').filter((x) => x !== s.staffId).map((x) => staffById(x)?.name || 'Former staff');
    return 'Direct message with ' + (other.join(', ') || 'HQ');
  }

  // ---------- SOS (build 32) ----------
  // SOS: press and HOLD the red SOS button for 2 s (a tap does nothing), then a 5-second CANCEL window, then it sends.
  // Sending creates an alert record (sosAlerts/<id>), starts a 60-minute live location share (the liveShares
  // machinery: 5 s updates + trail) in the job's site group (else a direct message with a manager), and asks vwg-push
  // (topic 'sos') to alarm the managers and the staff on the same job. Recipients get a full-screen red alarm with a
  // tone, the map, Acknowledge and Call. The sender sees "HQ has seen your SOS – <name> at <time>" once acknowledged.
  // The rules on who sees what are in supabase/sos_recce.sql.
  const SOS_HOLD_MS = 2000; const SOS_CANCEL_S = 5; const SOS_SHARE_MIN = 60;
  const SOS_REALERT_MS = 60000; const SOS_REALERT_FOR_MS = 60 * 60000; const SOS_SHOW_MS = 12 * 3600000;
  const sosOpen = (a) => !!a && a.status !== 'resolved';
  const sosName = (a) => staffById(a.staffId)?.name || 'A staff member';
  const sosAckedBy = (a, id) => (a.acks || []).some((k) => k.by === id);
  const sosShare = (a) => (a && a.liveShareId ? db.liveShares.find((s) => s.id === a.liveShareId) : null);
  const sosWhere = (a) => { const s = sosShare(a); return (s && s.last) || a.geo || null; };
  const sosFirstAck = (a, admin = true) => (a.acks || []).find((k) => !admin || staffById(k.by)?.isAdmin);
  // Sites of this person's shifts from yesterday onwards (the app's copy of my_site_ids() in the database).
  function mySiteIds() { const y = ymd(addDays(new Date(), -1)); return [...new Set(db.shifts.filter((s) => s.staffId === db.session && s.date >= y && s.siteId).map((s) => s.siteId))]; }
  // Who sees an alert (the database enforces the same): the sender, managers, and staff on the same job.
  function sosVisible(a) {
    const u = me(); if (!u || !a) return false;
    return a.staffId === u.id || !!u.isAdmin || (!!a.siteId && mySiteIds().includes(a.siteId));
  }
  const byNewest = (a, b) => b.createdAt.localeCompare(a.createdAt);
  const mySos = () => db.sosAlerts.filter((a) => a.staffId === db.session && sosOpen(a)).sort(byNewest)[0];
  const sosForMe = () => db.sosAlerts.filter((a) => a.staffId !== db.session && sosOpen(a) && sosVisible(a)).sort(byNewest);
  function sosContext() {
    const e = openEntry(db.session); const today = ymd(new Date());
    const shift = (e?.shiftId && db.shifts.find((x) => x.id === e.shiftId)) || db.shifts.filter((s) => s.staffId === db.session && s.date === today && s.status !== 'cancelled').sort(byStart)[0];
    const siteId = e?.siteId || shift?.siteId || null;
    return { siteId: siteId && (me()?.isAdmin || mySiteIds().includes(siteId)) ? siteId : null, shiftId: shift?.id || null, entryId: e?.id || null };
  }
  const sosManager = () => db.staff.filter((s) => s.active && s.isAdmin && s.id !== db.session).sort((a, b) => (a.empNo || '').localeCompare(b.empNo || ''))[0];
  const sosThread = (siteId) => (siteId ? 'site:' + siteId : 'dm:' + [db.session, sosManager()?.id || db.session].sort().join(':'));
  function geoFix(timeout) {
    return new Promise((resolve) => {
      if (!navigator.geolocation) { resolve(null); return; }
      let done = false; const t = setTimeout(() => { if (!done) { done = true; resolve(null); } }, timeout);
      navigator.geolocation.getCurrentPosition((p) => {
        if (done) return; done = true; clearTimeout(t);
        resolve({ t: new Date().toISOString(), lat: +p.coords.latitude.toFixed(5), lng: +p.coords.longitude.toFixed(5), acc: Math.round(p.coords.accuracy) });
      }, () => { if (!done) { done = true; clearTimeout(t); resolve(null); } }, { enableHighAccuracy: true, timeout, maximumAge: 15000 });
    });
  }
  function sosStartShare(a, first, thread) {
    const now = new Date(); const until = new Date(now.getTime() + SOS_SHARE_MIN * 60000); const id = 'live-' + uid();
    db.liveShares.push({ id, thread, staffId: db.session, device: deviceId(), startedAt: now.toISOString(), expiresAt: until.toISOString(), stoppedAt: null, sos: a.id,
      last: first || null, trail: first ? [{ t: first.t, lat: first.lat, lng: first.lng }] : [] });
    a.liveShareId = id; a.thread = thread;
    // The SOS alarm (topic 'sos') covers the alert, so this card does not send a message alert as well.
    db.messages.push({ id: uid(), thread, staffId: db.session, text: `🆘 SOS – live location until ${fmtTime(until)}`, live: id, sos: a.id, time: now.toISOString() });
  }
  async function sendSos(fixP) {
    const u = me(); if (!u) return null;
    const ctx = sosContext();
    // A fix taken during the cancel window is used if it is ready; otherwise the live share supplies the position.
    const first = await Promise.race([Promise.resolve(fixP || null), new Promise((r) => setTimeout(() => r(null), 300))]);
    if (!me()) return null;
    const now = new Date().toISOString();
    const a = { id: 'sos-' + uid(), staffId: u.id, status: 'open', createdAt: now, siteId: ctx.siteId, shiftId: ctx.shiftId, entryId: ctx.entryId,
      geo: first, liveShareId: null, thread: null, acks: [], log: [{ t: now, by: u.id, ev: 'SOS raised' }] };
    db.sosAlerts.push(a);
    sosStartShare(a, first, sosThread(ctx.siteId));
    addOccurrence(`SOS raised by ${u.name}`, 'sos', ctx.siteId);
    sosQueuePush(a.id); save(); syncLiveWatch();
    ui.stack = []; ui.route = 'sos'; ui.params = {}; ui.drawer = false; closeSheet(); render(); window.scrollTo(0, 0); toast(CLOUD ? 'SOS sent' : 'SOS raised (demo: this device only)');
    return a;
  }
  window.vwgSendSos = sendSos; // tests

  // The 5-second cancel window after a 2-second hold.
  let sosCd = null;
  function sosCountdown() {
    if (sosCd || !me()) return;
    const fixP = geoFix((SOS_CANCEL_S + 4) * 1000); // a fix is looked for while the person can still cancel
    const ov = document.createElement('div');
    ov.className = 'sos-cd'; ov.setAttribute('role', 'alertdialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', 'Sending SOS');
    ov.innerHTML = `<div class="sos-cd-in"><div class="sos-cd-ring" style="--k:0"><b id="sos-cd-n">${SOS_CANCEL_S}</b></div>
      <h2>Sending SOS</h2><p>HQ and your team get an alarm with your live location.</p>
      <button class="sos-cd-cancel" data-action="sos-cancel">CANCEL</button><p class="small">Tap Cancel if this was a mistake.</p></div>`;
    document.body.appendChild(ov);
    const end = Date.now() + SOS_CANCEL_S * 1000;
    sosCd = { ov, fixP, timer: setInterval(() => {
      const left = end - Date.now();
      if (left <= 0) { const p = sosCd.fixP; sosCdClose(); sendSos(p); return; }
      const n = ov.querySelector('#sos-cd-n'); if (n) n.textContent = Math.ceil(left / 1000);
      ov.querySelector('.sos-cd-ring').style.setProperty('--k', (1 - left / (SOS_CANCEL_S * 1000)).toFixed(3));
    }, 100) };
    try { if (navigator.vibrate) navigator.vibrate(200); } catch (e) { /* none */ }
  }
  function sosCdClose() { if (!sosCd) return; clearInterval(sosCd.timer); sosCd.ov.remove(); sosCd = null; }

  // Press-and-hold SOS buttons: [data-hold="sos"] (2 s, with a ring).
  let hold = null; let holdSwallowUntil = 0;
  function holdStart(el) {
    if (hold || sosCd) return;
    hold = { el, t0: Date.now(), ms: SOS_HOLD_MS, done: false, timer: null, fire: setTimeout(holdFire, SOS_HOLD_MS) };
    el.classList.add('holding'); hold.timer = setInterval(holdTick, 50); holdTick();
  }
  function holdTick() {
    if (!hold) return; const left = hold.ms - (Date.now() - hold.t0);
    hold.el.style.setProperty('--hold', Math.min(1, 1 - left / hold.ms).toFixed(3));
    const n = hold.el.querySelector('.sos-count'); if (n) n.textContent = left > 0 ? `Keep holding… ${Math.ceil(left / 1000)}` : '';
  }
  function holdEnd() {
    if (!hold) return; const h = hold; hold = null;
    clearTimeout(h.fire); clearInterval(h.timer); h.el.classList.remove('holding'); h.el.style.removeProperty('--hold');
    const n = h.el.querySelector('.sos-count'); if (n) n.textContent = '';
    if (!h.done) toast('Press and HOLD the SOS button for 2 seconds');
  }
  function holdFire() {
    if (!hold) return; hold.done = true; holdSwallowUntil = Date.now() + 2000; holdEnd();
    sosCountdown();
  }
  document.addEventListener('pointerdown', (ev) => { const el = ev.target.closest && ev.target.closest('[data-hold]'); if (el && (ev.button === 0 || ev.pointerType !== 'mouse')) holdStart(el); });
  ['pointerup', 'pointercancel'].forEach((t) => document.addEventListener(t, () => holdEnd()));
  document.addEventListener('keydown', (ev) => { if ((ev.key === 'Enter' || ev.key === ' ') && !ev.repeat && ev.target.closest && ev.target.closest('[data-hold]')) { ev.preventDefault(); holdStart(ev.target.closest('[data-hold]')); } if (ev.key === 'Escape' && sosCd) { sosCdClose(); toast('SOS cancelled'); } });
  document.addEventListener('keyup', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') holdEnd(); });
  document.addEventListener('contextmenu', (ev) => { if (ev.target.closest && ev.target.closest('[data-hold]')) ev.preventDefault(); });

  // Phone alarm: vwg-push (topic 'sos') once the alert is on the server, then again every 60 s while nobody has
  // acknowledged it (for up to an hour). The function checks the caller is the sender and limits repeats itself.
  const SOS_Q = 'vwg-sos-push'; const sosPushedAt = new Map(); let sosPushCheckAt = 0;
  const sosQ = () => { try { return JSON.parse(localStorage.getItem(SOS_Q) || '[]'); } catch (e) { return []; } };
  const sosQSave = (q) => { try { localStorage.setItem(SOS_Q, JSON.stringify(q.slice(-20))); } catch (e) { /* full */ } };
  function sosQueuePush(id) { if (CLOUD) sosQSave([...sosQ(), id]); }
  function sosPushTick() {
    if (!CLOUD || !cloud.sb || !db.session) return;
    const synced = db.sync.synced.sosAlerts || {}; const now = Date.now(); const q = sosQ(); const keep = [];
    const invoke = (a) => { sosPushedAt.set(a.id, now); try { Promise.resolve(cloud.sb.functions.invoke('vwg-push', { body: { topic: 'sos', alertId: a.id } })).catch(() => {}); } catch (e) { /* retried */ } };
    q.forEach((id) => {
      const a = db.sosAlerts.find((x) => x.id === id);
      if (!a || a.staffId !== db.session || a.status === 'resolved' || now - Date.parse(a.createdAt) > SOS_REALERT_FOR_MS) return;
      if (!synced[id]) { keep.push(id); return; }
      invoke(a);
    });
    sosQSave(keep);
    db.sosAlerts.forEach((a) => {
      if (a.staffId !== db.session || a.status !== 'open' || !synced[a.id] || keep.includes(a.id) || q.includes(a.id)) return;
      const age = now - Date.parse(a.createdAt); if (age > SOS_REALERT_FOR_MS) return;
      if (now - (sosPushedAt.get(a.id) || Date.parse(a.createdAt)) >= SOS_REALERT_MS) invoke(a);
    });
  }

  // In-app alarm for the people an alert is for (never the sender).
  const sosHidden = new Set(); const sosAckSeen = new Map(); let sosToneT = null; let sosAlarmEl = null; let sosNotified = null;
  function sosTone() {
    window.vwgSosTones = (window.vwgSosTones || 0) + 1;
    try {
      if (navigator.vibrate) navigator.vibrate([600, 200, 600, 200, 600]);
      if (!audioCtx) return;
      const t0 = audioCtx.currentTime;
      for (let i = 0; i < 6; i++) {
        const o = audioCtx.createOscillator(); const g = audioCtx.createGain(); const at = t0 + i * 0.32;
        o.type = 'square'; o.frequency.setValueAtTime(i % 2 ? 740 : 988, at); o.connect(g); g.connect(audioCtx.destination);
        g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.25, at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.28);
        o.start(at); o.stop(at + 0.3);
      }
    } catch (e) { /* no audio */ }
  }
  function sosHousekeeping() {
    // The sender's own phone: stop the share when the alert is resolved; buzz once when HQ acknowledges an SOS.
    let changed = false;
    db.sosAlerts.forEach((a) => {
      if (a.staffId !== db.session) return;
      const s = sosShare(a);
      if (!sosOpen(a) && s && liveOn(s) && s.staffId === db.session) { stopLiveShare(s, 'SOS resolved'); changed = true; }
      const n = (a.acks || []).length; const was = sosAckSeen.get(a.id);
      if (was !== undefined && n > was && sosOpen(a)) {
        const k = a.acks[a.acks.length - 1];
        try { if (navigator.vibrate) navigator.vibrate([150, 80, 150]); } catch (e) { /* none */ }
        toast(`${staffById(k.by)?.isAdmin ? 'HQ' : staffById(k.by)?.name || 'Your team'} has seen your SOS`);
      }
      sosAckSeen.set(a.id, n);
    });
    if (changed) { save(); syncLiveWatch(); }
  }
  function sosCheck() {
    if (!me()) { sosAlarmClose(); return; }
    sosHousekeeping();
    const list = sosForMe().filter((a) => !sosAckedBy(a, db.session) && !sosHidden.has(a.id) && Date.now() - Date.parse(a.createdAt) < SOS_SHOW_MS);
    if (HQ) hqSosNotify(list);
    if (!list.length) { sosAlarmClose(); return; }
    sosAlarmShow(list[0], list.length);
  }
  function sosAlarmShow(a, n) {
    const s = staffById(a.staffId); const site = siteById(a.siteId); const share = sosShare(a); const g = sosWhere(a);
    const first = (s?.name || 'them').split(' ')[0];
    if (!sosAlarmEl) {
      sosAlarmEl = document.createElement('div'); sosAlarmEl.className = 'sos-alarm'; sosAlarmEl.setAttribute('role', 'alertdialog'); sosAlarmEl.setAttribute('aria-modal', 'true');
      sosAlarmEl.innerHTML = '<div class="sa-in"><div id="sa-info"></div><div id="sa-mapbox"></div><div id="sa-btns"></div></div>';
      document.body.appendChild(sosAlarmEl); document.body.classList.add('sos-alarm-open');
      sosTone(); sosToneT = setInterval(sosTone, 4000);
    }
    sosAlarmEl.setAttribute('aria-label', `SOS – ${sosName(a)}`);
    const info = `<div class="sa-badge">SOS</div><h2 id="sa-title">SOS – ${esc(sosName(a))}</h2>
      <div class="sa-sub">${fmtTime(new Date(a.createdAt))}${site ? ' · ' + esc(site.name) : ''}${g ? ` · ±${g.acc} m · updated <span class="live-ago" data-t="${g.t || a.createdAt}">${liveAgo(g.t || a.createdAt)}</span>` : ' · no location yet'}</div>
      ${(a.acks || []).length ? `<div class="sa-acks">Seen by ${a.acks.map((k) => esc(staffById(k.by)?.name || 'staff') + ' ' + fmtTime(new Date(k.at))).join(', ')}</div>` : ''}
      ${n > 1 ? `<div class="sa-more">${n - 1} more alert${n > 2 ? 's' : ''} after this one</div>` : ''}`;
    const box = sosAlarmEl.querySelector('#sa-info'); if (box.dataset.h !== info) { box.dataset.h = info; box.innerHTML = info; }
    const mapKey = a.id + '|' + (share && share.last ? share.id : g ? 'geo' : 'none');
    const mb = sosAlarmEl.querySelector('#sa-mapbox');
    if (mb.dataset.k !== mapKey) {
      mb.dataset.k = mapKey;
      mb.innerHTML = share && share.last ? `<div class="live-map sa-map" data-share="${share.id}" role="img" aria-label="Map of ${esc(sosName(a))}'s location"></div>` : '';
      if (share && share.last) mountLiveMaps();
    }
    const btns = `${g ? `<div class="live-links">${liveLinks(g)}</div>` : ''}
      <button class="btn btn-block sa-ack" data-action="sos-ack" data-id="${a.id}">Acknowledge</button>
      <div class="sa-row">${s?.phone ? `<a class="btn sa-call" href="tel:${esc(s.phone.replace(/\s+/g, ''))}">Call ${esc(first)}</a>` : ''}<a class="btn sa-999" href="tel:${esc(CONFIG.emergencyPhone)}">Call ${esc(CONFIG.emergencyPhone)}</a></div>
      <div class="sa-row"><button class="btn sa-ghost" data-action="sos-open" data-id="${a.id}">Details</button><button class="btn sa-ghost" data-action="sos-hide" data-id="${a.id}">Hide</button></div>`;
    const bb = sosAlarmEl.querySelector('#sa-btns'); if (bb.dataset.h !== btns) { bb.dataset.h = btns; bb.innerHTML = btns; }
  }
  function sosAlarmClose() {
    if (!sosAlarmEl) return;
    clearInterval(sosToneT); sosToneT = null; sosAlarmEl.remove(); sosAlarmEl = null; document.body.classList.remove('sos-alarm-open'); lmPrune();
  }
  // HQ desktop pop-up (with "Turn on alerts") for each new alert.
  function hqSosNotify(list) {
    const ids = list.map((a) => a.id);
    if (sosNotified === null) { sosNotified = new Set(); }
    ids.filter((id) => !sosNotified.has(id)).forEach((id) => {
      sosNotified.add(id); if (!hq.alertsOn) return;
      const a = db.sosAlerts.find((x) => x.id === id);
      try { new Notification(`SOS – ${sosName(a)}`, { body: 'Open the HQ console.', icon: 'icon-192.png', requireInteraction: true, tag: 'sos-' + id }); } catch (e) { /* not allowed */ }
    });
  }
  function sosAck(id) {
    const a = db.sosAlerts.find((x) => x.id === id); if (!a || a.staffId === db.session || !sosVisible(a)) return;
    if (!sosAckedBy(a, db.session)) {
      const t = new Date().toISOString();
      a.acks = [...(a.acks || []), { by: db.session, at: t }];
      if (a.status === 'open') a.status = 'acknowledged';
      a.log = [...(a.log || []), { t, by: db.session, ev: 'acknowledged' }];
      save(); toast(`SOS acknowledged`);
    }
    sosCheck(); render();
  }
  const canResolveSos = (a) => !!a && sosOpen(a) && (me()?.isAdmin || a.staffId === db.session);
  function sheetSosResolve(id) {
    const a = db.sosAlerts.find((x) => x.id === id); if (!canResolveSos(a)) return;
    const mine = a.staffId === db.session;
    openSheet(`<h2>${mine ? "I'm safe – end my SOS" : `Resolve SOS – ${esc(sosName(a))}`}</h2>
      <form class="form"><p class="muted" style="margin-top:0">${mine ? 'This tells HQ and your team you are safe, stops the alarm and stops sharing your location.' : 'Closes the alert for everyone. The note is kept on the incident record.'}</p>
      <div class="field"><label>What happened / outcome</label><textarea class="input" name="note" required placeholder="${mine ? "I'm safe." : 'e.g. Spoke to them, false alarm / police attended'}">${mine ? "I'm safe." : ''}</textarea></div>
      <div class="error"></div><button class="btn btn-gold btn-block" type="submit">${mine ? "I'm safe – resolve" : 'Mark resolved'}</button></form>`, (d) => {
      const note = (d.note || '').trim(); if (note.length < 2) return 'Add a short note';
      const b = db.sosAlerts.find((x) => x.id === id); if (!canResolveSos(b)) return null;
      const t = new Date().toISOString();
      Object.assign(b, { status: 'resolved', resolvedAt: t, resolvedBy: db.session, resolution: note.slice(0, 1000) });
      b.log = [...(b.log || []), { t, by: db.session, ev: 'resolved', note: note.slice(0, 1000) }];
      addOccurrence(`SOS for ${sosName(b)} resolved: ${note.slice(0, 200)}`, 'sos', b.siteId);
      sosHousekeeping(); save(); sosCheck(); render(); toast(`SOS resolved`);
      return null;
    });
  }
  // Fixed red SOS button (staff app), the hold ring, and the strip shown while an alert is open.
  const sosFabHtml = () => `<button class="sos-fab" data-hold="sos" aria-label="SOS: press and hold for 2 seconds"><span>SOS</span><i class="sos-count" aria-hidden="true"></i></button>`;
  function sosStrip() {
    const mine = HQ ? null : mySos(); const others = sosForMe();
    if (!mine && !others.length) return '';
    const nav = HQ ? 'hq-sos' : 'sos';
    if (others.length) { const a = others[0]; return `<button class="sos-strip" data-nav="${nav}">🆘 ${others.length > 1 ? `${others.length} active alerts · ` : ''}SOS – ${esc(sosName(a))} · ${sosAckedBy(a, db.session) ? 'you acknowledged' : 'tap to respond'}</button>`; }
    const k = sosFirstAck(mine);
    return `<button class="sos-strip mine" data-nav="sos">🆘 Your SOS is active · ${k ? 'HQ has seen it' : 'waiting for HQ'} · tap for details</button>`;
  }
  function sosStatusText(a) {
    if (CLOUD && !(db.sync.synced.sosAlerts || {})[a.id]) return `<b>Sending…</b> If this does not change to <b>Sent</b> in a few seconds you may have no signal: <b>call ${esc(CONFIG.emergencyPhone)}</b>.`;
    const k = sosFirstAck(a); const t = (a.acks || [])[0];
    if (k) return `<b>HQ has seen your SOS – ${esc(staffById(k.by)?.name || 'HQ')} at ${fmtTime(new Date(k.at))}</b>`;
    if (t) return `<b>${esc(staffById(t.by)?.name || 'Your team')} has seen your SOS at ${fmtTime(new Date(t.at))}.</b> Waiting for HQ…`;
    return CLOUD ? `<b>SOS sent at ${fmtTime(new Date(a.createdAt))}.</b> HQ and your team have been alerted. Waiting for HQ to acknowledge…` : `<b>SOS raised at ${fmtTime(new Date(a.createdAt))}.</b> Demo mode: the alert stays on this device.`;
  }
  function sosLogHtml(a) {
    return `<ul class="sos-log">${(a.log || []).map((x) => `<li><time>${fmtStamp(x.t)}</time> ${esc(cap(x.ev))} · ${esc(staffById(x.by)?.name || 'Unknown')}${x.note ? ` · “${esc(x.note)}”` : ''}</li>`).join('')}</ul>`;
  }
  function sosCardHtml(a, { map = true } = {}) {
    const s = staffById(a.staffId); const site = siteById(a.siteId); const g = sosWhere(a); const share = sosShare(a);
    return `<div class="sos-card ${sosOpen(a) ? 'open' : 'done'}" data-sos="${a.id}">
      <div class="sos-card-head"><span class="sa-badge">SOS</span><b>SOS – ${esc(sosName(a))}</b>${sosOpen(a) ? '' : ' <span class="status st-confirmed">Resolved</span>'}</div>
      <div class="small">${fmtStamp(a.createdAt)}${site ? ' · ' + esc(site.name) : ''}${g ? ` · ±${g.acc} m · <span class="live-ago" data-t="${g.t || a.createdAt}">${liveAgo(g.t || a.createdAt)}</span>` : ' · no location'}</div>
      <div class="small">${(a.acks || []).length ? 'Acknowledged by ' + a.acks.map((k) => `${esc(staffById(k.by)?.name || 'staff')} ${fmtTime(new Date(k.at))}`).join(', ') : sosOpen(a) ? '<b>Not acknowledged yet</b>' : ''}</div>
      ${a.resolvedAt ? `<div class="small">Resolved by ${esc(staffById(a.resolvedBy)?.name || 'Unknown')} ${fmtStamp(a.resolvedAt)} · “${esc(a.resolution || '')}”</div>` : ''}
      ${map && share && share.last && sosOpen(a) ? `<div class="live-map-wrap"><div class="live-map" data-share="${share.id}" role="img" aria-label="Map of ${esc(sosName(a))}'s location"></div><button class="live-expand" data-action="live-full" data-id="${share.id}">⤢ Full map</button></div>` : ''}
      ${g ? `<div class="live-links">${liveLinks(g)}</div>` : ''}
      <div class="sos-card-btns">${sosOpen(a) && a.staffId !== db.session && !sosAckedBy(a, db.session) ? `<button class="btn btn-red btn-sm" data-action="sos-ack" data-id="${a.id}">Acknowledge</button>` : ''}
        ${canResolveSos(a) ? `<button class="btn btn-gold btn-sm" data-action="sos-resolve" data-id="${a.id}">Resolve</button>` : ''}
        ${sosOpen(a) && s?.phone && a.staffId !== db.session ? `<a class="btn btn-ghost btn-sm" href="tel:${esc(s.phone.replace(/\s+/g, ''))}">Call ${esc(s.name.split(' ')[0])}</a>` : ''}</div>
      <details class="sos-details"><summary>Incident log</summary>${sosLogHtml(a)}</details>
    </div>`;
  }
  function viewSos() {
    const a = mySos(); const others = sosForMe();
    const recent = db.sosAlerts.filter((x) => sosVisible(x) && !sosOpen(x) && Date.now() - Date.parse(x.resolvedAt || x.createdAt) < 7 * 86400000).sort(byNewest).slice(0, 10);
    return topbar('SOS & Emergency') + `<div class="page white"><div class="pad">
      ${a ? `<div class="sos-mine" role="status"><div class="sos-mine-head">🆘 SOS ACTIVE</div><p>${sosStatusText(a)}</p>
          <p class="small">Your live location is shared${a.thread && a.thread.startsWith('site:') ? ' with your team and HQ' : ' with HQ'} until ${sosShare(a) ? fmtTime(new Date(sosShare(a).expiresAt)) : '—'}. Keep the app open on screen.</p>
          <a class="btn btn-block sos-999" href="tel:${esc(CONFIG.emergencyPhone)}">Call ${esc(CONFIG.emergencyPhone)}</a>
          ${a.thread ? `<button class="btn btn-ghost btn-block" data-nav="thread" data-id="${esc(a.thread)}" style="margin-top:8px">Open the conversation</button>` : ''}
          <button class="btn btn-gold btn-block" data-action="sos-resolve" data-id="${a.id}" style="margin-top:8px">I'm safe – end SOS</button>
          <details class="sos-details"><summary>Incident log</summary>${sosLogHtml(a)}</details></div>`
        : `<div class="sos-hold-wrap"><button class="sos-big" data-hold="sos" aria-label="SOS: press and hold for 2 seconds"><b>SOS</b><span>PRESS &amp; HOLD</span><i class="sos-count" aria-hidden="true"></i></button>
          <p class="small muted">Hold for 2 seconds, then you have 5 seconds to cancel. HQ and your team on this job get an alarm with your live location for ${SOS_SHARE_MIN} minutes.</p></div>`}
      <div class="em-calls"><a class="em-999" href="tel:999">Call 999</a><a class="em-112" href="tel:112">Call 112</a></div>
      <div class="sos-links"><button class="btn btn-dark btn-block" data-action="em-here">🏥 Nearest A&amp;E, police &amp; fire</button>
        <button class="btn btn-ghost btn-block" data-nav="recces" style="margin-top:8px">Route recce</button></div>
      ${others.length ? `<h3 class="sos-h">Active alerts</h3>${others.map((x) => sosCardHtml(x)).join('')}` : ''}
      ${recent.length ? `<details class="sos-recent"><summary>Recent alerts (7 days)</summary>${recent.map((x) => sosCardHtml(x, { map: false })).join('')}</details>` : ''}
    </div></div>`;
  }
  // HQ: active alerts (map + trail, acknowledge, resolve) and the last 30 days for the incident record.
  function viewHqSos() {
    const active = db.sosAlerts.filter((a) => sosOpen(a) && sosVisible(a)).sort(byNewest);
    const past = db.sosAlerts.filter((a) => !sosOpen(a) && Date.now() - Date.parse(a.createdAt) < 30 * 86400000).sort(byNewest);
    const rows = past.map((a) => `<tr><td class="nw">${fmtStamp(a.createdAt)}</td><td>${who(staffById(a.staffId))}</td><td>${esc(siteById(a.siteId)?.name || '—')}</td>
      <td>${(a.acks || []).map((k) => `${esc(staffById(k.by)?.name || '')} ${fmtTime(new Date(k.at))}`).join('<br>') || '—'}</td><td>${a.resolvedAt ? `${esc(staffById(a.resolvedBy)?.name || '')} ${fmtStamp(a.resolvedAt)}<span class="sub">${esc(a.resolution || '')}</span>` : '—'}</td><td><details><summary>Log</summary>${sosLogHtml(a)}</details></td></tr>`);
    return `<section class="hq-panel"><div class="hq-panel-head"><h2>🆘 Active alerts (${active.length})</h2><span class="muted small">Live location updates about every 5 s while the sender's app is open</span></div>
        ${active.length ? `<div class="hq-sos-grid">${active.map((a) => sosCardHtml(a)).join('')}</div>` : '<div class="empty">No active SOS alerts.</div>'}</section>
      <section class="hq-panel"><div class="hq-panel-head"><h2>Last 30 days</h2></div>${hqTable(['Raised', 'Staff', 'Site', 'Acknowledged', 'Resolved', ''], rows, 'No resolved alerts in the last 30 days.')}</section>`;
  }

  // ---------- Emergency services finder + route recce (build 32) ----------
  // A&E, police and fire stations come from uk-services.json, shipped with the app and kept for offline use
  // (UK only; official open data, built by tools/build_uk_services.py). Outside the UK the app never says "none":
  // it shows 112 first and a Google Maps search.
  // Two free public OpenStreetMap services are still called straight from the phone:
  //   OSRM demo server (router.project-osrm.org) for driving routes and drive times,
  //   Nominatim (nominatim.openstreetmap.org) to turn an address into a position (max 1 request a second).
  // Both have fair-use limits: fine for our volume (a few searches per job). Addresses are cached on the phone
  // for 30 days. If use grows, move to self-hosted or paid equivalents. A browser can't set its own User-Agent,
  // so these services see the app's address as the Referer, which is how they ask web apps to identify
  // themselves. Data © OpenStreetMap contributors (ODbL), credited wherever it is shown.
  const OSRM = 'https://router.project-osrm.org';
  const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
  const OSM_CACHE = 'vwg-osm-cache'; const OSM_TTL = 24 * 3600000; const GEOCODE_TTL = 30 * 86400000;
  const OSM_CREDIT = 'Map data © <a class="link" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>';
  const SVC_KINDS = [['ae', '24-hour A&E', '#c62828'], ['police', 'Police stations', '#1f5fae'], ['fire', 'Fire stations', '#e65100']];
  const SVC_NAME = { ae: 'Hospital A&E', police: 'Police station', fire: 'Fire station' };
  const SVC_COLOR = Object.fromEntries(SVC_KINDS.map(([k, , c]) => [k, c]));
  function osmCacheAll() { try { return JSON.parse(localStorage.getItem(OSM_CACHE) || '{}'); } catch (e) { return {}; } }
  function osmCacheGet(k) { const e = osmCacheAll()[k]; return e && Date.now() - e.t < (e.ttl || OSM_TTL) ? e.v : null; }
  function osmCachePut(k, v, ttl = OSM_TTL) {
    const c = osmCacheAll(); c[k] = { t: Date.now(), ttl, v };
    const keep = Object.keys(c).filter((x) => Date.now() - c[x].t < (c[x].ttl || OSM_TTL)).sort((a, b) => c[b].t - c[a].t).slice(0, 60);
    try { localStorage.setItem(OSM_CACHE, JSON.stringify(Object.fromEntries(keep.map((x) => [x, c[x]])))); } catch (e) { /* full: no cache */ }
  }
  async function osmFetch(url, opts = {}, ms = 20000) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { ...opts, signal: ctl.signal, credentials: 'omit', referrerPolicy: 'strict-origin-when-cross-origin' });
      if (!r.ok) throw new Error(r.status === 429 ? 'the free map service is busy' : `the map service answered ${r.status}`);
      return await r.json();
    } catch (e) { throw new Error(e.name === 'AbortError' ? 'the map service took too long' : /fetch|network/i.test(e.message) ? 'no connection to the map service' : e.message); } finally { clearTimeout(t); }
  }
  // Northern Ireland and Great Britain are kept apart: the nearest place in a straight line can be across the sea.
  const isNi = (lat, lng) => lat > 53.9 && lat < 55.38 && lng < -5.38 && !(lat > 55.25 && lng > -6);
  // The list is loaded once, when first needed. A failed or damaged load throws and is never remembered, so it
  // can't be shown (or saved) as "nothing nearby".
  let svcP = null;
  function svcData() {
    if (!svcP) {
      svcP = (async () => {
        const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15000);
        try {
          const r = await fetch('./uk-services.json', { signal: ctl.signal }); if (!r.ok) throw new Error('missing');
          const d = await r.json();
          if (!(d.ae?.length > 150 && d.police?.length > 500 && d.fire?.length > 500 && d.uk?.length)) throw new Error('incomplete');
          const places = SVC_KINDS.flatMap(([kind]) => d[kind].map(([name, lat, lng, addr, note], i) => ({ id: kind + i, kind, name, lat, lng, addr: addr || '', note: note || '', ni: isNi(lat, lng) })));
          return { date: d.date, places, uk: d.uk };
        } catch (e) { throw new Error('the emergency services list did not load'); } finally { clearTimeout(t); }
      })();
      svcP.catch(() => { svcP = null; });
    }
    return svcP;
  }
  // Inside the UK outline, or within 3 km of it (the outline is simplified along the coast)?
  function inUk(d, lat, lng) {
    const k = Math.cos(lat * Math.PI / 180) * 111320; let near = false;
    const hit = d.uk.some((ring) => {
      let inside = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [yi, xi] = ring[i]; const [yj, xj] = ring[j];
        if ((yi > lat) !== (yj > lat) && lng < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
        const ax = (xj - lng) * k, ay = (yj - lat) * 110540, dx = (xi - xj) * k, dy = (yi - yj) * 110540; const l = dx * dx + dy * dy;
        const t = l ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l)) : 0; if (Math.hypot(ax + t * dx, ay + t * dy) < 3000) near = true;
      }
      return inside;
    });
    return hit || near;
  }
  // The nearest of each kind to a point, however far away. Outside the UK: { outside: true } and no places.
  async function findServices(lat, lng) {
    const d = await svcData(); const at = new Date().toISOString();
    if (!inUk(d, lat, lng)) return { lat, lng, at, date: d.date, outside: true, places: [] };
    const ni = isNi(lat, lng);
    const all = d.places.filter((p) => p.ni === ni).map((p) => ({ ...p, dist: distanceM({ lat, lng }, p) })).sort((a, b) => a.dist - b.dist);
    return { lat, lng, at, date: d.date, outside: false, ni, places: SVC_KINDS.flatMap(([k]) => all.filter((p) => p.kind === k).slice(0, 8)) }; // 5 are shown, after sorting by drive time
  }
  // Drive time + road distance from one point to each place (one OSRM table request). Best effort.
  async function driveTimes(from, places) {
    if (!places.length) return;
    try {
      const pts = [from, ...places].map((p) => `${p.lng},${p.lat}`).join(';');
      const d = await osmFetch(`${OSRM}/table/v1/driving/${pts}?sources=0&annotations=duration,distance`, {}, 15000);
      places.forEach((p, i) => { const s = d.durations?.[0]?.[i + 1]; const m = d.distances?.[0]?.[i + 1]; if (s != null) p.drive = { s: Math.round(s), m: m != null ? Math.round(m) : null }; });
    } catch (e) { /* straight-line distance only */ }
  }
  // Address -> position (Nominatim), one request a second at most, cached 30 days.
  let nomLast = 0; let nomChain = Promise.resolve();
  function geocode(q) {
    q = String(q || '').trim(); if (!q) return Promise.resolve(null);
    const key = 'geo:' + q.toLowerCase(); const hit = osmCacheGet(key); if (hit) return Promise.resolve(hit);
    const run = async () => {
      const wait = nomLast + 1100 - Date.now(); if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      nomLast = Date.now();
      const d = await osmFetch(`${NOMINATIM}?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`, { headers: { 'Accept-Language': 'en-GB,en' } }, 15000);
      const g = d && d[0] ? { lat: +(+d[0].lat).toFixed(5), lng: +(+d[0].lon).toFixed(5), label: d[0].display_name } : null;
      if (g) osmCachePut(key, g, GEOCODE_TTL);
      return g;
    };
    const p = nomChain.then(run, run); nomChain = p.catch(() => {}); return p;
  }
  const fmtMins = (s) => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${pad(m % 60)} min`; };
  const fmtKm = (m) => (m >= 1000 ? `${(m / 1000).toFixed(m >= 10000 ? 0 : 1)} km` : `${Math.round(m)} m`);
  // By name and full postcode where the list has one (it leads to the right entrance), else by position.
  const navDest = (p) => (p.kind && /(^|\s)[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}$/.test(p.addr || '') && !/near /.test(p.addr) ? encodeURIComponent(`${p.name}, ${p.addr}`) : `${p.lat},${p.lng}`);
  const navTo = (p) => {
    const to = navDest(p);
    return `<a class="btn btn-gold btn-sm" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&amp;destination=${to}&amp;travelmode=driving">Navigate</a><a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="https://maps.apple.com/?daddr=${to}&amp;dirflg=d">Apple Maps</a>`;
  };
  // Google Maps search for what is open near a point (or near the phone): always offered, and the only list outside the UK.
  const gSearch = (what, pt) => `https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(what + (pt ? ` near ${pt.lat},${pt.lng}` : ' near me'))}`;
  const gButtons = (pt) => `<div class="em-google"><a class="btn btn-dark" target="_blank" rel="noopener" href="${gSearch('hospital emergency department', pt)}">Hospitals on Google Maps</a><a class="btn btn-dark" target="_blank" rel="noopener" href="${gSearch('police station', pt)}">Police on Google Maps</a></div>`;
  const svcDateText = (d) => (d ? new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : 'unknown');
  const SVC_CREDIT = 'Emergency services list: NHS England, Public Health Scotland, StatsWales, NI Direct and data.police.uk (Open Government Licence v3.0); Wikidata. Contains OS data © Crown copyright and database right 2026. Contains Royal Mail data © Royal Mail copyright and database right 2026. Contains National Statistics data © Crown copyright and database right 2026.';
  // Run-sheet places this person can pick (their sites; managers all): yesterday to 14 days ahead.
  function runPlaces() {
    const from = ymd(addDays(new Date(), -1)); const to = ymd(addDays(new Date(), 14)); const out = [];
    const mine = new Set(myShifts().map((s) => s.siteId));
    (me()?.isAdmin ? db.sites : db.sites.filter((x) => mine.has(x.id))).forEach((site) => (site.movements || []).filter((m) => m.date >= from && m.date <= to).forEach((m) => {
      [m.from, m.to].filter(Boolean).forEach((a) => { if (!out.some((x) => x.addr === a)) out.push({ addr: a, site, date: m.date }); });
    }));
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }

  // ---------- Live routing with Google (build 33) ----------
  // Live times, routes and turns come from the Google Routes API through our own vwg-routes function (which
  // holds the key, checks the caller is staff and limits use); the map is the Maps JavaScript API. Rules we keep
  // (Google Maps Platform Terms 3.2.3 + Routes API service terms 20, read 12 Dec 2026):
  //   * Google's routes, times and turns are only shown with a Google map, never with the Leaflet / OSM one. Without
  //     Google (not set up, refused, quota, no signal) the whole view falls back to OSRM + Leaflet, marked typical.
  //   * They stay in memory (`gl`, `gem` below) while the screen is open: never in ui.rc, db, localStorage, the
  //     offline cache or a printout, and not sent to another service (A&E, police and fire stations come from the
  //     app's own list and are matched to the route on the phone).
  //   * No navigation of our own: a list of turns that doesn't move, and a button that opens Google Maps or Waze.
  // SOS and live location don't use any of this.
  const G_REFRESH = 3 * 60000; const G_MAX_AUTO = 10; // live times refresh every 3 min, 10 times, then wait for a tap
  const G_TERMS = 'https://maps.google.com/help/terms_maps/'; const G_PRIVACY = 'https://policies.google.com/privacy';
  const TYPICAL = 'typical time, no live traffic';
  const G_WHY = { quota: 'today’s live traffic allowance is used up', busy: 'too many live requests in the last minute', config: 'live traffic is not switched on', signin: 'sign in again for live traffic',
    key: 'Google did not accept the map', map: 'the Google map could not load', none: 'Google found no driving route', google: 'Google did not answer', offline: 'no connection to the live traffic service' };
  let gl = null;   // the live routes on screen (memory only)
  let gem = null;  // live drive times in the emergency finder (memory only)
  let gDead = ''; let gLibP = null; let gMap = null; let gSeq = 0;
  const G_ON = () => !!CONFIG.googleMapsKey && !gDead && (CLOUD || !!window.VWG_TEST_ROUTES);
  const fmtMi = (m) => { const mi = m / 1609.344; return mi < 0.19 ? `${Math.max(10, Math.round(m * 1.09361 / 10) * 10)} yd` : `${mi < 10 ? mi.toFixed(1) : Math.round(mi)} mi`; };
  const gCredit = () => `<span class="gl-by">Live times, routes and turns: <span class="gl-gm" translate="no">Google Maps</span> · <a class="link" href="${G_TERMS}" target="_blank" rel="noopener">Terms</a> · <a class="link" href="${G_PRIVACY}" target="_blank" rel="noopener">Privacy</a></span>`;
  const gErr = (why) => Object.assign(new Error(G_WHY[why] || G_WHY.google), { why: G_WHY[why] ? why : 'google' });
  async function gCall(body) {
    if (navigator.onLine === false) throw gErr('offline');
    let t; const timeout = new Promise((_, rej) => { t = setTimeout(() => rej(gErr('google')), 20000); });
    try {
      const ask = window.VWG_TEST_ROUTES ? window.VWG_TEST_ROUTES(body) : cloud.sb.functions.invoke('vwg-routes', { body });
      const { data, error } = await Promise.race([ask, timeout]);
      if (!error) return data || {};
      let why = error.name === 'FunctionsFetchError' ? 'offline' : 'google';
      try { why = (await error.context.json()).reason || why; } catch (e) { /* no reason given */ }
      throw gErr(why);
    } catch (e) { throw e.why ? e : gErr('google'); } finally { clearTimeout(t); }
  }
  // Maps JavaScript API: loaded the first time a live route is planned. One map is made per visit and moved from
  // screen draw to screen draw, because Google counts (and bills) every new map.
  function gLib() {
    if (window.google?.maps?.Map) return Promise.resolve();
    if (!gLibP) {
      window.gm_authFailure = () => gDie('key');
      gLibP = new Promise((resolve, reject) => {
        const js = document.createElement('script');
        const bad = () => { gLibP = null; js.remove(); reject(gErr('map')); };
        const t = setTimeout(bad, 15000);
        window.vwgMapsReady = () => { clearTimeout(t); window.google.maps.importLibrary('maps').then(() => resolve(), bad); };
        js.async = true; js.onerror = () => { clearTimeout(t); bad(); };
        js.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(CONFIG.googleMapsKey)}&v=quarterly&loading=async&language=en-GB&region=GB&callback=vwgMapsReady`;
        document.head.appendChild(js);
      });
    }
    return gLibP;
  }
  // Google refused the key (wrong website, API off, billing): no live routes until the app is opened again.
  function gDie(why) {
    if (gDead) return;
    gDead = why; const had = gFor(ui.rc) && ui.route === 'recce'; gClear(); gem = null;
    if (had) { ui.rc.tried = true; rcPlan(); } else if (ui.route === 'recce' || ui.route === 'emergency') render();
  }
  function gLine(s) { // Google's encoded polyline -> [[lat, lng], ...]
    const out = []; let i = 0; let la = 0; let ln = 0;
    const next = () => { let b, sh = 0, r = 0; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; };
    while (i < s.length) { la += next(); ln += next(); out.push([la / 1e5, ln / 1e5]); }
    return out;
  }
  // "Leave at": the recce's date + time. No time, or a time that has passed, means leave now.
  function gDepart(d) {
    const today = ymd(new Date()); const day = d.date || today;
    if (!d.dep) return { at: null, note: day > today ? `Times are for leaving now. Set “Leave at” to see the traffic expected on ${dmy(parseYmd(day))}.` : '' };
    const t = new Date(`${day}T${d.dep}`);
    if (Number.isNaN(t.getTime())) return { at: null, note: '' };
    if (t.getTime() < Date.now() + 60000) return { at: null, note: `${d.dep} on ${dmy(parseYmd(day))} has already passed: showing times for leaving now.` };
    return { at: t, note: '' };
  }

  // ----- Which notes belong to which route -----
  // d.routes holds the person's own data per route ("slots": the name they typed, notes, route number); in the
  // typical-time view also the OSRM route. Slot i belongs to the route shown i-th; slots after that have no route
  // today. Google may list routes in another order next time and its road names may not be saved, so a reopened
  // recce is matched on the name the person typed (looked for in today's roads and turns); without a clear match
  // the old route number is used and the person is asked to check. Within one visit, routes are matched by road.
  const rcHas = (s) => !!(s && ((s.name || '').trim() || Object.values(s.notes || {}).some((x) => (x || '').trim())));
  const gFor = (d) => (gl && d && gl.id === d.id && gl.routes ? gl : null);
  const rcShown = (d) => { const g = gFor(d); return g ? g.routes.length : d.routes.filter((r) => r.line).length; };
  const rcMain = (d) => ((d.main || 0) < rcShown(d) ? d.main || 0 : 0);
  const rcSlot = (s, n) => ({ n, name: (s && s.name) || '', notes: (s && s.notes) || {} });
  function rcNameHit(name, r) {
    const words = (name.toLowerCase().match(/[a-z0-9']+/g) || []).filter((w) => /^[abm]\d/.test(w) || (w.length > 3 && !/^(route|main|road|street|lane|alternate|alternative|north|south|east|west|quick|back|fast|slow|normal|usual|with|from|over|past|near|then)$/.test(w)));
    const hay = new Set(`${r.label || ''} ${r.via || ''} ${(r.steps || []).map((s) => s.t).join(' ')}`.toLowerCase().match(/[a-z0-9']+/g) || []);
    return words.length > 0 && words.every((w) => hay.has(w));
  }
  function rcSameRoad(a, b) {
    const f = (x, y) => { let hit = 0; for (let i = 0; i < 24; i++) { const p = x[Math.round((x.length - 1) * i / 23)]; if (alongRoute(y, { lat: p[0], lng: p[1] }).off < 120) hit++; } return hit / 24; };
    return a.length > 1 && b.length > 1 && f(a, b) >= 0.85 && f(b, a) >= 0.85;
  }
  // routes: today's, in the order the service gave. prev: the routes the slots belonged to on this screen, if any.
  // Returns { routes, slots, main, check }: routes reordered so known ones keep their place.
  function rcAssign(d, routes, prev) {
    const slots = d.routes || []; const own = routes.map(() => -1); const free = (j) => own[j] < 0; const check = []; const guess = new Set();
    const keep = slots.map((s, k) => rcHas(s) || (k === (d.main || 0) && (prev ? k < prev.length && k > 0 : (s.n || k + 1) > 1)));
    if (prev) prev.forEach((p, k) => { if (!slots[k]) return; const j = routes.findIndex((r, x) => free(x) && rcSameRoad(p.line, r.line)); if (j >= 0) own[j] = k; });
    else {
      slots.forEach((s, k) => {
        if (!(s.name || '').trim()) return;
        const hits = routes.map((_, j) => j).filter((j) => rcNameHit(s.name, routes[j]));
        if (hits.length === 1 && free(hits[0])) own[hits[0]] = k;
      });
    }
    slots.forEach((s, k) => { if (!keep[k] || own.includes(k)) return; const j = (s.n || k + 1) - 1; if (j < routes.length && free(j)) { own[j] = k; guess.add(k); } });
    const order = routes.map((_, j) => j);
    if (prev) order.sort((a, b) => (own[a] < 0 ? 99 + a : own[a]) - (own[b] < 0 ? 99 + b : own[b]));
    const out = order.map((j, i) => { const k = own[j]; if (guess.has(k)) check.push(i); return rcSlot(slots[k], i + 1); });
    const lost = slots.map((_, k) => k).filter((k) => keep[k] && !own.includes(k));
    let main = order.findIndex((j) => own[j] === (d.main || 0));
    if (main < 0) { const l = lost.indexOf(d.main || 0); main = l >= 0 ? routes.length + l : 0; }
    return { routes: order.map((j) => routes[j]), slots: [...out, ...lost.map((k) => rcSlot(slots[k], slots[k].n || k + 1))], main, check };
  }
  // Swap the notes (and "main") of two places, so a person can put them on the right route.
  function rcMoveNotes(i, j) {
    const d = ui.rc; if (!d || !d.routes[i] || !d.routes[j] || i === j) return;
    const a = d.routes[i]; const b = d.routes[j]; const put = (s, from) => ({ ...s, name: from.name || '', notes: from.notes || {} });
    d.routes[i] = put(a, b); d.routes[j] = put(b, a);
    if (d.main === i) d.main = j; else if (d.main === j) d.main = i;
    d.check = (d.check || []).filter((x) => x !== i && x !== j);
    const n = rcShown(d); d.routes = d.routes.filter((s, k) => k < n || rcHas(s) || k === d.main);
    render(); toast(`Notes moved to ${rcName(j)}`);
  }

  // ----- Planning and refreshing -----
  // Gets today's routes for draft d. 'ok' = shown live; 'gone' = the person left; otherwise throws why.
  async function gPlan(d, auto = false) {
    const id = d.id; const seq = ++gSeq; const dep = gDepart(d); const from = `${d.start.lat},${d.start.lng}`; const to = `${d.end.lat},${d.end.lng}`;
    const was = gFor(d); if (was) { was.loading = true; was.tryAt = Date.now(); gStatus(); }
    try {
      await gLib();
      const r = await gCall({ op: 'routes', origin: { lat: d.start.lat, lng: d.start.lng }, destination: { lat: d.end.lat, lng: d.end.lng }, ...(dep.at ? { departAt: dep.at.toISOString() } : {}) });
      const routes = (r.routes || []).map((x) => ({ ...x, line: gLine(x.line), services: [] })).filter((x) => x.line.length > 1);
      if (!routes.length) throw gErr('none');
      const cur = ui.rc; if (seq !== gSeq || !cur || cur.id !== id || ui.route !== 'recce' || gDead) return 'gone';
      const next = { id, at: Date.now(), tryAt: Date.now(), dep: dep.at, note: dep.note, from, to, autos: auto && was ? was.autos : 0, raw: routes, svc: was ? was.svc : null };
      if (was) was.loading = false;
      if (auto && rcTyping()) { was.next = next; gStatus(); } else gApply(cur, next);
      return 'ok';
    } catch (e) {
      if (was && gl === was) { was.loading = false; was.err = e.message; if (e.why === 'quota' || e.why === 'config') was.autos = G_MAX_AUTO; gStatus(); }
      throw e;
    }
  }
  const rcTyping = () => { const a = document.activeElement; return !!a && ['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName) && !!a.closest('.rc'); };
  // Puts new routes on screen. A plain refresh (same roads, same order) only updates the numbers and the map.
  function gApply(d, next) {
    const was = gFor(d); const free = d.routes.filter((r) => r.line);
    const prev = was ? was.routes : free.length && !d.moved ? free : null; // routes shown before: live ones, or the free ones
    const a = rcAssign(d, next.raw, prev);
    const plain = was && was.routes.length === a.routes.length && a.slots.length === d.routes.length && a.main === d.main && !a.check.length && !(d.check || []).length;
    delete next.raw; next.routes = a.routes; next.ver = (was ? was.ver : 0) + 1; next.fit = !plain;
    d.routes = a.slots; d.main = a.main; d.check = a.check; d.moved = false; d.liveErr = ''; d.busy = ''; gl = next;
    if (next.svc) gServices();
    if (plain) gPatch(d); else render();
  }
  async function gRefresh(auto = false) {
    const g = gl; const d = ui.rc; if (!g || !d || g.loading) return;
    if (auto) g.autos++; else { g.autos = 0; g.paused = false; }
    g.err = ''; try { await gPlan(d, auto); } catch (e) { if (!auto) toast(`Could not update: ${e.message}`); }
  }
  // Once a second while the app is on screen: is a refresh due? Never when hidden, during an SOS alarm or past the cap.
  function gTick() {
    if (gem && ui.route !== 'emergency') gem = null;
    if (gem && gem.at && !!gem.old !== emOld() && !['INPUT', 'SELECT'].includes(document.activeElement?.tagName)) { gem.old = emOld(); render(); return; }
    if (!gl) return;
    if (ui.route !== 'recce' || ui.rc?.id !== gl.id) { gClear(); return; }
    if (document.hidden) return;
    if (gl.old !== gStale()) { gl.old = gStale(); gStatus(); }
    if (gl.loading || sosAlarmEl) return;
    if (gl.next) { if (!rcTyping()) { const n = gl.next; gl.next = null; gApply(ui.rc, n); } return; }
    if (Date.now() - gl.tryAt < G_REFRESH) return;
    if (gl.dep && Date.now() < gl.dep.getTime()) return; // planned for later: the forecast doesn't need refreshing
    if (gl.autos >= G_MAX_AUTO) { if (!gl.paused) { gl.paused = true; gStatus(); } return; }
    gRefresh(true);
  }
  function gClear() {
    gl = null; gSeq++; gMeStop();
    if (gMap) { gMap.items.forEach((x) => x.setMap(null)); gMap.items = []; gMap.ver = 0; gMap.el.remove(); }
    if (ui.rc) ui.rc.tried = false;
  }
  // After each screen draw. Opening a recce works its routes out again: Google's are never saved.
  function rcEnter() {
    if (gl && (ui.route !== 'recce' || ui.rc?.id !== gl.id)) gClear();
    const d = ui.rc; if (ui.route !== 'recce' || !d) return;
    if (gFor(d)) { gMount(); return; }
    if (d.busy || d.tried || !d.routes.length || d.start.lat == null || d.end.lat == null || d.start.dirty || d.end.dirty) return;
    if (!G_ON() && d.routes.some((r) => r.line)) return;
    d.tried = true; setTimeout(() => { if (ui.rc === d && ui.route === 'recce') rcPlan(true); }, 0);
  }
  // A&E, police and fire near the routes, from the same list as the typical-time view, matched here on the phone.
  async function gFindServices(d) {
    const data = await svcData();
    const cur = ui.rc; if (cur && cur.id === d.id && gFor(cur)) { gl.svc = data; gServices(); }
  }
  const gServices = () => gl.routes.forEach((r) => rcMatch(gl.svc, r, simplifyLine(r.line, 400)));
  // Up to 3 points (the limit for Google Maps links on phones) that hold Google Maps to the chosen route: in the
  // middle of its longer stretches, where it is furthest from the other routes.
  function gVia(r, others) {
    const len = r.steps.reduce((a, s) => a + s.m, 0) || 1; let run = 0; const at = [];
    r.steps.forEach((s) => { if (s.m > len * 0.04) at.push((run + s.m / 2) / len); run += s.m; });
    [0.25, 0.5, 0.75].forEach((f) => at.push(f));
    const cum = [0]; for (let i = 1; i < r.line.length; i++) cum.push(cum[i - 1] + distanceM({ lat: r.line[i - 1][0], lng: r.line[i - 1][1] }, { lat: r.line[i][0], lng: r.line[i][1] }));
    const point = (f) => { const t = f * cum[cum.length - 1]; const i = Math.max(1, cum.findIndex((c) => c >= t)); const k = (t - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1); const A = r.line[i - 1]; const B = r.line[i]; return { f, lat: A[0] + (B[0] - A[0]) * k, lng: A[1] + (B[1] - A[1]) * k }; };
    const c = at.filter((f) => f > 0.08 && f < 0.92).map(point).map((p) => ({ ...p, apart: others.length ? Math.min(...others.map((o) => alongRoute(o.line, p).off)) : 1000 - Math.abs(p.f - 0.5) }));
    const pick = []; c.sort((a, b) => b.apart - a.apart).forEach((p) => { if (pick.length < 3 && (p.apart > 60 || !pick.length) && pick.every((q) => Math.abs(q.f - p.f) >= 0.15)) pick.push(p); });
    return pick.sort((a, b) => a.f - b.f);
  }
  const gNavUrl = (i) => {
    const via = gVia(gl.routes[i], gl.routes.filter((_, j) => j !== i));
    return `https://www.google.com/maps/dir/?api=1&destination=${gl.to}&travelmode=driving${via.length ? `&waypoints=${via.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join('%7C')}` : ''}`;
  };
  const wazeUrl = (ll) => `https://waze.com/ul?ll=${ll}&navigate=yes`;
  const navToLive = (p) => `<a class="btn btn-gold btn-sm" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&amp;destination=${navDest(p)}&amp;travelmode=driving">Navigate</a><a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="${esc(wazeUrl(`${p.lat},${p.lng}`))}">Waze</a>`;

  // ----- Live view -----
  const gStale = () => Date.now() - gl.at > 2 * G_REFRESH && !gl.dep;
  function gStatusHtml() {
    const g = gl; const when = fmtTime(new Date(g.at));
    const what = g.dep ? `Traffic expected for leaving ${esc(dmy(g.dep))} at ${fmtTime(g.dep)}` : gStale() ? `Not live now: times from ${when}` : '<i class="gl-dot" aria-hidden="true"></i>Live traffic';
    const extra = g.next ? 'New times are ready: finish typing to see them.' : g.err ? `Could not update: ${esc(g.err)}. Times are from ${when}.` : g.paused ? 'Automatic updates have paused. Tap Refresh to go on.' : '';
    return `<div class="gl-bar-main"><b>${what}</b><span class="small">updated ${when}${g.dep ? '' : ' · refreshes every 3 min'}</span></div><button class="btn btn-ghost btn-sm" data-action="gl-refresh" ${g.loading ? 'disabled' : ''}>${g.loading ? 'Updating…' : '↻ Refresh'}</button>
      ${extra ? `<div class="gl-bar-note small">${extra}</div>` : ''}${g.note ? `<div class="gl-bar-note small">${esc(g.note)}</div>` : ''}`;
  }
  function gStatus() {
    const el = document.getElementById('gl-bar'); if (!el || !gl) return;
    el.innerHTML = gStatusHtml(); el.classList.toggle('old', gStale());
    document.querySelectorAll('.gl-chip.live').forEach((c) => { c.textContent = gStale() ? `At ${fmtTime(new Date(gl.at))}` : 'Live'; c.classList.toggle('plan', gStale()); });
  }
  function gTimesHtml(r) {
    const g = gl; const delay = r.typ == null ? 0 : r.s - r.typ; const eta = new Date((g.dep ? g.dep.getTime() : g.at) + r.s * 1000); const late = delay >= 60; const old = gStale();
    return `<div class="gl-now"><b>${fmtMins(r.s)}</b><span class="gl-chip ${g.dep ? 'plan' : `live${old ? ' plan' : ''}`}">${g.dep ? 'Expected' : old ? `At ${fmtTime(new Date(g.at))}` : 'Live'}</span><span class="gl-eta">arrive <b>${fmtTime(eta)}</b></span></div>
      <div class="small">${r.typ == null ? '' : `Typical ${fmtMins(r.typ)} · <span class="${late ? 'gl-late' : 'gl-ok'}">${late ? `${fmtMins(delay)} delay` : 'no delay'}</span>`}</div>
      ${(r.warnings || []).map((w) => `<div class="small gl-warn">⚠ ${esc(w)}</div>`).join('')}`;
  }
  const gTurnsHtml = (r) => `<ol class="gl-turns">${r.steps.map((s) => { const [a, ...b] = s.t.split('\n'); return `<li><span class="gl-turn">${esc(a)}${b.length ? `<span class="small muted">${esc(b.join(' · '))}</span>` : ''}</span><span class="gl-d">${fmtMi(s.m)}</span></li>`; }).join('')}</ol>`;
  function rcSvcHtml(r, live) {
    const dist = live ? fmtMi : fmtKm; const nav = live ? navToLive : navTo; const gap = rcSvcGap(r); const mid = r.line[Math.floor(r.line.length / 2)];
    const list = SVC_KINDS.map(([k, label]) => { const l = r.services.filter((p) => p.kind === k); return l.length ? `<div class="rc-svc"><b class="em-${k}">${esc(label)}</b>${l.map((p) => `<div class="rc-svc-item"><span>${esc(p.name)}</span><span class="small muted">at ${dist(p.along)} · ${p.off < 50 ? 'on the route' : dist(p.off) + ' off'}</span><span class="rc-svc-btns">${nav(p)}</span></div>`).join('')}</div>` : ''; }).join('')
      || (r.svc === 'ok' ? `<div class="small muted">No 24-hour A&amp;E, police or fire station on our list within ${live ? '0.6 mi' : '1 km'} of this route.</div>` : '');
    return `${gap ? `<div class="em-err">${esc(gap)}</div>` : ''}${list}${gap && mid ? gButtons({ lat: mid[0], lng: mid[1] }) : ''}${r.svcDate ? `<div class="small muted">List dated ${svcDateText(r.svcDate)}. Check police opening hours.</div>` : ''}`;
  }
  const gSvcBody = (d, r) => (gl.svc || d.svcErr ? rcSvcHtml(r, true) : '<div class="small muted">Looking…</div>');
  const gSvcCount = (r) => (gl.svc && r.svc === 'ok' ? String(r.services.length) : '–');
  const rcNotesHtml = (s, i, d, main) => `<details ${main || (d.check || []).includes(i) ? 'open' : ''}><summary>Notes</summary>${RC_NOTES.map(([k, label]) => `<div class="field"><label>${label}</label><textarea class="input" rows="2" data-rc-note="${i}:${k}" ${d.ro ? 'readonly' : ''}>${esc((s.notes || {})[k] || '')}</textarea></div>`).join('')}</details>`;
  const rcOwnName = (s, i, d) => (d.ro ? (s.name ? `<div class="small rc-own">Named “<b>${esc(s.name)}</b>”</div>` : '') : `<div class="field rc-own"><label>Your name for this route</label><input class="input" data-rc-name="${i}" maxlength="60" value="${esc(s.name || '')}" placeholder="Best: its main road, e.g. High Street" autocomplete="off"></div>`);
  function rcCheckHtml(s, i, d) {
    if (!(d.check || []).includes(i)) return '';
    const others = d.routes.slice(0, rcShown(d)).map((_, j) => j).filter((j) => j !== i);
    return `<div class="gl-check" role="note"><b>${rcHas(s) ? 'Check: do these notes belong to this road?' : 'Check: is this still your main route?'}</b><div class="small">The routes were worked out again and may be in a different order from when ${s.name ? `“${esc(s.name)}” was saved, and that name was not found in one route only` : 'these notes were saved'}.</div>
      <button class="btn btn-gold btn-sm" data-action="rc-check-ok" data-i="${i}">Yes, keep here</button>${others.map((j) => `<button class="btn btn-ghost btn-sm" data-action="rc-move" data-i="${i}" data-j="${j}">Move to ${rcName(j)}</button>`).join('')}</div>`;
  }
  function rcLostHtml(d) {
    const n = rcShown(d); const lost = d.routes.map((s, k) => [s, k]).slice(n); if (!n || !lost.length) return '';
    return `<section class="rc-route gl-lost"><b>Saved for a route that isn’t offered now</b>${lost.map(([s, k]) => `<div class="gl-lost-item">${s.name ? `<b>${esc(s.name)}</b> ` : ''}${k === d.main ? '<span class="small">(was the main route)</span>' : ''}
      ${RC_NOTES.filter(([x]) => (s.notes || {})[x]).map(([x, label]) => `<div class="small"><b>${label}:</b> ${esc(s.notes[x])}</div>`).join('')}
      <div class="rc-svc-btns">${d.routes.slice(0, n).map((_, j) => `<button class="btn btn-ghost btn-sm" data-action="rc-move" data-i="${k}" data-j="${j}">Put on ${rcName(j)}</button>`).join('')}</div></div>`).join('')}</section>`;
  }
  function gRouteHtml(i, d) {
    const r = gl.routes[i]; const s = d.routes[i]; const main = i === rcMain(d);
    return `<section class="rc-route ${main ? 'main' : ''}"><div class="rc-route-head"><span class="rc-sw" style="background:${rcColor(d, i)}"></span>
        <b>${rcName(i)}${main ? ' · main' : ' · alternate'}</b><span class="rc-dist" data-gl-dist="${i}">${fmtMi(r.m)}</span></div>
      <div class="small muted" data-gl-via="${i}">${r.label ? `via ${esc(r.label)}` : ''}</div>
      <div class="gl-times" data-gl-times="${i}">${gTimesHtml(r)}</div>
      ${rcCheckHtml(s, i, d)}
      <div class="gl-nav"><a class="btn btn-gold btn-sm" data-gl-nav="${i}" target="_blank" rel="noopener" href="${esc(gNavUrl(i))}">Navigate</a><a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="${esc(wazeUrl(gl.to))}">Waze</a>${!main ? `<button class="btn btn-ghost btn-sm" data-action="rc-main" data-i="${i}">Make main</button>` : ''}</div>
      <details><summary>Turns (<span data-gl-n="${i}">${r.steps.length}</span>)</summary><div data-gl-turns="${i}">${gTurnsHtml(r)}</div></details>
      <details ${main ? 'open' : ''}><summary>Emergency services near this route (<span data-gl-sn="${i}">${gSvcCount(r)}</span>)</summary><div data-gl-svc="${i}">${gSvcBody(d, r)}</div></details>
      ${rcOwnName(s, i, d)}${rcNotesHtml(s, i, d, main)}</section>`;
  }
  function gViewHtml(d) {
    const on = !!gMap?.trafficOn; const me1 = gMap?.watch != null;
    return `<div class="gl-bar ${gStale() ? 'old' : ''}" id="gl-bar" role="status">${gStatusHtml()}</div>
      <div class="rc-map" id="rc-gmap" role="region" aria-label="Google map of the planned routes"></div>
      <div class="gl-tools"><button class="btn btn-ghost btn-sm" data-action="gl-traffic" aria-pressed="${on}">Traffic ${on ? 'on' : 'off'}</button><button class="btn btn-ghost btn-sm" data-action="gl-me" aria-pressed="${me1}">My position ${me1 ? 'on' : 'off'}</button></div>
      <div class="rc-legend small"><span><i style="background:${LM_GOLD}"></i>Main</span><span><i style="background:${LM_BLUE}"></i><i style="background:${LM_GREY}"></i>Alternates</span>${SVC_KINDS.map(([k, , c]) => `<span><i class="dot" style="background:${c}"></i>${esc(SVC_NAME[k])}</span>`).join('')}</div>
      <p class="small muted gl-foot">“Navigate” opens Google Maps with a few points along the route, shown there as stops, to keep it on these roads. Waze picks its own route. Plan before you set off; don’t use this page while driving.</p>
      ${gl.routes.map((_, i) => gRouteHtml(i, d)).join('')}${rcLostHtml(d)}`;
  }
  // Update times, turns and lines in place (no redraw under somebody reading or typing).
  function gPatch(d) {
    if (!document.getElementById('gl-bar')) { render(); return; }
    const set = (attr, i, html) => { const el = document.querySelector(`[data-gl-${attr}="${i}"]`); if (el) el.innerHTML = html; };
    gl.routes.forEach((r, i) => {
      set('times', i, gTimesHtml(r)); set('dist', i, fmtMi(r.m)); set('via', i, r.label ? `via ${esc(r.label)}` : ''); set('n', i, String(r.steps.length)); set('turns', i, gTurnsHtml(r)); set('sn', i, gSvcCount(r)); set('svc', i, gSvcBody(d, r));
      const a = document.querySelector(`[data-gl-nav="${i}"]`); if (a) a.href = gNavUrl(i);
    });
    gStatus(); gMount();
  }

  // ----- Google map: main route gold on a dark edge, alternates blue / grey, services, start / end, own position -----
  let GPin = null;
  function gPinClass() {
    if (!GPin) {
      GPin = class extends window.google.maps.OverlayView {
        constructor(ll, cls, html, title) { super(); this.ll = ll; this.div = document.createElement('div'); this.div.className = 'gl-pin ' + cls; this.div.innerHTML = html; if (title) this.div.title = title; }
        onAdd() { this.getPanes().overlayMouseTarget.appendChild(this.div); }
        draw() { const p = this.getProjection()?.fromLatLngToDivPixel(new window.google.maps.LatLng(this.ll[0], this.ll[1])); if (p) { this.div.style.left = p.x + 'px'; this.div.style.top = p.y + 'px'; } }
        onRemove() { this.div.remove(); }
        move(ll) { this.ll = ll; this.draw(); }
      };
    }
    return GPin;
  }
  function gMount() {
    const ph = document.getElementById('rc-gmap'); const d = ui.rc; const g = gFor(d); if (!ph || !g || !window.google?.maps?.Map) return;
    const M = window.google.maps;
    if (!gMap) {
      const el = document.createElement('div'); el.className = 'gl-map'; ph.appendChild(el);
      gMap = { el, items: [], ver: 0, main: -1, trafficOn: false, watch: null, me: null,
        map: new M.Map(el, { center: { lat: d.start.lat, lng: d.start.lng }, zoom: 12, gestureHandling: 'cooperative', mapTypeControl: false, streetViewControl: false, fullscreenControl: false, clickableIcons: false }) };
    } else if (gMap.el.parentNode !== ph) ph.appendChild(gMap.el);
    const main = rcMain(d); const n = g.routes[main].services.length;
    if (gMap.ver === g.ver && gMap.id === g.id && gMap.main === main && gMap.n === n) return;
    const fit = g.fit || gMap.id !== g.id; g.fit = false; Object.assign(gMap, { ver: g.ver, id: g.id, main, n });
    gMap.items.forEach((x) => x.setMap(null)); gMap.items = [];
    const add = (x) => { x.setMap(gMap.map); gMap.items.push(x); }; const Pin = gPinClass(); const box = new M.LatLngBounds();
    g.routes.map((_, i) => i).filter((i) => i !== main).concat([main]).forEach((i) => {
      const path = g.routes[i].line.map(([lat, lng]) => { box.extend({ lat, lng }); return { lat, lng }; }); const top = i === main;
      if (top) add(new M.Polyline({ path, strokeColor: '#0d0d0d', strokeWeight: 9, strokeOpacity: 0.6, clickable: false, zIndex: 3 }));
      add(new M.Polyline({ path, strokeColor: rcColor(d, i), strokeWeight: top ? 6 : 5, strokeOpacity: top ? 1 : 0.85, clickable: false, zIndex: top ? 4 : 2 }));
    });
    g.routes[main].services.forEach((p) => add(new Pin([p.lat, p.lng], 'gl-svc', `<i style="background:${SVC_COLOR[p.kind]}"></i>`, `${SVC_NAME[p.kind]}: ${p.name}`)));
    add(new Pin([d.start.lat, d.start.lng], '', '<div class="rc-pin start">A</div>', 'Start')); add(new Pin([d.end.lat, d.end.lng], '', '<div class="rc-pin end">B</div>', 'Destination'));
    if (fit) gMap.map.fitBounds(box, 28);
  }
  function gTraffic() {
    if (!gMap) return; gMap.trafficOn = !gMap.trafficOn;
    if (!gMap.traffic) gMap.traffic = new window.google.maps.TrafficLayer();
    gMap.traffic.setMap(gMap.trafficOn ? gMap.map : null); render();
  }
  // The person's own position, only on their screen: not sent anywhere and not followed by the map.
  function gMeStop() { if (gMap && gMap.watch != null) { navigator.geolocation.clearWatch(gMap.watch); gMap.watch = null; } if (gMap?.me) { gMap.me.setMap(null); gMap.me = null; } }
  function gMe() {
    if (!gMap || !navigator.geolocation) return;
    if (gMap.watch != null) { gMeStop(); render(); return; }
    gMap.watch = navigator.geolocation.watchPosition((p) => {
      if (!gMap || gMap.watch == null) return; const ll = [p.coords.latitude, p.coords.longitude];
      if (gMap.me) gMap.me.move(ll); else { gMap.me = new (gPinClass())(ll, 'gl-me', '<i></i>', 'My position'); gMap.me.setMap(gMap.map); gMap.map.panTo({ lat: ll[0], lng: ll[1] }); }
    }, () => { if (gMap?.watch != null) { gMeStop(); render(); toast('Your location is not available. Allow location for this app.'); } }, { enableHighAccuracy: true, maximumAge: 10000 });
    render();
  }

  // ----- Emergency finder: live drive time to the nearest few (2 A&E, 2 police, 2 fire) -----
  // One "drive" call = up to 6 destinations = 6 elements of "Compute Route Matrix Pro". No map on that screen.
  async function emLive() {
    const s = ui.em; const r = s && s.res; if (!r || r.outside || !r.timed || !G_ON() || gem?.loading) return;
    const pick = ['ae', 'police', 'fire'].flatMap((k) => r.places.filter((p) => p.kind === k).slice(0, 2)); if (!pick.length) return;
    const mine = { loading: true, by: {} }; gem = mine; if (ui.route === 'emergency') render();
    try {
      const x = await gCall({ op: 'drive', origin: s.from, destinations: pick.map((p) => ({ lat: p.lat, lng: p.lng })) });
      pick.forEach((p, i) => { if (x.drive && x.drive[i]) mine.by[p.id] = x.drive[i]; });
      if (!Object.keys(mine.by).length) throw gErr('none');
      mine.at = Date.now();
    } catch (e) { mine.err = e.message; }
    mine.loading = false; if (gem === mine && ui.route === 'emergency') render();
  }
  // Live only counts for a few minutes: after that the bar and the chips give the time they were looked up.
  const emOld = () => Date.now() - gem.at > 2 * G_REFRESH;
  function emLiveBar() {
    const r = ui.em?.res; if (!r || !G_ON()) return '';
    const on = gem && gem.at;
    const t = on ? `<b>${emOld() ? 'Not live now' : '<i class="gl-dot" aria-hidden="true"></i>Live drive times'}</b><span class="small">nearest 2 of each · updated ${fmtTime(new Date(gem.at))}</span>` : gem?.loading || !r.timed ? '<b>Getting drive times…</b>' : `<b>${r.places.some((p) => p.drive) ? 'Typical times, no live traffic' : 'No live drive times'}</b>${gem?.err ? `<span class="small">${esc(gem.err)}</span>` : ''}`;
    return `<div class="gl-bar ${on && !emOld() ? '' : 'old'}" id="em-live"><div class="gl-bar-main">${t}</div><button class="btn btn-ghost btn-sm" data-action="em-live" ${gem?.loading || !r.timed ? 'disabled' : ''}>↻ ${on ? 'Refresh' : 'Get live times'}</button>${on ? `<div class="gl-bar-note small">${gCredit()}</div>` : ''}</div>`;
  }
  // Live line for one place, or '' when there is none (the typical time is shown instead).
  function emDrive(p) {
    const l = gem && gem.at && gem.by[p.id]; if (!l) return '';
    const late = l.typ != null && l.s - l.typ >= 60; const old = emOld();
    return `<div class="small"><b class="em-min">${fmtMins(l.s)} drive</b> <span class="gl-chip ${old ? 'plan' : ''}">${old ? `At ${fmtTime(new Date(gem.at))}` : 'Live'}</span> ${fmtMi(l.m)}${l.typ != null ? ` · typical ${fmtMins(l.typ)}${late ? ` · <span class="gl-late">${fmtMins(l.s - l.typ)} delay</span>` : ''}` : ''}</div>`;
  }

  function viewEmergency() {
    const s = ui.em || {}; const r = s.res; const far = G_ON() ? fmtMi : fmtKm;
    const item = (p) => `<div class="em-item"><div class="em-main"><b>${esc(p.name)}</b>
        ${emDrive(p)}<div class="small">${far(p.dist)} straight line${p.drive && !(gem && gem.at && gem.by[p.id]) ? ` · ~${fmtMins(p.drive.s)} drive${p.drive.m ? ` (${far(p.drive.m)})` : ''} · <span class="muted">${TYPICAL}</span>` : ''}</div>
        ${p.addr ? `<div class="small muted">${esc(p.addr)}</div>` : ''}${p.note ? `<div class="small muted">${esc(p.note)}</div>` : ''}</div>
      <div class="em-btns">${navTo(p)}</div></div>`;
    const places = runPlaces();
    return topbar('Emergency Services', { left: ui.stack.length ? 'back' : 'menu' }) + `<div class="page white"><div class="pad">
      ${r && r.outside ? `<div class="em-calls one"><a class="em-999" href="tel:112">Call 112</a></div>
      <div class="small muted" style="text-align:center;margin:-2px 0 12px">Life at risk: call 112 first (works across Europe). Outside Europe, use the local emergency number.</div>` : `<div class="em-calls"><a class="em-999" href="tel:999">Call 999</a><a class="em-112" href="tel:112">Call 112</a></div>
      <div class="small muted" style="text-align:center;margin:-2px 0 12px">Life at risk: call 999 (UK) or 112 (anywhere in Europe) first. UK non-emergency: police 101 · NHS 111.</div>`}
      <button class="btn btn-dark btn-block" data-action="em-here">📍 Near my location</button>
      <form id="em-form" class="em-form"><input class="input" id="em-q" name="q" placeholder="or type an address / postcode" value="${esc(s.q || '')}" autocomplete="off" aria-label="Address"><button class="btn btn-gold" type="submit">Search</button></form>
      ${places.length ? `<select class="input em-pick" data-action-change="em-pick" aria-label="Pick a run-sheet address"><option value="">Pick a run-sheet address…</option>${places.map((x) => `<option value="${esc(x.addr)}">${esc(dayTitle(x.date).replace(/ - .*/, ''))} ${esc(x.date.slice(8))}/${esc(x.date.slice(5, 7))} · ${esc(x.addr)}</option>`).join('')}</select>` : ''}
      ${s.busy ? `<div class="em-busy">${esc(s.busy)}</div>` : ''}
      ${s.err ? `<div class="em-err" role="alert">${esc(s.err)}</div>${gButtons(s.pt)}` : ''}
      ${r && r.outside ? `<div class="em-for"><b>${esc(s.label || 'This spot')}</b> is outside the UK.</div>
        <p>Our own list only covers the UK. Use Google Maps for the nearest hospital and police station:</p>${gButtons(r)}` : ''}
      ${r && !r.outside ? `<div class="em-for">Nearest to <b>${esc(s.label || 'this spot')}</b>${s.found ? `<div class="small muted">Found: ${esc(s.found)}. Wrong place? Add the town.</div>` : ''}</div>${emLiveBar()}
        ${!s.busy && r.places.length && !r.places.some((p) => p.drive) && r.timed && !gem?.at ? '<p class="small"><b>No drive times</b> (no connection): sorted by straight line. Check the first one is not across water.</p>' : ''}
        ${SVC_KINDS.map(([k, label]) => { const list = r.places.filter((p) => p.kind === k).slice(0, 5); return `<h3 class="em-h em-${k}">${esc(label)}</h3>${k === 'police' ? '<p class="small muted">Not all have a public front desk. Check opening hours before you travel.</p>' : ''}${list.map(item).join('') || `<p class="small">${r.ni && k === 'fire' ? 'Our list has no fire stations in Northern Ireland.' : 'Not on our list here.'} Call 999 for the fire service.</p>`}`; }).join('')}
        <h3 class="em-h">Search live instead</h3>${gButtons(r)}
        <p class="small muted">List dated ${svcDateText(r.date)}. A&amp;E departments that see adults 24 hours a day; hospitals can change or divert, so listen to 999. Fire stations may be unstaffed.</p>` : ''}
      <p class="small muted em-credit">${SVC_CREDIT} ${OSM_CREDIT} · routing © OSRM</p>
    </div></div>`;
  }
  async function emSearch(where) {
    gem = null; ui.em = { ...(ui.em || {}), busy: where.q ? 'Finding the address…' : 'Finding your location…', err: '', res: null, pt: null, label: '', found: '', q: where.q || (ui.em || {}).q || '' };
    const em = ui.em; const show = () => { if (ui.em === em && ui.route === 'emergency') render(); }; // a newer search wins
    if (ui.route !== 'emergency') go('emergency'); else render();
    try {
      let pt = where.pt;
      if (!pt && where.q) { const g = await geocode(where.q); if (!g) throw new Error(`could not find "${where.q}". Try adding the town or postcode`); pt = { lat: g.lat, lng: g.lng, label: where.q, found: g.label }; }
      if (!pt) { const g = await geoFix(15000); if (!g) throw new Error('your location is not available. Allow location for this app, or type an address'); pt = { lat: g.lat, lng: g.lng, label: `your location (±${g.acc} m)`, gps: true }; }
      em.busy = 'Looking for A&E, police and fire stations…'; em.label = pt.label; em.found = pt.found || ''; em.pt = { lat: pt.lat, lng: pt.lng };
      // A phone's own position goes to Google to about 10 m only, with no name; see vwg-routes.
      const cut = pt.gps ? 4 : 5; em.from = { lat: +pt.lat.toFixed(cut), lng: +pt.lng.toFixed(cut) }; show();
      const res = await findServices(pt.lat, pt.lng); em.res = res; em.busy = ''; show(); // shown at once; drive times follow
      if (res.places.length) { await driveTimes(pt, res.places); res.timed = true;
        if (res.places.every((p) => p.drive)) res.places.sort((a, b) => a.drive.s - b.drive.s); // e.g. the far side of an estuary goes down
        show(); if (ui.em === em && ui.route === 'emergency') emLive();
      }
    } catch (e) { em.err = `Could not search: ${e.message}. Call 999 or 112 in an emergency.`; em.busy = ''; show(); }
  }

  // Route recce: start + destination, up to 3 routes (OSRM), A&E / police / fire within ~1 km of each route,
  // notes per route and stamped photos, saved as recces/<id> for the team on that job and HQ, and printable.
  const RC_NOTES = [['choke', 'Choke points'], ['parking', 'Parking'], ['drop', 'Drop-off / pick-up point'], ['haven', 'Safe havens'], ['other', 'Other notes']];
  const RC_MAX_PHOTOS = 8;
  const rcName = (i) => `Route ${'ABC'[i]}`;
  const rcColor = (d, i) => { const m = rcMain(d); if (i === m) return LM_GOLD; return [0, 1, 2].filter((x) => x !== m).indexOf(i) === 0 ? LM_BLUE : LM_GREY; };
  const canEditRecce = (r) => !!r && (!r.staffId || r.staffId === db.session || me()?.isAdmin);
  const reccesVisible = () => db.recces.filter((r) => me()?.isAdmin || r.staffId === db.session || (r.siteId && mySiteIds().includes(r.siteId)));
  function rcNew(p = {}) {
    const e = openEntry(db.session);
    return { id: 'rc-' + uid(), isNew: true, title: '', siteId: p.siteId || e?.siteId || myShifts().filter((s) => s.date >= ymd(new Date()))[0]?.siteId || null, date: p.date || ymd(new Date()), leg: p.leg || null,
      start: { label: p.from || '', lat: null, lng: null }, end: { label: p.to || '', lat: null, lng: null }, routes: [], main: 0, dep: '', photos: [], staffId: db.session };
  }
  // Douglas-Peucker on [lat, lng] points (metres, local projection), loosened until at most `max` points remain.
  function simplifyLine(pts, max) {
    if (pts.length <= max) return pts;
    const k = Math.cos(pts[0][0] * Math.PI / 180) * 111320;
    const xy = pts.map(([la, ln]) => [ln * k, la * 110540]);
    const segD = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1]; const l = dx * dx + dy * dy; let t = l ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
    let tol = 5; let keep;
    for (;;) {
      keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1; const st = [[0, pts.length - 1]];
      while (st.length) { const [i, j] = st.pop(); let m = 0, mi = -1; for (let x = i + 1; x < j; x++) { const d = segD(xy[x], xy[i], xy[j]); if (d > m) { m = d; mi = x; } } if (m > tol) { keep[mi] = 1; st.push([i, mi], [mi, j]); } }
      const n = keep.reduce((a, b) => a + b, 0); if (n <= max) break; tol *= 1.6;
    }
    return pts.filter((_, i) => keep[i]);
  }
  // How far a place is from a route line and how far along the route its nearest point is (metres).
  function alongRoute(line, p) {
    const k = Math.cos(p.lat * Math.PI / 180) * 111320; const P = [p.lng * k, p.lat * 110540];
    let best = Infinity, along = 0, run = 0;
    for (let i = 1; i < line.length; i++) {
      const A = [line[i - 1][1] * k, line[i - 1][0] * 110540]; const B = [line[i][1] * k, line[i][0] * 110540];
      const dx = B[0] - A[0], dy = B[1] - A[1]; const L = Math.hypot(dx, dy); let t = L ? ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy) / (L * L) : 0; t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(P[0] - A[0] - t * dx, P[1] - A[1] - t * dy);
      if (d < best) { best = d; along = run + t * L; }
      run += L;
    }
    return { off: best, along };
  }
  // Live routes from Google when set up; otherwise (or if Google fails) typical times from OSRM. auto = on opening.
  async function rcPlan(auto = false) {
    const d = ui.rc; if (!d || d.busy) return;
    d.err = ''; d.svcErr = ''; d.liveErr = gDead ? G_WHY[gDead] : ''; d.tried = true;
    try {
      for (const end of ['start', 'end']) {
        const p = d[end];
        if (!p.label && p.lat == null) throw new Error('enter a start and a destination');
        if (p.lat == null || p.dirty) {
          d.busy = 'Finding the addresses…'; render();
          const g = await geocode(p.label); if (!g) throw new Error(`could not find "${p.label}". Try adding the town or postcode`);
          if (p.lat !== g.lat || p.lng !== g.lng) d.moved = true;
          Object.assign(p, { lat: g.lat, lng: g.lng, found: g.label, dirty: false });
        }
      }
      if (!d.title) d.title = `${d.start.label.split(',')[0]} → ${d.end.label.split(',')[0]}`;
      if (G_ON()) {
        d.busy = 'Getting live routes…'; render();
        let state = '';
        try { state = await gPlan(d); } catch (e) { d.liveErr = e.message; }
        if (state === 'ok') {
          const cur = ui.rc;
          try { await gFindServices(d); } catch (e) { cur.svcErr = `Could not load emergency services along the routes: ${e.message}. Try again later.`; }
          if (ui.rc === cur && gFor(cur)) { if (rcTyping()) gPatch(cur); else render(); }
          return;
        }
        if (state === 'gone' || ui.rc !== d || ui.route !== 'recce') { d.busy = ''; d.tried = false; return; } // left meanwhile: start again next time
        if (gFor(d)) gClear(); // never keep Google's routes next to the other map
        d.tried = true;
        if (auto && d.routes.some((r) => r.line)) { d.busy = ''; render(); return; } // a saved typical-time recce is still there
      }
      d.busy = 'Working out routes…'; render();
      const r = await osmFetch(`${OSRM}/route/v1/driving/${d.start.lng},${d.start.lat};${d.end.lng},${d.end.lat}?alternatives=true&overview=full&geometries=geojson&steps=false`, {}, 20000);
      if (r.code !== 'Ok' || !r.routes || !r.routes.length) throw new Error('no driving route was found between these places');
      const free = r.routes.slice(0, 3).map((x) => ({ distance: Math.round(x.distance), duration: Math.round(x.duration), via: (x.legs && x.legs[0] && x.legs[0].summary) || '',
        line: simplifyLine(x.geometry.coordinates.map(([ln, la]) => [+la.toFixed(5), +ln.toFixed(5)]), 400), services: [], svc: 'failed' }));
      const shown = (d.routes || []).filter((x) => x.line); const a = rcAssign(d, free, shown.length && !d.moved ? shown : null);
      d.routes = a.slots.map((x, i) => (a.routes[i] ? { ...a.routes[i], ...x } : x)); d.main = a.main; d.check = a.check; d.moved = false;
      d.busy = 'Finding A&E, police and fire stations along the routes…'; render();
      try { await rcServices(d); } catch (e) { d.svcErr = `Could not load emergency services along the routes: ${e.message}. Try again later.`; }
    } catch (e) { d.err = `Could not plan the route: ${e.message}.`; }
    d.busy = ''; if (ui.rc === d) render();
  }
  async function rcServices(d) {
    const data = await svcData();
    d.routes.filter((r) => r.line).forEach((r) => rcMatch(data, r, r.line));
  }
  // Puts what the list has within 1 km of a line on route r, and how far the list covers that line.
  function rcMatch(data, r, line) {
    const out = line.filter(([la, ln]) => !inUk(data, la, ln)).length;
    r.svc = out === line.length ? 'outside' : out ? 'part' : line.some(([la, ln]) => isNi(la, ln)) ? 'ni' : 'ok'; r.svcDate = data.date;
    r.services = data.places.map((p) => { const m = alongRoute(line, p); return m.off <= 1000 ? { ...p, off: Math.round(m.off), along: Math.round(m.along) } : null; })
      .filter(Boolean).sort((a, b) => a.along - b.along);
  }
  // What the list does not cover, in words: shown with the route and on the print. '' = fully checked.
  const rcSvcGap = (r) => (r.svc === 'ok' ? '' : r.svc === 'outside' ? 'This route is outside the UK, which our list does not cover. Emergency number: 112. Use Google Maps for hospitals and police.'
    : r.svc === 'ni' ? 'Our list has no fire stations in Northern Ireland.' : r.svc === 'part' ? 'Part of this route is outside the UK, which our list does not cover. Emergency number there: 112.' : 'Emergency services were not checked for this route (the list did not load). Press Plan again.');
  // A recce planned with Google keeps only what the person entered: places, date, "leave at", and per route the name
  // they typed, their notes and its number. No route line, time, distance, road name or turn (they are in `gl`).
  function rcRecord(d) {
    const live = !d.routes.some((r) => r.line); let main = d.main || 0;
    let routes = d.routes;
    if (live) {
      const own = d.routes.map((s, i) => ({ s, i })).filter(({ s, i }) => rcHas(s) || i === main);
      main = Math.max(0, own.findIndex((x) => x.i === main)); routes = own.map(({ s, i }) => ({ n: i < rcShown(d) ? i + 1 : s.n || i + 1, name: (s.name || '').trim().slice(0, 60), notes: s.notes || {} }));
    }
    const clean = (p) => ({ label: p.label, lat: p.lat, lng: p.lng, found: p.found || '' });
    return { id: d.id, staffId: d.staffId || db.session, siteId: d.siteId || null, date: d.date || null, leg: d.leg || null, title: (d.title || '').trim().slice(0, 140),
      start: clean(d.start), end: clean(d.end), dep: d.dep || '', ...(live ? { live: true } : {}), routes, main, photos: d.photos || [], createdAt: d.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString(), updatedBy: db.session };
  }
  function rcSave() {
    const d = ui.rc; if (!d) return;
    if (!d.routes.length) { d.err = 'Plan the route first.'; render(); return; }
    if (!(d.title || '').trim()) { d.err = 'Give the recce a title.'; render(); return; }
    if (d.start.dirty || d.end.dirty) { d.err = 'The start or destination has changed. Tap Plan again, then save.'; render(); return; }
    const rec = rcRecord(d); const i = db.recces.findIndex((x) => x.id === rec.id);
    if (i >= 0) { if (!canEditRecce(db.recces[i])) return; db.recces[i] = rec; } else db.recces.push(rec);
    save(); ui.rc = { ...JSON.parse(JSON.stringify(rec)), routes: d.routes, main: d.main || 0, check: d.check, tried: true, liveErr: d.liveErr, svcErr: d.svcErr }; render(); toast('Recce saved');
  }
  function viewRecces() {
    const list = reccesVisible().slice().sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    return topbar('Route Recce', { left: ui.stack.length ? 'back' : 'menu' }) + `<div class="page"><div class="pad">
      <button class="btn btn-gold btn-block" data-action="rc-new" style="margin-bottom:12px">${ic(I.plus, 18)}New route recce</button>
      ${list.length ? `<div class="card">${list.map((r) => `<button class="item" data-action="rc-open" data-id="${r.id}"><div class="item-main"><div class="item-title">${esc(r.title || 'Route recce')}</div>
        <div class="item-sub">${r.date ? esc(dmy(parseYmd(r.date))) + ' · ' : ''}${esc(siteById(r.siteId)?.name || 'No job')} · ${r.live ? 'worked out when opened' : `${r.routes.length} route${r.routes.length === 1 ? '' : 's'}`} · by ${esc(staffById(r.staffId)?.name || 'Unknown')}</div></div><span class="chev">${ic(I.right, 22, 1.6)}</span></button>`).join('')}</div>`
        : '<div class="empty">No recces yet. Plan one from a run-sheet movement or start a new one.</div>'}
      <p class="small muted">Recces are shared with the team on that job and HQ.</p></div></div>`;
  }
  function rcPlaceField(end, label) {
    const p = ui.rc[end]; const places = runPlaces();
    return `<div class="field rc-place"><label>${label}</label><input class="input" data-rc-place="${end}" value="${esc(p.label || '')}" placeholder="Address, postcode or place" autocomplete="off" ${ui.rc.ro ? 'readonly' : ''}>
      ${ui.rc.ro ? '' : `<div class="rc-place-btns"><button type="button" class="btn btn-ghost btn-sm" data-action="rc-here" data-end="${end}">📍 My location</button>
      ${places.length ? `<select class="input rc-pick" data-rc-pick="${end}" aria-label="Pick a run-sheet address for ${label}"><option value="">Run sheet…</option>${places.map((x) => `<option value="${esc(x.addr)}">${esc(x.addr)}</option>`).join('')}</select>` : ''}</div>`}
      ${p.found && p.lat != null ? `<div class="small muted">Found: ${esc(p.found)}</div>` : ''}</div>`;
  }
  function rcRouteHtml(r, i, d) {
    const main = i === rcMain(d); const ro = d.ro;
    return `<section class="rc-route ${main ? 'main' : ''}"><div class="rc-route-head"><span class="rc-sw" style="background:${rcColor(d, i)}"></span>
        <b>${rcName(i)}${main ? ' · main' : ' · alternate'}</b><span class="rc-dist">${fmtKm(r.distance)} · ${fmtMins(r.duration)}</span></div>
      <div class="small muted gl-typ">${TYPICAL}</div>
      ${r.via ? `<div class="small muted">via ${esc(r.via)}</div>` : ''}
      ${rcCheckHtml(r, i, d)}
      ${!main && !ro ? `<button class="btn btn-ghost btn-sm" data-action="rc-main" data-i="${i}">Make this the main route</button>` : ''}
      <details ${main ? 'open' : ''}><summary>Emergency services within 1 km${r.svc === 'ok' ? ` (${r.services.length})` : ''}</summary>${rcSvcHtml(r, false)}</details>
      ${r.name ? rcOwnName(r, i, d) : ''}${rcNotesHtml(r, i, d, main)}
    </section>`;
  }
  function viewRecce() {
    if (!ui.rc || ui.rc.id !== ui.params.id) { const r = db.recces.find((x) => x.id === ui.params.id); ui.rc = r ? JSON.parse(JSON.stringify(r)) : null; }
    const d = ui.rc;
    if (!d) return topbar('Route Recce', { left: 'back' }) + '<div class="page white"><div class="empty-state">This recce is no longer available.</div></div>';
    const saved = db.recces.find((x) => x.id === d.id); d.ro = !!saved && !canEditRecce(saved);
    const sites = me()?.isAdmin ? db.sites : db.sites.filter((x) => mySiteIds().includes(x.id) || x.id === d.siteId);
    return topbar(saved ? 'Route Recce' : 'New Route Recce', { left: 'back' }) + `<div class="page white"><div class="pad rc">
      <div class="field"><label>Title</label><input class="input" data-rc="title" value="${esc(d.title || '')}" placeholder="e.g. Hotel to venue" ${d.ro ? 'readonly' : ''}></div>
      <div class="row"><div class="field"><label>Job / site</label><select class="input" data-rc="siteId" ${d.ro ? 'disabled' : ''}><option value="">— None —</option>${sites.map((x) => `<option value="${x.id}" ${x.id === d.siteId ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
        <div class="field"><label>Date</label><input class="input" type="date" data-rc="date" value="${esc(d.date || '')}" ${d.ro ? 'readonly' : ''}></div></div>
      ${G_ON() || d.dep ? `<div class="field"><label>Leave at (optional)</label><input class="input" type="time" data-rc="dep" value="${esc(d.dep || '')}" ${d.ro ? 'readonly' : ''}><div class="small muted">Empty = leave now. A later time shows the traffic expected then${G_ON() ? '' : ' (not available without live traffic)'}.</div></div>` : ''}
      ${rcPlaceField('start', 'Start')}${rcPlaceField('end', 'Destination')}
      ${d.ro ? '' : `<button class="btn btn-dark btn-block" data-action="rc-plan" ${d.busy ? 'disabled' : ''}>${d.routes.length ? 'Plan again' : 'Plan route'}</button>`}
      ${d.busy ? `<div class="em-busy">${esc(d.busy)}</div>` : ''}${d.err ? `<div class="em-err" role="alert">${esc(d.err)}</div>` : ''}${d.svcErr ? `<div class="em-err">${esc(d.svcErr)}</div>` : ''}
      ${!gFor(d) && d.routes.length && !rcShown(d) && !d.busy ? '<button class="btn btn-ghost btn-block" data-action="rc-plan">Try again</button>' : ''}
      ${gFor(d) ? gViewHtml(d) : rcShown(d) ? `<div class="gl-bar old" id="gl-typical" role="status"><div class="gl-bar-main"><b>Typical time, no live traffic</b>${d.liveErr ? `<span class="small">${esc(d.liveErr[0].toUpperCase() + d.liveErr.slice(1))}.</span>` : ''}</div>${G_ON() ? '<button class="btn btn-ghost btn-sm" data-action="rc-plan">↻ Try live traffic</button>' : ''}</div>
        <div class="rc-map" id="rc-map" role="img" aria-label="Map of the planned routes"></div>
        <div class="rc-legend small"><span><i style="background:${LM_GOLD}"></i>Main</span><span><i style="background:${LM_BLUE}"></i><i style="background:${LM_GREY}"></i>Alternates</span>${SVC_KINDS.map(([k, l, c]) => `<span><i class="dot" style="background:${c}"></i>${esc(SVC_NAME[k])}</span>`).join('')}</div>
        ${d.routes.slice(0, rcShown(d)).map((r, i) => rcRouteHtml(r, i, d)).join('')}${rcLostHtml(d)}` : ''}
      <h3 class="rc-h">Photos</h3>
      <div class="rc-photos">${(d.photos || []).map((ph) => `<figure><img src="${ph.data}" alt="Recce photo ${esc(fmtStamp(ph.t))}"><figcaption>${esc(fmtStamp(ph.t))}${ph.lat != null ? ` · ${ph.lat}, ${ph.lng} ±${ph.acc} m` : ' · no location'}</figcaption>${d.ro ? '' : `<button class="rc-ph-del" data-action="rc-photo-del" data-id="${ph.id}" aria-label="Remove photo">✕</button>`}</figure>`).join('') || '<div class="small muted">No photos yet.</div>'}</div>
      ${d.ro || (d.photos || []).length >= RC_MAX_PHOTOS ? '' : `<label class="btn btn-ghost btn-block rc-add-photo">📷 Add photo<input type="file" accept="image/*" capture="environment" id="rc-photo" hidden></label><p class="small muted">Each photo is stamped with the time and GPS position.</p>`}
      <div class="rc-actions">${d.ro ? '' : '<button class="btn btn-gold btn-block" data-action="rc-save">Save recce</button>'}
        ${saved ? `<button class="btn btn-dark btn-block" data-action="rc-print" data-id="${d.id}">Print / save as PDF</button>` : ''}
        ${saved && !d.ro ? `<button class="btn btn-ghost btn-block" data-action="rc-delete" data-id="${d.id}">Delete recce</button>` : ''}</div>
      ${saved ? `<p class="small muted">Saved by ${esc(staffById(saved.staffId)?.name || 'Unknown')} · updated ${fmtStamp(saved.updatedAt)}. Shared with the team on this job and HQ.</p>` : ''}
      <p class="small muted em-credit">${gFor(d) ? `${gCredit()}<br>${SVC_CREDIT} Addresses © <a class="link" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>` : `${SVC_CREDIT} ${OSM_CREDIT} · routes © OSRM (free demo server, fair use)`}</p>
    </div></div>`;
  }
  // VWG-branded print page (black/gold, logo, footer) for Save as PDF.
  function viewReccePrint() {
    const r = db.recces.find((x) => x.id === ui.params.id);
    if (!r) return topbar('Route Recce', { left: 'back' }) + '<div class="page white"><div class="empty-state">This recce is no longer available.</div></div>';
    const site = siteById(r.siteId); const main = r.routes[r.main || 0];
    // Planned with Google: the page has the person's own data only. Google's map, times and turns are not printed.
    const own = r.routes.some((x) => x.line) ? '' : `<p class="pd-sum pd-own"><b>Main route:</b> ${esc(main && main.name ? main.name : rcName(((main && main.n) || 1) - 1))}. Map, times and turns are not printed: open this recce in VWG Staff for live traffic.</p>
        ${r.routes.filter((x) => rcHas(x)).map((x) => `<section class="pd-route"><h2>${esc(x.name || rcName((x.n || 1) - 1))}${x === main ? ' (main)' : ' (alternate)'}</h2>${RC_NOTES.filter(([k]) => (x.notes || {})[k]).map(([k, label]) => `<h3>${label}</h3><p class="pd-note">${esc(x.notes[k])}</p>`).join('') || '<p class="muted">No notes.</p>'}</section>`).join('')}`;
    const svcTable = (rt) => (rcSvcGap(rt) ? `<p><b>${esc(rcSvcGap(rt))}</b></p>` : '') + (rt.services.length ? `<table class="pd-table"><thead><tr><th>Type</th><th>Name</th><th>Along route</th><th>Off route</th></tr></thead><tbody>${rt.services.map((p) => `<tr><td>${esc(SVC_NAME[p.kind])}</td><td>${esc(p.name)}${p.addr ? `<br><span class="muted">${esc(p.addr)}</span>` : ''}</td><td>${fmtKm(p.along)}</td><td>${p.off < 50 ? 'on route' : fmtKm(p.off)}</td></tr>`).join('')}</tbody></table>` : rt.svc === 'ok' ? '<p class="muted">None on our list within 1 km.</p>' : '');
    return `<div class="no-print pd-bar"><button class="btn btn-ghost btn-sm" data-action="back">‹ Back</button><button class="btn btn-gold btn-sm" data-action="print">Print / Save as PDF</button></div>
      <article class="print-doc">
        <header class="pd-head">${logoImg(150)}<div><div class="pd-kicker">ROUTE RECCE</div><h1>${esc(r.title || 'Route recce')}</h1></div></header>
        <table class="pd-meta"><tr><th>Job / site</th><td>${esc(site ? `${site.name} (${site.customer || ''})` : '—')}</td><th>Date</th><td>${r.date ? dmy(parseYmd(r.date)) : '—'}</td></tr>
          <tr><th>Start</th><td>${esc(r.start.label)}</td><th>Destination</th><td>${esc(r.end.label)}</td></tr>
          <tr><th>Prepared by</th><td>${esc(staffById(r.staffId)?.name || 'Unknown')}</td><th>Updated</th><td>${fmtStamp(r.updatedAt)}</td></tr>${r.dep ? `<tr><th>Leave at</th><td colspan="3">${esc(r.dep)}</td></tr>` : ''}</table>
        ${own || `<div class="rc-map pd-map" id="rc-map" data-print="1"></div>
        ${main && main.line ? `<p class="pd-sum"><b>Main route:</b> ${rcName(r.main || 0)} · ${fmtKm(main.distance)} · ${fmtMins(main.duration)}${main.via ? ` · via ${esc(main.via)}` : ''} · ${TYPICAL}</p>` : ''}
        ${r.routes.filter((rt) => rt.line).map((rt, i) => `<section class="pd-route"><h2><span class="rc-sw" style="background:${rcColor(r, i)}"></span>${rcName(i)}${i === (r.main || 0) ? ' (main)' : ' (alternate)'} · ${fmtKm(rt.distance)} · ${fmtMins(rt.duration)}${rt.via ? ` · via ${esc(rt.via)}` : ''}</h2>
          <h3>Emergency services within 1 km</h3>${svcTable(rt)}
          ${RC_NOTES.filter(([k]) => (rt.notes || {})[k]).map(([k, label]) => `<h3>${label}</h3><p class="pd-note">${esc(rt.notes[k])}</p>`).join('') || '<p class="muted">No notes.</p>'}</section>`).join('')}${r.routes.filter((x) => !x.line && rcHas(x)).map((x) => `<section class="pd-route"><h2>${esc(x.name || 'Another route')} (not offered when this was saved)</h2>${RC_NOTES.filter(([k]) => (x.notes || {})[k]).map(([k, label]) => `<h3>${label}</h3><p class="pd-note">${esc(x.notes[k])}</p>`).join('')}</section>`).join('')}`}
        ${(r.photos || []).length ? `<section class="pd-route"><h2>Photos</h2><div class="pd-photos">${r.photos.map((ph) => `<figure><img src="${ph.data}" alt=""><figcaption>${esc(fmtStamp(ph.t))}${ph.lat != null ? ` · ${ph.lat}, ${ph.lng} ±${ph.acc} m` : ''}</figcaption></figure>`).join('')}</div></section>` : ''}
        <p class="pd-emerg">In an emergency call 999 (UK) / 112 (Europe). ${main?.svcDate && !own ? `Emergency services list dated ${svcDateText(main.svcDate)}. ` : ''}${own ? '' : 'Check details and police opening hours before relying on them.'}</p>
        ${own ? '' : `<p class="small muted">${SVC_CREDIT}</p>`}
        <footer class="pd-foot"><span>© Van Wyngaardt Global · Confidential · Printed ${fmtStamp(new Date().toISOString())}</span>${own ? '' : '<span>Map data © OpenStreetMap contributors · Routes © OSRM</span>'}</footer>
      </article>`;
  }
  // Recce map (Leaflet): main route gold, alternates blue / grey, services as coloured dots, start and end markers.
  let rcMap = null;
  async function mountRcMap() {
    const el = document.getElementById('rc-map');
    if (rcMap && (!el || !document.body.contains(rcMap.el) || rcMap.el !== el)) { try { rcMap.map.remove(); } catch (e) { /* gone */ } rcMap = null; }
    if (!el || el.classList.contains('lm-ready')) return;
    const d = ui.route === 'recce-print' ? db.recces.find((x) => x.id === ui.params.id) : ui.rc; if (!d || !d.routes.some((r) => r.line)) return;
    let L; try { L = await loadLeaflet(); } catch (e) { el.classList.add('lm-failed'); el.innerHTML = '<span>Map not available offline.</span>'; return; }
    if (!document.body.contains(el) || el.classList.contains('lm-ready')) return;
    el.classList.add('lm-ready');
    const print = !!el.dataset.print;
    const map = L.map(el, { zoomControl: !print, attributionControl: true, dragging: !print, scrollWheelZoom: false, tap: false, zoomAnimation: !print, fadeAnimation: !print });
    map.attributionControl.setPrefix(false); lmTiles(L).addTo(map);
    const mainI = (d.main || 0) < d.routes.filter((r) => r.line).length ? d.main || 0 : 0;
    const order = d.routes.map((_, i) => i).filter((i) => i !== mainI && d.routes[i].line).concat([mainI]);
    const all = [];
    order.forEach((i) => {
      const r = d.routes[i]; const main = i === mainI; const color = rcColor(d, i);
      if (main) L.polyline(r.line, { color: '#0d0d0d', weight: 9, opacity: 0.55, interactive: false }).addTo(map);
      L.polyline(r.line, { color, weight: main ? 6 : 4, opacity: main ? 1 : 0.8, dashArray: main ? null : '8 6', className: `rc-line rc-line-${main ? 'main' : 'alt'}`, interactive: false }).addTo(map);
      all.push(...r.line);
    });
    (d.routes[mainI].services || []).forEach((p) => {
      L.circleMarker([p.lat, p.lng], { radius: 7, color: '#fff', weight: 2, fillColor: SVC_COLOR[p.kind], fillOpacity: 1, className: `rc-svc-dot rc-${p.kind}` }).bindTooltip(`${esc(SVC_NAME[p.kind])}: ${esc(p.name)}`).addTo(map);
    });
    const pin = (ll, txt, cls) => L.marker(ll, { icon: L.divIcon({ className: 'rc-pin-icon', html: `<div class="rc-pin ${cls}">${txt}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] }), keyboard: false, interactive: false }).addTo(map);
    if (d.start.lat != null) pin([d.start.lat, d.start.lng], 'A', 'start');
    if (d.end.lat != null) pin([d.end.lat, d.end.lng], 'B', 'end');
    map.fitBounds(all, { padding: [24, 24], animate: false });
    rcMap = { el, map };
  }

  // ---------- Red dots: what needs this person's attention ----------
  // "Seen" times are kept on this device per person (a convenience, not a record).
  const seenKey = () => STORE_KEY + '-seen-' + db.session;
  function seen() { try { return JSON.parse(localStorage.getItem(seenKey()) || '{}'); } catch (e) { return {}; } }
  function markSeen(key, time = new Date().toISOString()) {
    try { const x = seen(); if ((x[key] || '') >= time) return; x[key] = time; localStorage.setItem(seenKey(), JSON.stringify(x)); } catch (e) { /* private mode */ }
  }
  let attCache = null; // worked out once per screen draw
  function attention() {
    if (attCache) return attCache;
    const u = me(); if (!u) return { total: 0, unread: {} };
    const sn = seen();
    const threads = new Set(threadsFor(u).map((t) => t.id));
    const unread = {};
    db.messages.forEach((m) => {
      const t = m.thread || 'all';
      if (!threads.has(t) || m.staffId === u.id) return;
      if (m.time > (sn['t:' + t] || u.onboarding?.approvedAt || '')) unread[t] = (unread[t] || 0) + 1;
    });
    const messages = Object.values(unread).reduce((a, b) => a + b, 0);
    const docs = u.isAdmin ? 0 : db.documents.filter((d) => d.requireSign && !db.docReads.some((r) => r.docId === d.id && r.staffId === u.id)).length;
    const support = db.support.filter((m) => m.staffId === u.id && m.from === 'support' && m.time > (sn.support || '')).length;
    const briefs = ui.latestBrief && ui.latestBrief > (sn.briefs || '') ? 1 : 0;
    const welfare = welfareDue(u.id) ? 1 : 0;
    attCache = { messages, unread, docs, support, briefs, welfare, total: messages + docs + support + briefs + welfare };
    return attCache;
  }
  const DOT_FOR = { messages: 'messages', docs: 'docs', support: 'support', briefs: 'briefs', welfare: 'welfare' };
  const dot = (n) => (n ? `<span class="dot-badge">${n > 9 ? '9+' : n}</span>` : '');
  function updateAppBadge(total) {
    try { if ('setAppBadge' in navigator) { total ? navigator.setAppBadge(total) : navigator.clearAppBadge(); } } catch (e) { /* not supported */ }
  }
  async function loadLatestBrief() {
    if (!CLOUD || !cloud.sb) return;
    try { const { data } = await cloud.sb.from('briefs').select('created_at').order('created_at', { ascending: false }).limit(1);
      const t = data && data[0] ? data[0].created_at : null; if (t !== ui.latestBrief) { ui.latestBrief = t; requestRender(); } } catch (e) { /* offline */ }
  }

  // Privacy: blank the screen while the app is in the background, so the phone's app-switcher
  // preview never shows a brief, a run sheet or a message.
  const privacyOn = () => { if (!canScreenshot()) document.body.classList.add('privacy-cover'); };
  const privacyOff = () => document.body.classList.remove('privacy-cover');
  document.addEventListener('visibilitychange', () => (document.hidden ? privacyOn() : privacyOff()));
  window.addEventListener('pagehide', privacyOn);
  window.addEventListener('pageshow', privacyOff);
  window.addEventListener('blur', () => { if (!HQ && ['pdf', 'runsheet', 'doc', 'thread', 'briefs'].includes(ui.route)) privacyOn(); });
  window.addEventListener('focus', privacyOff);

  // In-app alert tone + vibration when a push arrives while the app is open.
  let audioCtx = null;
  document.addEventListener('pointerdown', () => { try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume(); } catch (e) { /* no audio */ } }, { once: false, passive: true });
  function alertTone() {
    try {
      if (navigator.vibrate) navigator.vibrate([250, 120, 250, 120, 400]);
      if (!audioCtx) return;
      const t0 = audioCtx.currentTime;
      [[880, 0], [660, 0.22], [880, 0.44], [660, 0.66]].forEach(([f, at]) => {
        const o = audioCtx.createOscillator(); const g = audioCtx.createGain();
        o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(audioCtx.destination);
        g.gain.setValueAtTime(0.0001, t0 + at); g.gain.exponentialRampToValueAtTime(0.35, t0 + at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.2);
        o.start(t0 + at); o.stop(t0 + at + 0.21);
      });
    } catch (e) { /* ignore */ }
  }
  // A new-message alert for the conversation already open on screen makes no sound (the message is
  // right there); every other alert plays the tone.
  const viewingThread = (thread) => !!thread && !document.hidden && ui.route === 'thread' && (ui.params.id || 'all') === thread;
  function onPushMessage(d) {
    if (!d) return;
    if (d.type === 'push') {
      if (d.kind === 'message' && viewingThread(d.thread)) return;
      if (d.kind === 'sos') { if (CLOUD && cloud.sb) cloudPull().then(() => { sosCheck(); requestRender(); }).catch(() => sosCheck()); else sosCheck(); return; }
      alertTone(); toast(d.title || 'New alert'); if (d.tag === 'brief') loadLatestBrief();
    } else if (d.type === 'open' && d.url) openFromUrl(d.url);
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (e) => onPushMessage(e.data));
  // Tapping a phone alert: index.html?open=briefs or ?open=thread&id=<thread>.
  function openFromUrl(url) {
    let q; try { q = new URL(url, location.href).searchParams; } catch (e) { return false; }
    const open = q.get('open');
    if (open === 'thread' && q.get('id') && db.session) {
      const id = q.get('id');
      if (ui.route === 'thread' && ui.params.id === id) { render(); return true; }
      ui.stack = [{ route: 'messages', params: {} }]; ui.route = 'thread'; ui.params = { id }; ui.drawer = false; closeSheet();
      render(); window.scrollTo(0, document.body.scrollHeight); return true;
    }
    if (open === 'briefs' && CLOUD && db.session) { ui.briefs = undefined; go('briefs'); return true; }
    if (open === 'sos' && db.session) { closeSheet(); go(HQ ? 'hq-sos' : 'sos', {}, false); sosCheck(); return true; }
    return false;
  }
  window.vwgOnPushMessage = onPushMessage; // tests

  // ---------- New-message phone alerts (build 31) ----------
  // After a message this person sent has been saved to the server, ask vwg-push to alert everyone
  // else who can read that conversation. The function looks the message up itself and alerts once
  // per message. Fire and forget: sending never waits for it, and a failure only means no alert.
  const ALERT_Q = 'vwg-msg-alerts';
  const alertQueue = () => { try { return JSON.parse(localStorage.getItem(ALERT_Q) || '[]'); } catch (e) { return []; } };
  const alertQueueSave = (q) => { try { localStorage.setItem(ALERT_Q, JSON.stringify(q)); } catch (e) { /* full */ } };
  function queueMessageAlert(id) {
    if (!CLOUD) return;
    alertQueueSave([...alertQueue(), { id, at: Date.now() }].slice(-50));
  }
  function flushMessageAlerts() {
    if (!CLOUD || !cloud.sb || !db.session) return;
    const q = alertQueue(); if (!q.length) return;
    const synced = db.sync.synced.messages || {}; const keep = [];
    q.forEach((a) => {
      const m = db.messages.find((x) => x.id === a.id);
      if (!m || m.staffId !== db.session || Date.now() - a.at > 12 * 3600000) return; // gone, not mine, or too old
      if (!synced[a.id]) { keep.push(a); return; }                                    // not on the server yet
      try { Promise.resolve(cloud.sb.functions.invoke('vwg-push', { body: { topic: 'message', messageId: a.id } })).catch(() => {}); } catch (e) { /* no alert */ }
    });
    alertQueueSave(keep);
  }

  // ---------- Onboarding (job-only staff, e.g. a supplier's driver) ----------
  // Until a manager approves, the person sees only this: their details, their documents, the
  // contractor NDA to sign, and Submit. The database hides every job until approval (and, for
  // job-only people, until 24 hours before their first shift).
  const ONB_DOCS = [
    ['sia', 'SIA licence (front of the card)'],
    ['firstaid', 'First aid certificate (FREC 3 or equivalent)'],
    ['dl-front', 'Driving licence (front)'],
    ['dl-back', 'Driving licence (back)'],
    ['photo', 'Head-and-shoulders photo (plain background, no sunglasses)'],
  ];
  const NDA_URL = 'forms/VWG-CON-02-Contractor-NDA.pdf';
  const NDA_VERSION = 'VWG-CON-02 v1.0 (November 2026)';
  const needsOnboarding = (u) => CLOUD && u && !u.isAdmin && u.onboarding && u.onboarding.status !== 'approved';
  const myOnb = () => db.onboarding.find((o) => o.staffId === db.session);
  function onbRecord() {
    let o = myOnb();
    if (!o) { o = { id: 'onb-' + db.session, staffId: db.session }; db.onboarding.push(o); }
    return o;
  }
  const onbDoc = (kind, staffId = db.session) => db.staffDocs.filter((d) => d.staffId === staffId && d.onb === kind).sort((a, b) => b.date.localeCompare(a.date))[0];
  function onbSteps(u) {
    const o = myOnb() || {};
    return {
      details: !!(o.fullName && o.address && o.siaNumber && o.dvlaCode && o.licenceLast8),
      docs: ONB_DOCS.every(([k]) => onbDoc(k)),
      nda: !!(o.nda && o.nda.signature && o.nda.name),
    };
  }
  function viewStaffOnboarding() {
    const u = me(); const st = onbSteps(u); const submitted = u.onboarding.status === 'submitted';
    const tick = (ok) => `<span class="onb-tick ${ok ? 'ok' : ''}">${ok ? '✓' : ''}</span>`;
    const step = (n, ok, title, sub, action) => `<button class="onb-step" ${submitted ? 'disabled' : `data-action="${action}"`}>
      ${tick(ok)}<div><div class="onb-n">Step ${n}</div><b>${title}</b><div class="small muted">${sub}</div></div><span class="chev">${ic(I.right, 22)}</span></button>`;
    return `<header class="topbar"><div class="topbar-inner"><span class="tb-btn"></span><h1>Welcome</h1><div class="tb-right"><button class="tb-btn" data-action="logout">Sign out</button></div></div></header>
      <div class="page white"><div class="pad">
        <h2 style="margin:6px 0 4px">Hi ${esc(u.name.split(' ')[0])}</h2>
        ${submitted
          ? `<div class="onb-done"><b>Thank you, your onboarding has been submitted.</b><p>Van Wyngaardt Global will check your documents and confirm. Your task appears in the app once you are approved, from 24 hours before it starts.</p><p class="small muted">Submitted ${fmtStamp(u.onboarding.submittedAt || new Date().toISOString())}</p></div>`
          : `<p class="muted">Before your task appears in the app, please complete these steps. It takes about 5 minutes. Your documents are seen only by Van Wyngaardt Global.</p>
          <p class="small muted">Good to know: while you are clocked in, the app shares your location with VWG managers (it stops when you clock out). Keep the app open on your phone during your shift.</p>`}
        ${step(1, st.details, 'Your details', 'Name, address, SIA licence number and DVLA check code', 'onb-details')}
        ${step(2, st.docs, 'Your documents', `${ONB_DOCS.filter(([k]) => onbDoc(k)).length} of ${ONB_DOCS.length} uploaded: SIA, first aid, driving licence, photo`, 'onb-docs')}
        ${step(3, st.nda, 'Confidentiality agreement', 'Read and sign the VWG contractor NDA', 'onb-nda')}
        ${submitted ? '' : `<button class="btn btn-gold btn-block" style="margin-top:18px" data-action="onb-submit" ${st.details && st.docs && st.nda ? '' : 'disabled'}>Submit to Van Wyngaardt Global</button>
          <p class="small muted" style="text-align:center;margin-top:8px">${st.details && st.docs && st.nda ? 'All steps done.' : 'Complete all three steps to submit.'}</p>`}
      </div></div>`;
  }
  function sheetOnbDetails() {
    const o = myOnb() || {}; const u = me();
    openSheet(`<h2>Your details</h2><form class="form">
      <div class="field"><label>Full legal name</label><input class="input" name="fullName" value="${esc(o.fullName || u.name)}" required autocomplete="name"></div>
      <div class="field"><label>Trading name or company (if any)</label><input class="input" name="tradingName" value="${esc(o.tradingName || '')}"></div>
      <div class="field"><label>Home address</label><textarea class="input" name="address" required autocomplete="street-address">${esc(o.address || '')}</textarea></div>
      <div class="field"><label>SIA licence number (16 digits)</label><input class="input" name="siaNumber" value="${esc(o.siaNumber || '')}" inputmode="numeric" required></div>
      <div class="row"><div class="field"><label>DVLA check code</label><input class="input" name="dvlaCode" value="${esc(o.dvlaCode || '')}" required autocapitalize="characters"></div>
        <div class="field"><label>Last 8 characters of your driving licence number</label><input class="input" name="licenceLast8" value="${esc(o.licenceLast8 || '')}" maxlength="8" required autocapitalize="characters"></div></div>
      <p class="small muted" style="margin:0">Get a DVLA check code at <a href="https://www.gov.uk/view-driving-licence" target="_blank" rel="noopener">gov.uk/view-driving-licence</a> → "Share your licence information". It lasts 21 days.</p>
      <div class="error"></div><button class="btn btn-gold btn-block" type="submit">Save</button></form>`, (d) => {
      const sia = d.siaNumber.replace(/\s+/g, '');
      if (!/^\d{16}$/.test(sia)) return 'The SIA licence number has 16 digits';
      if (d.licenceLast8.replace(/\s+/g, '').length !== 8) return 'Enter the last 8 characters of your driving licence number';
      Object.assign(onbRecord(), { fullName: d.fullName.trim(), tradingName: d.tradingName.trim(), address: d.address.trim(),
        siaNumber: sia, dvlaCode: d.dvlaCode.trim().toUpperCase(), licenceLast8: d.licenceLast8.replace(/\s+/g, '').toUpperCase(), updatedAt: new Date().toISOString() });
      save(); closeSheet(); render(); toast('Details saved');
    });
  }
  function sheetOnbDocs() {
    openSheet(`<h2>Your documents</h2><p class="small muted">Take a clear photo of each one, or upload a PDF (under 1 MB). Only Van Wyngaardt Global sees them.</p>
      ${ONB_DOCS.map(([k, label]) => { const d = onbDoc(k); return `<div class="onb-doc"><div><b>${label}</b><div class="small ${d ? '' : 'muted'}">${d ? '✓ Uploaded ' + dmy(new Date(d.date)) : 'Not uploaded yet'}</div></div>
        <label class="btn btn-sm ${d ? 'btn-ghost' : 'btn-gold'}">${d ? 'Replace' : 'Upload'}<input type="file" class="onb-file" data-kind="${k}" accept="image/*,application/pdf" ${k === 'photo' ? 'capture="user"' : ''} hidden></label></div>`; }).join('')}
      <button class="btn btn-block" style="margin-top:14px" data-dismiss>Done</button>`);
  }
  function sheetOnbNda() {
    const o = myOnb() || {}; const u = me();
    openSheet(`<h2>Confidentiality agreement</h2>
      <p class="small">Read the VWG Contractor Non-Disclosure Agreement (${NDA_VERSION}). It protects our clients and their details.</p>
      <a class="btn btn-ghost btn-block" href="${NDA_URL}" target="_blank" rel="noopener">Read the agreement (PDF)</a>
      ${o.nda ? `<p class="small" style="margin-top:12px">✓ Signed by ${esc(o.nda.name)} on ${fmtStamp(o.nda.at)}. Signing again replaces it.</p>` : ''}
      <form class="form" style="margin-top:10px">
        <label class="check"><input type="checkbox" name="agree" required>I have read and agree to this Non-Disclosure Agreement</label>
        <div class="field"><label>Your full name</label><input class="input" name="name" value="${esc(o.fullName || u.name)}" required></div>
        <div class="field"><label>Signature (sign with your finger)</label><canvas class="sig" id="onb-sig"></canvas>
          <button type="button" class="small muted" id="onb-sig-clear" style="align-self:flex-end;text-decoration:underline">Clear signature</button></div>
        <div class="error"></div><button class="btn btn-gold btn-block" type="submit">Sign the agreement</button></form>`, (d) => {
      if (!d.agree) return 'Tick the box to agree';
      if (!sig.signed()) return 'Please sign in the box';
      onbRecord().nda = { agreed: true, name: d.name.trim(), signature: sig.data(), at: new Date().toISOString(), version: NDA_VERSION };
      save(); closeSheet(); render(); toast('Agreement signed');
    });
    const sig = bindSignature($('#sheet-root #onb-sig'), $('#sheet-root #onb-sig-clear'));
  }
  function bindSignature(canvas, clearBtn) {
    const ctx = canvas.getContext('2d'); const ratio = window.devicePixelRatio || 1;
    canvas.width = canvas.clientWidth * ratio; canvas.height = canvas.clientHeight * ratio;
    ctx.scale(ratio, ratio); ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.strokeStyle = '#111';
    let drawing = false, signed = false;
    const pos = (ev) => { const r = canvas.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
    canvas.addEventListener('pointerdown', (ev) => { drawing = true; canvas.setPointerCapture(ev.pointerId); ctx.beginPath(); ctx.moveTo(...pos(ev)); });
    canvas.addEventListener('pointermove', (ev) => { if (!drawing) return; ctx.lineTo(...pos(ev)); ctx.stroke(); signed = true; });
    const end = () => { drawing = false; };
    canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
    clearBtn.addEventListener('click', () => { ctx.clearRect(0, 0, canvas.width, canvas.height); signed = false; });
    return { signed: () => signed, data: () => canvas.toDataURL('image/png') };
  }
  async function onbSubmit() {
    const u = me(); const st = onbSteps(u);
    if (!(st.details && st.docs && st.nda)) { toast('Complete all three steps first'); return; }
    u.onboarding = { ...u.onboarding, status: 'submitted', submittedAt: new Date().toISOString() };
    save(); render(); toast('Submitted. Thank you');
    try { await cloudPush(); await cloud.sb.functions.invoke('vwg-push', { body: { topic: 'onboarding' } }); } catch (e) { /* managers still see it in the app */ }
  }
  // Managers: review and approve
  function sheetOnbReview(s) {
    const o = db.onboarding.find((x) => x.staffId === s.id) || {};
    const st = s.onboarding?.status || 'pending';
    openSheet(`<h2>Onboarding · ${esc(s.name)}</h2>
      <p><b>Status:</b> ${esc(st)}${s.onboarding?.submittedAt ? ` · submitted ${fmtStamp(s.onboarding.submittedAt)}` : ''}${s.jobOnly ? ' · job-only access' : ''}</p>
      <div class="card" style="padding:10px 12px">
        <div class="small"><b>Legal name:</b> ${esc(o.fullName || '-')}</div>
        <div class="small"><b>Trading name:</b> ${esc(o.tradingName || '-')}</div>
        <div class="small"><b>Address:</b> ${esc(o.address || '-')}</div>
        <div class="small"><b>SIA licence:</b> ${esc(o.siaNumber || '-')}</div>
        <div class="small"><b>DVLA check code:</b> ${esc(o.dvlaCode || '-')} · licence ends ${esc(o.licenceLast8 || '-')}</div>
      </div>
      <h3 style="margin:12px 0 6px">Documents</h3>
      ${ONB_DOCS.map(([k, label]) => { const d = onbDoc(k, s.id); return `<div class="onb-doc"><div class="small"><b>${label}</b></div>${d ? `<a class="btn btn-ghost btn-sm" href="${d.data}" target="_blank" rel="noopener" download="${esc(d.fileName)}">View</a>` : '<span class="small muted">missing</span>'}</div>`; }).join('')}
      <h3 style="margin:12px 0 6px">NDA</h3>
      ${o.nda ? `<div class="small">Signed by <b>${esc(o.nda.name)}</b> on ${fmtStamp(o.nda.at)} (${esc(o.nda.version || '')})</div><img src="${o.nda.signature}" alt="Signature" style="width:100%;max-height:120px;object-fit:contain;border:1px solid #ddd;border-radius:8px;background:#fff;margin-top:6px">` : '<div class="small muted">Not signed</div>'}
      ${st !== 'approved' ? `<button class="btn btn-gold btn-block" style="margin-top:14px" data-action="onb-approve" data-id="${s.id}">Approve onboarding</button>
        <p class="small muted">Approving lets them see their task (job-only people: from 24 hours before it starts).</p>`
        : `<p class="small" style="margin-top:12px">✓ Approved ${s.onboarding.approvedAt ? fmtStamp(s.onboarding.approvedAt) : ''}</p>`}`);
  }

  // ---------- Run sheet (movements) and driver mode ----------
  // Movements come from Aegis with the job (site.movements). Everyone on the job sees them; a
  // driver (role SDD) lands here and gets big navigation buttons. Times are plans: the TL
  // confirms the day's timings.
  const myShifts = () => db.shifts.filter((s) => s.staffId === db.session);
  const isDriver = () => myShifts().some((s) => s.role === 'SDD' && s.date >= ymd(addDays(new Date(), -1)));
  function legsFor(day) {
    const mine = new Set(myShifts().map((s) => s.siteId));
    const sites = me()?.isAdmin ? db.sites : db.sites.filter((x) => mine.has(x.id));
    return sites.flatMap((site) => (site.movements || []).filter((m) => m.date === day).map((m) => ({ ...m, site })))
      .sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
  }
  const legKey = (l) => l.id || [l.site.id, l.date, l.time || '', l.to || ''].join('|');
  function navLinks(place) {
    const q = encodeURIComponent(place);
    return `<div class="nav-btns">
      <a class="btn btn-gold" href="https://www.google.com/maps/dir/?api=1&destination=${q}&travelmode=driving" target="_blank" rel="noopener">Google</a>
      <a class="btn btn-ghost" href="https://waze.com/ul?q=${q}&navigate=yes" target="_blank" rel="noopener">Waze</a>
      <a class="btn btn-ghost" href="https://maps.apple.com/?daddr=${q}&dirflg=d" target="_blank" rel="noopener">Apple</a></div>`;
  }
  function viewRunsheet() {
    const day = ui.params.id || ui.runDay || ymd(new Date());
    ui.runDay = day;
    const legs = legsFor(day);
    const driver = isDriver();
    const shift = myShifts().find((s) => s.date === day);
    const prev = ymd(addDays(new Date(day + 'T12:00:00'), -1)), next = ymd(addDays(new Date(day + 'T12:00:00'), 1));
    return topbar('Run Sheet', { left: ui.stack.length ? 'back' : 'menu' }) + `<div class="page white">
      <div class="run-day"><button class="tb-btn" data-nav="runsheet" data-id="${prev}">${ic(I.left || I.back, 22)}</button>
        <div><b>${dayTitle(day)}</b><div class="small muted">${shift ? (shift.timesTbc ? `Planned ${shift.start} – ${shift.end} (TBC) · the TL confirms daily` : `On duty ${shift.start} – ${shift.end}`) : 'Not on duty this day'}</div></div>
        <button class="tb-btn" data-nav="runsheet" data-id="${next}">${ic(I.right, 22)}</button></div>
      ${driver ? `<div class="pad" style="padding-top:6px"><button class="btn btn-block run-check" data-action="form-new" data-type="Vehicle Check">Before you drive: vehicle &amp; child-seat check</button></div>` : ''}
      <div class="small muted pad" style="padding-top:2px">Planned times. The TL confirms the day's timings; follow the TL if they change.</div>
      ${legs.length ? legs.map((l) => `<div class="leg">
          <div class="leg-time">${esc(l.time || '—')}</div>
          <div class="leg-main">
            ${l.from ? `<div class="leg-from">From <b>${esc(l.from)}</b></div>` : ''}
            ${l.to ? `<div class="leg-to">${esc(l.to)}</div>` : ''}
            ${l.notes ? `<div class="leg-notes">${esc(l.notes)}</div>` : ''}
            ${l.to ? navLinks(l.to) : ''}
            ${l.to ? (() => { const key = legKey(l); const rc = db.recces.find((r) => r.leg === key); return `<div class="leg-safety"><button class="btn btn-ghost btn-sm" data-action="em-for" data-q="${esc(l.to)}">🏥 A&amp;E / police near here</button>${rc ? `<button class="btn btn-ghost btn-sm" data-action="rc-open" data-id="${rc.id}">✓ Route recce</button>` : `<button class="btn btn-ghost btn-sm" data-action="rc-new" data-from="${esc(l.from || '')}" data-to="${esc(l.to)}" data-site="${esc(l.site.id)}" data-date="${esc(l.date || day)}" data-leg="${esc(key)}">Route recce</button>`}</div>`; })() : ''}
          </div></div>`).join('')
        : '<div class="empty">No movements planned for this day.</div>'}
    </div>`;
  }

  // ---------- Phone alerts (Web Push) ----------
  // Intel alerts and briefs pushed to this phone. Each alert is encrypted for this device only
  // (Web Push, RFC 8291), so the push service in between can't read it. Sent by the Supabase
  // function vwg-push; subscriptions live in push_subscriptions (own rows only, managers only for now).
  const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const b64uToBytes = (s) => { const b = atob((s + '='.repeat((4 - s.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
  async function pushSub() { const reg = await navigator.serviceWorker.ready; return reg.pushManager.getSubscription(); }
  function deviceLabel() {
    const ua = navigator.userAgent;
    return (/iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Device') + ' · ' + new Date().toLocaleDateString('en-GB');
  }
  async function pushOn() {
    if (!CONFIG.pushPublicKey) throw new Error('Alerts are not set up yet');
    if (await Notification.requestPermission() !== 'granted') throw new Error('Allow notifications for VWG Staff in Settings, then try again');
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(CONFIG.pushPublicKey) });
    const j = sub.toJSON();
    const { error } = await cloud.sb.from('push_subscriptions').upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, device: deviceLabel(), topics: pushTopics() });
    if (error) { await sub.unsubscribe().catch(() => {}); throw new Error(error.message); }
  }
  // Everyone gets new-message alerts; managers also intel + onboarding (build 31).
  // SOS alarms for everyone (build 32).
  const pushTopics = () => (me()?.isAdmin ? ['intel', 'brief', 'test', 'onboarding', 'message', 'sos'] : ['brief', 'test', 'message', 'sos']);
  // A device that already has alerts on gets the current topics (e.g. 'message' added in build 31) on sign-in.
  async function pushRefresh() {
    try {
      if (!CLOUD || !cloud.sb || !pushSupported() || Notification.permission !== 'granted' || !me()) return;
      const sub = await pushSub(); if (!sub) return;
      const j = sub.toJSON();
      await cloud.sb.from('push_subscriptions').upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, device: deviceLabel(), topics: pushTopics() });
    } catch (e) { /* next sign-in */ }
  }
  async function pushOff() {
    const sub = await pushSub(); if (!sub) return;
    await cloud.sb.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
    await sub.unsubscribe();
  }
  async function pushTest() {
    const { data, error } = await cloud.sb.functions.invoke('vwg-push', { body: { topic: 'test', title: 'VWG Staff · test', body: 'Phone alerts are working on this device.' } });
    if (error) throw new Error(error.message);
    return data;
  }
  async function sheetPush() {
    const ios = /iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    const iosNote = `<p class="small push-ios"><b>iPhone:</b> alerts only work when VWG Staff is added to your Home Screen and opened from there (iOS 16.4 or later). In Safari tap the Share button, then <b>Add to Home Screen</b>.</p>`;
    if (!pushSupported()) {
      openSheet(`<h2>Phone alerts</h2>${ios
        ? iosNote + '<p class="small">Then open VWG Staff from the Home Screen and come back to this page. If you already did, update the iPhone to iOS 16.4 or later.</p>'
        : '<p class="small">This browser cannot receive push alerts. Use Chrome or Edge, or Safari on iPhone (from the Home Screen).</p>'}`);
      return;
    }
    const on = !!(await pushSub()) && Notification.permission === 'granted';
    openSheet(`<h2>Phone alerts</h2>
      <p class="small">New team messages (who wrote and in which conversation, never the message itself) and ${me().isAdmin ? 'serious items from the VWG Intel watch (marked UNVERIFIED) and the daily brief' : 'the intel brief for the area of your job'}, with sound, sent straight to this device. Each alert is encrypted for this device only.</p>
      ${ios ? iosNote : ''}
      <p><b>Status:</b> ${on ? 'On for this device' : 'Off for this device'}</p>
      ${on ? `<button class="btn btn-gold btn-block" data-action="push-test">Send a test alert</button>
              <button class="btn btn-block" style="margin-top:8px" data-action="push-off">Turn off on this device</button>`
           : `<button class="btn btn-gold btn-block" data-action="push-on">Turn on alerts on this device</button>`}`);
  }

  // ---------- Intel Briefs (managers) ----------
  // Daily VWG Intel brief PDFs, uploaded by VWG Intel to the PRIVATE storage bucket 'briefs'
  // (function vwg-brief). Listed from public.briefs; opened through a 10-minute signed link.
  async function loadBriefs() {
    const { data, error } = await cloud.sb.from('briefs').select('id,title,path,size,created_at').order('created_at', { ascending: false }).limit(60);
    ui.briefs = error ? { error: error.message } : data;
    if (ui.route === 'briefs') render();
  }
  function viewBriefs() {
    if (!CLOUD) return viewHome();
    if (ui.briefs === undefined) { ui.briefs = null; loadBriefs(); }
    const list = ui.briefs;
    if (Array.isArray(list) && list[0]) { markSeen('briefs', list[0].created_at); ui.latestBrief = ui.latestBrief || list[0].created_at; }
    const body = list === null ? '<div class="empty">Loading…</div>'
      : list.error ? `<div class="empty">Couldn't load briefs: ${esc(list.error)}</div>`
      : !list.length ? `<div class="empty">${me().isAdmin ? 'No briefs yet. The next one arrives at 07:00.' : 'No intel brief for you right now. Briefs appear here for the area of the job you are deployed on.'}</div>`
      : list.map((b, i) => `<button class="item" data-action="brief-open" data-id="${esc(b.path)}" data-title="${esc(b.title)}"><div class="item-main"><div class="item-title">${esc(b.title)}${i === 0 ? ' <span class="small" style="color:var(--gold, #c9a227)">· latest</span>' : ''}</div><div class="item-sub">${fmtStamp(b.created_at)} · ${Math.round((b.size || 0) / 1024)} KB · PDF</div></div><span class="chev">${ic(I.right, 20)}</span></button>`).join('');
    return topbar('Intel Briefs', { right: '<button class="tb-btn" data-action="briefs-refresh">Refresh</button>' }) + `<div class="page white">
      <div class="pad small muted">${me().isAdmin ? 'Daily VWG Intel briefs (all areas). Kept for 30 days.' : 'Intel briefs for the area of your current job. Confidential: do not share, screenshot or forward.'}</div>
      <div class="card">${body}</div></div>`;
  }
  // Confidential PDFs (intel briefs, job and driver briefs) open inside the app with a VWG title:
  // the file is fetched through a short-lived signed link and drawn page by page (PDF.js), so no
  // storage address or file name is ever shown, and there is no separate file to save or forward.
  function openBrief(path, bucket = 'briefs', title = '') {
    go('pdf', { bucket, path, title: title || 'VWG document' });
  }
  let pdfjsReady = null;
  function loadPdfJs() {
    if (!pdfjsReady) pdfjsReady = new Promise((resolve, reject) => {
      const sc = document.createElement('script');
      sc.src = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js';
      sc.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js'; resolve(window.pdfjsLib); };
      sc.onerror = () => { pdfjsReady = null; reject(new Error('Could not load the viewer: check your connection')); };
      document.head.appendChild(sc);
    });
    return pdfjsReady;
  }
  function viewPdf() {
    const { bucket, path, title } = ui.params;
    setTimeout(() => renderPdf(bucket, path), 0);
    return topbar(title || 'VWG document', { left: 'back' }) + `<div class="page pdf-page">
      <div class="pdf-mark">VAN WYNGAARDT GLOBAL · CONFIDENTIAL · DO NOT SHARE OR SCREENSHOT</div>
      <div id="pdf-pages"><div class="empty">Opening…</div></div></div>`;
  }
  // Every page carries the viewer's name and the time it was opened, so any screenshot or photo of
  // it traces back to that person (web apps cannot block screenshots).
  // Managers and team leaders may screenshot freely (Jack 2026-11-22): no watermark, no cover.
  function canScreenshot() {
    const u = me(); if (!u) return false;
    if (u.isAdmin) return true;
    const today = ymd(new Date());
    return db.shifts.some((x) => x.staffId === u.id && x.role === 'TL' && x.date >= today);
  }
  function watermark(canvas) {
    const u = me(); if (!u || canScreenshot()) return;
    const ctx = canvas.getContext('2d'); const now = new Date();
    const text = `${u.name} · ${dmy(now)} ${fmtTime(now)} · VWG CONFIDENTIAL`;
    const size = Math.max(14, Math.round(canvas.width / 30));
    ctx.save();
    ctx.font = `600 ${size}px Manrope, Arial, sans-serif`;
    ctx.fillStyle = 'rgba(200, 30, 30, 0.16)';
    ctx.translate(canvas.width / 2, canvas.height / 2); ctx.rotate(-Math.PI / 6);
    const step = size * 5.5; const span = Math.hypot(canvas.width, canvas.height);
    const w = ctx.measureText(text).width + size * 3;
    for (let y = -span / 2; y < span / 2; y += step) {
      for (let x = -span / 2 - ((y / step) % 2 ? w / 2 : 0); x < span / 2; x += w) ctx.fillText(text, x, y);
    }
    ctx.restore();
    // a clear line along the foot of each page as well
    ctx.save(); ctx.font = `600 ${Math.round(size * 0.7)}px Manrope, Arial, sans-serif`; ctx.fillStyle = 'rgba(160, 20, 20, 0.55)';
    ctx.textAlign = 'center'; ctx.fillText(`Issued to ${u.name} · ${dmy(now)} ${fmtTime(now)} · do not share`, canvas.width / 2, canvas.height - size * 0.6);
    ctx.restore();
  }
  async function renderPdf(bucket, path) {
    const box = document.getElementById('pdf-pages'); if (!box || box.dataset.path === path) return;
    box.dataset.path = path;
    try {
      const [{ data, error }, pdfjs] = await Promise.all([cloud.sb.storage.from(bucket).createSignedUrl(path, 120), loadPdfJs()]);
      if (error || !data?.signedUrl) throw new Error(error ? error.message : 'Could not open the document');
      const bytes = await (await fetch(data.signedUrl)).arrayBuffer();
      const doc = await pdfjs.getDocument({ data: bytes }).promise;
      box.innerHTML = '';
      const width = box.clientWidth || window.innerWidth; const ratio = Math.min(window.devicePixelRatio || 1, 2.5);
      for (let n = 1; n <= doc.numPages; n++) {
        if (!document.body.contains(box)) return; // they navigated away
        const page = await doc.getPage(n);
        const vp1 = page.getViewport({ scale: 1 }); const vp = page.getViewport({ scale: (width / vp1.width) * ratio });
        const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; c.className = 'pdf-canvas';
        box.appendChild(c);
        await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        watermark(c);
      }
    } catch (e) {
      box.dataset.path = '';
      box.innerHTML = `<div class="empty">${esc(e.message || 'Could not open the document')}</div>`;
    }
  }

  // ---------- Profile ----------
  function viewProfile() {
    const u = me();
    const [first, ...rest] = u.name.split(' ');
    const row = (label, name, value, attrs = '') => `<label class="pf-row"><b>${label}</b><input name="${name}" value="${esc(value)}" ${attrs}></label>`;
    const link = (route, label) => `<button type="button" class="pf-row" data-nav="${route}"><b>${label}</b><span class="chev">${ic(I.right, 22, 1.6)}</span></button>`;
    return topbar('My Profile') + `<div class="page white"><form id="profile-form" class="pf">
      <div class="pf-photo"><div class="avatar-wrap" style="width:150px;height:150px;margin:0 auto">
        <div class="avatar-big" style="width:150px;height:150px">${avatarImg(u)}</div>
        <label class="cam cam-lg" aria-label="Change photo">${ic(I.camera, 26, 2.2)}<input type="file" accept="image/*" id="photo-input" hidden></label></div></div>
      ${row('First Name', 'first', first, 'required autocomplete="given-name"')}
      ${row('Last Name', 'last', rest.join(' '), 'autocomplete="family-name"')}
      ${row('Email', 'email', u.email, `type="email" required autocapitalize="off"${CLOUD ? ' readonly title="Ask a manager to change your sign-in email"' : ''}`)}
      ${row('Mobile', 'phone', u.phone, 'type="tel" autocomplete="tel"')}
      ${row('Pin', 'pin', u.pin || '', 'inputmode="numeric" pattern="\\d{4}" maxlength="4"')}
      ${link('mydocs', 'My Documents')}${link('compliance', 'My Compliance')}${link('companycompliance', 'Company Compliance')}${link('privacy', 'Privacy')}
      ${CLOUD ? `<button type="button" class="pf-row" data-action="push-setup"><b>Phone alerts</b><span class="chev">${ic(I.right, 22, 1.6)}</span></button>` : ''}
      <div class="error" id="profile-error" style="padding:6px 12px 0"></div>
      <button class="btn btn-gold btn-block pf-save" type="submit">Save Changes</button>
      <button type="button" class="btn btn-block pf-logout" data-action="logout">Logout</button>
      <div style="border-top:1px solid #d4d7dc;margin:12px 10px 0;padding-top:14px;text-align:center"><button type="button" class="small muted" style="text-decoration:underline" data-action="change-pw">Change password</button></div>
    </form></div>`;
  }

  // Staff privacy notice (Profile › Privacy), same words as the onboarding PDF. Check with Jack before changing it.
  // Retention is done by supabase/live_share_retention.sql: keep the two in step.
  function viewPrivacy() {
    return topbar('Privacy', { left: 'back' }) + `<div class="page white"><div class="pad privacy-notice">
      <h2>Location, SOS and route recces</h2>
      <p class="small muted">Staff privacy notice · December 2026</p>
      <h3>Who we are</h3>
      <p>Van Wyngaardt Global Ltd (controller), 309A High Road, Loughton IG10 1AH. Contact: <a class="link" href="mailto:info@vanwyngaardtglobal.com">info@vanwyngaardtglobal.com</a>.</p>
      <h3>What we collect and when</h3>
      <ul>
        <li><b>While you are on shift:</b> while you are clocked in and the app is open, your position is saved every few minutes (sooner if you are on the move). Only you and managers can see it. It stops when you clock out.</li>
        <li><b>Clocking in, clocking out and welfare checks:</b> your position is saved once each time, if your phone allows it. Only you and managers can see it. Managers are shown if a clock-in or clock-out was made away from the site, or without a location.</li>
        <li><b>Live location sharing:</b> only while you choose to share (or until the share ends, you stop it, or you clock out). Your position, accuracy and a route line are shown to the people in that chat (your team on the job, or a manager).</li>
        <li><b>SOS:</b> when you send an SOS, the app records the time, your position and your job/site, and automatically shares your live location for 60 minutes with managers and the team on that job, so they can reach you.</li>
        <li><b>Route recces:</b> routes, notes and photos you add (photos are stamped with time and GPS position). Seen by the team on that job and HQ.</li>
      </ul>
      <h3>Why (lawful basis)</h3>
      <p>To keep you and our clients safe and to run the assignment, which includes checking that clock-ins and clock-outs are made on site: legitimate interests (UK GDPR Art 6(1)(f)) and, in an emergency, protecting someone's vital interests (Art 6(1)(d)). We use your location only for these reasons. Apart from that clock-in and clock-out check, we do not use it to monitor performance.</p>
      <h3>Who sees it</h3>
      <p>VWG managers, the team on the same job where it says so above, and our service providers (Supabase, data stored in London; OpenStreetMap services, which receive the places and positions needed for maps, addresses and routes, but not your name). If you tap a button that opens Google Maps, Apple Maps or Waze, that app receives the place it is opening. We never sell your data.</p>
      ${CONFIG.googleMapsKey ? `<p><b>Live traffic (Google):</b> for live routes and drive times, our server sends Google the positions needed (start, destination or where you are searching from, and the emergency services nearby), but not your name. A live route also opens a Google map on your phone, so Google receives your phone's internet address and device details (<a class="link" href="${G_PRIVACY}" target="_blank" rel="noopener">Google's privacy policy</a>). We do not save Google's routes or times. We count live lookups per person per day to limit cost, and keep the counts for 35 days.</p>` : ''}
      <h3>How long we keep it</h3>
      <p>Positions saved while you are on shift are deleted 90 days after the shift. Live-share positions and route history are kept up to 90 days, then deleted, unless needed for an incident record. Positions saved with a clock-in, clock-out or welfare check stay with your timesheet and welfare records and are not deleted automatically. If a journey is written up as a route log for the assignment, that log is kept with the client file. Incident records, including any SOS, are kept for the assignment for 6 years, for insurance and legal claims. Recces are kept for the life of the client relationship plus 12 months.</p>
      <h3>Your rights</h3>
      <p>Access, correction, deletion (where we don't need it for an incident or legal claim), objection and complaint to the ICO (<a class="link" href="https://ico.org.uk" target="_blank" rel="noopener">ico.org.uk</a>). Contact <a class="link" href="mailto:info@vanwyngaardtglobal.com">info@vanwyngaardtglobal.com</a>.</p>
      <p class="small muted">© Van Wyngaardt Global Ltd</p>
    </div></div>`;
  }

  // My Documents: files the staff member keeps on record (ID, licence card, certificates).
  function viewMyDocs() {
    const list = db.staffDocs.filter((d) => d.staffId === db.session).sort((a, b) => b.date.localeCompare(a.date));
    return topbar('My Documents', { left: 'back', right: `<label class="tb-btn">Add<input type="file" id="mydoc-file" accept="image/*,application/pdf" hidden></label>` }) + `<div class="page white">
      ${list.length ? list.map((d) => `<div class="section"><div class="body"><h3>${esc(d.name)}</h3><p class="l">${esc(d.kind)} · added ${dmy(new Date(d.date))}</p></div>
        <a class="btn btn-ghost btn-sm" href="${d.data}" download="${esc(d.fileName)}" target="_blank" rel="noopener">View</a>
        <button class="btn btn-ghost btn-sm" style="margin-left:6px;color:var(--red)" data-action="mydoc-delete" data-id="${d.id}" aria-label="Delete">${ic(I.trash, 16)}</button></div>`).join('')
        : '<div class="empty-state">No documents yet.<br>Tap Add to upload your ID, licence or certificates.</div>'}
    </div>`;
  }
  const COMPLIANCE = [
    ['sia', 'SIA Licence', 'expiry'], ['rtw', 'Right to Work', 'expiry'], ['vetting', 'BS7858 Vetting', 'date'],
    ['dbs', 'DBS Check', 'date'], ['firstaid', 'First Aid Certificate', 'expiry'],
  ];
  function complianceStatus(item, kind) {
    if (!item || !item.date) return 'missing';
    if (kind === 'date') return 'valid';
    const days = (parseYmd(item.date) - parseYmd(ymd(new Date()))) / 86400000;
    return days < 0 ? 'expired' : days <= 60 ? 'expiring' : 'valid';
  }
  const complianceIssues = (s) => COMPLIANCE.filter(([k, , kind]) => ['missing', 'expired'].includes(complianceStatus(s.compliance?.[k], kind))).length;
  function viewCompliance() {
    const u = me(); const c = u.compliance || {};
    const label = { valid: 'Valid', expiring: 'Expiring Soon', expired: 'Expired', missing: 'Missing' };
    return topbar('My Compliance', { left: 'back' }) + `<div class="page white">
      ${COMPLIANCE.map(([k, title, kind]) => { const st = complianceStatus(c[k], kind); return `<button class="section" data-action="compliance-edit" data-id="${k}"><div class="body">
        <h3>${title}</h3>${k === 'sia' ? `<p class="l">Licence : ${esc(u.licence || '-')}</p>` : c[k]?.ref ? `<p class="l">Reference : ${esc(c[k].ref)}</p>` : ''}
        <p class="l">${kind === 'expiry' ? 'Expiry' : 'Completed'} : ${c[k]?.date ? dmy(parseYmd(c[k].date)) : '-'}</p>
        <p class="l" style="margin-top:8px">Status : <span class="status st-${st}">${label[st]}</span></p></div><span class="chev">${ic(I.right, 22, 1.6)}</span></button>`; }).join('')}
    </div>`;
  }
  function sheetCompliance(key) {
    const u = me(); const [, title, kind] = COMPLIANCE.find(([k]) => k === key); const item = (u.compliance || {})[key] || {};
    openSheet(`<h2>${title}</h2><form class="form">
      ${key === 'sia' ? `<div class="field"><label>Licence number</label><input class="input" name="ref" inputmode="numeric" value="${esc(u.licence || '')}"></div>` : `<div class="field"><label>Reference (optional)</label><input class="input" name="ref" value="${esc(item.ref || '')}"></div>`}
      <div class="field"><label>${kind === 'expiry' ? 'Expiry date' : 'Date completed'}</label><input class="input" type="date" name="date" value="${esc(item.date || '')}"></div>
      <div class="error"></div><button class="btn btn-gold btn-block" type="submit">Save</button></form>`, (d) => {
      u.compliance = u.compliance || {};
      if (key === 'sia') u.licence = d.ref.trim();
      u.compliance[key] = { ref: key === 'sia' ? '' : d.ref.trim(), date: d.date };
      save(); render(); toast(`${title} updated`);
    });
  }
  function viewCompanyCompliance() {
    const docs = db.documents.filter((d) => d.requireSign && (d.scope === 'company' || docsForTab('shift').includes(d)));
    const done = (t) => db.trainingDone.some((x) => x.moduleId === t.id && x.staffId === db.session);
    const out = docs.filter((d) => !docSigned(d)).length + db.training.filter((t) => t.q && !done(t)).length;
    return topbar('Company Compliance', { left: 'back' }) + `<div class="page white">
      <div class="pad"><div class="total-bar" style="margin:0"><div><span>Outstanding</span><b>${out}</b></div><div style="text-align:right"><span>Status</span><b>${out ? 'Action needed' : 'Up to date ✓'}</b></div></div></div>
      <h3 style="margin:14px 12px 4px">Policies to sign</h3>
      ${docs.map((d) => `<button class="section" data-nav="doc" data-id="${d.id}"><div class="body"><p>${esc(d.title)}</p><p class="l">${esc(docHeading(d))}</p></div>${docSigned(d) ? statusPill('signed') : '<span class="status st-pending">Outstanding</span>'}</button>`).join('') || '<div class="empty">Nothing to sign.</div>'}
      <h3 style="margin:18px 12px 4px">Training</h3>
      ${db.training.filter((t) => t.q).map((t) => `<button class="section" data-nav="module" data-id="${t.id}"><div class="body"><p>${esc(t.title)}</p></div>${done(t) ? statusPill('completed') : '<span class="status st-pending">Outstanding</span>'}</button>`).join('')}
    </div>`;
  }

  // ---------- Training ----------
  const FILM_ICON = `<svg class="film" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" fill="#111111"/><rect x="6" y="8" width="52" height="48" rx="5" fill="none" stroke="#fff" stroke-width="3.5"/>
    <path d="M6 18h52M6 46h52" stroke="#fff" stroke-width="3.5"/><path d="M13 13h6M24 13h6M35 13h6M46 13h6M13 51h6M24 51h6M35 51h6M46 51h6" stroke="#fff" stroke-width="3" stroke-linecap="round"/><path d="M26 24v16l13-8z" fill="none" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"/></svg>`;
  function defaultTraining() {
    return [
      { id: 'v1', title: 'Clock Out with Customer Approval', desc: 'This video will show you how to clock out using the customer approval feature', video: 'videos/clock-out-customer-approval.mp4', body: 'At the end of your shift tap CLOCK OUT. If the site needs sign-off, ask the customer\'s representative to type their name and sign in the box, then tap Clock Out. Their approval is saved with your hours and shown on your timesheet.', q: 'Who signs the customer approval box?', options: ['You', 'The customer\'s representative on site', 'Your manager at head office'], answer: 1 },
      { id: 'v2', title: 'Submitting Leave & Unavailability', desc: 'A short video on how to submit for time off', video: 'videos/submitting-leave-unavailability.mp4', body: 'Open Submit Leave and tap the first day you need off. Choose the leave type (or Unavailability if you just can\'t work that day) and the dates. A hollow blue circle means waiting for approval; a filled circle means approved.', q: 'What does a filled blue circle on the leave calendar mean?', options: ['Approved', 'Declined', 'Bank holiday'], answer: 0 },
      { id: 'v3', title: 'Clocking into Shifts', desc: 'A short video on how to clock into your shift', video: 'videos/clocking-into-shifts.mp4', body: 'Open the menu and tap CLOCK IN, or open today\'s shift under My Shifts and tap "Clock In to this Shift". At sites with a QR code or NFC tag, tap QR / NFC and scan it to clock in at that site. Your location is saved when you clock in, if you allow it.', q: 'How do you clock in at a site that has a QR code?', options: ['Email your manager', 'Tap QR / NFC and scan the code', 'Wait for the shift to start'], answer: 1 },
      { id: 'v4', title: 'My Roster page', desc: `A short video on how to use the My Roster page of the ${CONFIG.shortName} app`, video: 'videos/my-roster-page.mp4', body: 'Open My Shifts and use the arrows to move between weeks. Tap a shift to open My Roster Detail: notes, Open in Maps and View Contacts. You can also offer a shift for cover.', q: 'How do you see site contacts for a shift?', options: ['Tap the shift, then View Contacts', 'Look in Training', 'You cannot'], answer: 0 },
    ];
  }
  function viewTraining() {
    const u = me();
    const done = (t) => db.trainingDone.some((x) => x.moduleId === t.id && x.staffId === db.session);
    return topbar('Training Module', { right: u.isAdmin ? `<button class="tb-btn" data-action="module-new">Add</button>` : '' }) + `<div class="page white">
      ${db.training.map((t) => `<button class="tr-row" data-nav="module" data-id="${t.id}">${FILM_ICON}<div><b>${esc(t.title)}</b><p>${esc(t.desc)}</p>${done(t) ? '<span class="tr-done">✓ Completed</span>' : ''}</div></button>`).join('') || '<div class="empty-state">No training modules yet.</div>'}
    </div>`;
  }
  function videoEmbed(url) {
    if (!url) return `<div class="video-ph">${FILM_ICON}<span>Video coming soon — read the guide below.</span></div>`;
    const yt = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/);
    if (yt) return `<div class="video"><iframe src="https://www.youtube-nocookie.com/embed/${yt[1]}" title="Training video" allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>`;
    const vm = url.match(/vimeo\.com\/(\d+)/);
    if (vm) return `<div class="video"><iframe src="https://player.vimeo.com/video/${vm[1]}" title="Training video" allow="fullscreen; picture-in-picture" allowfullscreen></iframe></div>`;
    return `<div class="video"><video src="${esc(url)}${url.includes('#') ? '' : '#t=0.8'}" controls playsinline preload="metadata"></video></div>`;
  }
  function viewModule() {
    const t = db.training.find((x) => x.id === ui.params.id);
    if (!t) return topbar('Training', { left: 'back' }) + '<div class="page white"><div class="empty-state">Module not found.</div></div>';
    const done = db.trainingDone.find((x) => x.moduleId === t.id && x.staffId === db.session);
    return topbar('Training', { left: 'back' }) + `<div class="page white">${videoEmbed(t.video)}<div class="pad">
      <h2 style="margin:6px 0 2px">${esc(t.title)}</h2><div class="small muted" style="margin-bottom:14px">${esc(t.desc)}</div>
      <div class="doc-body">${esc(t.body || '')}</div>
      ${t.q ? `<div class="card" style="margin-top:20px"><h3>Quick check</h3><p style="margin-top:0">${esc(t.q)}</p>
        <form id="quiz" class="form">${t.options.map((o, i) => `<label class="check" style="font-weight:400"><input type="radio" name="a" value="${i}" required>${esc(o)}</label>`).join('')}
        <div class="error"></div><button class="btn btn-gold btn-block" type="submit">${done ? 'Retake' : 'Submit answer'}</button></form>
        ${done ? `<div class="small muted" style="margin-top:8px">✓ Completed on ${dmy(new Date(done.date))}</div>` : ''}</div>`
        : done ? `<div class="small muted" style="margin-top:18px">✓ Watched on ${dmy(new Date(done.date))}</div>` : `<button class="btn btn-gold btn-block" style="margin-top:20px" data-action="module-done" data-id="${t.id}">Mark as Watched</button>`}
      ${me().isAdmin ? `<button class="btn btn-ghost btn-block" style="margin-top:10px;color:var(--red)" data-action="module-delete" data-id="${t.id}">${ic(I.trash, 18)}Delete module</button>` : ''}
    </div></div>`;
  }
  function sheetModuleNew() {
    openSheet(`<h2>Add Training Video</h2><form class="form">
      <div class="field"><label>Title</label><input class="input" name="title" required></div>
      <div class="field"><label>Short description</label><input class="input" name="desc" required></div>
      <div class="field"><label>Video link (YouTube, Vimeo or .mp4)</label><input class="input" name="video" type="url" placeholder="https://"></div>
      <div class="field"><label>Written guide (optional)</label><textarea class="input" name="body"></textarea></div>
      <div class="error"></div><button class="btn btn-gold btn-block" type="submit">Publish</button></form>`, (d) => {
      db.training.push({ id: uid(), title: d.title.trim(), desc: d.desc.trim(), video: d.video.trim(), body: d.body.trim() });
      save(); render(); toast('Training video added');
    });
  }

  // ---------- Timesheet ----------
  function viewTimesheet() {
    const u = me(); const now = new Date(); let from, to, label;
    if (ui.tsRange === 'week') { from = startOfWeek(now); to = addDays(from, 7); label = 'This week'; }
    else if (ui.tsRange === 'last') { to = startOfWeek(now); from = addDays(to, -7); label = 'Last week'; }
    else { from = new Date(now.getFullYear(), now.getMonth(), 1); to = new Date(now.getFullYear(), now.getMonth() + 1, 1); label = 'This month'; }
    const list = db.entries.filter((e) => e.staffId === u.id && new Date(e.clockIn) >= from && new Date(e.clockIn) < to).sort((a, b) => b.clockIn.localeCompare(a.clockIn));
    const total = list.reduce((t, e) => t + entryWorkedMs(e), 0);
    return topbar('My Timesheet', { right: `<button class="tb-btn" data-action="export-mine" aria-label="Export CSV">${ic(I.download, 24)}</button>` }) + `<div class="page"><div class="pad">
      <div class="seg"><button class="${ui.tsRange === 'week' ? 'on' : ''}" data-ts="week">This week</button><button class="${ui.tsRange === 'last' ? 'on' : ''}" data-ts="last">Last week</button><button class="${ui.tsRange === 'month' ? 'on' : ''}" data-ts="month">Month</button></div>
      <div class="total-bar"><div><span>${label}</span><b>${fmtDur(total)}</b></div><div style="text-align:right"><span>Est. gross pay</span><b>${money(hours(total) * (u.rate || 0))}</b></div></div>
      ${list.length ? `<div class="card">${list.map((e) => entryRow(e)).join('')}</div>` : '<div class="empty">No clock-ins in this period.</div>'}
    </div></div>`;
  }
  function entryGeoLine(e) {
    const a = geoBadge(e); const b = e.clockOut ? geoBadge(e, true) : '';
    return a || b ? `<div class="item-sub geo-line">${a ? `In: ${a}` : ''}${a && b ? ' &nbsp; ' : ''}${b ? `Out: ${b}` : ''}</div>` : '';
  }
  function entryRow(e, who = false) {
    const cin = new Date(e.clockIn); const site = siteById(e.siteId); const s = who ? staffById(e.staffId) : null;
    return `<div class="item"><div class="item-main"><div class="item-title">${s ? esc(s.name) + ' · ' : ''}${DAYS[cin.getDay()].slice(0, 3)} ${dmy(cin)}</div>
      <div class="item-sub">${fmtTime(cin)} - ${e.clockOut ? fmtTime(new Date(e.clockOut)) : 'now'}${site ? ' · ' + esc(site.name) : ''}${e.breaks.length ? ' · breaks ' + fmtDur(entryBreakMs(e)) : ''}${e.method !== 'app' ? ' · ' + e.method.toUpperCase() : ''}${who ? '' : e.geo ? ' · 📍' : ''}</div>${who ? entryGeoLine(e) : ''}${e.approval ? `<button class="small" style="color:var(--green);font-weight:600" data-action="view-approval" data-id="${e.id}">✓ Customer approved · ${esc(e.approval.name)}</button>` : ''}</div>
      <div class="item-end">${e.clockOut ? fmtDur(entryWorkedMs(e)) : statusPill('on site')}</div></div>`;
  }

  // ---------- Admin ----------
  function adminBody(tab) {
    let body = '';
    if (tab === 'live') {
      const live = db.staff.filter((s) => openEntry(s.id));
      const today = ymd(new Date());
      const rostered = db.shifts.filter((s) => s.date === today && s.staffId);
      const missing = rostered.filter((s) => !openEntry(s.staffId) && !db.entries.some((e) => e.staffId === s.staffId && ymd(new Date(e.clockIn)) === today));
      const pending = db.leave.filter((l) => l.status === 'pending').length + db.shifts.filter((s) => s.status === 'pending' && s.staffId).length + db.resetRequests.filter((r) => !r.done).length + db.incidents.filter((i) => i.status === 'open').length;
      body = `<div class="stats"><div class="stat"><b>${live.length}</b><span>On shift</span></div><div class="stat"><b>${rostered.length}</b><span>Rostered today</span></div><div class="stat"><b>${pending}</b><span>To review</span></div></div>
        <div class="card"><h3>On shift now</h3>${live.length ? live.map((s) => { const e = openEntry(s.id); const site = siteById(e.siteId); return `<div class="item">${avatar(s)}<div class="item-main"><div class="item-title">${esc(s.name)}</div><div class="item-sub">In ${fmtTime(new Date(e.clockIn))}${site ? ' · ' + esc(site.name) : ''}${onBreak(e) ? ' · on break' : ''}${welfareDue(s.id) ? ' · <b style="color:var(--amber)">welfare overdue</b>' : ''}</div></div><div class="item-end">${fmtDur(entryWorkedMs(e))}</div></div>`; }).join('') : '<div class="empty">Nobody is clocked in.</div>'}</div>
        <div class="card"><h3>Not clocked in yet</h3>${missing.length ? missing.map((s) => { const p = staffById(s.staffId); const site = siteById(s.siteId); return `<div class="item">${p ? avatar(p) : ''}<div class="item-main"><div class="item-title">${esc(p?.name)}</div><div class="item-sub">${s.start} - ${s.end} · ${esc(site?.name || '')}</div></div></div>`; }).join('') : '<div class="empty">Everyone rostered is accounted for.</div>'}</div>
        <div class="card"><h3>Welfare alerts</h3>${db.welfare.filter((w) => w.status === 'help').slice(-5).reverse().map((w) => `<div class="item"><div class="item-main"><div class="item-title">${esc(staffById(w.staffId)?.name)}</div><div class="item-sub">${fmtStamp(w.time)}${w.geo ? ` · <a class="link" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${w.geo.lat},${w.geo.lng}">location</a>` : ''}</div></div>${statusPill('high')}</div>`).join('') || '<div class="empty">No help requests.</div>'}</div>
        <div class="card"><h3>Recent clock-ins</h3>${db.entries.slice().sort((a, b) => b.clockIn.localeCompare(a.clockIn)).slice(0, 8).map((e) => entryRow(e, true)).join('') || '<div class="empty">No activity yet.</div>'}</div>`;
    } else if (tab === 'staff') {
      body = `<button class="btn btn-gold btn-block" data-action="staff-new" style="margin-bottom:12px">${ic(I.plus, 18)}Add Staff Member</button>
        <div class="card">${db.staff.slice().sort((a, b) => a.name.localeCompare(b.name)).map((s) => `<button class="item" data-action="staff-edit" data-id="${s.id}">${avatar(s)}<div class="item-main"><div class="item-title">${esc(s.name)}${s.active ? '' : ' <span class="small muted">(inactive)</span>'}</div><div class="item-sub">${esc(s.empNo)} · ${esc(s.role)}${s.isAdmin ? ' · Admin' : ''}${s.onboarding && s.onboarding.status !== 'approved' ? ` · <b style="color:var(--gold)">onboarding ${esc(s.onboarding.status)}</b>` : ''}${!s.isAdmin && complianceIssues(s) ? ` · <b style="color:var(--red)">${complianceIssues(s)} compliance issue(s)</b>` : ''}</div></div><span class="chev">${ic(I.right, 20)}</span></button>`).join('')}</div>`;
    } else if (tab === 'sites') {
      body = `<button class="btn btn-gold btn-block" data-action="site-new" style="margin-bottom:12px">${ic(I.plus, 18)}Add Site</button>
        <div class="card">${db.sites.map((s) => `<button class="item" data-action="site-edit" data-id="${s.id}"><div class="item-main"><div class="item-title">${esc(s.name)}</div><div class="item-sub">${esc(s.customer)} · ${esc(s.city)} · QR/NFC code <b>${esc(s.code)}</b> · ${s.lat != null ? `within ${s.radius || CONFIG.siteRadiusMetres} m of map position` : '<b style="color:var(--amber)">no map position: add one to check clock-on locations</b>'}</div></div><span class="chev">${ic(I.right, 20)}</span></button>`).join('') || '<div class="empty">No sites yet.</div>'}</div>`;
    } else if (tab === 'roster') {
      const [from] = weekRange();
      const days = Array.from({ length: 7 }, (_, i) => ymd(addDays(from, i)));
      body = `<button class="btn btn-gold btn-block" data-action="shift-new" style="margin-bottom:6px">${ic(I.plus, 18)}Add Shift</button>${weekNav()}
        ${days.map((d) => { const list = db.shifts.filter((s) => s.date === d).sort(byStart); return `<div class="card"><h3>${dayTitle(d)}</h3>${list.length ? list.map((s) => { const p = staffById(s.staffId); const site = siteById(s.siteId); return `<button class="item" data-action="shift-edit" data-id="${s.id}"><div class="item-main"><div class="item-title">${s.start} - ${s.end} · ${esc(p ? p.name : 'Open shift')}</div><div class="item-sub">${esc(site?.customer || '')} · ${esc(site?.name || '')}</div></div>${statusPill(s.status)}</button>`; }).join('') : '<div class="empty">No shifts</div>'}</div>`; }).join('')}`;
    } else if (tab === 'requests') {
      const accepted = db.shifts.filter((s) => s.status === 'pending' && s.staffId).sort(byStart);
      const leave = db.leave.slice().sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) || b.from.localeCompare(a.from));
      const inc = db.incidents.slice().sort((a, b) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || b.time.localeCompare(a.time));
      const resets = db.resetRequests.filter((r) => !r.done);
      const chats = [...new Set(db.support.map((m) => m.staffId))].map((sid) => { const ms = db.support.filter((m) => m.staffId === sid).sort((a, b) => a.time.localeCompare(b.time)); return { sid, last: ms[ms.length - 1], waiting: !ms.some((m) => m.from === 'support' && m.authorId && m.time > (ms.filter((x) => x.from === 'staff').pop()?.time || '')) }; }).sort((a, b) => b.last.time.localeCompare(a.last.time));
      body = `${chats.length ? `<div class="card"><h3>Support chats</h3>${chats.map((c) => `<div class="item"><div class="item-main"><div class="item-title">${esc(staffById(c.sid)?.name || 'Former staff')}</div><div class="item-sub">${esc(c.last.text || '📷 Photo').slice(0, 60)} · ${fmtStamp(c.last.time)}</div></div><button class="btn ${c.waiting ? 'btn-gold' : 'btn-ghost'} btn-sm" data-action="support-reply" data-id="${c.sid}">Reply</button></div>`).join('')}</div>` : ''}${resets.length ? `<div class="card"><h3>Password resets</h3>${resets.map((r) => `<div class="item"><div class="item-main"><div class="item-title">${esc(r.email)}</div><div class="item-sub">${fmtStamp(r.time)}</div></div><button class="btn btn-dark btn-sm" data-action="reset-do" data-id="${r.id}">Reset</button></div>`).join('')}</div>` : ''}
        <div class="card"><h3>Shifts to confirm</h3>${accepted.length ? accepted.map((s) => `<div class="item"><div class="item-main"><div class="item-title">${esc(staffById(s.staffId)?.name)}</div><div class="item-sub">${dayTitle(s.date)} · ${s.start} - ${s.end} · ${esc(siteById(s.siteId)?.name || '')}</div></div>${approveBtns('shift', s.id)}</div>`).join('') : '<div class="empty">Nothing to confirm.</div>'}</div>
        <div class="card"><h3>Leave</h3>${leave.length ? leave.map((l) => leaveRow(l, true)).join('') : '<div class="empty">No leave requests.</div>'}</div>
        <div class="card"><h3>Incidents & forms</h3>${inc.length ? inc.map((i) => incidentRow(i, true)).join('') : '<div class="empty">No submissions.</div>'}</div>`;
    } else if (tab === 'reports') {
      const from = startOfWeek(new Date()); const to = addDays(from, 7);
      const rows = db.staff.filter((s) => s.active).map((s) => ({ s, ms: workedBetween(s.id, from, to) }));
      const total = rows.reduce((a, r) => a + r.ms, 0); const cost = rows.reduce((a, r) => a + hours(r.ms) * (r.s.rate || 0), 0);
      body = `<div class="total-bar"><div><span>Hours this week</span><b>${fmtDur(total)}</b></div><div style="text-align:right"><span>Wage cost</span><b>${money(cost)}</b></div></div>
        <div class="card"><h3>By staff member</h3>${rows.map((r) => `<div class="item">${avatar(r.s)}<div class="item-main"><div class="item-title">${esc(r.s.name)}</div><div class="item-sub">${money(hours(r.ms) * (r.s.rate || 0))}</div></div><div class="item-end">${fmtDur(r.ms)}</div></div>`).join('')}</div>
        <div class="grid-2"><button class="btn btn-ghost" data-action="export-all">${ic(I.download, 18)}Timesheets</button><button class="btn btn-ghost" data-action="export-register">${ic(I.download, 18)}Visitors</button>
        <button class="btn btn-ghost" data-action="backup">${ic(I.download, 18)}Backup</button><button class="btn btn-ghost" data-action="restore">${ic(I.log, 18)}Restore</button></div>`;
    }
    return body;
  }
  function viewAdmin() {
    const tab = ui.adminTab;
    const t = (k, label) => `<button class="${tab === k ? 'on' : ''}" data-admin="${k}">${label}</button>`;
    const body = adminBody(tab);
    return topbar('Admin Dashboard') + `<div class="page"><div class="pad">
      <div class="seg">${t('live', 'Live')}${t('staff', 'Staff')}${t('sites', 'Sites')}${t('roster', 'Roster')}${t('requests', 'Requests')}${t('reports', 'Reports')}</div>${body}</div></div>`;
  }

  // ---------- Sheets ----------
  function sheetContacts(site) {
    const list = site?.contacts || [];
    openSheet(`<h2>Contacts${site ? ' · ' + esc(site.name) : ''}</h2>
      ${list.length ? list.map((c) => `<a class="item" href="tel:${esc(c.phone.replace(/\s/g, ''))}"><div class="item-main"><div class="item-title">${esc(c.name)}</div><div class="item-sub">${esc(c.role || '')}</div></div><div class="item-end" style="color:var(--blue)">${esc(c.phone)}</div></a>`).join('') : '<div class="empty">No contacts for this site.</div>'}
      <button class="btn btn-ghost btn-block" data-dismiss style="margin-top:14px">Close</button>`);
  }

  function sheetScan() {
    const hasCam = 'BarcodeDetector' in window && navigator.mediaDevices?.getUserMedia;
    const hasNfc = 'NDEFReader' in window;
    const root = openSheet(`<h2>QR / NFC</h2>
      ${hasCam ? '<div class="scanner"><video id="scan-video" playsinline muted></video></div>' : '<p class="small muted">Camera scanning isn\'t supported in this browser. Type the site code printed under the QR code instead.</p>'}
      ${hasNfc ? `<button type="button" class="btn btn-dark btn-block" id="nfc-btn" style="margin-bottom:12px">Tap an NFC tag</button>` : ''}
      <form class="form"><div class="field"><label>Site code</label><input class="input" name="code" placeholder="e.g. VWG-NG01" autocapitalize="characters"></div>
      <div class="error"></div><button class="btn btn-gold btn-block" type="submit">Submit Code</button></form>`, (d) => handleCode(d.code, 'qr'));
    if (hasCam) {
      let stream = null; let stopped = false;
      scanStop = () => { stopped = true; if (stream) stream.getTracks().forEach((t) => t.stop()); };
      navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then(async (s) => {
        stream = s; if (stopped) { scanStop(); return; }
        const v = root.querySelector('#scan-video'); v.srcObject = s; await v.play();
        const det = new BarcodeDetector({ formats: ['qr_code'] });
        const loop = async () => {
          if (stopped) return;
          try { const codes = await det.detect(v); if (codes.length) { const err = handleCode(codes[0].rawValue, 'qr'); if (!err) { closeSheet(); return; } toast(err); } } catch (e) { /* keep scanning */ }
          setTimeout(loop, 400);
        };
        loop();
      }).catch(() => toast('Camera permission denied — type the code instead'));
    }
    if (hasNfc) {
      root.querySelector('#nfc-btn').addEventListener('click', async () => {
        try {
          const reader = new NDEFReader(); await reader.scan(); toast('Hold your phone near the tag');
          reader.onreading = (ev) => {
            let text = ev.serialNumber;
            for (const r of ev.message.records) if (r.recordType === 'text') text = new TextDecoder(r.encoding || 'utf-8').decode(r.data);
            const err = handleCode(text, 'nfc'); if (err) toast(err); else closeSheet();
          };
        } catch (e) { toast('NFC unavailable: ' + e.message); }
      });
    }
  }
  function handleCode(raw, method) {
    const code = String(raw || '').trim().toUpperCase();
    if (!code) return 'Enter a site code';
    const site = db.sites.find((s) => s.code.toUpperCase() === code);
    if (!site) return 'Code not recognised';
    if (!openEntry(db.session)) { clockIn({ siteId: site.id, method }); return null; }
    addOccurrence(`Checkpoint scanned (${method.toUpperCase()})`, 'checkpoint', site.id); save(); render();
    toast(`Checkpoint logged · ${site.name}`);
    return null;
  }

  function staffOptions(sel, allowOpen) {
    return (allowOpen ? `<option value="">— Open shift (offer to all) —</option>` : '') + db.staff.filter((s) => s.active).sort((a, b) => a.name.localeCompare(b.name)).map((s) => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
  }
  function sheetShift(s, preset = {}) {
    const isNew = !s;
    s = s || { staffId: preset.staffId || '', siteId: db.sites[0]?.id, date: preset.date || ymd(addDays(startOfWeek(new Date()), ui.weekOffset * 7)), start: '07:00', end: '19:00', notes: '', status: 'confirmed' };
    openSheet(`<h2>${isNew ? 'Add Shift' : 'Edit Shift'}</h2><form class="form">
      <div class="field"><label>Staff member</label><select class="input" name="staffId">${staffOptions(s.staffId, true)}</select></div>
      <div class="field"><label>Site</label><select class="input" name="siteId" required>${db.sites.map((x) => `<option value="${x.id}" ${x.id === s.siteId ? 'selected' : ''}>${esc(x.customer)} · ${esc(x.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Date</label><input class="input" type="date" name="date" value="${s.date}" required></div>
      <div class="row"><div class="field"><label>Start</label><input class="input" type="time" name="start" value="${s.start}" required></div><div class="field"><label>End</label><input class="input" type="time" name="end" value="${s.end}" required></div></div>
      <div class="field"><label>Status</label><select class="input" name="status">${['confirmed', 'pending', 'cancelled'].map((x) => `<option value="${x}" ${x === s.status ? 'selected' : ''}>${cap(x)}</option>`).join('')}</select></div>
      <div class="field"><label>Notes</label><input class="input" name="notes" value="${esc(s.notes)}"></div>
      ${isNew ? '<div class="field"><label>Repeat</label><select class="input" name="repeat"><option value="1">This day only</option><option value="5">Next 5 days</option><option value="7">Next 7 days</option></select></div>' : ''}
      <div class="error"></div><button class="btn btn-gold btn-block" type="submit">Save Shift</button>
      ${isNew ? '' : `<button type="button" class="btn btn-ghost btn-block" style="color:var(--red)" data-action="shift-delete" data-id="${s.id}">${ic(I.trash, 18)}Delete Shift</button>`}</form>`, (d) => {
      if (!db.sites.length) return 'Add a site first';
      const base = { staffId: d.staffId || null, siteId: d.siteId, start: d.start, end: d.end, notes: d.notes.trim(), status: d.staffId ? d.status : 'offered' };
      if (isNew) { const n = Number(d.repeat) || 1; for (let i = 0; i < n; i++) db.shifts.push({ id: uid(), ...base, date: ymd(addDays(parseYmd(d.date), i)) }); }
      else {
        const sh = db.shifts.find((x) => x.id === s.id);
        // A manager setting the hours confirms a "times confirmed daily" day (it then gets a clock-on reminder).
        const timesChanged = sh.start !== d.start || sh.end !== d.end;
        Object.assign(sh, base, { date: d.date });
        if (timesChanged) { sh.timesTbc = false; sh.timesSetBy = 'manager'; sh.timesSetAt = new Date().toISOString(); }
      }
      save(); render(); toast('Shift saved');
    });
  }
  function sheetSite(s) {
    const isNew = !s;
    s = s || { customer: '', name: '', address: '', city: '', region: '', country: 'UNITED KINGDOM', code: 'VWG-' + uid().slice(0, 4).toUpperCase(), contacts: [] };
    const contacts = s.contacts.map((c) => [c.name, c.role, c.phone].join(' | ')).join('\n');
    openSheet(`<h2>${isNew ? 'Add Site' : 'Edit Site'}</h2><form class="form">
      <div class="field"><label>Customer</label><input class="input" name="customer" value="${esc(s.customer)}" required></div>
      <div class="field"><label>Site name</label><input class="input" name="name" value="${esc(s.name)}" required></div>
      <div class="field"><label>Address</label><input class="input" name="address" value="${esc(s.address)}"></div>
      <div class="row"><div class="field"><label>City</label><input class="input" name="city" value="${esc(s.city)}"></div><div class="field"><label>State / County</label><input class="input" name="region" value="${esc(s.region)}"></div></div>
      <div class="row"><div class="field"><label>Country</label><input class="input" name="country" value="${esc(s.country)}"></div><div class="field"><label>QR / NFC code</label><input class="input" name="code" value="${esc(s.code)}" required></div></div>
      <div class="field"><label>Map position (latitude, longitude)</label><input class="input" name="pos" id="site-pos" value="${s.lat != null ? `${s.lat}, ${s.lng}` : ''}" placeholder="e.g. 52.48620, -1.89040" autocomplete="off">
        <span class="small muted">In Google Maps, right-click the site and click the numbers to copy them. Or stand on site and <button type="button" class="link" data-action="site-here" style="color:var(--gold);font-weight:600">use my location</button>.</span></div>
      <div class="field"><label>Allowed distance for clocking on/off (metres)</label><input class="input" type="number" name="radius" min="50" max="5000" step="10" value="${s.radius || CONFIG.siteRadiusMetres}"></div>
      <div class="field"><label>Contacts (one per line: Name | Role | Phone)</label><textarea class="input" name="contacts">${esc(contacts)}</textarea></div>
      <div class="error"></div><button class="btn btn-gold btn-block" type="submit">Save Site</button></form>`, (d) => {
      const code = d.code.trim().toUpperCase();
      if (db.sites.some((x) => x.code.toUpperCase() === code && x.id !== s.id)) return 'Another site already uses that code';
      let lat = null, lng = null;
      if (d.pos.trim()) {
        const m = d.pos.match(/(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)/);
        if (!m || Math.abs(+m[1]) > 90 || Math.abs(+m[2]) > 180) return 'Map position should look like 52.48620, -1.89040';
        lat = +(+m[1]).toFixed(5); lng = +(+m[2]).toFixed(5);
      }
      const radius = Math.round(Number(d.radius)) || CONFIG.siteRadiusMetres;
      const data = { customer: d.customer.trim(), name: d.name.trim(), address: d.address.trim(), city: d.city.trim(), region: d.region.trim(), country: d.country.trim(), code, lat, lng, radius,
        contacts: d.contacts.split('\n').map((l) => l.split('|').map((x) => x.trim())).filter((p) => p[0]).map(([name, role = '', phone = '']) => ({ name, role, phone })) };
      if (isNew) db.sites.push({ id: uid(), ...data }); else Object.assign(siteById(s.id), data);
      save(); render(); toast('Site saved');
    });
  }
  function nextEmpNo() { return 'VWG' + String(db.staff.reduce((m, s) => Math.max(m, parseInt(s.empNo.replace(/\D/g, ''), 10) || 0), 0) + 1).padStart(3, '0'); }
  function sheetStaff(s) {
    const isNew = !s;
    s = s || { licence: '', leaveAllowance: 28, name: '', empNo: nextEmpNo(), email: '', role: 'Security Officer', dept: 'Security', phone: '', startDate: ymd(new Date()), rate: 0, isAdmin: false, active: true };
    openSheet(`<h2>${isNew ? 'Add Staff Member' : 'Edit Staff Member'}</h2><form class="form">
      <div class="field"><label>Full name</label><input class="input" name="name" value="${esc(s.name)}" required></div>
      <div class="field"><label>Email (used to sign in)</label><input class="input" type="email" name="email" value="${esc(s.email)}" required></div>
      <div class="row"><div class="field"><label>Employee no.</label><input class="input" name="empNo" value="${esc(s.empNo)}" required></div><div class="field"><label>Start date</label><input class="input" type="date" name="startDate" value="${esc(s.startDate)}"></div></div>
      <div class="row"><div class="field"><label>Role</label><input class="input" name="role" value="${esc(s.role)}"></div><div class="field"><label>Department</label><input class="input" name="dept" value="${esc(s.dept)}"></div></div>
      <div class="row"><div class="field"><label>Phone</label><input class="input" type="tel" name="phone" value="${esc(s.phone)}"></div><div class="field"><label>Hourly rate (${CONFIG.currency})</label><input class="input" type="number" min="0" step="0.01" name="rate" value="${esc(s.rate)}"></div></div>
      <div class="row"><div class="field"><label>SIA licence no.</label><input class="input" name="licence" value="${esc(s.licence || '')}" inputmode="numeric"></div><div class="field"><label>Leave allowance (days)</label><input class="input" type="number" min="0" step="0.5" name="leaveAllowance" value="${esc(s.leaveAllowance ?? 28)}"></div></div>
      ${CLOUD ? `<p class="small muted" style="margin:0">${isNew ? 'After saving, they open the app, tap <b>Forgot Password → New staff</b> and create their own password.' : ''}</p>
        ${isNew ? '' : `<button type="button" class="btn btn-ghost btn-block" data-action="send-reset" data-id="${s.id}">Email them a password reset link</button>`}`
      : `<div class="field"><label>${isNew ? 'Password' : 'New password (leave blank to keep)'}</label><input class="input" name="password" minlength="8" ${isNew ? 'required' : ''} placeholder="At least 8 characters"></div>`}
      ${!isNew && s.onboarding ? `<button type="button" class="btn btn-block ${s.onboarding.status === 'submitted' ? 'btn-gold' : 'btn-ghost'}" data-action="onb-review" data-id="${s.id}">Onboarding: ${esc(s.onboarding.status)}${s.onboarding.status === 'submitted' ? ' · review and approve' : ''}</button>` : ''}
      <label class="check"><input type="checkbox" name="isAdmin" ${s.isAdmin ? 'checked' : ''}>Admin access</label>
      <label class="check"><input type="checkbox" name="active" ${s.active ? 'checked' : ''}>Active (can sign in)</label>
      <div class="error"></div><button class="btn btn-gold btn-block" type="submit">Save</button>
      ${!isNew && s.id !== db.session ? `<button type="button" class="btn btn-ghost btn-block" style="color:var(--red)" data-action="staff-delete" data-id="${s.id}">${ic(I.trash, 18)}Delete Staff Member</button>` : ''}</form>`, async (d) => {
      const email = d.email.trim().toLowerCase(); const empNo = d.empNo.trim().toUpperCase();
      if (db.staff.some((x) => x.email.toLowerCase() === email && x.id !== s.id)) return 'That email is already in use';
      if (db.staff.some((x) => x.empNo === empNo && x.id !== s.id)) return 'That employee number is already in use';
      if (s.id === db.session && (!d.isAdmin || !d.active)) return 'You cannot remove your own admin access';
      const target = isNew ? { id: uid(), color: COLORS[db.staff.length % COLORS.length], photo: null, emergency: '', address: '', pin: randomPin(), compliance: {} } : staffById(s.id);
      Object.assign(target, { name: d.name.trim(), email, empNo, role: d.role.trim(), dept: d.dept.trim(), phone: d.phone.trim(), startDate: d.startDate, rate: Number(d.rate) || 0, licence: d.licence.trim(), leaveAllowance: Number(d.leaveAllowance) || 0, isAdmin: !!d.isAdmin, active: !!d.active });
      if (!CLOUD && d.password) { target.salt = uid(); target.pwHash = await hashPassword(d.password, target.salt); }
      if (isNew) db.staff.push(target);
      save(); render(); toast('Saved');
    });
  }
  function sheetChangePw() {
    openSheet(`<h2>Change Password</h2><form class="form">
      <div class="field"><label>Current password</label><input class="input" type="password" name="old" required></div>
      <div class="field"><label>New password</label><input class="input" type="password" name="pw" minlength="8" required></div>
      <div class="field"><label>Confirm new password</label><input class="input" type="password" name="pw2" required></div>
      <div class="error"></div><button class="btn btn-gold btn-block" type="submit">Update Password</button></form>`, async (d) => {
      const u = me();
      if (d.pw.length < 8) return 'Use at least 8 characters';
      if (d.pw !== d.pw2) return 'Passwords do not match';
      if (CLOUD) {
        const check = await cloud.sb.auth.signInWithPassword({ email: u.email, password: d.old });
        if (check.error) return 'Current password is incorrect';
        const { error } = await cloud.sb.auth.updateUser({ password: d.pw });
        if (error) return error.message;
        toast('Password changed'); return;
      }
      if (await hashPassword(d.old, u.salt) !== u.pwHash) return 'Current password is incorrect';
      u.salt = uid(); u.pwHash = await hashPassword(d.pw, u.salt); save(); toast('Password changed');
    });
  }

  // ---------- Clock ----------
  // maxAge: how old a remembered position may be. Clock on/off ask for a fresh one.
  function getGeo(maxAge = 60000) {
    return new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition((p) => resolve({ lat: +p.coords.latitude.toFixed(5), lng: +p.coords.longitude.toFixed(5), acc: Math.round(p.coords.accuracy) }), () => resolve(null), { timeout: 8000, maximumAge: maxAge, enableHighAccuracy: maxAge === 0 });
    });
  }
  // Where a clock on/off happened compared with the site: 'ok', 'off' (too far away),
  // 'none' (location not shared), 'nosite' (site has no map position) or '' (not known yet).
  function distanceM(a, b) {
    const R = 6371000, rad = Math.PI / 180;
    const x = Math.sin((b.lat - a.lat) * rad / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2;
    return Math.round(2 * R * Math.asin(Math.sqrt(x)));
  }
  const fmtDist = (m) => m >= 1000 ? `${(m / 1000).toFixed(m >= 10000 ? 0 : 1)} km` : `${m} m`;
  function geoCheck(e, out = false) {
    const g = out ? e.geoOut : e.geo; const site = siteById(e.siteId);
    if (!g) return { state: (out ? e.noGeoOut : e.noGeo) ? 'none' : '' };
    if (!site || site.lat == null || site.lng == null) return { state: 'nosite', g };
    const dist = distanceM(g, site); const radius = site.radius || CONFIG.siteRadiusMetres;
    // Give the benefit of the doubt for the phone's stated accuracy (capped, so a vague fix can't hide a long way off).
    return { state: dist - Math.min(g.acc || 0, 150) > radius ? 'off' : 'ok', g, dist };
  }
  function geoBadge(e, out = false) {
    const c = geoCheck(e, out); const map = c.g ? ` <a class="link" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${c.g.lat},${c.g.lng}">Map</a>` : '';
    if (c.state === 'off') return `<span class="geo-flag off">⚠ Off site · ${fmtDist(c.dist)} away</span>${map}`;
    if (c.state === 'none') return '<span class="geo-flag off">⚠ No location</span>';
    if (c.state === 'ok') return `<span class="geo-flag ok">✓ On site</span>${map}`;
    if (c.state === 'nosite') return `<span class="geo-flag">📍 Located</span>${map}`;
    return '';
  }
  const geoIssue = (e) => ['off', 'none'].includes(geoCheck(e).state) || (e.clockOut && ['off', 'none'].includes(geoCheck(e, true).state));
  async function clockIn({ shiftId = null, siteId = null, method = 'app' } = {}) {
    const u = me(); if (openEntry(u.id)) return;
    const today = ymd(new Date());
    let shift = shiftId ? db.shifts.find((s) => s.id === shiftId) : null;
    if (!shift) shift = db.shifts.filter((s) => s.staffId === u.id && s.date === today && (!siteId || s.siteId === siteId)).sort(byStart)[0];
    const entry = { id: uid(), staffId: u.id, shiftId: shift?.id || null, siteId: siteId || shift?.siteId || null, clockIn: new Date().toISOString(), clockOut: null, breaks: [], geo: null, method };
    db.entries.push(entry);
    addOccurrence(`Clocked in${method !== 'app' ? ' via ' + method.toUpperCase() : ''}`, 'clock', entry.siteId);
    save(); ui.drawer = false; render(); toast(`Clocked in at ${fmtTime(new Date())} · location on while you are clocked in`);
    startTracking();
    const geo = await getGeo(0);
    if (!openEntry(u.id) || entry.clockOut) return;
    if (geo) entry.geo = geo; else { entry.noGeo = true; toast('Location not shared: turn on location for this app'); }
    save();
  }
  function clockOut(approval = null, geo = null) {
    const e = openEntry(db.session); if (!e) return;
    const now = new Date().toISOString();
    e.breaks.forEach((b) => { if (!b.end) b.end = now; });
    // Saved in the same change as the clock-out time: a finished record can't be edited by staff afterwards.
    if (geo) e.geoOut = geo; else e.noGeoOut = true;
    e.clockOut = now;
    if (approval) e.approval = { ...approval, time: now };
    addOccurrence(`Clocked out · ${fmtDur(entryWorkedMs(e))} worked${approval ? ` · approved by ${approval.name}` : ''}`, 'clock', e.siteId);
    stopTracking();
    myLiveShares().filter((s) => !s.sos).forEach((s) => stopLiveShare(s, 'clocked out')); syncLiveWatch(); // an SOS share keeps going
    save(); ui.drawer = false; render(); toast(`Clocked out · ${fmtDur(entryWorkedMs(e))} worked · location off`);
  }
  function sheetClockOut() {
    const e = openEntry(db.session); if (!e) return;
    const site = siteById(e.siteId);
    let signed = false;
    const geoP = getGeo(0); // start now, while the customer signs
    const root = openSheet(`<h2>Clock Out</h2>
      <p style="margin-top:0">Worked <b>${fmtDur(entryWorkedMs(e))}</b> since ${fmtTime(new Date(e.clockIn))}${site ? ` at ${esc(site.name)}` : ''}.</p>
      <form class="form">
        <h3 style="margin:4px 0 0">Customer Approval <span class="small muted" style="font-weight:400">(optional)</span></h3>
        <div class="field"><label>Customer name</label><input class="input" name="name" autocomplete="off" placeholder="Name of person approving"></div>
        <div class="field"><label>Signature</label><canvas class="sig" id="sig" aria-label="Signature pad"></canvas>
          <button type="button" class="small muted" id="sig-clear" style="align-self:flex-end;text-decoration:underline">Clear signature</button></div>
        <div class="error"></div>
        <button class="btn btn-red btn-block" type="submit">Clock Out</button>
        <button class="btn btn-ghost btn-block" type="button" data-dismiss>Cancel</button>
      </form>`, async (d) => {
      const name = d.name.trim();
      if (signed && !name) return 'Enter the customer\'s name, or clear the signature';
      if (name && !signed) return 'Ask the customer to sign, or clear their name';
      const btn = root.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Getting location…';
      const geo = await geoP;
      clockOut(name ? { name, signature: canvas.toDataURL('image/png') } : null, geo);
    });
    const canvas = root.querySelector('#sig'); const ctx = canvas.getContext('2d');
    const ratio = window.devicePixelRatio || 1;
    canvas.width = canvas.clientWidth * ratio; canvas.height = canvas.clientHeight * ratio;
    ctx.scale(ratio, ratio); ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#111827';
    let drawing = false;
    const pos = (ev) => { const r = canvas.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
    canvas.addEventListener('pointerdown', (ev) => { drawing = true; canvas.setPointerCapture(ev.pointerId); ctx.beginPath(); ctx.moveTo(...pos(ev)); });
    canvas.addEventListener('pointermove', (ev) => { if (!drawing) return; ctx.lineTo(...pos(ev)); ctx.stroke(); signed = true; });
    const end = () => { drawing = false; };
    canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
    root.querySelector('#sig-clear').addEventListener('click', () => { ctx.clearRect(0, 0, canvas.width, canvas.height); signed = false; });
  }
  function sheetApproval(id) {
    const e = db.entries.find((x) => x.id === id); if (!e?.approval) return;
    openSheet(`<h2>Customer Approval</h2><p style="margin-top:0">Approved by <b>${esc(e.approval.name)}</b> on ${fmtStamp(e.approval.time)}</p>
      <img src="${e.approval.signature}" alt="Signature of ${esc(e.approval.name)}" style="width:100%;border:1px solid var(--line);border-radius:8px;background:#fff">
      <button class="btn btn-ghost btn-block" data-dismiss style="margin-top:14px">Close</button>`);
  }

  // ---------- Files ----------
  function download(name, text, type = 'text/csv') {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const toCsv = (rows) => rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const GEO_LABEL = { ok: 'On site', off: 'OFF SITE', none: 'No location', nosite: 'Site has no map position', '': '' };
  function timesheetCsv(entries) {
    const rows = [['Employee no', 'Name', 'Date', 'Site', 'Clock in', 'Clock out', 'Break (min)', 'Worked (h)', 'Method', 'Customer approval', 'In latitude', 'In longitude', 'In distance from site (m)', 'In location check', 'Out latitude', 'Out longitude', 'Out distance from site (m)', 'Out location check']];
    entries.slice().sort((a, b) => a.clockIn.localeCompare(b.clockIn)).forEach((e) => {
      const s = staffById(e.staffId) || {}; const cin = new Date(e.clockIn);
      rows.push([s.empNo, s.name, dmy(cin), siteById(e.siteId)?.name, fmtTime(cin), e.clockOut ? fmtTime(new Date(e.clockOut)) : '', Math.round(entryBreakMs(e) / 60000), hours(entryWorkedMs(e)).toFixed(2), e.method, e.approval ? `${e.approval.name} (${fmtStamp(e.approval.time)})` : '', ...[false, true].flatMap((out) => { const c = geoCheck(e, out); const g = c.g; return out && !e.clockOut ? ['', '', '', ''] : [g?.lat, g?.lng, c.dist ?? '', GEO_LABEL[c.state]]; })]);
    });
    return toCsv(rows);
  }
  function resizePhoto(file, size = 256, square = true, stamp = '') {
    return new Promise((resolve, reject) => {
      const img = new Image(); const url = URL.createObjectURL(file);
      img.onload = () => {
        const c = document.createElement('canvas'); const ctx = c.getContext('2d');
        if (square) {
          c.width = c.height = size;
          const k = Math.max(size / img.width, size / img.height); const w = img.width * k; const h = img.height * k;
          ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        } else {
          const k = Math.min(1, size / Math.max(img.width, img.height));
          c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
          ctx.drawImage(img, 0, 0, c.width, c.height);
        }
        if (stamp) { // time + GPS burned into the photo (recce photos)
          const h = Math.max(22, Math.round(c.width / 36)); ctx.fillStyle = 'rgba(13,13,13,0.78)'; ctx.fillRect(0, c.height - h * 1.6, c.width, h * 1.6);
          ctx.fillStyle = '#d9bf7a'; ctx.font = `600 ${h}px -apple-system, Segoe UI, Roboto, Arial, sans-serif`; ctx.textBaseline = 'middle'; ctx.fillText(stamp, h * 0.6, c.height - h * 0.8, c.width - h * 1.2);
        }
        URL.revokeObjectURL(url); resolve(c.toDataURL('image/jpeg', stamp ? 0.72 : 0.82));
      };
      img.onerror = reject; img.src = url;
    });
  }

  // ---------- Shared database (Supabase) ----------
  // With CONFIG.supabaseUrl/supabaseAnonKey set, every change is saved to one shared
  // database and other phones receive it within seconds. Each record is a row in the
  // `records` table (see supabase/schema.sql), which also enforces who may change what.
  // The copy in localStorage keeps the app usable offline; unsent changes are retried.
  const SYNCED = ['staff', 'sites', 'shifts', 'entries', 'leave', 'incidents', 'occurrences', 'documents',
    'docReads', 'messages', 'register', 'welfare', 'trainingDone', 'training', 'support', 'staffDocs', 'onboarding', 'receipts', 'positions', 'liveShares', 'sosAlerts', 'recces'];
  const cloud = { sb: null, known: {}, pushTimer: null, pushing: null, renderWanted: false, channel: null };
  // Clock-ins, log entries and welfare checks made on this device are kept even if HQ changed the same record.
  const LOCAL_WINS = ['entries', 'occurrences', 'welfare'];
  remember();

  const isNetworkError = (err) => !err?.code || /fetch|network|timeout/i.test(err.message || '');

  // Password hashes are only used on-device; Supabase handles passwords in cloud mode.
  function rowData(c, item) { if (c !== 'staff') return item; const { salt, pwHash, ...rest } = item; return rest; }
  // Fingerprint of a record that does not depend on field order (the database returns fields re-ordered).
  function canon(v) {
    if (Array.isArray(v)) return '[' + v.map((x) => canon(x === undefined ? null : x)).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
    return JSON.stringify(v);
  }
  function rowHash(c, item) {
    const t = canon(rowData(c, item)); let a = 0xdeadbeef; let b = 0x41c6ce57;
    for (let i = 0; i < t.length; i++) { const ch = t.charCodeAt(i); a = Math.imul(a ^ ch, 2654435761); b = Math.imul(b ^ ch, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (b >>> 0).toString(36) + (a >>> 0).toString(36) + '.' + t.length;
  }
  // Data saved before build 24 has no trustworthy record of what was sent: treat it as a plain copy of the
  // server (nothing to send, nothing to delete). Exception: someone's own onboarding form and uploads, which
  // are offered again in case the server lost them.
  function legacySync(d) {
    const mine = (d.staff || []).find((x) => x.id === d.session);
    const own = (c, x) => (c === 'staffDocs' || c === 'onboarding') && mine && !mine.isAdmin && (x.staffId === mine.id || x.id === 'onb-' + mine.id);
    d.sync = { synced: {}, deleted: {} };
    Object.keys(d).filter((c) => Array.isArray(d[c]) && c !== 'resetRequests').forEach((c) => {
      d.sync.synced[c] = {};
      d[c].forEach((x) => { if (x.id && !own(c, x)) d.sync.synced[c][x.id] = rowHash(c, x); });
    });
  }
  // Which records are in memory now. A deletion is only ever recorded when one of these goes missing while
  // the app is open and the user saves, never by comparing stored copies.
  function remember() { SYNCED.forEach((c) => { cloud.known[c] = new Set((db[c] || []).map((x) => x.id)); }); }
  function noteDeletes() {
    SYNCED.forEach((c) => {
      const now = new Set((db[c] || []).map((x) => x.id)); const synced = db.sync.synced[c] || {};
      (cloud.known[c] || new Set()).forEach((id) => {
        if (!now.has(id) && synced[id]) { (db.sync.deleted[c] = db.sync.deleted[c] || {})[id] = synced[id]; }
      });
      now.forEach((id) => { if (db.sync.deleted[c]) delete db.sync.deleted[c][id]; });
      cloud.known[c] = now;
    });
  }

  async function cloudInit() {
    try {
      const createClient = window.VWG_TEST_SUPABASE || (await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm')).createClient;
      const auth = { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true };
      if (HQ) auth.storageKey = 'vwg-hq-auth';
      cloud.sb = createClient(CONFIG.supabaseUrl, CONFIG.supabaseAnonKey, { auth });
    } catch (e) {
      toast('Offline — showing the last saved copy');
      return;
    }
    cloud.sb.auth.onAuthStateChange((event) => { if (event === 'PASSWORD_RECOVERY') setTimeout(sheetNewPassword, 300); });
    window.addEventListener('online', () => cloudPush());
    setInterval(() => { if (cloudDirty()) cloudPush(); }, 30000);
    const { data } = await cloud.sb.auth.getSession();
    if (data?.session) {
      const err = await cloudAfterSignIn(data.session.user.email);
      if (err) toast(err);
    } else {
      db.session = null;
    }
  }

  // Rows that differ from what the server last confirmed, and rows the user deleted.
  function cloudChanges() {
    const upserts = []; const deletes = [];
    SYNCED.forEach((c) => {
      const prev = db.sync.synced[c] || {};
      (db[c] || []).forEach((item) => {
        if (!item.id) item.id = uid();
        const hash = rowHash(c, item);
        if (prev[item.id] !== hash) upserts.push({ c, id: item.id, hash, prev: prev[item.id], json: JSON.stringify(rowData(c, item)) });
      });
      Object.entries(db.sync.deleted[c] || {}).forEach(([id, prevHash]) => deletes.push({ c, id, prev: prevHash }));
    });
    return { upserts, deletes };
  }
  // Two people often touch an SOS within seconds (HQ acknowledges while the sender taps "I'm safe"). The usual rule
  // "changed elsewhere, do it again" would lose one of them, so both are kept: every acknowledgement and log line,
  // and whichever end came first. A resolved alert never reopens.
  function mergeSos(server, mine) {
    const acks = [...(server.acks || [])]; (mine.acks || []).forEach((k) => { if (!acks.some((x) => x.by === k.by)) acks.push(k); });
    const log = [...(server.log || [])]; const same = (a, b) => a.by === b.by && a.ev === b.ev && (a.t === b.t || a.ev === 'acknowledged');
    (mine.log || []).forEach((l) => { if (!log.some((x) => same(x, l)) && !(l.ev === 'resolved' && server.status === 'resolved')) log.push(l); });
    log.sort((a, b) => a.t.localeCompare(b.t));
    const out = { ...server, acks, log, liveShareId: server.liveShareId || mine.liveShareId || null };
    if (server.status !== 'resolved') {
      if (mine.status === 'resolved') Object.assign(out, { status: 'resolved', resolvedAt: mine.resolvedAt, resolvedBy: mine.resolvedBy, resolution: mine.resolution });
      else out.status = acks.length ? 'acknowledged' : 'open';
    }
    return out;
  }
  const cloudDirty = () => { const { upserts, deletes } = cloudChanges(); return upserts.length + deletes.length > 0; };

  function cloudSchedulePush() {
    if (!cloud.sb) return;
    clearTimeout(cloud.pushTimer);
    cloud.pushTimer = setTimeout(cloudPush, 400);
  }

  let sosSentRender = false;
  async function cloudPush() {
    if (!cloud.sb || !db.session) return;
    while (cloud.pushing) await cloud.pushing;
    cloud.pushing = (async () => {
      let { upserts, deletes } = cloudChanges();
      if (!upserts.length && !deletes.length) return;
      const key = (r) => r.c + '/' + r.id; const rejected = new Set(); let message = '';
      // Never write over, or delete, a record somebody else has changed since this device last saw it.
      const check = [...upserts.filter((u) => u.prev && !LOCAL_WINS.includes(u.c)), ...deletes]; const server = {}; const sosOnServer = {};
      for (let i = 0; i < check.length; i += 100) {
        const { data, error } = await cloud.sb.from('records').select('collection,id,data').in('id', check.slice(i, i + 100).map((r) => r.id));
        if (error) return; // try again later
        data.forEach((r) => { server[r.collection + '/' + r.id] = rowHash(r.collection, r.data); if (r.collection === 'sosAlerts') sosOnServer[r.id] = r.data; });
      }
      check.forEach((r) => {
        const h = server[key(r)];
        if (h === r.prev || h === r.hash) return; // unchanged on the server, or already as wanted (incl. already deleted)
        if (r.c === 'sosAlerts' && r.json && sosOnServer[r.id]) {
          const i = db.sosAlerts.findIndex((x) => x.id === r.id); const m = mergeSos(sosOnServer[r.id], i >= 0 ? db.sosAlerts[i] : JSON.parse(r.json));
          if (i >= 0) db.sosAlerts[i] = m; r.json = JSON.stringify(rowData(r.c, m)); r.hash = rowHash(r.c, m); return;
        }
        rejected.add(key(r)); message = 'this was changed elsewhere. The latest version is now shown, please make your change again';
      });
      upserts = upserts.filter((r) => !rejected.has(key(r))); deletes = deletes.filter((r) => !rejected.has(key(r)));
      // Staff first, so a brand-new manager exists before the rest of their records.
      const order = (c) => (c === 'staff' ? 0 : 1);
      const byCollection = {};
      upserts.sort((a, b) => order(a.c) - order(b.c)).forEach((u) => { (byCollection[u.c] = byCollection[u.c] || []).push(u); });
      let offline = false;
      for (const [c, rows] of Object.entries(byCollection)) {
        const { error } = await cloud.sb.from('records').upsert(rows.map((r) => ({ collection: c, id: r.id, data: JSON.parse(r.json) })));
        if (error) { if (isNetworkError(error)) { offline = true; break; } message = error.message; rows.forEach((r) => rejected.add(key(r))); continue; }
        db.sync.synced[c] = db.sync.synced[c] || {};
        rows.forEach((r) => { db.sync.synced[c][r.id] = r.hash; });
        // My SOS reached the server: "Sending…" becomes "Sent".
        if (c === 'sosAlerts' && rows.some((r) => db.sosAlerts.find((x) => x.id === r.id)?.staffId === db.session)) sosSentRender = true;
      }
      for (const d of offline ? [] : deletes) {
        const { error } = await cloud.sb.from('records').delete().match({ collection: d.c, id: d.id });
        if (error) { if (isNetworkError(error)) break; message = error.message; rejected.add(key(d)); continue; }
        if (db.sync.synced[d.c]) delete db.sync.synced[d.c][d.id];
        if (db.sync.deleted[d.c]) delete db.sync.deleted[d.c][d.id];
      }
      localSave();
      if (rejected.size) {
        // Refused, or out of date: go back to the server's copy of those records only.
        // No message for SOS records: the SOS screen shows its own state.
        if ([...rejected].some((k) => !k.startsWith('sosAlerts/'))) toast(`Not saved: ${message}`);
        await cloudPull(rejected);
        render();
      }
    })();
    try { await cloud.pushing; } finally { cloud.pushing = null; }
    flushMessageAlerts(); sosPushTick();
    if (sosSentRender) { sosSentRender = false; requestRender(); }
  }

  // Download everything, keeping changes made here that the server has not received yet.
  async function cloudPull(discard) {
    if (!discard) while (cloud.pushing) await cloud.pushing;
    const all = Object.fromEntries(SYNCED.map((c) => [c, []]));
    for (let from = 0; ; from += 1000) {
      const { data, error } = await cloud.sb.from('records').select('collection,id,data').order('collection').order('id').range(from, from + 999);
      if (error) throw error;
      data.forEach((r) => { if (all[r.collection]) all[r.collection].push(r.data); });
      if (data.length < 1000) break;
    }
    SYNCED.forEach((c) => {
      const prev = db.sync.synced[c] || {}; const gone = db.sync.deleted[c] || {}; const synced = {}; const deleted = {}; const out = [];
      const local = new Map((db[c] || []).map((x) => [x.id, x])); const dropped = (id) => !!discard && discard.has(c + '/' + id);
      all[c].forEach((row) => {
        const h = rowHash(c, row); synced[row.id] = h;
        const mine = local.get(row.id); local.delete(row.id);
        if (gone[row.id] && gone[row.id] === h && !dropped(row.id)) { deleted[row.id] = h; return; }
        const changedHere = mine && rowHash(c, mine) !== prev[row.id];
        if (c === 'sosAlerts' && changedHere && !dropped(row.id)) { out.push(mergeSos(row, mine)); return; }
        out.push(changedHere && !dropped(row.id) && (prev[row.id] === h || LOCAL_WINS.includes(c)) ? mine : row);
      });
      // Not on the server: keep it only if it was made here and never sent.
      local.forEach((x, id) => { if (!prev[id] && !dropped(id)) out.push(x); });
      db[c] = out; db.sync.synced[c] = synced; db.sync.deleted[c] = deleted;
    });
    remember(); localSave();
  }

  function cloudSubscribe() {
    if (cloud.channel) return;
    cloud.channel = cloud.sb.channel('vwg-records')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'records' }, onRemoteChange)
      .subscribe((status) => {
        const was = cloud.status; cloud.status = status; if (HQ && was !== status) requestRender();
        // Live updates missed while disconnected never arrive, so fetch everything again.
        if (status === 'SUBSCRIBED' && was && was !== status) cloudPull().then(requestRender).catch(() => {});
      });
  }

  function onRemoteChange(p) {
    const row = p.eventType === 'DELETE' ? p.old : p.new;
    const c = row?.collection; if (!SYNCED.includes(c)) return;
    const list = db[c]; const idx = list.findIndex((x) => x.id === row.id);
    const synced = (db.sync.synced[c] = db.sync.synced[c] || {});
    if (db.sync.deleted[c]?.[row.id]) return;
    // A change made on this phone that hasn't reached the server yet wins; it will be sent next.
    if (idx >= 0 && rowHash(c, list[idx]) !== synced[row.id]) return;
    if (p.eventType === 'DELETE') {
      if (idx >= 0) list.splice(idx, 1);
      delete synced[row.id];
    } else {
      if (idx >= 0) list[idx] = row.data; else list.push(row.data);
      synced[row.id] = rowHash(c, row.data);
    }
    if (p.eventType === 'DELETE') cloud.known[c]?.delete(row.id); else cloud.known[c]?.add(row.id);
    localSave();
    if (c === 'liveShares') { syncLiveWatch(); if (p.eventType !== 'DELETE' && idx >= 0 && ui.route !== 'hq') { refreshLiveCards(); return; } }
    if (HQ && c === 'welfare') hqCheckAlerts();
    if (c === 'sosAlerts' || c === 'liveShares') sosCheck(); // the alarm shows at once, even over an open form
    if (c === 'staff' && !me()?.active) { cloudSignOut('Your account has been deactivated.'); return; }
    requestRender();
  }

  // Re-draw with new data, but never under someone who is typing or has a form open.
  function requestRender() {
    const busy = $('#sheet-root').children.length || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
    if (busy) cloud.renderWanted = true; else render();
  }

  async function cloudSignIn(email, password) {
    const { error } = await cloud.sb.auth.signInWithPassword({ email, password });
    if (error) return /confirm/i.test(error.message) ? 'Please confirm your email first. Check your inbox for the link.' : 'Incorrect email address or password';
    return cloudAfterSignIn(email);
  }

  async function cloudAfterSignIn(email) {
    try {
      await cloudPull(); // the server first; changes made here are kept and sent below
    } catch (e) {
      if (!db.staff.length) return 'Could not reach the server. Check your connection and try again.';
    }
    let u = db.staff.find((s) => s.email.toLowerCase() === email.toLowerCase());
    if (!u && !db.staff.length) u = await cloudBootstrap(email);
    if (!u || !u.active || (HQ && !u.isAdmin)) {
      await cloud.sb.auth.signOut();
      db.session = null; localSave();
      return u?.active ? HQ_ONLY : "This email isn't set up as a staff member yet. Ask your manager to add you.";
    }
    db.session = u.id; localSave();
    cloudSubscribe();
    try { await cloudPush(); } catch (e) { /* retried every 30 s */ }
    pushRefresh();
    return null;
  }

  // The very first person to sign in to an empty database becomes the manager.
  async function cloudBootstrap(email) {
    const name = (prompt(`Welcome! You're the first person to sign in, so you'll be the manager.\n\nYour full name:`) || '').trim() || email.split('@')[0];
    const u = {
      id: uid(), empNo: 'VWG001', name, email: email.toLowerCase(), role: 'Manager', dept: 'Management', isAdmin: true, active: true,
      rate: 0, phone: '', startDate: ymd(new Date()), color: COLORS[0], photo: null, emergency: '', address: '',
      leaveAllowance: 28, pin: randomPin(), licence: '', compliance: {},
    };
    db.staff.push(u);
    db.session = u.id;
    if (!db.training.length) db.training = defaultTraining();
    await cloudPush();
    return u;
  }

  async function cloudSignOut(message) {
    myLiveShares().forEach((s) => stopLiveShare(s, 'signed out')); save();
    try { await cloudPush(); } catch (e) { /* best effort */ }
    try { await cloud.sb.auth.signOut(); } catch (e) { /* already signed out */ }
    if (cloud.channel) { cloud.sb.removeChannel(cloud.channel); cloud.channel = null; }
    // Don't leave company data on a shared phone after signing out.
    db = Object.assign(emptyDb(), { onboarded: true });
    remember(); localSave();
    ui.drawer = false; ui.stack = []; ui.route = CONFIG.startPage;
    render();
    if (message) toast(message);
  }

  function sheetNewPassword() {
    openSheet(`<h2>Set a New Password</h2><form class="form">
      <div class="field"><label>New password</label><input class="input" type="password" name="pw" minlength="8" required autocomplete="new-password"></div>
      <div class="field"><label>Confirm new password</label><input class="input" type="password" name="pw2" required autocomplete="new-password"></div>
      <div class="error"></div><button class="btn btn-gold btn-block" type="submit">Save Password</button></form>`, async (d) => {
      if (d.pw.length < 8) return 'Use at least 8 characters';
      if (d.pw !== d.pw2) return 'Passwords do not match';
      const { data, error } = await cloud.sb.auth.updateUser({ password: d.pw });
      if (error) return error.message;
      history.replaceState(null, '', location.pathname);
      const err = await cloudAfterSignIn(data.user.email);
      render(); toast(err || 'Password saved — you are signed in');
    });
  }

  function sheetForgotCloud() {
    const email = esc($('#email')?.value || '');
    openSheet(`<h2>Forgot Password</h2>
      <div class="seg"><button class="on" type="button" data-pwtab="reset">Reset password</button><button type="button" data-pwtab="new">New staff</button></div>
      <form class="form" id="pw-reset"><p class="muted" style="margin:0">We'll email you a link to choose a new password.</p>
        <div class="field"><label>Email Address</label><input class="input" type="email" name="email" value="${email}" required></div>
        <div class="error"></div><button class="btn btn-gold btn-block" type="submit">Send Reset Link</button></form>
      <form class="form" id="pw-new" hidden><p class="muted" style="margin:0">First time using the app? Once your manager has added you, create your password here.</p>
        <div class="field"><label>Work email</label><input class="input" type="email" name="email" value="${email}" required></div>
        <div class="field"><label>Choose a password</label><input class="input" type="password" name="pw" minlength="8" required autocomplete="new-password"></div>
        <div class="error"></div><button class="btn btn-gold btn-block" type="submit">Create My Account</button></form>`);
    const root = $('#sheet-root');
    root.querySelectorAll('[data-pwtab]').forEach((b) => b.addEventListener('click', () => {
      root.querySelectorAll('[data-pwtab]').forEach((x) => x.classList.toggle('on', x === b));
      root.querySelector('#pw-reset').hidden = b.dataset.pwtab !== 'reset';
      root.querySelector('#pw-new').hidden = b.dataset.pwtab !== 'new';
    }));
    const redirectTo = location.origin + location.pathname;
    root.querySelector('#pw-reset').addEventListener('submit', async (ev) => {
      ev.preventDefault(); const f = ev.target;
      const { error } = await cloud.sb.auth.resetPasswordForEmail(f.email.value.trim(), { redirectTo });
      if (error) { f.querySelector('.error').textContent = error.message; return; }
      closeSheet(); toast('Check your email for the reset link');
    });
    root.querySelector('#pw-new').addEventListener('submit', async (ev) => {
      ev.preventDefault(); const f = ev.target;
      if (f.pw.value.length < 8) { f.querySelector('.error').textContent = 'Use at least 8 characters'; return; }
      const { data, error } = await cloud.sb.auth.signUp({ email: f.email.value.trim(), password: f.pw.value, options: { emailRedirectTo: redirectTo } });
      if (error) { f.querySelector('.error').textContent = /staff list|Database error/i.test(error.message) ? 'This email is not on the staff list yet. Ask your manager to add you first.' : error.message; return; }
      closeSheet();
      if (data.session) { const err = await cloudAfterSignIn(f.email.value.trim()); render(); toast(err || 'Account created — welcome!'); }
      else toast('Nearly done! Check your email and tap the confirmation link.');
    });
  }

  // ---------- Render ----------
  // ---------- HQ desktop console (hq.html) ----------
  // Managers only. Uses the same data as the phones, and updates live in shared mode.
  const HQ_NAV = [
    ['Monitor', [['hq', 'Live Overview', I.home], ['hq-sos', 'SOS Alerts', I.shield], ['hq-requests', 'Requests', I.log], ['occurrence', 'Occurrence Log', I.clock], ['register', 'Sign On Register', I.qr]]],
    ['Operations', [['hq-roster', 'Roster', I.cal], ['hq-staff', 'Staff', I.user], ['hq-sites', 'Sites', I.shield], ['forms', 'Incident / Forms', I.log]]],
    ['Team', [['messages', 'Team Message', I.chat], ['docs', 'Document Library', I.log], ['training', 'Training', I.heart]]],
    ['Intel', [['briefs', 'Intel Briefs', I.shield], ['runsheet', 'Run Sheets', I.cal], ['recces', 'Route Recces', I.pin], ['emergency', 'Emergency Services', I.heart]]],
    ['Reports', [['hq-reports', 'Hours & Exports', I.download]]],
  ];
  // Detail pages light up their parent in the sidebar.
  const HQ_PARENT = { doc: 'docs', module: 'training', thread: 'messages', pdf: 'briefs', recce: 'recces', 'recce-print': 'recces', sos: 'hq-sos' };
  const HQ_ROUTES = ['hq', 'hq-requests', 'hq-roster', 'hq-staff', 'hq-sites', 'hq-reports', 'occurrence', 'register', 'forms', 'messages', 'thread', 'docs', 'doc', 'training', 'module', 'briefs', 'runsheet', 'pdf', 'hq-sos', 'sos', 'emergency', 'recces', 'recce', 'recce-print'];
  const hq = { alertsOn: false, seenHelp: null, refreshAt: 0 };
  const LATE_GRACE_MIN = 5;
  const shiftStart = (s) => { const d = parseYmd(s.date); const [h, m] = s.start.split(':').map(Number); d.setHours(h, m, 0, 0); return d; };
  const shiftEnd = (s) => new Date(shiftStart(s).getTime() + shiftMinutes(s) * 60000);
  const clockedInFor = (s) => db.entries.some((e) => e.staffId === s.staffId && (e.shiftId === s.id || (!e.clockOut && !e.shiftId) || ymd(new Date(e.clockIn)) === s.date));
  const helpAlerts = () => db.welfare.filter((w) => w.status === 'help' && !w.ack && Date.now() - new Date(w.time).getTime() < 86400000).sort((a, b) => b.time.localeCompare(a.time));
  const pendingCount = () => db.leave.filter((l) => l.status === 'pending').length + db.shifts.filter((s) => s.status === 'pending' && s.staffId).length + db.resetRequests.filter((r) => !r.done).length + db.incidents.filter((i) => i.status === 'open').length;

  function hqToday() {
    const now = new Date(); const today = ymd(now);
    const rostered = db.shifts.filter((s) => s.date === today && s.staffId && s.status !== 'cancelled').sort(byStart);
    const live = db.entries.filter((e) => !e.clockOut).sort((a, b) => a.clockIn.localeCompare(b.clockIn));
    const notIn = rostered.filter((s) => !openEntry(s.staffId) && !clockedInFor(s) && shiftEnd(s) > now);
    const late = notIn.filter((s) => now - shiftStart(s) > LATE_GRACE_MIN * 60000);
    const due = notIn.filter((s) => !late.includes(s));
    const overdue = live.filter((e) => welfareDue(e.staffId));
    return { now, today, rostered, live, late, due, overdue };
  }

  function hqNav() {
    const active = HQ_PARENT[ui.route] || ui.route;
    const att = attention();
    const badge = { hq: helpAlerts().length, 'hq-sos': db.sosAlerts.filter(sosOpen).length, 'hq-requests': pendingCount(), messages: att.messages, briefs: att.briefs,
      'hq-staff': db.staff.filter((x) => x.onboarding && x.onboarding.status === 'submitted').length };
    return HQ_NAV.map(([group, items]) => `<div class="hq-group">${group}</div>${items.map(([r, label, icon]) => `<button class="hq-link ${active === r ? 'on' : ''}" data-nav="${r}">${ic(icon, 18)}<span>${label}</span>${badge[r] ? `<em class="${r === 'hq' || r === 'hq-sos' ? 'alert' : ''}">${badge[r]}</em>` : ''}</button>`).join('')}`).join('');
  }

  function hqShell(content) {
    const u = me();
    const title = { hq: 'Live Overview', 'hq-sos': 'SOS Alerts', 'hq-requests': 'Requests', 'hq-roster': 'Roster', 'hq-staff': 'Staff', 'hq-sites': 'Sites', 'hq-reports': 'Hours & Exports' }[ui.route];
    const sync = !CLOUD ? ['demo', 'Demo data on this computer'] : !navigator.onLine ? ['off', 'Offline: showing the last saved copy'] : cloud.status === 'SUBSCRIBED' ? ['on', 'Live'] : ['wait', 'Connecting…'];
    return `<div class="hq">
      <aside class="hq-side">
        <div class="hq-brand">${logoImg(150)}<span>HQ Console</span></div>
        <nav class="hq-nav">${hqNav()}</nav>
        <div class="hq-me"><div class="avatar" style="background:${u.color}">${u.photo ? `<img src="${u.photo}" alt="">` : initials(u.name)}</div><div><b>${esc(u.name)}</b><span>${esc(u.role)}</span></div></div>
        <div class="hq-side-foot"><a href="index.html" target="_blank" rel="noopener">Open staff app</a><button data-action="logout">Sign out</button></div>
        <div class="hq-copyright">${COPYRIGHT}</div>
      </aside>
      <main class="hq-main">
        <header class="hq-top">
          <h1>${title ? esc(title) : ''}</h1>
          <div class="hq-top-right">
            <span class="hq-sync ${sync[0]}" title="${sync[1]}"><i></i>${sync[1]}</span>
            <span class="hq-clock"><b id="live-time">${fmtTime(new Date())}</b> ${dmy(new Date())}</span>
            <button class="btn btn-ghost btn-sm" data-action="hq-alerts" title="Desktop pop-up and sound when someone asks for help">${hq.alertsOn ? '🔔 Alerts on' : '🔕 Turn on alerts'}</button>
            <button class="btn btn-ghost btn-sm" data-action="refresh">${ic(I.refresh, 16, 2.4)}Refresh</button>
          </div>
        </header>
        <div class="hq-content ${title ? '' : 'hq-mobile'}">${content}</div>
      </main>
    </div>`;
  }

  const hqTable = (head, rows, empty) => rows.length
    ? `<div class="hq-table-wrap"><table class="hq-table"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`
    : `<div class="empty">${empty}</div>`;
  const who = (s) => s ? `<div class="hq-who">${avatar(s)}<div><b>${esc(s.name)}</b><span>${esc(s.empNo)} · ${esc(s.role)}</span></div></div>` : '<span class="muted">Unknown</span>';
  const telLink = (s) => s?.phone ? `<a class="link" href="tel:${esc(s.phone)}">${esc(s.phone)}</a>` : '<span class="muted">—</span>';
  const mapLink = (g) => g ? `<a class="link" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${g.lat},${g.lng}">Map</a>` : '';

  function viewHq() {
    const t = hqToday(); const help = helpAlerts();
    const kpi = (n, label, tone = '', nav = '') => `<${nav ? `button data-nav="${nav}"` : 'div'} class="hq-kpi ${n && tone ? tone : ''}"><b>${n}</b><span>${label}</span></${nav ? 'button' : 'div'}>`;
    const alerts = help.map((w) => { const s = staffById(w.staffId); const e = openEntry(w.staffId); const site = siteById(e?.siteId); return `<div class="hq-alert" role="alert"><span class="hq-alert-icon">!</span><div><b>${esc(s?.name || 'Unknown')} needs help</b><span>${fmtStamp(w.time)}${site ? ' · ' + esc(site.name) : ''} · ${telLink(s)} ${mapLink(w.geo)}</span></div><button class="btn btn-sm" data-action="hq-ack" data-id="${w.id}">Acknowledge</button></div>`; }).join('');

    const liveRows = t.live.map((e) => {
      const s = staffById(e.staffId); const site = siteById(e.siteId); const lw = lastWelfare(e.staffId);
      const state = onBreak(e) ? '<span class="status st-pending">On break</span>' : welfareDue(e.staffId) ? '<span class="status st-high">⚠ Welfare overdue</span>' : '<span class="status st-on-site">✓ On site</span>';
      return `<tr><td>${who(s)}</td><td>${esc(site?.name || '—')}<span class="sub">${esc(site?.customer || '')}</span></td><td class="nw">${fmtTime(new Date(e.clockIn))}<span class="sub">${e.method !== 'app' ? e.method.toUpperCase() : 'App'}</span></td><td class="nw">${geoBadge(e) || '<span class="muted small">Waiting…</span>'}${(() => { const pos = db.positions.find((x) => x.entryId === e.id); return pos && pos.last ? `<span class="sub">Last ${fmtTime(new Date(pos.last.t))} · ${mapLink(pos.last)}</span>` : ''; })()}${db.liveShares.some((x) => x.staffId === e.staffId && liveOn(x)) ? '<span class="sub"><span class="live-badge">📍 Sharing live</span></span>' : ''}</td><td class="num">${fmtDur(entryWorkedMs(e))}</td><td>${lw ? fmtTime(new Date(lw.time)) : '<span class="muted">None yet</span>'}</td><td>${state}</td><td>${telLink(s)}</td></tr>`;
    });
    const missRows = [...t.late, ...t.due].map((s) => {
      const p = staffById(s.staffId); const site = siteById(s.siteId); const mins = Math.round((t.now - shiftStart(s)) / 60000);
      return `<tr><td>${who(p)}</td><td class="nw">${s.start} - ${s.end}</td><td>${esc(site?.name || '—')}</td><td>${mins > LATE_GRACE_MIN ? `<span class="status st-high">⚠ Late ${fmtDur(mins * 60000)}</span>` : `<span class="status st-low">Starts ${s.start}</span>`}</td><td>${telLink(p)}</td></tr>`;
    });
    const sites = db.sites.map((site) => {
      const on = t.live.filter((e) => e.siteId === site.id).length;
      const need = t.rostered.filter((s) => s.siteId === site.id && shiftStart(s) <= t.now && shiftEnd(s) > t.now).length;
      const visitors = db.register.filter((r) => r.siteId === site.id && !r.outAt).length;
      const incidents = db.incidents.filter((i) => i.siteId === site.id && i.status === 'open').length;
      const short = on < need;
      return `<div class="hq-site ${short ? 'short' : ''}"><div class="hq-site-head"><b>${esc(site.name)}</b>${short ? '<span class="status st-high">⚠ Short</span>' : on ? '<span class="status st-on-site">✓ Covered</span>' : '<span class="status st-low">Closed</span>'}</div>
        <span class="sub">${esc(site.customer)} · ${esc(site.city)}</span>
        <dl><div><dt>On site</dt><dd>${on}${need ? ` / ${need}` : ''}</dd></div><div><dt>Visitors</dt><dd>${visitors}</dd></div><div><dt>Open incidents</dt><dd>${incidents}</dd></div></dl></div>`;
    }).join('');
    const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
    const geoRows = db.entries.filter((e) => e.clockIn >= weekAgo && geoIssue(e)).sort((a, b) => b.clockIn.localeCompare(a.clockIn)).slice(0, 30).map((e) => {
      const s = staffById(e.staffId); const site = siteById(e.siteId); const cin = new Date(e.clockIn); const bad = (out) => ['off', 'none'].includes(geoCheck(e, out).state);
      return `<tr><td>${who(s)}</td><td class="nw">${DAYS[cin.getDay()].slice(0, 3)} ${dmy(cin)}</td><td>${esc(site?.name || '—')}</td><td>${fmtTime(cin)} ${bad(false) ? geoBadge(e) : '<span class="muted small">OK</span>'}</td><td>${e.clockOut ? `${fmtTime(new Date(e.clockOut))} ${bad(true) ? geoBadge(e, true) : '<span class="muted small">OK</span>'}` : '<span class="muted small">On shift</span>'}</td></tr>`;
    });
    // Live locations shared in conversations right now (HQ sees every one; staff only their own conversations).
    const liveNow = db.liveShares.filter((x) => liveOn(x)).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    const liveShareRows = liveNow.map((x) => {
      const s = staffById(x.staffId); const g = x.last; const stale = g && Date.now() - Date.parse(g.t) > 3 * 60000;
      return `<tr><td>${who(s)}</td><td><button class="link" data-nav="thread" data-id="${esc(x.thread)}">${esc(liveWhere(x))}</button></td><td class="nw">${g ? `<span class="live-ago" data-t="${g.t}">${liveAgo(g.t)}</span>${stale ? ' <span class="status st-pending">No recent update</span>' : ''}<span class="sub">±${g.acc} m</span>` : '<span class="muted small">Waiting…</span>'}</td><td class="nw">${fmtTime(new Date(x.expiresAt))}</td><td class="nw">${g ? `<button class="link" data-action="live-full" data-id="${x.id}">Full map</button> · ${liveLinks(g)}` : ''}</td><td>${telLink(s)}</td></tr>`;
    });
    const noPos = db.sites.filter((x) => x.lat == null).length;
    const feed = db.occurrences.slice().sort((a, b) => b.time.localeCompare(a.time)).slice(0, 14).map((o) => { const s = staffById(o.staffId); const site = siteById(o.siteId); return `<li class="k-${o.kind}"><time>${fmtTime(new Date(o.time))}<span>${dmy(new Date(o.time)).slice(0, 5)}</span></time><div><b>${esc(o.text)}</b><span>${esc(s?.name || '')}${site ? ' · ' + esc(site.name) : ''}</span></div></li>`; }).join('');

    const sosNow = db.sosAlerts.filter(sosOpen).sort(byNewest).map((a) => { const site = siteById(a.siteId); return `<div class="hq-alert hq-sos-alert" role="alert"><span class="hq-alert-icon">!</span><div><b>SOS – ${esc(sosName(a))}</b><span>${fmtStamp(a.createdAt)}${site ? ' · ' + esc(site.name) : ''} · ${(a.acks || []).length ? 'acknowledged' : 'NOT acknowledged'}</span></div>${sosAckedBy(a, db.session) ? '' : `<button class="btn btn-sm" data-action="sos-ack" data-id="${a.id}">Acknowledge</button>`}<button class="btn btn-sm" data-nav="hq-sos">Open</button></div>`; }).join('');
    return `${sosNow || alerts ? `<div class="hq-alerts">${sosNow}${alerts}</div>` : ''}
      <div class="hq-kpis">
        ${kpi(t.live.length, 'On shift now')}
        ${kpi(t.rostered.length, 'Rostered today')}
        ${kpi(t.late.length, 'Late / not clocked in', 'bad')}
        ${kpi(t.overdue.length, 'Welfare overdue', 'warn')}
        ${kpi(help.length, 'Help alerts', 'bad')}
        ${kpi(pendingCount(), 'Requests to review', 'warn', 'hq-requests')}
      </div>
      <div class="hq-grid">
        <section class="hq-panel span-3"><div class="hq-panel-head"><h2>On shift now</h2><span class="muted small">Welfare check every ${CONFIG.welfareMinutes} min</span></div>
          ${hqTable(['Staff', 'Site', 'Clocked in', 'Location', 'Worked', 'Last welfare', 'Status', 'Phone'], liveRows, 'Nobody is clocked in right now.')}</section>
        ${liveShareRows.length ? `<section class="hq-panel span-3 hq-live"><div class="hq-panel-head"><h2>📍 Live locations (${liveShareRows.length})</h2><span class="muted small">Shared in messages · updates about every 5 s while the sender's app is open</span></div>
          <div class="live-map hq-live-map" data-kind="multi" role="img" aria-label="Map of everyone sharing a live location"></div>
          ${hqTable(['Staff', 'Shared in', 'Updated', 'Live until', 'Map', 'Phone'], liveShareRows, '')}</section>` : ''}
        <section class="hq-panel span-2"><div class="hq-panel-head"><h2>Not clocked in yet</h2><span class="muted small">Late after ${LATE_GRACE_MIN} min</span></div>
          ${hqTable(['Staff', 'Shift', 'Site', 'Status', 'Phone'], missRows, 'Everyone rostered so far is accounted for.')}</section>
        <section class="hq-panel"><div class="hq-panel-head"><h2>Sites now</h2><button class="link small" data-nav="hq-sites">Manage</button></div>
          ${sites ? `<div class="hq-sites">${sites}</div>` : '<div class="empty">No sites yet.</div>'}</section>
        <section class="hq-panel span-2"><div class="hq-panel-head"><h2>Location checks, last 7 days</h2><span class="muted small">Clock on/off away from the site or without location${noPos ? ` · <button class="link" data-nav="hq-sites" style="color:var(--amber);font-weight:600">${noPos} site${noPos > 1 ? 's have' : ' has'} no map position</button>` : ''}</span></div>
          ${hqTable(['Staff', 'Day', 'Site', 'Clock on', 'Clock off'], geoRows, 'All clock-ons and clock-offs were on site.')}</section>
        <section class="hq-panel"><div class="hq-panel-head"><h2>Activity</h2><button class="link small" data-nav="occurrence">Full log</button></div>
          ${feed ? `<ul class="hq-feed">${feed}</ul>` : '<div class="empty">No activity yet.</div>'}</section>
        <section class="hq-panel span-3"><div class="hq-panel-head"><h2>Hours worked, last 14 days</h2><button class="link small" data-nav="hq-reports">Reports</button></div>${hqHoursChart(14)}</section>
      </div>`;
  }

  // One series (hours per day): a single gold bar colour, no legend; hover shows the value.
  function hqHoursChart(n) {
    const end = addDays(new Date(new Date().setHours(0, 0, 0, 0)), 1);
    const days = Array.from({ length: n }, (_, i) => addDays(end, i - n));
    const vals = days.map((d) => hours(db.entries.filter((e) => { const c = new Date(e.clockIn); return c >= d && c < addDays(d, 1); }).reduce((t, e) => t + entryWorkedMs(e), 0)));
    const max = Math.max(8, ...vals); const step = max > 80 ? 20 : max > 40 ? 10 : max > 16 ? 5 : 2; const top = Math.ceil(max / step) * step;
    const W = 960, H = 240, L = 40, R = 8, T = 12, B = 34; const pw = W - L - R, ph = H - T - B; const bw = pw / n;
    const y = (v) => T + ph - (v / top) * ph;
    let grid = ''; for (let v = 0; v <= top; v += step) grid += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="${v ? 'g' : 'base'}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v}h</text>`;
    const bars = vals.map((v, i) => {
      const x = L + i * bw + 1; const w = Math.max(2, bw - 2); const h = Math.max(0, (v / top) * ph); const r = Math.min(4, h, w / 2);
      const path = h ? `M${x},${T + ph} V${T + ph - h + r} Q${x},${T + ph - h} ${x + r},${T + ph - h} H${x + w - r} Q${x + w},${T + ph - h} ${x + w},${T + ph - h + r} V${T + ph} Z` : '';
      const d = days[i]; const tip = `${DAYS[d.getDay()].slice(0, 3)} ${dmy(d)}: ${fmtDur(v * 3600000)}`;
      return `<g class="bar" data-tip="${tip}"><rect class="hit" x="${L + i * bw}" y="${T}" width="${bw}" height="${ph}"/>${path ? `<path d="${path}"/>` : ''}<text x="${L + i * bw + bw / 2}" y="${H - 14}" text-anchor="middle">${pad(d.getDate())}/${pad(d.getMonth() + 1)}</text></g>`;
    }).join('');
    const total = vals.reduce((a, b) => a + b, 0);
    return `<div class="hq-chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Hours worked per day for the last ${n} days, ${fmtDur(total * 3600000)} in total">${grid}${bars}</svg><div class="hq-tip" hidden></div></div>
      <details class="hq-chart-table"><summary>Show as table · total ${fmtDur(total * 3600000)}</summary>${hqTable(['Day', 'Hours'], days.map((d, i) => `<tr><td>${DAYS[d.getDay()]} ${dmy(d)}</td><td class="num">${fmtDur(vals[i] * 3600000)}</td></tr>`).reverse(), '')}</details>`;
  }

  function viewHqRoster() {
    const [from] = weekRange(); const days = Array.from({ length: 7 }, (_, i) => ymd(addDays(from, i))); const today = ymd(new Date());
    const people = db.staff.filter((s) => s.active || db.shifts.some((x) => x.staffId === s.id && days.includes(x.date))).sort((a, b) => a.name.localeCompare(b.name));
    const chip = (s) => { const site = siteById(s.siteId); return `<button class="hq-chip st-${slug(s.status)}" data-action="shift-edit" data-id="${s.id}" title="${esc(site?.customer || '')} · ${esc(site?.name || '')}"><b>${s.start}-${s.end}</b><span>${esc(site?.name || '')}</span></button>`; };
    const cell = (list, d, staffId) => `<td class="${d === today ? 'today' : ''}">${list.sort(byStart).map(chip).join('')}<button class="hq-add" data-action="shift-new" data-date="${d}" data-staff="${staffId}" aria-label="Add shift">+</button></td>`;
    const row = (label, staffId, filter) => `<tr><th>${label}</th>${days.map((d) => cell(db.shifts.filter((x) => x.date === d && filter(x)), d, staffId)).join('')}<td class="num">${fmtDur(db.shifts.filter((x) => days.includes(x.date) && filter(x) && x.status !== 'cancelled').reduce((t, x) => t + shiftMinutes(x) * 60000, 0))}</td></tr>`;
    return `<div class="hq-toolbar">${weekNav()}<div class="hq-legend"><span class="status st-confirmed">Confirmed</span><span class="status st-pending">Awaiting OK</span><span class="status st-offered">Open / offered</span><span class="status st-cancelled">Cancelled</span></div><button class="btn btn-gold btn-sm" data-action="shift-new">${ic(I.plus, 16)}Add Shift</button></div>
      <section class="hq-panel"><div class="hq-table-wrap"><table class="hq-table hq-roster"><thead><tr><th>Staff</th>${days.map((d) => { const x = parseYmd(d); return `<th class="${d === today ? 'today' : ''}">${DAYS[x.getDay()].slice(0, 3)} ${pad(x.getDate())}/${pad(x.getMonth() + 1)}</th>`; }).join('')}<th>Hours</th></tr></thead>
      <tbody>${row('<span class="muted">Open shifts</span>', '', (x) => !x.staffId)}${people.map((p) => row(who(p), p.id, (x) => x.staffId === p.id)).join('')}</tbody></table></div></section>`;
  }

  function viewHqStaff() {
    const from = startOfWeek(new Date()); const to = addDays(from, 7); const mods = db.training.filter((t) => t.q).length;
    const rows = db.staff.slice().sort((a, b) => (b.active - a.active) || a.name.localeCompare(b.name)).map((s) => {
      const e = openEntry(s.id); const issues = s.isAdmin ? 0 : complianceIssues(s); const done = db.training.filter((t) => t.q && db.trainingDone.some((x) => x.moduleId === t.id && x.staffId === s.id)).length;
      return `<tr class="${s.active ? '' : 'inactive'}"><td>${who(s)}</td><td>${esc(s.dept || '')}${s.isAdmin ? '<span class="sub">Admin</span>' : ''}${s.jobOnly ? '<span class="sub">Job-only access</span>' : ''}</td><td>${telLink(s)}<span class="sub">${esc(s.email)}</span></td>
        <td>${!s.active ? '<span class="status st-low">Inactive</span>' : e ? `<span class="status st-on-site">✓ On shift</span><span class="sub">${esc(siteById(e.siteId)?.name || '')}</span>` : '<span class="muted">Off</span>'}</td>
        <td class="num">${fmtDur(workedBetween(s.id, from, to))}</td><td>${s.isAdmin ? '<span class="muted">—</span>' : issues ? `<span class="status st-expired">⚠ ${issues} issue${issues > 1 ? 's' : ''}</span>` : '<span class="status st-valid">✓ OK</span>'}</td>
        <td>${mods ? `${done} / ${mods}` : '—'}</td><td>${s.onboarding && s.onboarding.status !== 'approved' ? `<button class="btn btn-sm ${s.onboarding.status === 'submitted' ? 'btn-gold' : 'btn-ghost'}" data-action="onb-review" data-id="${s.id}">${s.onboarding.status === 'submitted' ? 'Review onboarding' : 'Onboarding pending'}</button> ` : ''}<button class="btn btn-ghost btn-sm" data-action="staff-edit" data-id="${s.id}">Edit</button>${CLOUD ? ` <button class="btn btn-ghost btn-sm" data-action="send-reset" data-id="${s.id}" title="Email a password reset link">Reset password</button>` : ''}</td></tr>`;
    });
    return `<div class="hq-toolbar"><div class="muted">${db.staff.filter((s) => s.active).length} active staff</div><button class="btn btn-gold btn-sm" data-action="staff-new">${ic(I.plus, 16)}Add Staff Member</button></div>
      <section class="hq-panel">${hqTable(['Staff', 'Department', 'Contact', 'Now', 'Hours this week', 'Compliance', 'Training', ''], rows, 'No staff yet.')}</section>`;
  }

  const viewHqSites = () => `<div class="hq-narrow">${adminBody('sites')}</div>`;
  const viewHqRequests = () => `<div class="hq-columns">${adminBody('requests')}</div>`;
  const viewHqReports = () => `<section class="hq-panel"><div class="hq-panel-head"><h2>Hours worked, last 28 days</h2></div>${hqHoursChart(28)}</section><div class="hq-narrow">${adminBody('reports')}</div>`;

  function hqTooltips() {
    document.querySelectorAll('.hq-chart').forEach((box) => {
      const tip = box.querySelector('.hq-tip');
      box.addEventListener('mousemove', (ev) => {
        const g = ev.target.closest('.bar'); box.querySelectorAll('.bar.on').forEach((x) => x !== g && x.classList.remove('on'));
        if (!g) { tip.hidden = true; return; }
        g.classList.add('on'); tip.textContent = g.dataset.tip; tip.hidden = false;
        const r = box.getBoundingClientRect(); tip.style.left = Math.min(r.width - tip.offsetWidth - 4, Math.max(4, ev.clientX - r.left - tip.offsetWidth / 2)) + 'px'; tip.style.top = Math.max(0, ev.clientY - r.top - 44) + 'px';
      });
      box.addEventListener('mouseleave', () => { tip.hidden = true; box.querySelectorAll('.bar.on').forEach((x) => x.classList.remove('on')); });
    });
  }

  // Desktop pop-up + beep when a new help request arrives while HQ is open.
  function hqCheckAlerts() {
    const ids = helpAlerts().map((w) => w.id);
    if (hq.seenHelp === null) { hq.seenHelp = new Set(ids); return; }
    const fresh = ids.filter((id) => !hq.seenHelp.has(id)); ids.forEach((id) => hq.seenHelp.add(id));
    if (!fresh.length || !hq.alertsOn) return;
    fresh.forEach((id) => { const w = db.welfare.find((x) => x.id === id); const s = staffById(w?.staffId); try { new Notification('HELP requested', { body: `${s?.name || 'A staff member'} pressed I NEED HELP at ${fmtTime(new Date(w.time))}`, icon: 'icon-192.png', requireInteraction: true }); } catch (e) { /* not allowed */ } });
    try { const ac = new AudioContext(); [0, 0.35, 0.7].forEach((t) => { const o = ac.createOscillator(); const g = ac.createGain(); o.frequency.value = 880; g.gain.value = 0.2; o.connect(g); g.connect(ac.destination); o.start(ac.currentTime + t); o.stop(ac.currentTime + t + 0.2); }); } catch (e) { /* no audio */ }
  }

  function viewHqLogin() {
    return `<div class="hq-login backdrop-art"><form class="hq-login-card" id="login-form" autocomplete="on">
      ${logoImg(220)}<h1>HQ Console</h1><p>Live monitoring for ${esc(CONFIG.company)} managers</p>
      <label class="pill-input">${ic(I.mail, 20)}<input id="email" type="email" placeholder="Email Address" autocomplete="username" required></label>
      <label class="pill-input">${ic(I.lock, 20)}<input id="password" type="${ui.showPw ? 'text' : 'password'}" placeholder="Password" autocomplete="current-password" required><button type="button" class="eye" data-action="toggle-pw" aria-label="Show password">${ic(ui.showPw ? I.eyeOff : I.eye, 20)}</button></label>
      <div class="error" id="login-error"></div>
      <button class="btn-pill" type="submit">Sign In</button>
      <button type="button" class="forgot" data-action="forgot">Forgot Password</button>
      ${CLOUD ? '' : '<div class="demo-hint">Demo: <b>jack@${CONFIG.domain}</b> / <b>Password1</b></div>'}
      <a class="hq-login-alt" href="index.html">Staff member? Open the staff app</a>
      <div class="hq-copyright">${COPYRIGHT}</div>
    </form></div>`;
  }

  function renderHQ() {
    const app = $('#app'); const u = me();
    document.body.classList.add('hq-body');
    if (u && u.active && !u.isAdmin) { if (CLOUD) { cloudSignOut(HQ_ONLY); return; } db.session = null; save(); }
    if (!u || !u.active || !u.isAdmin) { db.session = null; sosAlarmClose(); app.innerHTML = viewHqLogin(); bindLogin(); document.title = 'VWG HQ Console'; return; }
    if (!HQ_ROUTES.includes(ui.route)) ui.route = 'hq';
    const y = window.scrollY;
    const keepMaps = lmKeep();
    app.innerHTML = hqShell(sosStrip() + (VIEWS[ui.route] || viewHq)());
    lmRestore(keepMaps); if (document.querySelector('.live-map')) mountLiveMaps(); else lmPrune();
    mountRcMap(); rcEnter(); sosCheck();
    window.scrollTo(0, y); // live refreshes keep your place; go() scrolls new pages to the top
    bindPage(); hqTooltips(); hqCheckAlerts(); syncLiveWatch();
    const n = helpAlerts().length + db.sosAlerts.filter(sosOpen).length; document.title = `${n ? `(${n}) ${db.sosAlerts.some(sosOpen) ? 'SOS' : 'HELP'} · ` : ''}VWG HQ Console`;
    hq.refreshAt = Date.now() + 30000;
    ticker = setInterval(tick, 1000);
  }

  const VIEWS = { sos: viewSos, 'hq-sos': viewHqSos, emergency: viewEmergency, recces: viewRecces, recce: viewRecce, 'recce-print': viewReccePrint, hq: viewHq, 'hq-roster': viewHqRoster, 'hq-staff': viewHqStaff, 'hq-sites': viewHqSites, 'hq-requests': viewHqRequests, 'hq-reports': viewHqReports, home: viewHome, shifts: viewShifts, offered: viewOffered, shift: viewShift, occurrence: viewOccurrence, leave: viewLeave, forms: viewForms, docs: viewDocs, doc: viewDoc, messages: viewMessages, thread: viewThread, register: viewRegister, welfare: viewWelfare, support: viewSupport, profile: viewProfile, briefs: viewBriefs, runsheet: viewRunsheet, pdf: viewPdf, training: viewTraining, module: viewModule, mydocs: viewMyDocs, compliance: viewCompliance, companycompliance: viewCompanyCompliance, privacy: viewPrivacy, timesheet: viewTimesheet, admin: viewAdmin };
  function render() {
    clearInterval(ticker);
    attCache = null;
    if (HQ) { renderHQ(); return; }
    const app = $('#app');
    if (!db.onboarded) { app.innerHTML = viewOnboarding(); bindSwipe(); return; }
    const u = me();
    if (!u || !u.active) { db.session = null; app.innerHTML = viewLogin(); bindLogin(); sosAlarmClose(); sosCdClose(); return; }
    if (needsOnboarding(u)) { app.innerHTML = viewStaffOnboarding(); return; }
    if (u.jobOnly && JOB_ONLY_HIDDEN.includes(ui.route)) ui.route = 'home';
    if (ui.route === 'admin' && !u.isAdmin) ui.route = 'home';
    if (!ui.landed) { ui.landed = true; if (ui.route === CONFIG.startPage && !u.isAdmin && isDriver()) ui.route = 'runsheet'; }
    // Deep link from a "brief ready" phone alert: index.html?open=briefs
    // Deep link from a "new message" alert: index.html?open=thread&id=<thread>
    if (ui.openParam === undefined) {
      const q = new URLSearchParams(location.search); ui.openParam = q.get('open') || '';
      if (ui.openParam === 'briefs' && CLOUD) { ui.route = 'briefs'; ui.briefs = undefined; history.replaceState(null, '', location.pathname); }
      if (ui.openParam === 'sos') { ui.route = 'sos'; ui.stack = []; history.replaceState(null, '', location.pathname); }
      if (ui.openParam === 'thread' && q.get('id')) { ui.stack = [{ route: 'messages', params: {} }]; ui.route = 'thread'; ui.params = { id: q.get('id') }; history.replaceState(null, '', location.pathname); }
    }
    const keepMaps = lmKeep();
    const fab = !['sos', 'thread', 'recce-print'].includes(ui.route);
    app.innerHTML = sosStrip() + (VIEWS[ui.route] || viewHome)() + (fab ? sosFabHtml() : '') + (ui.drawer ? drawer() : '');
    document.body.classList.toggle('has-sos-fab', fab);
    lmRestore(keepMaps); if (document.querySelector('.live-map')) mountLiveMaps(); else lmPrune();
    mountRcMap(); rcEnter(); sosCheck();
    updateAppBadge(attention().total);
    setTimeout(updateDelivered, 0);
    if (openEntry(db.session)) startTracking(); else stopTracking();
    syncLiveWatch();
    if (CLOUD && ui.latestBrief === undefined) { ui.latestBrief = null; loadLatestBrief(); }
    bindPage();
    ticker = setInterval(tick, 1000);
  }
  function tick() {
    gTick();
    if (Date.now() - liveRefreshAt > 5000) { refreshLiveCards(); if (sosAlarmEl) sosCheck(); }
    if (Date.now() - sosPushCheckAt > 5000) { sosPushCheckAt = Date.now(); sosPushTick(); }
    if (CLOUD && cloud.renderWanted && !$('#sheet-root').children.length && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) { cloud.renderWanted = false; render(); return; }
    const t = $('#live-time'); if (t) t.textContent = fmtTime(new Date());
    // HQ: refresh worked times, late lists and welfare timers every 30 seconds.
    if (HQ && Date.now() > hq.refreshAt && !$('#sheet-root').children.length && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) && !document.querySelector('.hq-chart:hover, details[open]')) { render(); return; }
    const e = openEntry(db.session); if (!e) return;
    for (const id of ['elapsed', 'drawer-elapsed']) { const el = document.getElementById(id); if (el) el.textContent = fmtClock(entryWorkedMs(e)); }
  }

  function bindLogin() {
    $('#login-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const email = $('#email').value.trim().toLowerCase(); const pw = $('#password').value;
      if (CLOUD) {
        if (!cloud.sb) { $('#login-error').textContent = 'Could not reach the server. Check your connection.'; return; }
        const btn = ev.target.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Signing in…';
        const err = await cloudSignIn(email, pw);
        if (err) { btn.disabled = false; btn.textContent = 'Sign In'; $('#login-error').textContent = err; return; }
        ui.showPw = false; go(CONFIG.startPage, {}, false); toast(`Welcome, ${me().name.split(' ')[0]}`);
        return;
      }
      const u = db.staff.find((s) => s.email.toLowerCase() === email);
      if (!u || !u.active || await hashPassword(pw, u.salt) !== u.pwHash) { $('#login-error').textContent = 'Incorrect email address or password'; return; }
      if (HQ && !u.isAdmin) { $('#login-error').textContent = HQ_ONLY; return; }
      db.session = u.id; save(); ui.showPw = false; go(CONFIG.startPage, {}, false); toast(`Welcome, ${u.name.split(' ')[0]}`);
    });
  }
  function bindSwipe() {
    const el = $('#slides'); let x0 = null;
    el.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    el.addEventListener('touchend', (e) => {
      if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null;
      if (Math.abs(dx) < 40) return; ui.slide = Math.max(0, Math.min(SLIDES.length - 1, ui.slide + (dx < 0 ? 1 : -1))); render();
    });
  }
  function bindPage() {
    const live = (id, key, listId) => {
      const el = document.getElementById(id); if (!el) return;
      el.addEventListener('input', () => { ui[key] = el.value; const tmp = document.createElement('div'); tmp.innerHTML = VIEWS[ui.route](); document.getElementById(listId).innerHTML = tmp.querySelector('#' + listId).innerHTML; });
    };
    live('form-q', 'formQ', 'form-list'); live('doc-q', 'docQ', 'doc-list'); live('msg-q', 'msgQ', 'msg-list');
    const cf = $('#composer');
    if (cf) {
      const chat = $('#chat'); window.scrollTo(0, document.body.scrollHeight); if (chat) chat.scrollIntoView(false);
      cf.addEventListener('submit', (ev) => {
        ev.preventDefault(); const text = cf.text.value.trim(); if (!text) return;
        const mid = uid();
        db.messages.push({ id: mid, thread: ui.params.id || 'all', staffId: db.session, text, time: new Date().toISOString() }); queueMessageAlert(mid); save(); render();
        const inp = $('#composer input'); if (inp) inp.focus();
      });
    }
    const emf = $('#em-form');
    if (emf) emf.addEventListener('submit', (ev) => { ev.preventDefault(); const q = emf.q.value.trim(); if (!q) { toast('Type an address or postcode'); return; } document.activeElement?.blur(); emSearch({ q }); });
    const pf = $('#profile-form');
    if (pf) pf.addEventListener('submit', (ev) => {
      ev.preventDefault(); const d = Object.fromEntries(new FormData(pf).entries()); const u = me(); const err = $('#profile-error');
      const email = d.email.trim().toLowerCase(); const name = `${d.first.trim()} ${d.last.trim()}`.trim();
      if (!name) { err.textContent = 'Enter your name'; return; }
      if (!/^\S+@\S+\.\S+$/.test(email)) { err.textContent = 'Enter a valid email address'; return; }
      if (db.staff.some((x) => x.email.toLowerCase() === email && x.id !== u.id)) { err.textContent = 'That email is already used by another account'; return; }
      if (!/^\d{4}$/.test(d.pin)) { err.textContent = 'PIN must be 4 digits'; return; }
      Object.assign(u, { name, email, phone: d.phone.trim(), pin: d.pin }); save(); render(); toast('Changes saved');
    });
    const sf = $('#support-form');
    if (sf) {
      const body = $('#sp-body'); if (body) body.scrollTop = body.scrollHeight;
      sf.addEventListener('submit', (ev) => { ev.preventDefault(); const text = sf.text.value.trim(); if (!text) return; sendSupport(text); const inp = $('#support-form input[name=text]'); if (inp) inp.focus(); });
    }
    const qz = $('#quiz');
    if (qz) qz.addEventListener('submit', (ev) => {
      ev.preventDefault(); const t = db.training.find((x) => x.id === ui.params.id); if (!t) return;
      const a = Number(new FormData(qz).get('a'));
      if (a !== t.answer) { qz.querySelector('.error').textContent = 'Not quite — read the module again and retry.'; return; }
      db.trainingDone = db.trainingDone.filter((x) => !(x.moduleId === t.id && x.staffId === db.session));
      db.trainingDone.push({ id: uid(), moduleId: t.id, staffId: db.session, date: new Date().toISOString() }); save(); render(); toast('Module completed ✓');
    });
  }

  // Recce editor fields: kept in the draft as they are typed (no redraw under the person typing).
  document.addEventListener('input', (ev) => {
    const el = ev.target; const d = ui.rc; if (!d || d.ro || !el.dataset) return;
    if (el.dataset.rc) d[el.dataset.rc] = el.value;
    else if (el.dataset.rcName) { const r = d.routes[+el.dataset.rcName]; if (r) r.name = el.value.slice(0, 60); }
    else if (el.dataset.rcPlace) { const p = d[el.dataset.rcPlace]; p.label = el.value; p.dirty = true; p.found = ''; }
    else if (el.dataset.rcNote) { const [i, k] = el.dataset.rcNote.split(':'); const r = d.routes[+i]; if (r) r.notes = { ...(r.notes || {}), [k]: el.value.slice(0, 2000) }; }
  });
  document.addEventListener('change', async (ev) => {
    if (ev.target.classList?.contains('em-pick') && ev.target.value) { const q = ev.target.value; ui.em = { q }; emSearch({ q }); return; }
    if (ev.target.dataset?.rcPick && ev.target.value && ui.rc) { ui.rc[ev.target.dataset.rcPick] = { label: ev.target.value, lat: null, lng: null, dirty: true }; render(); return; }
    if (ev.target.dataset?.rc && ui.rc && ev.target.tagName === 'SELECT') { ui.rc[ev.target.dataset.rc] = ev.target.value || null; return; }
    if ((ev.target.dataset?.rc === 'dep' || ev.target.dataset?.rc === 'date') && gFor(ui.rc)) { // new time: one new look-up once they've finished choosing
      clearTimeout(gl.depT); gl.depT = setTimeout(() => { if (gFor(ui.rc)) gRefresh(); }, 900); return;
    }
    if (ev.target.id === 'rc-photo' && ev.target.files?.[0] && ui.rc) {
      const file = ev.target.files[0]; toast('Adding photo…');
      try {
        const g = await geoFix(10000); const t = new Date().toISOString();
        const stamp = `VWG RECCE · ${fmtStamp(t)} · ${g ? `${g.lat}, ${g.lng} ±${g.acc} m` : 'no GPS'}`;
        const data = await resizePhoto(file, 1280, false, stamp);
        if (!ui.rc) return;
        ui.rc.photos = [...(ui.rc.photos || []), { id: uid(), t, lat: g ? g.lat : null, lng: g ? g.lng : null, acc: g ? g.acc : null, data, by: db.session }].slice(0, RC_MAX_PHOTOS);
        render(); toast('Photo added: save the recce to keep it');
      } catch (e) { toast('Could not read that image'); }
      return;
    }
    const file = ev.target.files?.[0];
    if (ev.target.id === 'support-file' && file) {
      try { sendSupport('', await resizePhoto(file, 900, false)); } catch (e) { toast('Could not read that image'); }
      return;
    }
    if (ev.target.classList?.contains('onb-file') && file) {
      const kind = ev.target.dataset.kind; const isImg = file.type.startsWith('image/');
      if (!isImg && file.size > 1024 * 1024) { toast('PDFs must be under 1 MB: take a photo instead'); return; }
      try {
        const data = isImg ? await resizePhoto(file, kind === 'photo' ? 900 : 1600, false) : await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
        db.staffDocs = db.staffDocs.filter((d) => !(d.staffId === db.session && d.onb === kind));
        const label = ONB_DOCS.find(([k]) => k === kind)[1];
        db.staffDocs.push({ id: 'onbdoc-' + db.session + '-' + kind, staffId: db.session, onb: kind, name: label, kind: isImg ? 'Image' : 'PDF', fileName: kind + (isImg ? '.jpg' : '.pdf'), data, date: new Date().toISOString() });
        if (kind === 'photo' && isImg) me().photo = await resizePhoto(file);
        save(); closeSheet(); sheetOnbDocs(); render(); toast('Uploaded');
      } catch (e) { toast('Could not read that file'); }
      return;
    }
    if (ev.target.id === 'mydoc-file' && file) {
      const isImg = file.type.startsWith('image/');
      if (!isImg && file.size > 1024 * 1024) { toast('PDFs must be under 1 MB on this device'); return; }
      const name = prompt('Document name (e.g. Passport, SIA licence card):', file.name.replace(/\.[^.]+$/, ''));
      if (name === null) return;
      try {
        const data = isImg ? await resizePhoto(file, 1400, false) : await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
        db.staffDocs.push({ id: uid(), staffId: db.session, name: name.trim() || file.name, kind: isImg ? 'Image' : 'PDF', fileName: isImg ? file.name.replace(/\.[^.]+$/, '') + '.jpg' : file.name, data, date: new Date().toISOString() });
        save(); render(); toast('Document uploaded');
      } catch (e) { toast('Could not read that file'); }
      return;
    }
    if (ev.target.id !== 'photo-input' || !file) return;
    try { me().photo = await resizePhoto(ev.target.files[0]); save(); render(); toast('Photo updated'); } catch (e) { toast('Could not read that image'); }
  });

  document.addEventListener('click', async (ev) => {
    if (Date.now() < holdSwallowUntil && ev.target.closest('[data-hold]')) { holdSwallowUntil = 0; return; } // the click that ends a hold
    const nav = ev.target.closest('[data-nav]');
    // Detail pages get a Back button; top-level pages reset history and show the menu button.
    if (nav) { closeSheet(); go(nav.dataset.nav, { id: nav.dataset.id }, ['shift', 'doc', 'module', 'thread', 'mydocs', 'compliance', 'companycompliance', 'privacy', 'pdf', 'recce'].includes(nav.dataset.nav)); return; }
    const ts = ev.target.closest('[data-ts]'); if (ts) { ui.tsRange = ts.dataset.ts; render(); return; }
    const at = ev.target.closest('[data-admin]'); if (at) { ui.adminTab = at.dataset.admin; render(); return; }
    const dt = ev.target.closest('[data-doctab]'); if (dt) { ui.docTab = dt.dataset.doctab; render(); return; }
    const rd = ev.target.closest('[data-regday]'); if (rd) { ui.regDay = rd.dataset.regday; render(); return; }
    const btn = ev.target.closest('[data-action]'); if (!btn) return;
    const id = btn.dataset.id;
    switch (btn.dataset.action) {
      case 'next-slide': ui.slide = Math.min(SLIDES.length - 1, ui.slide + 1); render(); break;
      case 'finish-onboard': db.onboarded = true; ui.slide = 0; save(); render(); break;
      case 'replay-intro': db.onboarded = false; save(); render(); break;
      case 'toggle-pw': { const v = $('#password').value; const e = $('#email').value; ui.showPw = !ui.showPw; render(); $('#password').value = v; $('#email').value = e; break; }
      case 'forgot':
        if (CLOUD) { if (cloud.sb) sheetForgotCloud(); else toast('You are offline'); break; }
        openSheet(`<h2>Forgot Password</h2><p class="muted" style="margin-top:0">Enter your work email. Your manager will be asked to reset your password.</p><form class="form">
          <div class="field"><label>Email Address</label><input class="input" type="email" name="email" value="${esc($('#email')?.value || '')}" required></div>
          <div class="error"></div><button class="btn btn-gold btn-block" type="submit">Request Reset</button></form>`, (d) => {
          db.resetRequests.push({ id: uid(), email: d.email.trim().toLowerCase(), time: new Date().toISOString(), done: false }); save();
          toast('Request sent — your manager will contact you');
        });
        break;
      case 'domain-login':
        openSheet(`<h2>Log In with Domain</h2><form class="form"><div class="field"><label>Company domain</label><input class="input" name="domain" placeholder="${CONFIG.domain}" autocapitalize="off" required></div>
          <div class="error"></div><button class="btn btn-gold btn-block" type="submit">Continue</button></form>`, (d) => {
          const dom = d.domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
          if (dom !== CONFIG.domain) return 'Domain not recognised';
          setTimeout(() => { const e = $('#email'); if (e) { e.value = '@' + dom; e.focus(); e.setSelectionRange(0, 0); } }, 50);
          toast(`Connected to ${CONFIG.company}`);
        });
        break;
      case 'open-drawer': ui.drawer = true; render(); break;
      case 'close-drawer': ui.drawer = false; render(); break;
      case 'back': back(); break;
      case 'live-full': openLiveFull(id); break;
      case 'live-full-close': closeLiveFull(); break;
      case 'live-follow': if (liveFull?.entry) { if (liveFull.entry.follow) { liveFull.entry.follow = false; lfTools(); } else lfRecentre(true); } break;
      case 'live-recentre': lfRecentre(liveFull?.entry?.follow ?? true); break;
      case 'live-share': sheetLiveShare(ui.params.id || 'all'); break;
      case 'live-go': closeSheet(); startLiveShare(ui.params.id || 'all', +btn.dataset.min); break;
      case 'live-stop': { const s = db.liveShares.find((x) => x.id === id); if (s && s.staffId === db.session && liveOn(s)) { stopLiveShare(s, 'stopped'); save(); syncLiveWatch(); refreshLiveCards(); if (HQ) render(); toast('Stopped sharing live location'); } break; }
      case 'refresh': if (CLOUD && cloud.sb) { try { await cloudPush(); await cloudPull(); } catch (e) { toast('Offline — showing saved copy'); break; } } render(); toast('Updated'); break;
      case 'send-reset': { const st = staffById(id); if (!st || !cloud.sb) break; const { error } = await cloud.sb.auth.resetPasswordForEmail(st.email, { redirectTo: location.origin + location.pathname }); toast(error ? error.message : `Reset link sent to ${st.email}`); break; }
      case 'week-prev': ui.weekOffset--; render(); break;
      case 'week-next': ui.weekOffset++; render(); break;
      case 'clock-in': await clockIn({ shiftId: id || null }); break;
      case 'clock-out': ui.drawer = false; render(); sheetClockOut(); break;
      case 'view-approval': sheetApproval(id); break;
      case 'break-start': { const e = openEntry(db.session); if (e && !onBreak(e)) { e.breaks.push({ start: new Date().toISOString(), end: null }); save(); render(); toast('Break started'); } break; }
      case 'break-end': { const b = openEntry(db.session)?.breaks.find((x) => !x.end); if (b) { b.end = new Date().toISOString(); save(); render(); toast('Break ended'); } break; }
      case 'scan': ui.drawer = false; render(); sheetScan(); break;
      case 'contacts': sheetContacts(siteById(id)); break;
      case 'accept-shift': { const s = db.shifts.find((x) => x.id === id); if (s && !s.staffId) { s.staffId = db.session; s.status = 'pending'; save(); render(); toast('Shift accepted — awaiting confirmation'); } break; }
      case 'release-shift': { const s = db.shifts.find((x) => x.id === id); if (s && confirm('Offer this shift to other staff? It will be removed from your roster.')) { s.staffId = null; s.status = 'offered'; save(); back(); toast('Shift offered for cover'); } break; }
      case 'occ-new':
        openSheet(`<h2>New Occurrence</h2><form class="form"><div class="field"><label>Site</label><select class="input" name="siteId">${siteOptions(openEntry(db.session)?.siteId)}</select></div>
          <div class="field"><label>Entry</label><textarea class="input" name="text" required placeholder="What happened?"></textarea></div><div class="error"></div><button class="btn btn-gold btn-block" type="submit">Save Entry</button></form>`, (d) => {
          addOccurrence(d.text.trim(), 'note', d.siteId || null); save(); render(); toast('Entry saved');
        });
        break;
      case 'form-pick': sheetFormPick(); break;
      case 'form-new': closeSheet(); sheetForm(btn.dataset.type); break;
      case 'month-prev': ui.leaveMonth--; render(); break;
      case 'month-next': ui.leaveMonth++; render(); break;
      case 'leave-day': sheetLeave(btn.dataset.date); break;
      case 'leave-cancel': db.leave = db.leave.filter((l) => l.id !== id); save(); closeSheet(); render(); toast('Leave request cancelled'); break;
      case 'register-share': shareRegister(); break;
      case 'register-site':
        openSheet(`<h2>Select Site</h2>${db.sites.map((x) => `<button class="menu-item" data-action="register-pick" data-id="${x.id}"><span>${esc(x.name)}<br><span class="small muted">${esc(x.customer)}</span></span></button>`).join('')}`);
        break;
      case 'register-pick': ui.regSite = id; closeSheet(); render(); break;
      case 'doc-new': sheetDocNew(); break;
      case 'doc-read': db.docReads.push({ id: uid(), docId: id, staffId: db.session, time: new Date().toISOString() }); save(); render(); toast('Thanks — recorded'); break;
      case 'doc-delete': if (confirm('Delete this document?')) { db.documents = db.documents.filter((d) => d.id !== id); save(); back(); } break;
      case 'visitor-new':
        openSheet(`<h2>Sign In Visitor</h2><form class="form"><div class="field"><label>Full name</label><input class="input" name="name" required></div>
          <div class="field"><label>Company</label><input class="input" name="company"></div><div class="field"><label>Purpose of visit</label><input class="input" name="purpose" required></div>
          <div class="row"><div class="field"><label>Vehicle reg</label><input class="input" name="vehicle" autocapitalize="characters"></div><div class="field"><label>Site</label><select class="input" name="siteId">${siteOptions(registerSite())}</select></div></div>
          <div class="error"></div><button class="btn btn-gold btn-block" type="submit">Sign In</button></form>`, (d) => {
          db.register.push({ id: uid(), name: d.name.trim(), company: d.company.trim(), purpose: d.purpose.trim(), vehicle: d.vehicle.trim().toUpperCase(), siteId: d.siteId || null, inAt: new Date().toISOString(), outAt: null, byStaff: db.session });
          addOccurrence(`Visitor signed in: ${d.name.trim()}`, 'note', d.siteId || null); save(); render(); toast('Visitor signed in');
        });
        break;
      case 'visitor-out': { const r = db.register.find((x) => x.id === id); if (r) { r.outAt = new Date().toISOString(); addOccurrence(`Visitor signed out: ${r.name}`, 'note', r.siteId); save(); render(); toast('Visitor signed out'); } break; }
      case 'welfare-ok': case 'welfare-help': {
        const help = btn.dataset.action === 'welfare-help';
        if (help && !confirm(`Send a help alert to managers and call ${CONFIG.emergencyPhone}?`)) break;
        const w = { id: uid(), staffId: db.session, time: new Date().toISOString(), status: help ? 'help' : 'ok', geo: null };
        db.welfare.push(w); addOccurrence(help ? 'HELP requested (welfare)' : 'Welfare check: OK', 'welfare'); save(); render();
        toast(help ? 'Help alert raised' : 'Welfare check recorded');
        if (help) location.href = `tel:${CONFIG.emergencyPhone}`;
        getGeo().then((g) => { if (g) { w.geo = g; save(); } });
        break;
      }
      case 'compliance-edit': sheetCompliance(id); break;
      case 'mydoc-delete': if (confirm('Delete this document?')) { db.staffDocs = db.staffDocs.filter((d) => d.id !== id); save(); render(); } break;
      case 'module-new': sheetModuleNew(); break;
      case 'module-done': db.trainingDone.push({ id: uid(), moduleId: id, staffId: db.session, date: new Date().toISOString() }); save(); render(); toast('Marked as watched ✓'); break;
      case 'module-delete': if (confirm('Delete this training module?')) { db.training = db.training.filter((t) => t.id !== id); save(); back(); } break;
      case 'support-reply': sheetSupportReply(id); break;
      case 'change-pw': sheetChangePw(); break;
      case 'export-mine': download(`timesheet-${me().empNo}-${ymd(new Date())}.csv`, timesheetCsv(db.entries.filter((e) => e.staffId === db.session))); break;
      case 'export-all': download(`timesheets-${ymd(new Date())}.csv`, timesheetCsv(db.entries)); break;
      case 'export-register': download(`visitors-${ymd(new Date())}.csv`, toCsv([['Name', 'Company', 'Purpose', 'Vehicle', 'Site', 'In', 'Out'], ...db.register.map((r) => [r.name, r.company, r.purpose, r.vehicle, siteById(r.siteId)?.name, fmtStamp(r.inAt), r.outAt ? fmtStamp(r.outAt) : ''])])); break;
      case 'backup': download(`vwg-staff-backup-${ymd(new Date())}.json`, JSON.stringify(db, null, 2), 'application/json'); break;
      case 'restore': {
        const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'application/json,.json';
        inp.onchange = async () => {
          try { const data = JSON.parse(await inp.files[0].text()); if (!Array.isArray(data.staff) || !Array.isArray(data.sites)) throw new Error('bad');
            const keep = me();
            db = Object.assign(emptyDb(), data, { session: db.session, onboarded: true, sync: db.sync });
            remember(); // a restore adds and updates records, it never deletes newer ones
            // Always keep the manager doing the restore, so they can't lock themselves out.
            let mine = db.staff.find((x) => x.email.toLowerCase() === keep.email.toLowerCase());
            if (!mine) { mine = keep; db.staff.push(keep); }
            mine.isAdmin = true; mine.active = true; db.session = mine.id;
            save(); render(); toast('Data restored');
          } catch (e) { toast('That is not a valid backup file'); }
        };
        inp.click(); break;
      }
      case 'staff-new': sheetStaff(null); break;
      case 'staff-edit': sheetStaff(staffById(id)); break;
      case 'staff-delete': if (confirm('Delete this staff member? Their future shifts become open shifts; history is kept.')) { db.staff = db.staff.filter((s) => s.id !== id); db.shifts.forEach((s) => { if (s.staffId === id) { s.staffId = null; s.status = 'offered'; } }); save(); closeSheet(); render(); toast('Staff member deleted'); } break;
      case 'site-new': sheetSite(null); break;
      case 'site-here': {
        const inp = $('#site-pos'); btn.textContent = 'finding you…';
        const g = await getGeo(); btn.textContent = 'use my location';
        if (!g) { toast('Could not get your location'); break; }
        inp.value = `${g.lat}, ${g.lng}`; toast(`Location set (accurate to ${g.acc} m)`);
        break;
      }
      case 'site-edit': sheetSite(siteById(id)); break;
      case 'shift-new': sheetShift(null, { date: btn.dataset.date, staffId: btn.dataset.staff }); break;
      case 'hq-ack': { const w = db.welfare.find((x) => x.id === id); if (w) { w.ack = { by: db.session, time: new Date().toISOString() }; addOccurrence(`Help alert for ${staffById(w.staffId)?.name || 'staff'} acknowledged by HQ`, 'welfare'); save(); render(); toast('Alert acknowledged'); } break; }
      case 'hq-alerts':
        if (hq.alertsOn) { hq.alertsOn = false; render(); break; }
        if (!('Notification' in window)) { toast('This browser cannot show alerts'); break; }
        if (await Notification.requestPermission() !== 'granted') { toast('Allow notifications for this site to get alerts'); break; }
        hq.alertsOn = true; render(); toast('You will get a pop-up and sound when someone needs help');
        break;
      case 'shift-edit': sheetShift(db.shifts.find((s) => s.id === id)); break;
      case 'shift-delete': db.shifts = db.shifts.filter((s) => s.id !== id); save(); closeSheet(); render(); toast('Shift deleted'); break;
      case 'shift-approve': case 'shift-decline': {
        const s = db.shifts.find((x) => x.id === id); if (!s) break;
        if (btn.dataset.action === 'shift-approve') s.status = 'confirmed'; else { s.staffId = null; s.status = 'offered'; }
        save(); render(); toast(s.status === 'confirmed' ? 'Shift confirmed' : 'Shift returned to offered'); break;
      }
      case 'leave-approve': case 'leave-decline': { const l = db.leave.find((x) => x.id === id); if (l) { l.status = btn.dataset.action === 'leave-approve' ? 'approved' : 'declined'; save(); render(); toast(`Leave ${l.status}`); } break; }
      case 'incident-resolve': { const i = db.incidents.find((x) => x.id === id); if (i) { i.status = 'resolved'; save(); render(); } break; }
      case 'reset-do': {
        const r = db.resetRequests.find((x) => x.id === id); if (!r) break;
        const s = db.staff.find((x) => x.email.toLowerCase() === r.email);
        if (!s) { r.done = true; save(); render(); toast('No staff member with that email — request cleared'); break; }
        const temp = 'Temp' + Math.floor(1000 + Math.random() * 9000) + '!';
        s.salt = uid(); s.pwHash = await hashPassword(temp, s.salt); r.done = true; save(); render();
        alert(`Temporary password for ${s.name}:\n\n${temp}\n\nGive this to them and ask them to change it under My Profile.`);
        break;
      }
      case 'brief-open': openBrief(id, 'briefs', btn.dataset.title); break;
      case 'file-open': if (['jobdocs', 'briefs'].includes(btn.dataset.bucket)) openBrief(id, btn.dataset.bucket, btn.dataset.title); break;
      case 'briefs-refresh': ui.briefs = null; render(); loadBriefs(); break;
      case 'onb-details': sheetOnbDetails(); break;
      case 'onb-docs': sheetOnbDocs(); break;
      case 'onb-nda': sheetOnbNda(); break;
      case 'onb-submit': onbSubmit(); break;
      case 'onb-review': closeSheet(); sheetOnbReview(staffById(id)); break;
      case 'onb-approve': { const t = staffById(id); if (!t || !me().isAdmin) break;
        t.onboarding = { ...(t.onboarding || {}), status: 'approved', approvedAt: new Date().toISOString(), approvedBy: db.session };
        save(); closeSheet(); render(); toast(`${t.name.split(' ')[0]} approved`); break; }
      case 'sos-cancel': sosCdClose(); toast('SOS cancelled'); break;
      case 'sos-ack': sosAck(id); break;
      case 'sos-hide': sosHidden.add(id); sosCheck(); render(); break;
      case 'sos-open': sosHidden.add(id); sosCheck(); go(HQ ? 'hq-sos' : 'sos', {}, false); break;
      case 'sos-resolve': sheetSosResolve(id); break;
      case 'em-here': ui.em = { q: '' }; emSearch({}); break;
      case 'em-for': ui.em = { q: btn.dataset.q }; emSearch({ q: btn.dataset.q }); break;
      case 'rc-new': ui.rc = rcNew({ from: btn.dataset.from, to: btn.dataset.to, siteId: btn.dataset.site, date: btn.dataset.date, leg: btn.dataset.leg }); go('recce', { id: ui.rc.id }); break;
      case 'rc-open': ui.rc = null; go('recce', { id }); break;
      case 'rc-plan': rcPlan(); break;
      case 'gl-refresh': gRefresh(); break;
      case 'gl-traffic': gTraffic(); break;
      case 'gl-me': gMe(); break;
      case 'em-live': emLive(); break;
      case 'rc-move': rcMoveNotes(+btn.dataset.i, +btn.dataset.j); break;
      case 'rc-check-ok': if (ui.rc) { ui.rc.check = (ui.rc.check || []).filter((x) => x !== +btn.dataset.i); render(); } break;
      case 'rc-save': rcSave(); break;
      case 'rc-main': if (ui.rc && !ui.rc.ro) { ui.rc.main = +btn.dataset.i; render(); } break;
      case 'rc-here': {
        const end = btn.dataset.end; if (!ui.rc) break; btn.textContent = 'finding you…';
        const g = await geoFix(15000); if (!ui.rc) break;
        if (!g) { toast('Could not get your location'); render(); break; }
        ui.rc[end] = { label: `My location (${g.lat}, ${g.lng})`, lat: g.lat, lng: g.lng, found: `±${g.acc} m`, dirty: false }; ui.rc.moved = true; render(); break;
      }
      case 'rc-photo-del': if (ui.rc && !ui.rc.ro) { ui.rc.photos = ui.rc.photos.filter((p) => p.id !== id); render(); toast('Photo removed: save the recce to keep the change'); } break;
      case 'rc-print': go('recce-print', { id }); break;
      case 'rc-delete': { const r = db.recces.find((x) => x.id === id); if (r && canEditRecce(r) && confirm('Delete this route recce?')) { db.recces = db.recces.filter((x) => x.id !== id); ui.rc = null; save(); back(); toast('Recce deleted'); } break; }
      case 'print': window.print(); break;
      case 'push-setup': sheetPush().catch((e) => toast(e.message)); break;
      case 'push-on': try { btn.disabled = true; await pushOn(); toast('Alerts on. Sending a test…'); await pushTest(); closeSheet(); } catch (e) { toast(e.message); btn.disabled = false; } break;
      case 'push-test': try { const r = await pushTest(); toast(r && r.sent ? 'Test sent' : 'No device received it'); } catch (e) { toast(e.message); } break;
      case 'push-off': try { await pushOff(); closeSheet(); toast('Alerts off on this device'); } catch (e) { toast(e.message); } break;
      case 'logout': if (CLOUD) { cloudSignOut(); break; } myLiveShares().forEach((s) => stopLiveShare(s, 'signed out')); db.session = null; save(); ui.drawer = false; ui.stack = []; ui.route = CONFIG.startPage; render(); break;
    }
  });

  // ---------- Boot ----------
  (async function boot() {
    if (CONFIG.loginBackground) document.documentElement.style.setProperty('--bg-photo', `url('${CONFIG.loginBackground}')`);
    if (CLOUD) await cloudInit(); else await seed();
    if (HQ) ['online', 'offline'].forEach((ev) => window.addEventListener(ev, () => requestRender()));
    render();
    if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  })();
})();
