# 11 — Mobile (Phone) Strategy: Web PWA First, Native Ready

## 1. Phase 1 — First-Class Installable PWA (v1 Launch)
The web app is engineered from day one to feel like a native phone app on **iOS (Safari 16.4+)** and **Android (Chrome/Edge/Firefox)**:
- **Dynamic PWA Manifest (`/manifest.webmanifest`):** Reads your custom Brand Name, Accent Color, and uploaded App Icons so installing it on a phone shows *your* brand icon and splash screen.
- **Service Worker (`sw.js`):**
  - Caches app shell & static assets for instant cold opens.
  - Handles **Web Push notifications** (`push` + `notificationclick` deep-linking straight to the email, event, or daily digest).
  - Displays unread **App Badge** count (`navigator.setAppBadge`) on supported devices.
  - **Offline Resilience:** Read recently cached emails, calendar events, notes, and starred RSS articles offline; queue new note edits & draft emails in IndexedDB and sync automatically on reconnect.
- **Mobile Ergonomics:**
  - Safe-area insets (`env(safe-area-inset-bottom/top)`) for notched phones.
  - 44px minimum tap targets, pull-to-refresh, swipe actions, and bottom sheet drawers instead of tiny desktop modals.

## 2. Phase 2 — Native iOS & Android App (v2)
Because every feature is backed by the clean `/api/v1` REST API + `/api/ws` WebSocket:
- **Recommended Path:** Wrap the mobile web app with **Capacitor** (or build a dedicated **React Native / Expo** client) sharing the exact same `/api/v1` endpoints.
- **Adds over PWA:**
  - App Store / Play Store distribution (or TestFlight / APK sideloading).
  - Native **APNs (iOS)** and **FCM (Android)** push notifications (even without Safari Home Screen install).
  - Native OS Share Sheet ("Share link to Notes / RSS" or "Share file to Email").
  - Biometric unlock (Face ID / Touch ID) and QR-code quick server pairing (`workgrid://pair?...`).
