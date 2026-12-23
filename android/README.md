# Kinly Android app

A thin app that opens the live site, so site updates show up without a new APK.
Rebuild only to change the icon, name or permissions.

Build: `KS=/path/kinly.jks KSP=<password> gradle assembleRelease` (needs the Android SDK; `ANDROID_HOME`).
Keep signing with the same key, or phones will refuse to update the installed app.

Updates: after building, copy the APK to `apk/Kinly.apk` and set `apk/version.json` to the new `versionCode`. The app offers the download when its number is lower.
