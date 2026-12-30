# Releasing PathoMitra

The version in `package.json` sets the displayed version in both apps. Android has a separate increasing installation code. Keep the same app ID and Android release key for in-place updates. Test the Windows version reset on a separate PC with a copy of historical records before distributing to an existing lab.

## Prepare the release

- Set the GitHub Actions variables `VITE_SUPPORT_EMAIL` and `VITE_PRIVACY_URL` to the monitored support address and published privacy page. For a local build use `.env`.
- Set the Android secrets `KEYSTORE_BASE64`, `KEYSTORE_KEY_ALIAS`, `KEYSTORE_KEY_PASSWORD`, and `KEYSTORE_STORE_PASSWORD`. Store the release key and its passphrase securely outside the project and keep a recoverable copy. Losing the key can prevent users from updating.
- Set the Windows signing secrets `CSC_LINK` and `CSC_KEY_PASSWORD` if you have a trusted code-signing certificate.
- Run `npm ci`, `npm run lint:ci`, and `npm run test:coverage`. Tag the checked release with the matching version, such as `v1.0.0`. The release workflow prepares a draft with Android packages, a Windows MSI, and checksums. Review the draft before publishing.

## Installed-app checks

Use fictional records to test a fresh install and an upgrade from your previous release on both platforms. Register a patient, enter and issue results, print a report, record delivery, issue and settle a bill, and make an encrypted backup. On a spare device, open the backup and check the totals and the report reprint. Try a wrong passphrase and a backup with records that already exist on the target. Check the clinic's actual printer, phone sharing, device lock, and re-entry before working with patient data.

The software is designed for one independent lab and one primary data device. Separate installations have independent data.
