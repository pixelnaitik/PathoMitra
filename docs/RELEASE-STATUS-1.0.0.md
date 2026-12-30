# PathoMitra 1.0.0 readiness status

This release candidate is intended for a trial in one independent lab. Use fictional data for the trial until the lab has completed its checks.

| Area | What the candidate includes |
| --- | --- |
| Patient records | Archive with a reason and keep linked history. Enter age in years, months or days, or leave it unknown. |
| Reports | Draft and delivery filters, versioned amendments, report withdrawal and draft cancellation, delivery notes, and manual critical result contact logging. New issued reports preserve patient details, test metadata and PDF settings. |
| Billing | Bill cancellation keeps the financial record. The routine controls for deleting cancelled bills were removed. |
| Backups | Preview a backup before applying it. Keep matching records on the device. Create a passphrase-protected recovery copy when the device already has records. |
| Distribution | Android release APK and x64 Windows MSI, with release checks and a draft GitHub release workflow. |
| Documentation | Installation and first-day walkthrough with screenshots made using fictional records. |

## Checks completed

- All 812 automated tests passed. Type checking and lint passed within the existing warning limit.
- Browser tests with fictional records verified account creation, patient archiving, and report issuance with the original test and print details saved.
- The signed Android APK passed signature and alignment verification and installed and launched on an Android emulator.
- An isolated Windows Electron run verified account setup and passcode unlock after restarting with the corrected secure storage connection.
- The packaged Windows executable loaded its renderer files, SQLite and the Windows keyring module in a package smoke test. Windows Installer confirmed the MSI product name and version.

## Work remaining from the readiness report

- Individual staff accounts, trusted permission enforcement, and a complete audit history for administrative actions.
- Dedicated partial-result states, verification of legacy report snapshots, and approval enforcement for the full clinical workflow.
- Full reconciliation of the legacy opening balance with invoice collections and refunds.
- Outsourced-test register, home collection diary, and local-language assistance.
- Backup validation of all clinical relationships, a recovery drill on spare devices, and a visible off-device backup log.
- Tests of in-place upgrades with historical data, real lab printers, and cross-device recovery. Verify the lab’s test catalogue, ranges, signatories, reports, and privacy procedures before using real patient data.

The APK uses a newly generated release key. Preserve that key separately from the source code. Android will only accept it as an update to a prior release if the installed app uses the same signing key. The MSI is unsigned because this workspace has no trusted Windows signing certificate. Keep the current installation and encrypted backup until any migration or upgrade is verified.
