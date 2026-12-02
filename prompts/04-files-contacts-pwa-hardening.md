# Prompt 04 — Files, Contacts, Mobile PWA Polish, Backups & Security Hardening

Copy and paste into your coding agent after Phase 3 passes:

```text
Read docs/09-files-contacts.md, docs/11-mobile.md, docs/13-security.md, docs/14-deployment.md, and docs/15-roadmap.md.
Implement Phase 4 (Files, Contacts, Mobile PWA Polish & Production Hardening) inside `/jarvis/ccsecosys/gsystem`:

1. Implement Files (Drive):
   - Managed folders & chunked resumable file uploads under `/data/blobs/drive/`, inline previews (images, PDF, audio, video, Markdown/code), 30-day Trash, per-user quotas, Email Attachments virtual view.
   - Public share links (`/s/<token>`) with optional expiry and Argon2id password protection.
   - Optional `MOUNTED_DIR` host-folder browser (`MOUNTED_DIR_MODE=ro|rw`) with strict `fs.realpathSync` containment checks, integrated directly into the Mail Composer attachment picker so server files can be attached without double-uploading.
2. Implement Contacts:
   - Contact list, search, edit, block-sender integration, recent-email history per contact, and vCard (`.vcf`) + Google CSV import/export.
3. Mobile PWA Polish:
   - Complete `sw.js` (app-shell caching, offline reading for recent mail/events/notes/starred RSS, offline mutation queue for notes/drafts, `navigator.setAppBadge` unread count).
   - Verify mobile ergonomics: bottom tab bar, safe-area insets, 44px tap targets, pull-to-refresh, swipe gestures on Mail and RSS lists.
4. Backups & Security Verification:
   - Automated daily SQLite `.backup()` + blob manifest archive in `/data/backups/`, plus Admin UI Backup/Download/Restore with confirmation step-up.
   - Add an end-to-end verification suite testing: clean boot, path-traversal attempts on `MOUNTED_DIR` & blob keys, CSRF/Origin checks, XSS payloads in Mail/Notes/RSS, SSRF blocks, and full backup -> wipe -> restore round-trip.
   - Add GitHub Actions workflow to run lint, tests, `npm audit`, and build multi-arch `linux/amd64` + `linux/arm64` Docker images.
```
