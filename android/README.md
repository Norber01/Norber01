# Android app (APK)

The Android app is a thin wrapper around the web app at
`https://norber01.github.io/Norber01/poultry-tracker/`. It is a Trusted Web Activity built with
[Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap), so it opens the live site in Chrome without the browser bars.
Changes merged into `main` show up in the app by themselves. The APK only needs rebuilding to change the app's
name, icon, ID or version.

| | |
|---|---|
| App ID | `io.github.norber01.poultry` (can never change) |
| Signing key | `poultry-tracker.keystore`, alias `poultry`, kept by the owner and **never committed** |
| Key fingerprint (SHA-256) | `14:C6:3B:9B:96:95:3A:FB:82:05:58:72:56:97:0D:7B:86:5E:35:2A:B3:BF:D5:31:C2:59:73:AE:38:B2:FD:F4` |
| Needs | Android 7.0 or newer, with Chrome installed |

## Full screen (no address bar)

Android only hides the address bar after checking a proof file at
`https://norber01.github.io/.well-known/assetlinks.json`. That address belongs to a separate GitHub repo named
`norber01.github.io`. Copy the contents of [`well-known-site/`](well-known-site) into it
(including `.nojekyll`, which stops GitHub Pages hiding the `.well-known` folder).

If the app is later published on the Play Store with Play App Signing, add Play's app-signing fingerprint
(Play Console → Setup → App signing) to `assetlinks.json` too.

## Rebuilding

1. Put `poultry-tracker.keystore` next to `twa-manifest.json`.
2. Raise `appVersionCode` (by 1) and `appVersionName` in `twa-manifest.json`.
3. Run `bubblewrap update` and then `bubblewrap build`, typing the key password when asked.
   Bubblewrap needs JDK 17 and the Android SDK, and the app needs `minSdkVersion` 24 or higher.

Always sign with the **same key**. An APK signed with a different key can't update the installed app.

## Store listing

[`store-listing/`](store-listing) holds the app's description, screenshots, icon and banner, and the notes for store
reviewers ([LISTING.md](store-listing/LISTING.md)). The privacy policy is at
`https://norber01.github.io/Norber01/poultry-tracker/privacy.html` ([source](../poultry-tracker/privacy.html)).
