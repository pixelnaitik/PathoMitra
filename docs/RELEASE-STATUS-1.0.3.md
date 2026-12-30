# PathoMitra 1.0.3 pilot verification

This release serves one independent lab on one primary data device. Individual staff access and shared databases are outside this release.

## Report safety

Issuing or amending requires a separate patient and report review. The screen shows the patient name and ID and calls out missing results and unverified intervals. Missing values can be issued as Not reported after review. Newly issued reports freeze the patient and test context. Plain pad PDFs print the status in the printable area and identify continuation pages. Verify the approved ranges, signatory, and report placement on the lab's own letterhead before using it for patient work.

## Recovery

A recovery preview checks links to patients, reports, and original report settings. The check runs again inside the write transaction. Recovery adds missing IDs and preserves existing matches. On a populated device, the recovery screen asks for a passphrase for a separate encrypted recovery copy before applying changes. Keep a copy away from the primary device and complete a restore drill on spare hardware.

## Daily billing close

Open Bills, select the local date, and choose Calculate close. The view lists recorded receipts, refunds, and net collections by payment method, including payments on bills raised on earlier dates. It shows current outstanding invoices separately from patient opening balances. Older receipts without individual transaction history are flagged and excluded from daily totals because split payments and earlier payment dates cannot be reconstructed.

To refund a paid amount, open the bill and use Record refund. Enter the method and reason. A bill with money still collected cannot be cancelled until that amount is returned and recorded. A refund records what the operator did in the ledger. The app does not send funds. Daily close is a reconciliation view and does not lock a date against future entries.

## Testing

- 817 automated tests passed.
- An isolated browser checked report approval and cancellation, frozen report settings, split cash and UPI receipts, a refund, blocked cancellation, and recovery with incorrect and correct passphrases. It verified that recovery preserved newer matching records.
- The signed APK passed signature and alignment checks, installed on an Android emulator, and opened Settings and the report preview. The Windows app reopened a synthetic encrypted record after restart. Windows Installer extracted an identical app payload from the unsigned MSI.
- Real printer and physical Android tests, historical upgrade tests, and a spare-device recovery drill remain part of lab acceptance.
