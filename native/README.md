# VWG Staff: native app (Capacitor)

The installable phone app. It bundles the web app in `../staff-app` (copied into `www/` at build time) and adds
background location for **Share live location**: while a share is on, Android runs a location service with a
notification ("VWG Staff is sharing your live location", with the end time), so positions keep coming with the
screen locked. Nothing else differs from the web app; in a browser the same code runs exactly as before.

- App id `com.vanwyngaardtglobal.staff`, name **VWG Staff**, Capacitor 9.
- Plugin: [`@capgo/background-geolocation`](https://github.com/Cap-go/capacitor-background-geolocation) (free,
  open source, MPL-2.0). Android: foreground service of type `location`; no `ACCESS_BACKGROUND_LOCATION`
  ("Allow all the time" is not needed, and not asked for: "While using the app" is enough because the service is
  started from the screen and shows a notification).
- `android.useLegacyBridge: true` (plugin requirement: keeps updates reaching the app after 5 min in the background).
- While the app is in the background, database requests go through Capacitor's native HTTP (see
  `nativeAwareFetch` in `app.js`), and every new live position is sent at once.

## Build an Android debug APK (Windows)

```
cd native
npm install
npm run sync                 # copies ../staff-app into www/ and into the Android project
cd android
gradlew.bat assembleDebug    # needs JDK 21 (JAVA_HOME) and the Android SDK (local.properties)
```

The APK is `android/app/build/outputs/apk/debug/app-debug.apk`. Run `npm run sync` again after every change to
`../staff-app` (bump the build number there as usual), then rebuild.

A Play Store release needs a signed release build (`gradlew bundleRelease` with an upload key kept outside the
repo) and Google Play's location permission declaration for a foreground service.

## iPhone (later)

The `ios/` project is here, but iOS builds need a Mac with Xcode (or a cloud Mac build) and an Apple Developer
account. On the Mac: `cd native && npm install && npm run sync:ios && npx cap open ios`. `Info.plist` already has
the location texts and the `location` background mode.
