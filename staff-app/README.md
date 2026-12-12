# VWG Staff — Van Wyngaardt Global staff app

A mobile staff app for Van Wyngaardt Global: sign in, staff info, shifts and clock in / out. The layout follows a standard security-workforce app: a dark sign-in screen, a side menu, and weekly shift lists that open into roster detail pages.

It is a Progressive Web App built with plain HTML, CSS and JavaScript. There is no build step. On a phone, open it and choose **Add to Home Screen** to install it like a normal app.

The app runs in one of two modes:
- **Demo mode** (the default). Everything is saved on the phone it's used on, with sample staff, sites and shifts to try.
- **Shared mode**. Once you connect a free Supabase database (see [Going live](#going-live)), every phone and every manager sees the same shifts, clock-ins, messages and approvals, updated within seconds.

## Screens

**Sign in.** The Van Wyngaardt Global logo (`logo.png`) sits on a black background. Staff sign in with their email address and password, and can show or hide the password. The screen also has **Forgot Password** (in shared mode: emails a reset link, or lets new staff create their password) and **Log In with Domain** (checks the company domain). Four intro slides show on first launch.

**Side menu** (opened with the ☰ button):
- A profile photo with a camera button to change it.
- **CLOCK IN / CLOCK OUT** and **QR / NFC** buttons.
- The menu items:

| Menu item | What it does |
| --- | --- |
| Dashboard | Live clock, shift timer, breaks, quick tiles, and today's and upcoming shifts. After signing in, the app opens on **My Shifts**; change `startPage` in `config.js` to open somewhere else. |
| Occurrence Log | Timestamped site log. Clock-ins, checkpoints, visitors and forms are added to it automatically. |
| My Shifts | Week picker (`Sep 28 - Oct 04`) and shift cards. Tapping one opens **My Roster Detail**: notes, **Open in Maps**, **View Contacts**, clock in, and offer the shift for cover. |
| Offered Shifts | Open shifts for each week. **Accept Shift** sends the shift to a manager to confirm. |
| Submit Leave | Month calendar (Previous / Next). Tap a day to request leave, or to mark yourself Unavailable. Pending leave shows as a hollow blue circle and approved leave as a filled circle. Shows the fixed leave balance (allowance minus approved annual leave). |
| Incident / Forms | Search by location, site, ID or form name. **Add** opens a list of forms: Incident Report, Near Miss, Patrol Report, Vehicle Check, Lost Property, Maintenance Issue. Each submission gets an ID such as `F00001`. |
| Document Library | Tabs: **Shift Docs** (documents for the sites and customers of your upcoming shifts), **Company**, **Customer**, **Site**. Keyword search. Status shows View Only, Signature Required or Signed. Admins use **Add**. |
| Team Message | Search, plus conversations: All Staff, one group per site, and direct messages. |
| Electronic Sign On Register | Week picker and a day strip. For the chosen site (tap the site name to change it), each rostered or signed-on staff member with their licence number and sign-on / sign-out times. **Share** sends the register, or downloads a CSV where sharing isn't supported. Visitor sign-in is further down the page. |
| Welfare Check | **I'M OK** check-in, due every 60 minutes while on shift, and **I NEED HELP**, which alerts managers and calls 999. |
| VWG Support | Chat-style help desk. It opens with a welcome message giving the daytime and out-of-hours phone numbers. Common questions (password, clocking, QR, leave, shifts, pay) get an instant answer. Staff can attach photos. Managers reply from **Admin → Requests → Support chats**. |
| My Profile | Photo with camera button. Editable First Name, Last Name, Email, Mobile and Pin, with **Save Changes** and **Logout**. **My Documents**: upload ID, licence card or certificates (images, or PDFs under 1 MB). **My Compliance**: SIA licence, Right to Work, BS7858 vetting, DBS and First Aid, each shown as Valid, Expiring Soon, Expired or Missing. **Company Compliance**: policies still to sign and training still to finish. |
| Training Module | Video list, each with a film icon, title and description. Built-in modules: Clock Out with Customer Approval, Submitting Leave & Unavailability, Clocking into Shifts, My Roster page. Opening one plays the video (YouTube, Vimeo or .mp4 link) and shows a written guide and a quick quiz. Admins can add or delete videos. |
| My Timesheet | Hours for this week, last week or this month, estimated pay, and CSV export. |
| Admin Dashboard (admins only) | Live (who's on shift, who's missing, welfare alerts), Staff, Sites (address, contacts, QR/NFC code), Roster, Requests (confirm shifts, leave, incidents, password resets), Reports (hours, wage cost, CSV exports, backup and restore). |

**Clock out with customer approval.** CLOCK OUT opens a screen where the customer's representative can type their name and sign with a finger. This is optional. The approval and signature are saved with the hours, shown on the timesheet (tap to view the signature) and included in the CSV export.

**QR / NFC.** Scan a site's QR code with the camera, tap an NFC tag, or type the site code. If you are not clocked in, this clocks you in at that site. If you are already on shift, it logs a patrol checkpoint. Camera scanning works on Chrome/Android and uses `BarcodeDetector`. NFC works on Chrome/Android. Typing the code works everywhere. To make a QR code for a site, put its site code (for example `VWG-NG01`) into any QR code generator and print it.

The app saves your GPS location when you clock in and when you do a welfare check, if you allow it.

## HQ console (desktop, managers only)

Open **`hq.html`** on a computer, for example
https://007greyman.github.io/vanwyngaardtglobal-site/hq.html. Only staff marked as admin can sign in.
It uses the same database and logins as the phones and updates live:

- **Live Overview**: on shift now (site, clock-in, hours, last welfare check), late or not clocked in,
  welfare overdue, red **help alerts** with Acknowledge, site cover, activity feed and an hours chart.
- **Roster**: week grid of staff by day; click a shift to edit or **+** to add one.
- **Staff**: contact, who's on shift, hours this week, compliance and training, password reset.
- **Requests**, **Sites**, **Hours & Exports**, plus the occurrence log, sign-on register, forms,
  messages, documents and training.
- **Turn on alerts** gives a desktop pop-up and a sound when someone presses I NEED HELP.

**Install it as a desktop app.** In Chrome or Edge, open `hq.html`, sign in, then click the install
icon at the right of the address bar (or ⋮ menu → *Cast, save and share* → *Install page as app*).
It then opens in its own window from the Start menu, Dock or desktop. The console keeps its own
sign-in, so it never signs anyone out of the staff app in the same browser.

### Clock on/off locations

Each clock on and clock off saves the phone's GPS position (staff must allow location for the app).
Give each site a **map position** (Admin → Sites: paste the numbers from Google Maps, or press
*use my location* while on site) and an **allowed distance** (default `siteRadiusMetres: 200` in
`config.js`). Anything further away is flagged **⚠ Off site**, and a refused location is flagged
**⚠ No location**. These show in the HQ console (Location column and *Location checks, last 7 days*),
in the admin clock-in lists, and in the timesheet CSV export.

### Live location in messages

In a direct message or a site group tap the **pin** next to the message box →
**Share live location** for 15 minutes, 1 hour or 8 hours. The phone asks for location permission only then.
A card appears in the conversation for both sides (and in the HQ console) with the name, a small map (gold
pulsing marker and accuracy circle while live; grey at the last known spot once ended), **Live until HH:MM**,
when it was last updated, the accuracy, and **Google Maps** / **Waze** links. The marker glides to each new
position and the map follows it. The card map doesn't catch scrolling, so the chat still scrolls over it; tap it
(or **Expand**) for a full-screen map with zoom and drag, **Follow** on/off, **Recentre**, the same links and,
for the sender, **Stop sharing**. The sender's phone sends its
newest position about every 5 s while moving (only after moving more than 5 m) and about once a minute when
still. The maps also draw a blue line of the route so far (a point at most every 10 s or 50 m, the last 240 points of that share only); the route is
emptied as soon as the share stops or runs out, so nobody's route is kept after sharing ends. While a phone is
sharing it keeps its screen awake (Screen Wake Lock, where the browser supports it), because a web app gets no
location once the phone locks; the sender's card says to keep the app open on screen. **Stop sharing** ends it; it also ends at the chosen time, at
clock-out and at sign-out. After the end time the card shows **Live location ended** with the last known spot,
even if the sender's phone is off. HQ's Live Overview shows everyone sharing right now on one map (one marker each; click a marker or **Full map**
for the full-screen view), lists them, and marks them
**📍 Sharing live** in *On shift now*. Phones pause web apps in the background or with the screen locked
(iPhones especially), so the card asks the sender to keep the app open.

Who can see it: the sender, managers, and the other person in the direct message (the site's team in a site
group). Database setup: `supabase/live_location.sql`.

Maps use [Leaflet](https://leafletjs.com) 1.9.4, kept in `vendor/leaflet/` (BSD-2 licence alongside; no CDN), loaded
only when a live-location map is on screen. Map tiles are the standard OpenStreetMap tiles
(`tile.openstreetmap.org`, "© OpenStreetMap contributors", no API key). They're fetched only while a map is open
and aren't stored by the offline cache. If use grows a lot, move to a paid tile provider to stay within the
OpenStreetMap tile usage policy.

### SOS alarms (build 32)

**SOS.** A red **SOS** button floats on every staff screen (also in the message box, on the full-screen map and as
a big button on **SOS & Emergency**). **Press and hold for 2 seconds** (a ring fills; a tap does nothing and says
"hold"), then there are **5 seconds to Cancel**. Then the app:
- saves an alert record (`sosAlerts`: who, when, position and accuracy, job/site, status open → acknowledged →
  resolved, who acknowledged and when, resolution note, a log of every step);
- starts a 60-minute live location share (the same machinery as *Live location in messages*) in the job's site
  group, or a direct message with a manager when not on a job; it carries on after clock-out until the SOS ends;
- sends a high-priority phone alarm (topic `sos` of `vwg-push`) to managers and the team on that job, repeated
  every 60 s until somebody acknowledges it (up to an hour). The lock screen shows only "SOS – name"; the
  location is only inside the app.

People it's for get a full-screen red alarm with a repeating tone and vibration, the live map, **Acknowledge**,
**Call <name>** (phone number from their profile) and **Call 999**. The sender sees "Sending…", then "SOS sent",
then **"HQ has seen your SOS – <name> at HH:MM"**. The sender or a manager ends it with **I'm safe / Resolve**
and a note; everything goes in the alert's log (and the occurrence log). The HQ console has **Monitor → SOS
Alerts** (active alerts with map, acknowledge, resolve; last 30 days), a red banner and the alarm tone.

Database setup: `supabase/sos_recce.sql` (then deploy `vwg-push`). **Privacy:** an SOS shares the sender's
live location automatically for 60 minutes; the staff privacy notice says so.

**Retention.** `supabase/live_share_retention.sql` adds the nightly job `vwg-location-purge`: live shares and the
positions saved while clocked in are deleted 90 days after they end, with their saved history (see the notes in
the file). Positions on clock-ins, clock-outs, welfare checks, SOS alerts and recce photos stay with those
records. The staff privacy notice is in the app under **My Profile → Privacy**.

### Emergency services finder and route recce (build 32)

**SOS & Emergency → Nearest A&E, police & fire** (also a home tile, and a button on each run-sheet movement):
999 / 112 at the top, then the 5 nearest 24-hour A&E departments, police stations and fire stations to your
position, a typed address or a run-sheet address, with straight-line distance, an estimated drive time and
**Navigate** (Google Maps / Apple Maps). The list works without signal once the app has been opened online (the
drive time and typed addresses need a connection). Two buttons open a live Google Maps search for hospitals and
police. **Outside the UK** the screen puts 112 first and gives only those buttons: it never says "none found". If
the list can't be loaded it says so, and nothing is kept.

**The list: `uk-services.json`** (the date is shown on screen). Built by `tools/build_uk_services.py` from official
open data, about every 6 months: NHS England's Type 1 A&E list, Public Health Scotland, StatsWales and NI Direct for
A&E; Ordnance Survey OpenMap Local for police and fire stations in Great Britain; data.police.uk for Northern
Ireland police. Children-only departments and those that close at night are left out (reasons in the script). Most
police stations have no opening hours in open data, so the app says to check. **Northern Ireland fire stations are
not on the list** (no open data found); the app says so there.

**Route Recce** (side menu, or **Route recce** on a run-sheet movement): pick the start and destination (run
sheet, your location or a typed address), and the app draws the main route (gold) and up to 2 alternates
(blue / grey) with distance and time, lists the A&E, police and fire stations within about 1 km of each route
(with how far along the route), and takes notes per route (choke points, parking, drop-off / pick-up, safe
havens) and photos (stamped with time and GPS). Saved recces are shared with the team on that job and HQ, and
**Print / PDF** gives a VWG-branded page.

**Fair use.** Two free public OpenStreetMap services are called straight from the phone, only when someone asks:
the OSRM demo server (`router.project-osrm.org`) for routes and drive times, and Nominatim
(`nominatim.openstreetmap.org`) for typed addresses, at most one request a second, addresses cached for 30 days.
They have no guarantee of service. If use grows, move to a paid or self-hosted provider. In an emergency, call 999.

### Live traffic routes with Google (build 33)

When Google is set up, **Route Recce** shows up to 3 routes on a Google map with the live drive time, the typical
time, the delay, the distance in miles, the arrival time, every turn, a traffic layer and your own position dot.
**Leave at** shows the traffic expected at a later time. While the recce is open on screen it refreshes every
3 minutes, 10 times at most, and not when the app is hidden. **Navigate** opens Google Maps with up to 3 points
along the chosen route; **Waze** is there too. **Emergency Services** shows live drive times to the nearest 2
A&E, police and fire stations. Both use the app's own list (`uk-services.json`): outside the UK there are no live
drive times in the finder, only 112 and the Google Maps buttons.

Without Google (not set up, refused, daily limit reached, no signal) both screens use the free routes as before,
labelled **typical time, no live traffic**. SOS and live location never use Google.

**What is kept.** Nothing from Google is saved, printed or put in the offline cache (their terms don't allow it).
A saved recce has the places, date, *Leave at*, photos, and for each route the name you typed, your notes and its
number; the routes are worked out again when it is opened. Google can list routes in a different order another
day, so **name a route by its main road**: the app looks for that name in today's routes. If it can't be sure, it
asks you to check the notes, and it never drops them. Printing a live recce gives your own data only.

**Setting it up** (until then the free routes are used):
1. Google Cloud: turn on billing, *Routes API* and *Maps JavaScript API*. Make **two keys**: one limited to the
   Routes API, one limited to the Maps JavaScript API **and** to the website `https://007greyman.github.io/*`.
   Set daily quotas on both APIs and a budget alert.
2. Supabase SQL Editor: run `supabase/vwg_routes.sql` (call counters: staff id and numbers only).
3. Supabase secrets: `GOOGLE_ROUTES_KEY` = the Routes API key. Never put that one in the app or the repo.
4. `supabase functions deploy vwg-routes`.
5. Agree the privacy wording: **My Profile → Privacy** gets a paragraph about Google as soon as the next step is done
   (`viewPrivacy` in `app.js`); the onboarding PDF needs the same words.
6. Put the Maps JavaScript key in `config.js` as `googleMapsKey`. Leave it empty to switch Google off again.

**Cost control.** Live route: 1 *Compute Routes Pro* per plan, opening or refresh, and 1 *Dynamic Maps* per app
visit. Finder: 1 *Compute Route Matrix Pro* per place (up to 6 per search). `vwg-routes` allows each person 8
calls a minute and 60 a day, and everyone together 150 route calls and 150 places a day (secrets
`VWG_ROUTES_DAILY`, `VWG_ROUTES_ELEMENTS_DAILY`), which keeps a month inside Google's 5,000 free events for each.

## Demo logins

These work in demo mode only. The password for all demo accounts is `Password1`.

| Email | Access |
| --- | --- |
| jack@vanwyngaardtglobal.com | Admin |
| sarah@vanwyngaardtglobal.com | Admin |
| daniel@, emma@, liam@vanwyngaardtglobal.com | Staff |

## Settings

All settings live in **`config.js`**, so you never need to edit `app.js`:
- company name, domain, region and currency
- support phone numbers (daytime and out of hours) and email
- emergency number
- welfare check interval
- `startPage`: the first screen after signing in
- `loginBackground`: an optional team photo shown behind the sign-in screen and menu header. Put the image file (for example `login-bg.jpg`) in `staff-app/` and set its name here. It's tinted dark automatically.
- `supabaseUrl` and `supabaseAnonKey`: the shared database (see below)

Brand colours are CSS variables at the top of `styles.css`: black `#0d0d0d` (`--brand`) and gold `#b48c40` (`--gold`, taken from the logo). The logo is `logo.png` (transparent background, for dark screens); the home-screen icons are `icon-192.png`, `icon-512.png`, `apple-touch-icon.png` and `favicon.png`.

## Going live

### 1. Put the app online (GitHub Pages)

The workflow `.github/workflows/deploy-staff-app.yml` publishes the `staff-app/` folder every time `main` changes.

1. In GitHub, open the repository's **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **GitHub Actions**. You only do this once.
3. Merge to `main`, or run the workflow by hand from the **Actions** tab.
4. The app will be at **https://007greyman.github.io/vanwyngaardtglobal-site/**. Open it on your phone and use **Add to Home Screen**.

Any other static host with HTTPS also works: Netlify, Vercel, cPanel and so on. The camera, NFC, GPS, installing as an app and offline mode all need HTTPS.

### 2. Connect the shared database (Supabase, free plan)

1. Create a free account at [supabase.com](https://supabase.com) and a **New project**. Choose the London region for UK staff.
2. Open **SQL Editor → New query**, paste in all of [`supabase/schema.sql`](supabase/schema.sql), and click **Run**.
3. Open **Authentication → URL Configuration**. Set **Site URL** to your app address (for example `https://007greyman.github.io/vanwyngaardtglobal-site/`) and add the same address under **Redirect URLs**. Password-reset and confirmation emails link back to this address.
4. Keep **Authentication → Providers → Email → Confirm email** switched **on**. The database only trusts confirmed email addresses.
5. Open **Project Settings → API**. Copy the **Project URL** and the **anon public** key into `config.js` as `supabaseUrl` and `supabaseAnonKey`. The anon key is designed to be public; the access rules in the database protect the data.
6. Publish the change (step 1). Then **sign in first yourself**: the first person to sign in to an empty database becomes the manager.
   - To sign in the first time, tap **Forgot Password → New staff**, enter your email and choose a password.
   - Confirm your email.
   - Sign in.

**Adding staff.**
1. The manager adds them under **Admin Dashboard → Staff**, using their work email.
2. The staff member opens the app, taps **Forgot Password → New staff**, and creates their own password.

Only emails on the staff list can create an account.

**What the database enforces**, so even a modified app can't get round it:
- Staff can't see other people's support chats or personal documents.
- Staff can't edit sites, rotas, documents or other staff.
- Staff can't make themselves a manager or change their pay rate.
- Staff can't approve their own leave or incidents.
- Staff can only accept open shifts or release their own.
- Staff can't change a clock-in once it's finished, or backdate one.
- Deactivated staff lose access immediately.

**Offline.** Clock-ins, forms and messages made with no signal are kept on the phone and sent automatically when the connection returns. Signing out removes the company's data from the phone.

**Moving from demo mode.** Demo data stays on the phone and isn't uploaded. Admins can use **Reports → Backup** in demo mode and **Restore** in shared mode to bring it across.

## Run locally

```bash
cd staff-app
python3 -m http.server 8080
# open http://localhost:8080
```

Tests: `node --test supabase/functions/vwg-push/message_alert.test.mjs supabase/functions/vwg-push/sos_alert.test.mjs`
(push rules), and `python tests/test_b32.py http://localhost:8080/ <screenshot folder>` (Playwright for Python;
SOS, finder and recce in demo mode and against a mocked database, with OpenStreetMap services mocked).
Build 33: `node --test supabase/functions/vwg-routes/routes_core.test.mjs` and `python tests/test_b33.py
http://localhost:8080/ <screenshot folder>` (made-up Google answers, no key). `tests/routes_proxy.mjs` tries real
Google answers on this computer only.

## Phone alerts (managers)

**My Profile → Phone alerts → Turn on alerts on this device** sends VWG Intel alerts (serious items
from the watched intel groups, marked UNVERIFIED) and the daily brief straight to that phone or computer.
On iPhone it only works from the Home Screen copy of the app (Share → Add to Home Screen, iOS 16.4+).

**Intel Briefs** (side menu, managers only) lists the daily VWG Intel brief PDFs. VWG Intel uploads
each one at 07:00 through the `vwg-brief` function into the private storage bucket `briefs`; the app
opens them with a 10-minute signed link and the "brief ready" alert opens this page. Kept 30 days.

How it works: the device's push subscription is saved in `push_subscriptions` (each person sees only
their own devices; managers only for now). The Supabase Edge Function `vwg-push`
(`supabase/functions/vwg-push`) encrypts each alert for each device (Web Push, RFC 8291), so the push
service in between only carries ciphertext. VWG Intel calls it with a sender secret; a signed-in manager
can send only a test to their own devices. The sending keys are in the database schema `private`
(not reachable through the API) and are never in this repository. Database setup: `supabase/push.sql`.
