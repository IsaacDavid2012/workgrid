# 09 — Files (Drive) & Contacts Specification

## 1. Files (Drive)
- **Managed Storage (`/data/blobs/drive/`):**
  - Folder hierarchy, drag-and-drop resumable chunked uploads (survives mobile/slow network drops), inline previews (images, PDFs, audio, video, Markdown/code), 30-day Trash, per-user storage quota.
  - **Public Share Links:** Toggleable `/s/<token>` download/preview page with optional **expiration date** and **password protection** (Argon2id hashed).
  - **Email Attachments View:** Virtual filter listing every file received or sent as an email attachment, with a direct link back to its email thread.

## 2. Optional Mounted Host Folder (Zero Double-Upload)
- Designed specifically for self-hosters who keep finished projects on the server disk (e.g. `/jarvis/WORK` or `/mnt/projects`):
  - Configured via `MOUNTED_DIR=/mnt/host` and `MOUNTED_DIR_MODE=ro` (read-only default; `rw` opt-in).
  - Strict path-traversal protection (`path.resolve` verified inside `MOUNTED_DIR`, symlinks escaping root rejected).
  - Appears as a **Server Files** tab inside Files and inside the **Email Composer → Attach File** picker so you can attach or share server files directly without re-uploading.

## 3. Contacts
- **Auto-Collection:** Sending or replying to an email automatically adds/updates the contact (name + email) for fast compose autocomplete.
- **Contact Card:** Name, email(s), company, phone, notes, avatar, recent emails with this contact, and a **Block sender** toggle (creates a mailbox block rule).
- **Import & Export:** Standard vCard (`.vcf` 3.0/4.0) and Google Contacts CSV import/export.
