# KSHETRA27 Android / Google Play release

## App identity
- Display name: KSHETRA27
- Android application ID: com.kshetra27.delivery
- Initial version: 1.0.0 (version code 1)
- Runtime: Capacitor 8
- Target SDK: 36 (Android 16), inherited from Capacitor 8

## Build
The GitHub Actions workflow `.github/workflows/android-build.yml` builds:
- A debug APK for device testing
- An unsigned release Android App Bundle (AAB)

Open GitHub → Actions → Build KSHETRA27 Android app → latest successful run → Artifacts.

## Before Google Play submission
1. Test the debug APK on physical Android devices.
2. Create a private upload keystore and keep a secure backup.
3. Add the signing configuration to GitHub Actions using encrypted repository secrets. Never commit the keystore or passwords.
4. Build and verify a signed AAB.
5. Complete the Play Console app record, store listing, privacy policy, data safety, app access instructions, content rating, target audience and testing declarations.
6. Upload the signed AAB to an internal testing track and complete required tester periods / declarations shown by Play Console.
7. Submit for review.

The workflow intentionally does not create or expose a signing key. The release AAB produced before signing is not upload-ready.

## Important
The Android app bundles the current website files. Backend services still require internet access. Email sign-in currently uses the hosted page URL as its magic-link redirect; native deep-link return to the Android app needs to be configured and tested before public release.
