# Changelog

## 1.0.4

- Rebalanced Settings navigation and compacted the profile form.
- Improved avatar selection and showed the Save bar only for unsaved changes.

## 1.0.3

- Added a patient identity and result review step before releasing reports.
- Preserved status and continuation identity on Plain pad reports.
- Blocked recovery when added records depend on missing patients, reports, or original report settings.
- Added dated receipts, reasoned refunds, and a daily billing close by payment method.

## 1.0.2

- Restored floating navigation in narrow layouts and placed Save just above it.
- Replaced the clipped Settings tabs with a section picker in narrow windows.
- Simplified report preview to one Print/Share selector, fit controls, and a PDF action.
- Aligned the Backup and Manage Tests sections and added a social preview image.

## 1.0.1

- Added a shared Settings save bar on Windows and Android.
- Standardized screen headings, list and table spacing, button shapes, and dialog actions.
- Added consistent handling of unsaved settings and improved narrow layouts and touch controls.

## 1.0.0

- Fixed a Windows startup error where the app rejected its own secure storage requests.

- Refocused the release on one independent lab and reset the public version.
- Added patient archiving, report withdrawal, delivery recording, and critical result contact notes.
- Preserved issued report demographics, test context, and prior amendment revisions.
- Added backup recovery previews and kept existing records during recovery.
- Updated the installation guide with desktop and phone screenshots.


All notable changes to this project are documented in this file and are generated automatically from [Conventional Commits](https://www.conventionalcommits.org/) by `npm run release`.

## 2.1.2 (2026-10-11)

First public release of the offline, local-first PathLab OS.

### ✨ Features

- Encrypted on-device clinical database — SQLCipher (AES-256) with the key held in the Android hardware keystore
- Local operator authentication — PBKDF2-hashed passcode, optional biometric / screen-lock unlock, rising lockout, and auto re-lock on background or idle
- Patient, doctor, report, invoice and analytics management with a multi-range calendar and derived Notification Center alerts
- PDF report generation (jsPDF) with four templates, custom tests and profiles, and age/sex reference-range flagging
- Draft → issue workflow with amendment history (`version`, `updatedBy`, `updatedAt`) and the issuing operator printed on the report
- Operator-owned JSON backups and in-app data erase — the app requests no `INTERNET` permission and ships no analytics, ads or crash reporting
- Android build pipeline (Capacitor 8) with release signing from git-ignored files or CI secrets, R8 minification, and asset guards that keep web-deploy artifacts out of the APK

### ⚡ Performance

- Bounded, paginated list reads so a growing lab history never turns a screen into a full table scan
- Cache-first service worker and pre-paint theme bootstrap for the web build

### 🔧 Build & CI

- GitHub Actions: PR checks, Cloudflare Pages deploy with a privacy-site artifact, signed AAB releases with 16 KB page-alignment verification, and AAB/APK build artifacts
- Quality gates: TypeScript strict, ESLint warning ratchet, Vitest coverage gate, husky pre-commit, standard-version releases
