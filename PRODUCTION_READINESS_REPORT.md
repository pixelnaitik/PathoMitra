# PathoMitra: production readiness for a small pathology lab

Review date: 29 December 2026. Intended use: an independently operated lab, or up to three small locations. This is a source-code and architecture review, informed by the previous upgrade validation. It is not clinical validation, a penetration test, accreditation, or proof of device compatibility. No production data was examined. This review changes no application behavior.

## 1. Recommendation

Develop this as a dependable offline lab register with safe report issuance, recoverable records and simple collections accounting. The present app has a useful foundation, but I would not deploy the newly upgraded build with real patient records until the release blockers below are resolved and a supervised pilot passes.

Start with one authoritative Windows workstation per lab. Android can be an alternative primary device, but it is not currently a synchronized companion. For two or three independent locations, keep their data explicitly separate until a real branch exchange or synchronization workflow exists. Copying backup files between active devices is not synchronization.

The most valuable investment is preventing a wrong report, a lost database or an unexplained cash balance. More charts and visual customization come after those.

## 2. Existing strengths worth keeping

- Offline operation suits unreliable connectivity. Android and Windows use encrypted databases with platform-managed credentials.
- Backup files can be passphrase-encrypted; the UI defaults toward sealing. Restore writes use transactions on native and desktop stores.
- Reports have drafts, issuance rules, required amendment reasons and prior-version snapshots. Invalid stored statuses are normalized to reviewable drafts.
- Invoice line prices and referral rates are copied into invoices instead of being recalculated from current tariffs.
- Billing supports pending, partial, paid and void states, and multiple payment mode labels.
- Keyboard entry, custom tests, reference ranges, calculations, PDF generation and preprinted stationery support address real counter and bench work.
- The upgrade checks passed 799 tests, coverage gates, TypeScript, lint, web and marketing builds, desktop bundling and Android asset sync. These are valuable regression checks, but do not validate the clinical content or replace installed-device testing.

## 3. Release blockers and high-priority fixes

### P0: Protect issued reports and financial records from routine deletion

Evidence: `src/lib/cascades.ts:17` deletes a report, its notes, amendment versions and linked invoices. The patient cascade at line 35 deletes the corresponding clinical and financial history. These functions are connected to patient/report screens.

Replace normal Delete actions with Archive patient, Cancel order, Void invoice and Withdraw/supersede report. Require a reason and record actor/time. Hide archived items from routine queues while allowing deliberate retrieval. Keep permanent erasure in a separate owner workflow governed by the lab's retention policy. Do not invent a universal retention period: the applicable record, laboratory and jurisdiction matter.

Acceptance: withdrawing a report must not destroy the original issued version or its related bill; an owner can reconstruct what happened and why. If historical backups still contain an erased record, explain the backup retention behavior rather than claiming it was erased everywhere.

### P0: Restore must not silently roll the lab backwards

Evidence: `src/lib/backup.ts:372` restores by setting each matching ID to the backup value. The confirmation in `DataBackupPanel.tsx` correctly warns that older backup data replaces newer data. The code is atomic on supported stores, but atomicity does not prevent stale replacement. Backups read collections sequentially, so a consistent snapshot across concurrent clinical writes also needs validation.

Add a preview showing source lab/device, backup date, schema version, record counts, missing dependencies and conflicts. Default to skipping newer live records. Offer explicit recovery-to-a-new-database separately from merging. Take a recovery snapshot before restoring, validate entity fields and cross-record relationships, and keep a restore log. Specify what happens to settings, prices, notification state and records deleted since the backup.

Acceptance: restore yesterday's file after creating today's report; the app preserves today's report and does not replace a newer amendment without explicit resolution. A corrupt or incompatible file causes no partial changes. Test both Android-to-Windows and Windows-to-Android recovery on synthetic data.

### P0: Freeze the clinical meaning of an issued report

Evidence: `ReportsPage.tsx:690` supplies current patient data and current settings to the report builder. `report-pdf.ts` resolves units, methods and ranges through the current catalogue. `ReportSchema` stores results and selected test names, but does not define an issued demographic/range/template snapshot.

On issuance store patient identifiers and demographics as used for that report, specimen details, test codes/names, results, units, method, resolved reference intervals, relevant calculation version, lab identity and approving professional. Keep an immutable issued PDF or immutable rendering payload with the required assets. Reprints should come from that issued record; changing the current catalogue must not rewrite old reports.

Acceptance: issue a report, then change the patient's age/name, a test unit/range, lab settings and letterhead. The original reprint remains the issued report; any clinical correction creates a deliberate new version. Decide explicitly whether a changed printer template is a new presentation or an exact-copy reprint.

### P0: Correct report status and change detection

Evidence: `report-status.ts:38` treats any final report above version 1 as Amended. `planReportWrite` increments versions during draft edits and draft-to-final promotion. Therefore an ordinary edited draft can appear amended on first issuance. `isReportContentChanged` compares selected tests and string-converted results, omitting other content such as patient linkage/name and signer. Object-valued results also need a defined comparison strategy.

Separate draft revision from issued clinical revision. Store `issuedAt`, `issuedBy`, an issued revision number and explicit amendment metadata. Define which identity, specimen and result changes require an amendment. Use stable typed clinical values instead of relying on string conversion of arbitrary objects.

Acceptance: ten draft saves followed by first issuance display Issued, revision 1. A later clinical change requires a reason and produces revision 2 with the correct previous version retained. Identity corrections cannot silently bypass the clinical revision rules.

### P0: Make missing and unverified clinical information explicit

Evidence: the report workflow deliberately permits blank selected results, and the PDF can print blank result cells. The reference resolver exposes `unverifiedForPatient`, but `report-pdf.ts` deliberately omits that caveat from paper. These are existing product decisions, not newly introduced defects.

Preserve legitimate partial reporting. Introduce per-test states: Pending, Performed, Not performed, Cancelled, Referred out, Sample unsuitable. Distinguish a preliminary/partial release from a completed report. Print a clear status for unfinished tests and expected follow-up where appropriate. Avoid filling missing results with zero or a normal value.

Have the lab's qualified lead approve its active tests, methods, units, calculation rules and demographic reference intervals. If there is no valid interval for this patient, require review and use a lab-approved representation rather than silently presenting a fallback as authoritative. Do not add generic critical thresholds without that approval.

Acceptance: a partially completed panel is useful and clearly labelled; an unsuitable demographic range is visible to the reviewer; no invented result is needed to issue a legitimate partial report.

### P0: Fix age handling before pediatric use

Evidence: `models.ts:227` parses age as an integer and converts invalid/blank input to zero; `ageAsNumber` uses integer parsing. The current model does not distinguish days, months, years or unknown age.

Store date of birth when known, or age value plus unit and an estimated/unknown flag. Capture age as of collection or encounter, not as a permanent current age. Validate rather than silently coercing invalid data to an infant age. Adapt interval matching and report labels accordingly.

Acceptance: 12 days, 8 months, 12 years and unknown age remain distinct through registration, backup, reporting and later reprint. Clinical validation must cover the interval selection behavior.

### P0: Prove recovery and installed-release behavior

The upgraded Android project configures successfully, but APK compilation was blocked by the missing Android SDK. A desktop JavaScript bundle also does not establish that the packaged Electron SQLite/keyring modules work with its new runtime.

Build Android debug and release variants with SDK 37 and the actual supported Java toolchain. Test the release shrinker, SQLCipher, secure storage, biometrics, document sharing, PDF viewing and printing. Build a signed Windows installer, launch it under a normal Windows account, test native modules and print to the lab's real printer. Test upgrades over an older installed app containing synthetic historical data.

Prove uninstall/reinstall, power interruption, low storage, wrong backup passphrase, lost device recovery and failed-update handling. Preserve app identity and signing keys. Release support/privacy identity is absent in this checkout and must be configured. Keep the current package guards enabled. Remaining npm audit findings in upstream packaging dependencies need a documented resolution or release decision; latest stable is not the same as vulnerability-free.

## 4. Daily workflows to add or improve

### A. Separate patient, visit/order and specimen

The current patient model carries test selections, and the core entity list does not define a first-class order/specimen workflow. A returning patient's identity should not become the work order for every visit.

Use a small model: Patient → Visit/order → Specimen → Ordered tests → Report versions, with invoices/payments linked to the visit. Add stable IDs, location ID and readable accession numbers. Do not make a phone number unique: families share numbers and some patients have none.

For collection capture tube/specimen type, collection time, collected by, received time, received by, urgent/routine, rejection reason and recollection state. A compact barcode/label with two identifiers prevents more mistakes than a large dashboard. Support manual label entry when no scanner is available.

The WHO laboratory quality workflow covers collection/receipt, testing, authorization/reporting and archiving. Use this sequence to design the app's queue, rather than exposing database entities as unrelated screens. Source: https://extranet.who.int/lqsi/content/quality-management

### B. Give each staff member an identity

Evidence: `AuthContext.tsx` uses a fixed `local-admin` and returns admin for the unlocked account. Existing guest/staff/admin checks are not a complete multi-staff permission system.

Start with Owner, Reception, Technician and Authorized reviewer. One person can hold multiple roles in a very small lab. Registration/payment work should not automatically grant report authorization, restore, bulk export or destructive administration. Use quick operator switching with separate credentials and durable actor IDs. Enforce the permitted operations at the trusted application/repository boundary, not just by hiding a React button.

Record clinically and financially significant events: issue/amend/withdraw, payment/refund/void, demographic correction, catalogue/range changes, restore and bulk export. Avoid treating a freely editable display name as proof of individual authorship. This audit trail is operational accountability; do not claim it is immutable against a database administrator.

### C. Add a review queue and critical-result communication log

Provide Entered → Awaiting review → Issued, with reviewer identity and time. For a single qualified operator, allow self-review transparently. Do not automatically attach a pathologist's signature image to work they did not review.

Distinguish abnormal H/L flags from lab-approved critical alerts. For critical results capture repeat-check status when required by the lab's SOP, whom staff contacted, time, outcome/read-back and unresolved follow-up. A closed communication log matters more than an easily dismissed red banner. Initial reminders can remain local and manual.

WHO provides procedures for sample labeling and critical-result reporting that labs must adapt to their setting: https://www.who.int/publications/m/item/laboratory-quality-manual

### D. Reconcile balances and collections

Evidence: `PatientSchema.dueAmount` is an editable ledger note independent of invoices. That separation is documented, but can give the counter two different answers to what is owed.

Make invoice/payment allocations the authority for current dues. Keep pre-app debt as a separately labelled Opening balance with dated adjustments. Show invoice balance, opening balance and total distinctly. Add a payment-event ledger with amount, mode, timestamp, operator, receipt number, optional reference and reversal link. Existing payment modes and partial-payment support should be extended, not duplicated.

Offer a daily closing screen: cash collected, UPI recorded, card/bank, refunds, discounts, credit given, outstanding and unexplained difference. Recording UPI is not confirmation from the bank; show that distinction. Refunds and discounts require reasons. Consult the lab's accountant about receipt numbering, taxes and retention rather than automatically applying a generic tax rule.

### E. Make recovery a routine the owner can complete

Keep encrypted backups and manual sharing. Add a visible last-successful-backup time, a separately recorded last-off-device-copy time and a restore-test record. A file stored beside the database is useful for some errors but does not survive device loss.

An owner-approved automatic encrypted local backup can help, but current `SECURITY.md` explicitly forbids automatic backups: change the product policy and disclosure before implementing it. Cloud transmission must remain a separately enabled choice. Plan encrypted external copies, passphrase custody and rotation with the owner; never imply a reminder proves a copy exists elsewhere.

Suggested pilot target: at most one workday of lost data and recovery within half a working day. These are proposed business targets; the owner should approve or tighten them. Demonstrate recovery onto a spare device.

## 5. Useful small-lab features, in priority order

| Feature | Practical scope | Priority |
|---|---|---|
| Today's work queue | Collected, pending, review, ready, delivered; urgent and overdue filters | First |
| Fast repeat visits | Find by ID/name/phone, confirm two identifiers, create new order | First |
| Configurable test profiles | Lab-approved bundles, prices and specimen requirements; editable before saving | First |
| Sample labels and rejection register | Accession, patient identifier, specimen and collection time; barcode optional | First |
| Report delivery register | Printed/collected/shared, recipient and time; don't confuse share-sheet launch with delivery | First |
| Patient history | Chronological reports and cautious like-for-like trends | Next |
| Outsourced-test register | Partner lab, dispatch, expected return, source report and follow-up | Next |
| Home collection diary | Address, phone, time slot, collector and collection status; no route optimizer required | Next |
| Simple quality register | Control lot/expiry, daily checks, equipment maintenance and corrective action | Next |
| Essential consumables | Reagent/tube stock, lot, expiry and low-stock alerts; manual issue/receipt first | Later |
| Analyzer import | One validated CSV format for the actual installed instrument before broad integration | Later |
| Hindi/local-language assistance | Registration labels/help and collection instructions; clinically approved report vocabulary | Later |

For trends, use compatible test methods and units and show changes explicitly. Do not compare unrelated methods as if they were interchangeable. Analyzer import needs patient/specimen matching, unit mapping, duplicate detection and review before release. Unmapped records belong in a review queue, never in an automatic final report.

## 6. What to remove, hide or defer

- Remove ordinary hard-delete controls for issued reports and financial history; replace with traceable states.
- Remove misleading implied assurances: a typed operator name is not a verifiable digital signature, stored results are not independently clinically validated, and software does not confer laboratory accreditation.
- Keep referring-doctor attribution, but hide or defer commission calculations pending qualified review. The repository itself notes professional-conduct concerns in `referrals.ts`. Do not build incentives around referral payments as the default small-lab workflow.
- Keep marketing and sales content out of the installed operational console. The separate promotional website can carry it.
- Defer AI diagnosis, automatic treatment suggestions, a patient portal, public report-verification QR service, live WhatsApp automation and a broad hospital/ERP system. Each adds meaningful clinical, operational or privacy scope without fixing the current record-safety gaps.
- Hide advanced report design settings from ordinary staff. Offer two or three approved templates, consistent patient identity on every page and a minimum readable type size.
- Remove stale Firestore/security comments after verifying what they describe. `models.ts` still refers to Firestore rules despite the local architecture. README build-version and backup descriptions also need reconciliation. Documentation should describe current guarantees and platform differences.

## 7. One to three locations: choose an explicit operating model

**Independent locations:** separate local databases, visible branch names/codes, separate accessions and daily closes. Export a dated management summary when needed. This is the lowest-complexity first release. Imported summaries must not appear to be a live consolidated ledger.

**Collection centres serving one testing lab:** define which location owns registration/payment, transport, receipt, testing and release. A transfer package needs immutable specimen/order IDs, origin, manifest, receipt acknowledgment and duplicate detection. Do not implement transfers by merging arbitrary full backups.

**Reception and bench simultaneously using different devices:** local network service or proper synchronization is a separate capability. Select one record authority and implement authenticated access, concurrency/version checks, interrupted-connection behavior and backups. A shared network-folder SQLite file is not an adequate substitute. LAN/internet features also require revisiting the deliberately no-network native architecture and disclosures.

Avoid building full bidirectional multi-branch offline sync in the first release. Conflicting payments and amended reports are harder to reconcile than a basic patient list. Add it only after a pilot proves the business need.

## 8. Performance, maintainability and operations

`desktopRepository.ts:95` serializes an entire collection for a write; queries materialize collection data and filter in the renderer. This can work initially, but test with realistic accumulated history rather than today's small demo. As an illustrative workload, 30 visits/day over 300 working days means 9,000 visits/year before counting individual tests, invoices and revisions.

Move desktop persistence toward per-record SQL statements and indexed lookup of patient/accession/date/status when measurements justify it. Add explicit schema versions, migration records, pre-upgrade recovery and compatibility checks. Maintain the repository abstraction and existing transaction semantics.

Measure startup, registration, search, save, report generation and backup on the actual low-spec PC/tablet. Agree useful targets with staff: e.g. ordinary searches around one second and clear save feedback without repeated clicking. These are proposed acceptance targets, not measured performance claims.

Add installed end-to-end journeys, not only component tests. Test counter-to-report-to-payment-to-backup-to-restore. Add restart tests, recovery tests, print/PDF fixtures and incremental upgrade fixtures. Keep tests synthetic. Use a release freeze after the major dependency migration and require a changelog, known issues and support contact for each deployed version.

Windows session handling needs native lock/suspend events: `session-lock.ts` explicitly documents that desktop relies on an idle timer and lacks a main-process powerMonitor event channel. Preserve the convenient grace period for routine PDF/share operations, while locking reliably for operating-system lock and suspend. Keep a privacy curtain and redact patient information from notification previews and exported diagnostics.

## 9. Clinical governance and privacy preparation

Assuming this is for India, have the owner obtain advice about the lab's actual registration, professional authorization, reporting, retention, patient notices and data handling. Requirements vary by state, service and organizational setup. Offline storage does not remove responsibilities for backups, printing, sharing or staff access.

The DPDP Rules 2025 have phased commencement; check the provisions applicable at launch rather than copying a generic claim of compliance. Official notification: https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf

NABL medical laboratory accreditation concerns laboratory quality and competence under ISO 15189. Installing this app does not award it. Configure accreditation statements only for the lab's actual, current scope and status. Source: https://nabl-india.org/medical-testing-laboratories-iso-15189/

Create short SOPs for registration/identity checks, sample rejection/recollection, result entry/review, critical communication, report correction, payment reversal, backup/restore, staff exit and device loss. The app should support those procedures with prompts and records, while the qualified lab lead owns clinical decisions.

## 10. Delivery plan and go-live gate

**Stage 1 — Stabilize:** correct deletion, restore, report snapshots/status, demographic handling and clinical missing-data display. Complete signed installed builds and test upgrading historical synthetic records. Do not add optional integrations during this stage.

**Stage 2 — Run one real workflow safely:** add order/specimen identity, review/issue attribution, collections reconciliation, backup reminders and recovery instructions. Pilot with one lab and its real staff/printers, initially using synthetic records and then a controlled process approved by the lab owner. Keep the existing official process available during validation.

**Stage 3 — Improve convenience:** add work queue shortcuts, labels, outsourced tests, collection diary, history and quality registers based on the pilot's actual delays and errors.

**Stage 4 — Connect locations only if required:** choose independent summary exchange, controlled collection-centre transfers or authenticated shared access. Budget and validate this as its own project.

Go live only when the lab can demonstrate: correct two-identifier matching; correct approved units/ranges and partial-report labels; authorized issuance and traceable corrections; original reprints after settings changes; reconciled daily money; recovery on a spare device; successful installed upgrade; release printing/sharing and native modules; documented support and privacy contacts; and staff completion of a short operational checklist.

The recommended first commercial scope is a reliable registration-to-specimen-to-report workflow, clear payment balances, recoverable records and accountable local staff access. That is a useful product for a small lab without requiring enterprise infrastructure.
