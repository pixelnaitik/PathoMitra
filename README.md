> **PathoMitra at a glance**
> An offline lab workspace for patient registration, reports and billing on Windows and Android.
> Start with the installation and setup sections below. Use fictional records when exploring the app.

# PathoMitra

PathoMitra helps an independent pathology lab register patients, prepare reports, bill for tests, and follow up on payments. It runs on Windows and Android and works without an internet connection for daily lab work.

**Current version 1.0.4** · [Download from GitHub Releases](https://github.com/pixelnaitik/PathoMitra/releases/latest)

## Install

| Device | Download | What to do |
| --- | --- | --- |
| Windows PC (64-bit) | `PathoMitra-1.0.4.msi` | Open the installer and launch PathoMitra from the Start menu. |
| Android phone or tablet (Android 9 or newer) | `PathoMitra-1.0.4.apk` | Open the APK. Android may ask you to allow installation from the app you used to open it. |

Look under **Assets** in the GitHub release. The files appear there once the release maintainer publishes them. If you already use PathoMitra, make an encrypted backup and keep a copy elsewhere before updating. Keep your existing installation and data if your device rejects the update. The version reset can affect Windows upgrades, and Android updates require the original signing key.

If Windows shows **Secure storage unavailable** after installing an earlier 1.0.0 build, close PathoMitra and run the corrected MSI over the existing installation. Open the app under the same Windows account you normally use. Preserve your app data and Credential Manager entries.

## Set up your lab

1. Enter your lab name and create a device passcode.
2. Open **Settings** and check your lab address, report header, and signatory.
3. Confirm your test list, prices, units, and reference intervals with your lab lead before issuing any patient reports.
4. Use fictional patients to check a report printout, a bill, and a backup recovery first.

## A typical day

1. Register the patient in **Patients** and confirm their name and another identifier.
2. Open **Reports**, select the patient, choose the tests, and save the results as a draft.
3. Review the draft, verify the patient name and ID, and confirm that the results are ready to issue. Print or share using the appropriate channel for your lab. Record the recipient and delivery method in the report list. Use **Log critical contact** to document a call or contact attempt.
4. Use **Bills** to issue a bill and record payments. To return money, open the bill and choose **Record refund**. Use **Daily billing close** to review money received and refunded by payment method. If you need to cancel a bill, enter a reason so the record stays in history.
5. Use **Settings → Data & Diagnostics** to make an encrypted backup. Keep a second copy away from the device, with the passphrase stored separately.

## Screenshots

Fictional records are used in the screenshots.

![Report preview and the bottom Save bar in Windows](docs/images/settings-windows.png)

<img src="docs/images/settings-android.png" width="320" alt="Settings, Save, and the floating dock at phone width">

<img src="docs/images/phone-setup.png" width="320" alt="PathoMitra account setup on a phone-sized screen">

## Your records

Choose one device as your main lab record. Each installation keeps its own records and backups. Windows and Android do not automatically share changes. Recovery previews newly recoverable records, keeps matches already on the device, and blocks a restore that would leave a report or bill without a required record.

Archive a patient to clear them from the active register while keeping reports and bills. Close an incorrect report with a reason to retain its history. Record an amendment when correcting an issued report.

For help, contact [PathoMitra support](mailto:pathomitra@healthcarediagnosticscenter.in). Read the [privacy policy](https://pathomitra.pages.dev/privacy).

Developers can find build and release instructions in [the release guide](docs/RELEASING.md).
