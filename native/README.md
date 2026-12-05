# MySocial native push, calling, and screen capture integration

This release adds the server-side native-token registry and delivery adapters. The web app remains usable as before. The Android/iOS Capacitor projects are checked in, and native screen capture is wired into both mobile targets.

## Native project setup

```bash
npm install
npx cap sync
```

Application IDs are fixed to `com.seutengim8.mysocial` on both platforms. Open Android Studio / Xcode to finish signing and build. A browser/PWA alone cannot display the OS-native Telecom/CallKit incoming-call screen.

## Server environment

Keep existing `VAPID_*`, database, session and Cloudinary settings. Add:

- `FIREBASE_SERVICE_ACCOUNT_BASE64`: base64 of the Firebase service-account JSON (server secret; never put it in the app or repository).
- `APNS_KEY_BASE64`: base64 of the Apple `.p8` APNs AuthKey file.
- `APNS_KEY_ID`: Apple key ID.
- `APNS_TEAM_ID`: Apple developer team ID.
- `APNS_PRODUCTION`: `true` for App Store/TestFlight builds; otherwise sandbox.
- `IOS_BUNDLE_ID`: `com.seutengim8.mysocial`.

The backend exposes authenticated `POST /api/native/register` and `POST /api/native/unregister`. Standard native push is sent to registered Android FCM / iOS APNs tokens. Incoming iOS calls use a separately registered PushKit VoIP token (`voipToken`); a normal APNs token is not a substitute. The API currently accepts that token but the PushKit native bridge must be wired in Xcode before iOS VoIP calls can arrive.

## Android completion

1. Create a Firebase project, add Android app ID `com.seutengim8.mysocial`, download `google-services.json` into `android/app/` (do not commit secrets/config if your policy forbids it), and enable Cloud Messaging.
2. The screen-capture foreground-service declarations and permissions are already in `android/app/src/main/AndroidManifest.xml`. For the separate push/call starter, merge only its required entries from `native/android/AndroidManifest-additions.xml`; configure the Google services plugin and Firebase dependency for push as described by Firebase.
3. Implement the full-screen activity and `ConnectionService` against the call signaling API before claiming Telecom integration is complete. The included service file is a registration/notification starter, not a complete Telecom connection implementation.
4. Android 13+ notification permission and Android 14+ full-screen intent restrictions must be handled in the native app. Full-screen intents are subject to OS/user policy.

## iOS completion

1. In Xcode enable Push Notifications, Background Modes (Voice over IP and Remote notifications), and the PushKit/CallKit capabilities required by your distribution profile.
2. Add the `native/ios/MySocialPushKitBridge.swift` implementation to the generated iOS target and connect it to the app lifecycle. Report each PushKit incoming call to CallKit immediately.
3. Register both the regular APNs token (for messages) and PushKit VoIP token (for calls) with `/api/native/register`. Use the authenticated app session to call this endpoint.
4. Set `APNS_PRODUCTION` to match the signed build environment. VoIP pushes must use the `.voip` topic and `apns-push-type: voip`; the backend sets these when a VoIP token is present.

## Important limitation

The Android and iOS Capacitor projects are checked in, with screen capture connected to native capture bridges. The projects are **not signed release builds**, and this work does **not** claim completed Android Telecom / iOS CallKit end-to-end calling. Native app signing, Apple App Group provisioning, Firebase and Apple credentials, and real-device testing are still required for distribution. WebRTC signaling/media also still needs to be connected to native accept/answer/end actions.

## Native screen sharing

The web page uses the registered `MySocialScreenCapture` Capacitor plugin in the checked-in native apps. After OS consent, captured frames become a canvas video track and travel through the existing WebRTC call. The normal website/PWA cannot gain native capture permissions from these files.

### Android

1. The native project and MediaProjection plugin/service are in `android/`. The `MainActivity` registration, required manifest permissions, and foreground service are already wired.
2. Run `npx cap sync android`, open the project in Android Studio, and build/install it on an Android device.
3. Test the OS capture-consent prompt, stop/revoke behavior, and sharing while switching between apps on a real device.

The Android bridge sends downscaled JPEG frames through the Capacitor bridge at a limited frame rate before they enter the existing WebRTC track. This trades resolution/frame rate for compatibility and has not been performance-tested on a device.

For the Android Chrome download button, publish a release-signed APK at `public/downloads/mysocial.apk`. The button is shown in Android Chrome and hidden in the native app and installed PWA. The download page reports when the APK is not uploaded yet. Detecting a separately installed APK while the user remains in Chrome requires Digital Asset Links configured for the release signing certificate.

The mobile install button first uses the browser PWA installation prompt and adds MySocial to the phone's home screen. iPhone Safari shows manual “공유 → 홈 화면에 추가” instructions. The manifest has standalone display mode and 192px/512px icons, and the service worker caches the app shell for install/offline startup.

The `Build Android APK` Actions workflow accepts `server_url` (defaults to `https://themysocialkorea.com`) and packages a debug APK configured to load that HTTPS site. Dispatch it from the Actions tab and download the `mysocial-android-debug` artifact. This debug build is for testing; a stable release signing key is needed for updates and public distribution.

### iOS

Full-device capture requires Apple's ReplayKit Broadcast Upload Extension; in-app `getDisplayMedia` cannot be assumed in a WKWebView.

1. The iOS app target and ReplayKit Upload Extension are already included in `ios/App/App.xcodeproj`; the app group is `group.com.seutengim8.mysocial`.
2. In Xcode, select your Apple developer team and ensure that team has the matching App Group entitlement for both bundle IDs.
3. Build and test the ReplayKit broadcast picker, frame handoff, user cancellation, backgrounding, and stopping on a physical iPhone/iPad.

The Android project compiles with `gradlew assembleDebug` when `ANDROID_HOME` points to an installed SDK. A debug APK is for testing, not distribution; publish a release-signed APK. iOS compilation still requires macOS/Xcode, and both platforms need physical-device validation before distribution.
