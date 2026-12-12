/* Copyright (c) 2026 Jack van Wyngaardt. All rights reserved.
 * Proprietary and confidential. Licensed to Van Wyngaardt Global Ltd. See LICENSE.txt. */
// VWG Staff: company settings. Edit this file; you don't need to touch app.js.
window.VWG_CONFIG = {
  company: 'Van Wyngaardt Global',
  shortName: 'VWG Staff',
  domain: 'vanwyngaardtglobal.com',   // used by "Log In with Domain"
  region: 'UK',                       // shown after the version number in the menu
  currency: '£',

  // Support screen and help texts
  supportPhone: '+44 7487 707580',    // main support line
  supportPhoneOoh: '',                // optional separate evenings & weekends line
  supportEmail: 'info@vanwyngaardtglobal.com',
  emergencyPhone: '999',

  welfareMinutes: 60,                 // how often lone workers must do a welfare check
  siteRadiusMetres: 200,              // clock on/off further than this from a site is flagged (each site can override)
  startPage: 'shifts',                // first screen after signing in
  loginBackground: '',                // optional photo behind the sign-in screen, e.g. 'login-bg.jpg'

  // Shared database (Supabase). Leave both empty to run on this device only, with demo data.
  // Supabase dashboard > Project Settings > API: the "Project URL" and a publishable (or legacy anon) key.
  // Never put the service_role / secret key here.
  supabaseUrl: 'https://surarxooallaxdmrndma.supabase.co',
  supabaseAnonKey: 'sb_publishable_prAUY0c4axInxhEyLidx7g_QSepylfc', // publishable key: safe to be public

  // Phone alerts (Web Push): public VAPID key. Public by design; the private half is only in the database.
  pushPublicKey: 'BLB-YoyRRhF9LOiYrsLtuA_RBdPaORergSsKpvVZCw_Q3G1zRruBiZZQkMzJwlC20c_VvUTgxm8TLWf7dhbOixA',

  // Live traffic routes (build 33). Empty = off: the app shows typical times on the OpenStreetMap map.
  // A browser key for the Maps JavaScript API only. It is visible to anyone, so restrict it in Google Cloud to
  // this website (https://007greyman.github.io/*) and to that one API. The Routes API key is a different key and
  // never goes here: it is the secret GOOGLE_ROUTES_KEY of the vwg-routes Supabase function.
  googleMapsKey: '',
};
