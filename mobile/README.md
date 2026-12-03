# WorkGrid Native Mobile Wrapper (Capacitor — iOS & Android)

Wraps your self-hosted WorkGrid instance into native iOS and Android apps with APNs/FCM push notifications, native OS Share Sheet, and `workgrid://pair` QR server pairing.

## Quick Start
```bash
cd mobile
npm install
export WORKGRID_SERVER_URL="https://mail.yourdomain.com"
npx cap add ios
npx cap add android
npx cap sync
npx cap open ios      # Opens Xcode
npx cap open android  # Opens Android Studio
```

## Pairing
In your WorkGrid web UI, generate a pairing QR code via `POST /api/v1/mobile/pair` (requires step-up verification) and scan it from the native app.
