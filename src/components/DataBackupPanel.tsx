/**
 * Settings → Data & Diagnostics.
 *
 * Two things a local-first clinical app owes its users and had neither of:
 *
 *   1. A way out of the database. Everything lives on one phone, so without an
 *      export the lab's whole history dies with that device. This panel writes a
 *      JSON snapshot into the app's own storage, lists the ones already there,
 *      shares a copy to whatever destination the lab trusts, and merges one back.
 *   2. A way to see what broke. A release APK has no console and must never reach
 *      the network, so failures captured by lib/telemetry.ts now accumulate in an
 *      on-device ring buffer (lib/crash-log.ts) that staff can read, save as a
 *      file for support, or clear.
 *
 * Nothing here transmits anything by itself: every exit from the device — a
 * shared backup, a saved log — is a user action with the system sheet in front of
 * them, because a backup file holds patient data.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bug,
  CheckCircle2,
  DatabaseBackup,
  Lock,
  Download,
  FolderOpen,
  RefreshCw,
  Share2,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  Button,
  Card,
  ConfirmSheet,
  EmptyState,
  SectionTitle,
  StatusPill,
  Switch,
  useToast,
} from './ui';
import {
  countRecords,
  createBackup,
  deleteBackup,
  listBackups,
  previewRestoreByName,
  previewRestoreFromText,
  restoreBackup,
  type RestorePreview,
  shareBackup,
  type BackupSummary,
} from '../lib/backup';
import {
  MIN_BACKUP_PASSPHRASE,
  PassphraseRequiredError,
  validateBackupPassphrase,
} from '../lib/backup-crypto';
import { clearCrashLog, formatCrashLog, readCrashLog, type CrashEntry } from '../lib/crash-log';
import { readSettings, writeSettings } from '../lib/settings';
import { isShell } from '../data';
import { writeAppTextFile, describeSavedLocation } from '../lib/native-files';
import { captureError } from '../lib/telemetry';
import { downloadCsv } from '../lib/export-csv';

type Pending =
  | { kind: 'restore'; file: BackupSummary }
  | { kind: 'delete'; file: BackupSummary }
  | { kind: 'clearLog' }
  | null;

export default function DataBackupPanel() {
  const toast = useToast();
  const [backups, setBackups] = useState<BackupSummary[]>([]);
  const [records, setRecords] = useState<number | null>(null);
  const [crashes, setCrashes] = useState<CrashEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending>(null);
  const [workingFile, setWorkingFile] = useState<string | null>(null);
  /**
   * Whether exported files may be written to shared `Documents` storage. Off by
   * default — see `lib/native-files`. Turning it on is confirm-gated because the
   * files involved carry patient data.
   */
  const [publicExports, setPublicExports] = useState(() => readSettings().allowPublicExports);
  const [confirmingPublicOn, setConfirmingPublicOn] = useState(false);
  /**
   * Whether the next snapshot is sealed with a passphrase. On by default: a
   * readable JSON export of every patient in the lab is the biggest way PHI
   * leaves this app, and it usually leaves through the share sheet.
   */
  const [seal, setSeal] = useState(true);
  const [restorePreview, setRestorePreview] = useState<RestorePreview | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [recoveryPassphrase, setRecoveryPassphrase] = useState('');
  const [recoveryConfirmation, setRecoveryConfirmation] = useState('');
  const [passphraseAgain, setPassphraseAgain] = useState('');
  /**
   * A snapshot that turned out to be sealed while restoring. Holds where the text
   * came from — a file on the device, or bytes from the browser picker, which has
   * no path to re-read — so the prompt can retry the same source with a passphrase.
   */
  const [sealed, setSealed] = useState<{
    label: string;
    source: 'file' | 'text';
    value: string;
  } | null>(null);
  const [unlock, setUnlock] = useState('');
  /** Bumped after any mutation; the effect below is the only place that writes state. */
  const [reloadToken, setReloadToken] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);

  // Reading the backups folder, the row counts and the crash log is three
  // awaits, so state is set once they have all landed rather than
  // synchronously in the effect body — and a stale response cannot overwrite a
  // fresher one after a remount.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [snapshots, total, log] = await Promise.all([
          listBackups(),
          countRecords(),
          readCrashLog(),
        ]);
        if (cancelled) return;
        setBackups(snapshots);
        setRecords(total);
        setCrashes(log);
      } catch (err) {
        if (!cancelled) captureError(err, { scope: 'settings:data-refresh' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const refresh = useCallback(async () => {
    setReloadToken(token => token + 1);
  }, []);

  const run = async (label: string, action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (err) {
      console.error(`Settings → Data: ${label} failed`, err);
      toast.error(err instanceof Error ? `${label} failed — ${err.message}` : `${label} failed.`);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateBackup = () =>
    run('Backup', async () => {
      if (seal) {
        // Never fall back to a plaintext file because the passphrase was thin —
        // the lab would get a readable export while believing it was sealed.
        const problem = validateBackupPassphrase(passphrase);
        if (problem) throw new Error(problem);
        if (passphrase !== passphraseAgain) throw new Error('The two passphrases do not match.');
      }
      const { summary } = await createBackup({ passphrase: seal ? passphrase : '' });
      await refresh();
      if (seal) {
        setPassphrase('');
        setPassphraseAgain('');
      }
      toast.success(
        seal
          ? `Backup sealed — ${summary.totalRecords} records encrypted. That passphrase is the only key: there is no reset, so keep it somewhere separate from the file.`
          : `Backup written — ${summary.totalRecords} records as readable JSON. Keep a copy somewhere you control.`,
      );
    });

  /** Retry a sealed snapshot now that a passphrase has been supplied. */
  const handleUnlockRestore = () => {
    const target = sealed;
    if (!target) return;
    run('Restore', async () => {
      const preview =
        target.source === 'file'
          ? await previewRestoreByName(target.value, unlock)
          : await previewRestoreFromText(target.value, unlock);
      setRestorePreview(preview);
      setSealed(null);
      setUnlock('');
    });
  };

  const handleShare = (fileName: string) =>
    run('Share', async () => {
      await shareBackup(fileName);
    });

  const handleDownloadOnWeb = (file: BackupSummary) =>
    run('Download', async () => {
      // On the browser build a snapshot is not in a browsable app folder, so the
      // list is empty and the only copy is the one the user just downloaded.
      toast.info('Use "Back up now" — the browser saves the file to your Downloads.');
      void file;
    });

  const confirmPending = async () => {
    if (!pending) return;
    if (pending.kind === 'clearLog') {
      await run('Clear log', async () => {
        await clearCrashLog();
        await refresh();
        toast.success('Diagnostics log cleared.');
      });
      setPending(null);
      return;
    }
    const file = pending.file;
    setWorkingFile(file.fileName ?? null);
    await run(pending.kind === 'restore' ? 'Restore' : 'Delete', async () => {
      if (pending.kind === 'restore') {
        try {
          setRestorePreview(await previewRestoreByName(file.fileName!));
        } catch (err) {
          if (err instanceof PassphraseRequiredError) {
            // The file is fine — it is sealed. Ask for the passphrase instead of
            // reporting a failed restore.
            setSealed({ label: file.fileName!, source: 'file', value: file.fileName! });
            setUnlock('');
            toast.info('That backup is encrypted — enter the passphrase it was sealed with.');
            return;
          }
          throw err;
        }
      } else {
        await deleteBackup(file.fileName!);
        toast.success(`Deleted ${file.fileName}.`);
      }
      await refresh();
    });
    setWorkingFile(null);
    setPending(null);
  };

  const handleImportFile = (file: File | undefined) =>
    run('Import', async () => {
      if (!file) return;
      // The picker hands us the bytes, not a path, so the text is read once and
      // kept for the passphrase retry — a sealed file cannot be re-read by name.
      const text = await file.text();
      try {
        setRestorePreview(await previewRestoreFromText(text));
      } catch (err) {
        if (err instanceof PassphraseRequiredError) {
          setSealed({ label: file.name, source: 'text', value: text });
          setUnlock('');
          toast.info('That backup is encrypted — enter the passphrase it was sealed with.');
          return;
        }
        throw err;
      }
      await refresh();
    });

  const applyPublicExports = (enabled: boolean) => {
    // Merged over the live settings so this card cannot clobber unrelated edits
    // made elsewhere while this panel was open.
    writeSettings({ ...readSettings(), allowPublicExports: enabled });
    setPublicExports(enabled);
    setConfirmingPublicOn(false);
    toast.success(
      enabled
        ? 'Exports will be written to the shared Documents folder.'
        : "Exports stay in the app's private storage.",
    );
  };

  const handleExportLog = () =>
    run('Export log', async () => {
      const text = formatCrashLog(crashes);
      const name = `pathomitra-diagnostics-${Date.now()}.txt`;
      if (isShell) {
        // Always the app's private storage, never the shared Documents folder.
        // `saveTextDocument` follows the lab's `allowPublicExports` setting, which
        // is for reports and bills the lab wants to browse — a diagnostics log is
        // not a lab-facing document, and `allowPublicExports` would land it in
        // world-readable storage where every app and file manager can read it.
        const saved = await writeAppTextFile(`PathoMitra/Diagnostics/${name}`, text);
        toast.success(`Log saved as ${describeSavedLocation(saved)}.`);
      } else {
        await downloadCsv(name, text);
        toast.success('Diagnostics log downloaded.');
      }
    });

  return (
    <div className="space-y-6">
      <div>
        <h3 className="ui-section-title mb-1">Data &amp; Diagnostics</h3>
        <p className="text-sm text-on-surface-variant">
          Your lab records are stored on this device. Keep a current backup somewhere separate.
        </p>
      </div>

      {/* ---------------- Backup ---------------- */}
      <Card pad="none" className="settings-section">
        <SectionTitle title="Backup" />
        <p className="mb-4 text-sm text-on-surface-variant">Backups include lab records and preferences. Your unlock passcode stays on this device.</p>

        {/* Sealing is the default because this file is the one copy of the lab that
            regularly leaves the device — and an unsealed copy is every patient in
            readable text the moment it lands in someone else&apos;s cloud or on a
            pen drive. The passphrase is not recoverable, so the trade-off is said
            out loud here rather than discovered during a restore. */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h4 className="text-sm font-semibold text-on-surface">
                Encrypt this backup
              </h4>
              <p className="mt-1 text-xs text-on-surface-variant">
                <strong>Keep the passphrase separately.</strong> You will need it to restore this file.
              </p>
            </div>
            <Switch checked={seal} onChange={setSeal} label="Encrypt this backup" />
          </div>
          {seal && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-on-surface-variant">
                Passphrase
                <input
                  type="password"
                  value={passphrase}
                  onChange={e => setPassphrase(e.target.value)}
                  autoComplete="new-password"
                  aria-describedby="backup-passphrase-help"
                  className="mt-1 w-full px-3 py-2 rounded-xl bg-surface border border-outline-variant/40 text-sm text-on-surface"
                />
              </label>
              <label className="block text-xs font-semibold text-on-surface-variant">
                Repeat it
                <input
                  type="password"
                  value={passphraseAgain}
                  onChange={e => setPassphraseAgain(e.target.value)}
                  autoComplete="new-password"
                  className="mt-1 w-full px-3 py-2 rounded-xl bg-surface border border-outline-variant/40 text-sm text-on-surface"
                />
              </label>
              <p
                id="backup-passphrase-help"
                className="text-[11px] text-on-surface-variant sm:col-span-2"
              >
                At least {MIN_BACKUP_PASSPHRASE} characters. It is the only key — it is never stored
                on this device and cannot be reset.
              </p>
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button
            variant="primary"
            size="md"
            onClick={handleCreateBackup}
            disabled={busy || records === 0}
          >
            <DatabaseBackup className="w-4 h-4" aria-hidden="true" />
            Back up now
          </Button>
          <Button
            variant="outline"
            size="md"
            onClick={() => fileInput.current?.click()}
            disabled={busy}
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            Restore from file
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            className="hidden"
            aria-label="Choose a backup file to restore"
            onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = '';
              void handleImportFile(file);
            }}
          />
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void refresh().catch(() => {})}
            disabled={busy}
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            Refresh
          </Button>
        </div>

        {sealed && (
          <div
            role="group"
            aria-label="Passphrase required"
            className="mt-4 rounded-2xl border border-warning/40 bg-warning-container p-4 space-y-3"
          >
            <h4 className="text-sm font-bold text-on-warning-container flex items-center gap-2">
              <Lock className="w-4 h-4" aria-hidden="true" />
              {sealed.label} is encrypted
            </h4>
            <label className="block text-xs font-semibold text-on-warning-container">
              Passphrase
              <input
                type="password"
                value={unlock}
                onChange={e => setUnlock(e.target.value)}
                autoComplete="off"
                className="mt-1 w-full px-3 py-2 rounded-xl bg-surface border border-outline-variant/40 text-sm text-on-surface"
                onKeyDown={e => {
                  if (e.key === 'Enter' && unlock) void handleUnlockRestore();
                }}
              />
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="primary"
                size="md"
                onClick={handleUnlockRestore}
                disabled={busy || !unlock}
              >
                Unlock and preview
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSealed(null);
                  setUnlock('');
                }}
                disabled={busy}
              >
                Cancel
              </Button>
            </div>
            <p className="text-[11px] text-on-warning-container">
              A wrong passphrase is rejected rather than half-restoring: nothing is written unless
              the file decrypts and verifies.
            </p>
          </div>
        )}

        {records !== null && (
          <p className="mt-3 text-xs text-on-surface-variant">
            {records.toLocaleString()} record{records === 1 ? '' : 's'} in the patients, reports,
            doctors and invoices tables.
            {records > 0 && backups.length === 0 ? (
              <span className="ml-1 font-semibold text-warning">No backup on this device yet.</span>
            ) : null}
          </p>
        )}

        {backups.length > 0 ? (
          <ul className="mt-4 space-y-2">
            {backups.map(file => (
              <li
                key={file.fileName}
                className="flex items-center gap-3 rounded-2xl border border-outline-variant/30 bg-surface-container-lowest p-3"
              >
                <Download className="w-4 h-4 shrink-0 text-on-surface-variant" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-on-surface">
                    {file.fileName}
                  </span>
                  <span className="block text-xs text-on-surface-variant">
                    in the app&apos;s storage folder
                  </span>
                </span>
                {workingFile === file.fileName ? (
                  <StatusPill tone="info" dot>
                    Working
                  </StatusPill>
                ) : null}
                {isShell ? (
                  <>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleShare(file.fileName!)}
                      disabled={busy}
                      aria-label={`Share ${file.fileName}`}
                    >
                      <Share2 className="w-4 h-4" aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setPending({ kind: 'restore', file })}
                      disabled={busy}
                      aria-label={`Restore ${file.fileName}`}
                    >
                      <Upload className="w-4 h-4" aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setPending({ kind: 'delete', file })}
                      disabled={busy}
                      aria-label={`Delete ${file.fileName}`}
                    >
                      <Trash2 className="w-4 h-4 text-error" aria-hidden="true" />
                    </Button>
                  </>
                ) : (
                  <Button variant="ghost" size="sm" onClick={() => handleDownloadOnWeb(file)}>
                    Details
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-4">
            <EmptyState
              icon={<DatabaseBackup className="w-6 h-6" aria-hidden="true" />}
              title="No snapshots on this device"
              description="Backups are kept in the app's own storage so they can be restored from here. Share a copy out to keep one off the phone."
            />
          </div>
        )}
      </Card>

      {/* ---------------- Storage policy ---------------- */}
      <Card pad="none" className="settings-section">
        <SectionTitle title="Where exported files are written" />
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <FolderOpen
              className="mt-0.5 w-5 h-5 shrink-0 text-on-surface-variant"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="text-sm text-on-surface-variant leading-relaxed">
                {publicExports
                  ? 'Report PDFs, CSVs and logs are copied into /Documents/PathoMitra, where file managers and other apps can read them.'
                  : "Report PDFs, CSVs and logs stay in the app's private storage, which no other app or file manager can open. Sharing still works — the system sheet gets the file directly."}
              </p>
              <p className="mt-2 text-xs text-on-surface-variant">
                Backups listed above are always kept in private storage so they can be restored from
                here.
              </p>
            </div>
          </div>
          <Switch
            checked={publicExports}
            disabled={!isShell}
            onChange={enabled =>
              enabled ? setConfirmingPublicOn(true) : applyPublicExports(false)
            }
            label="Save exports to the shared Documents folder"
          />
        </div>
        {!isShell && (
          <p className="mt-3 text-xs text-on-surface-variant">
            This setting only applies in the mobile app.
          </p>
        )}
      </Card>

      {/* ---------------- Diagnostics ---------------- */}
      <Card pad="none" className="settings-section">
        <SectionTitle title="Diagnostics" />
        <p className="text-sm text-on-surface-variant leading-relaxed">
          The app keeps the last {crashes.length > 0 ? crashes.length : 'up to 50'} captured
          failures on this device — identifiers and contact details in them are redacted before they
          are stored, and nothing is ever sent anywhere.
        </p>

        {crashes.length === 0 ? (
          <div className="mt-4 flex items-center gap-3 rounded-2xl bg-success-container/40 p-4">
            <CheckCircle2 className="w-5 h-5 shrink-0 text-success" aria-hidden="true" />
            <span className="text-sm font-medium text-on-surface">
              No problems recorded on this device.
            </span>
          </div>
        ) : (
          <>
            <ul className="mt-4 space-y-2">
              {crashes
                .slice(-8)
                .reverse()
                .map(entry => (
                  <li
                    key={entry.key}
                    className="rounded-2xl border border-outline-variant/30 bg-surface-container-lowest p-3"
                  >
                    <div className="flex items-start gap-2">
                      <AlertTriangle
                        className="mt-0.5 w-4 h-4 shrink-0 text-warning"
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-on-surface break-words">
                          {entry.message}
                        </p>
                        <p className="mt-0.5 text-xs text-on-surface-variant">
                          {new Date(entry.at).toLocaleString()}
                          {entry.url ? ` · ${entry.url}` : ''}
                          {entry.name ? ` · ${entry.name}` : ''}
                        </p>
                        {entry.stack ? (
                          <pre className="mt-2 max-h-32 overflow-auto rounded-xl bg-surface-container-low p-2 text-[11px] leading-snug text-on-surface-variant whitespace-pre-wrap">
                            {entry.stack}
                          </pre>
                        ) : null}
                      </div>
                    </div>
                  </li>
                ))}
            </ul>
            <div className="mt-4 flex flex-wrap gap-3">
              <Button variant="outline" size="sm" onClick={handleExportLog} disabled={busy}>
                <Bug className="w-4 h-4" aria-hidden="true" />
                Save full log for support
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setPending({ kind: 'clearLog' })}
                disabled={busy}
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                Clear log
              </Button>
            </div>
          </>
        )}
      </Card>

      <ConfirmSheet
        open={pending !== null}
        onClose={() => setPending(null)}
        onConfirm={() => void confirmPending()}
        confirmVariant={pending?.kind === 'restore' ? 'brand' : 'danger'}
        title={
          pending?.kind === 'restore'
            ? 'Restore this backup?'
            : pending?.kind === 'delete'
              ? 'Delete this backup?'
              : 'Clear the diagnostics log?'
        }
        message={
          pending?.kind === 'restore'
            ? 'Review which records can be added. Existing records are kept.'
            : pending?.kind === 'delete'
              ? "This removes the snapshot from the app's storage. Any copy you shared elsewhere is unaffected."
              : 'Removes every recorded failure from this device. Do it after sending the log to support.'
        }
        confirmLabel={
          pending?.kind === 'restore'
            ? 'Restore records'
            : pending?.kind === 'delete'
              ? 'Delete backup'
              : 'Clear log'
        }
      />

      <ConfirmSheet
        open={!!restorePreview}
        title="Review backup recovery"
        confirmVariant="brand"
        confirmLabel="Recover missing records"
        loading={busy || restorePreview?.newRecords === 0 || !!restorePreview?.missingLinks}
        onClose={() => {
          setRestorePreview(null);
          setRecoveryPassphrase('');
          setRecoveryConfirmation('');
        }}
        message={
          restorePreview && (
            <div className="space-y-2">
              <p>Backup from {new Date(restorePreview.backup.createdAt).toLocaleString()}.</p>
              <p>
                {restorePreview.newRecords} records can be recovered. {restorePreview.conflicts}{' '}
                matching records on this device will be kept.
              </p>
              <p>
                When this device already has records, recovery first makes an encrypted copy of
                them.
              </p>
              <label className="block">
                Recovery copy passphrase
                <input
                  className="mt-1 w-full rounded-lg border border-outline px-3 py-2"
                  type="password"
                  autoComplete="new-password"
                  value={recoveryPassphrase}
                  onChange={event => setRecoveryPassphrase(event.target.value)}
                />
              </label>
              <label className="block">
                Repeat recovery copy passphrase
                <input
                  className="mt-1 w-full rounded-lg border border-outline px-3 py-2"
                  type="password"
                  autoComplete="new-password"
                  value={recoveryConfirmation}
                  onChange={event => setRecoveryConfirmation(event.target.value)}
                />
              </label>
              {restorePreview.missingLinks > 0 && <p className="font-semibold">Recovery blocked. There are {restorePreview.missingLinks} missing links to patients, reports, or report settings. Select a complete backup.</p>}
              {restorePreview.skipped.length > 0 && (
                <p>Unrecognized sections: {restorePreview.skipped.join(', ')}.</p>
              )}
            </div>
          )
        }
        onConfirm={() =>
          void run('Restore', async () => {
            if (!restorePreview || restorePreview.missingLinks) return;
            if ((records ?? 1) > 0) {
              const problem = validateBackupPassphrase(recoveryPassphrase);
              if (problem) throw new Error(problem);
              if (recoveryPassphrase !== recoveryConfirmation)
                throw new Error('The recovery copy passphrases do not match.');
              await createBackup({ passphrase: recoveryPassphrase });
            }
            const result = await restoreBackup(restorePreview.backup);
            setRecoveryPassphrase('');
            setRecoveryConfirmation('');
            setRestorePreview(null);
            await refresh();
            toast.success(
              `Recovered ${result.totalRecords} missing records. Kept ${result.conflicts} existing records.`,
            );
          })
        }
      />
      <ConfirmSheet
        open={confirmingPublicOn}
        onClose={() => setConfirmingPublicOn(false)}
        onConfirm={() => applyPublicExports(true)}
        title="Copy patient data out of the app?"
        message="Exports written to Documents leave the encrypted database. Any app with storage access, every file manager, and anything that indexes media on this phone can then read patient names, findings and billing amounts — and Android cloud backup services may pick the folder up. Only turn this on if you need to browse the files yourself, and keep the device locked."
        confirmLabel="Understood, use Documents"
      />
    </div>
  );
}
