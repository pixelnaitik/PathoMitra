/**
 * Backup and restore of the on-device clinical database.
 *
 * The app is local-first by design: every patient, report and invoice lives in
 * one encrypted SQLCipher file on one phone, `allowBackup="false"` keeps Android
 * from copying it anywhere, and there is no cloud. Before this module a lost,
 * crashed or reset device destroyed the lab's entire history with no recovery
 * path at all — a single point of failure for medical records.
 *
 * A backup is therefore a JSON snapshot of every collection, written into the
 * app's own storage folder so it can be listed and restored later, and shareable
 * to Drive / a PC / the second workstation through the system sheet.
 *
 * It can also be **sealed**: pass a passphrase and the snapshot is written as an
 * AES-256-GCM envelope (PBKDF2-SHA256 key derivation) under the same `.json` name,
 * so the list, the picker and the share sheet need no special handling — and a
 * copy that leaves the device on someone else's storage no longer carries readable
 * patient data. Sealing is opt-*out* now, not opt-in: the passphrase is the only
 * copy of the key, so losing it loses the snapshot, and that trade-off is spelled
 * out in the UI rather than hidden in a tooltip. `lib/backup-crypto.ts`.
 *
 * Two things deliberately stay out of the file:
 *
 *   - The unlock credential. It is not in the database at all — it lives in the
 *     keystore-backed secure store, which cannot be exported by design. A restore
 *     brings the *records* back, not the password; the device keeps its own
 *     account.
 *   - Any illusion of confidentiality for a plaintext export. Sealed or not, it
 *     contains patient data, so "send a copy to the cloud" is the user's
 *     decision, never something the app does quietly.
 *
 * Restore adds records missing on this device and preserves matching IDs.
 */
import type { EntityName } from '../data/types';
import {
  deleteAppFile,
  listAppFiles,
  readAppTextFile,
  shareAppFile,
  writeAppTextFile,
} from './native-files';
import { initDataStore } from '../data';
import { loadPriceList } from './price-list';
import { captureError } from './telemetry';
import {
  isSealedPayload,
  openPayload,
  PassphraseRequiredError,
  sealPayload,
  type EncryptedBackupEnvelope,
} from './backup-crypto';
import { z } from 'zod';

/** App-relative folder holding the snapshots. Keep it stable across releases. */
const BACKUP_DIR = 'PathoMitra/Backups';

/**
 * Snapshots written before the PathoMitra rebrand live in `PathLab OS/Backups`.
 * They are still listed, restored, shared and deleted — a lab's only copy of its
 * data must not become unreachable because the app changed its name. Everything
 * new is written to {@link BACKUP_DIR}.
 */
const LEGACY_BACKUP_DIR = 'PathLab OS/Backups';

/** Resolve a snapshot name to the folder that actually holds it. */
async function backupPathFor(fileName: string): Promise<string> {
  for (const dir of [BACKUP_DIR, LEGACY_BACKUP_DIR]) {
    if ((await listAppFiles(dir, '.json')).includes(fileName)) return `${dir}/${fileName}`;
  }
  // Not listed anywhere (just written, or a web build with no real filesystem):
  // the current folder is the only sensible answer.
  return `${BACKUP_DIR}/${fileName}`;
}

/**
 * Collections written to a snapshot. `meta` is included so the store's own
 * bookkeeping comes back with it; the unlock account is not a collection and so
 * is never in here.
 */
const BACKUP_COLLECTIONS: readonly EntityName[] = [
  'users',
  'patients',
  'doctors',
  'reports',
  'reportNotes',
  'reportVersions',
  'invoices',
  'labSettings',
  'notificationState',
  'meta',
] as const;

export const BACKUP_SCHEMA_VERSION = 1;

export interface BackupCounts {
  [collection: string]: number;
}

export interface BackupSummary {
  /** File name inside the backup folder, when one exists. */
  fileName?: string;
  /** ISO timestamp of the snapshot, or the file name when it could not be read. */
  createdAt: string;
  counts: BackupCounts;
  totalRecords: number;
  /**
   * Sealed with a passphrase, so the record counts are unknown until it is
   * opened. Only ever `true` — a plaintext snapshot leaves it undefined.
   */
  encrypted?: boolean;
}

/**
 * One stored document. `id` is required and everything else passes through, so a
 * snapshot from an older build never fails validation over a field this build
 * has stopped writing.
 */
function toBackupDoc(
  id: string,
  value: Record<string, unknown>,
): { id: string } & Record<string, unknown> {
  return { id, ...value };
}

const BackupDocumentSchema = z.object({ id: z.string().min(1) }).passthrough();

const BackupFileSchema = z.object({
  // Both names are accepted: every snapshot taken before the rebrand says
  // `PathLab OS`, and refusing to read one would strand it.
  app: z.enum(['PathoMitra', 'PathLab OS']),
  kind: z.literal('backup'),
  schemaVersion: z.number().int().min(1).max(BACKUP_SCHEMA_VERSION),
  createdAt: z.string().min(1),
  counts: z.record(z.string(), z.number().int().min(0)),
  data: z.record(z.string(), z.array(BackupDocumentSchema)),
});
export type BackupFile = z.infer<typeof BackupFileSchema>;
type BackupDocuments = { id: string } & Record<string, unknown>;

/** Filename with a sortable timestamp, so the list reads newest-first. */
function stamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}

export function backupFileName(createdAt: Date = new Date()): string {
  return `pathomitra-backup-${stamp(createdAt)}.json`;
}

/**
 * A snapshot name that is not already on the device.
 *
 * `stamp` only resolves to the minute and the write below is a plain replace,
 * so a second "Back up now" inside the same minute used to overwrite the
 * snapshot it had just made — and for a lab whose backup folder may hold the
 * only copy of its records, that is data loss with a success toast on it. The
 * name is stepped forward instead (`…-1830-2.json`), so every tap of the button
 * leaves a file behind.
 */
async function uniqueBackupFileName(createdAt: Date): Promise<string> {
  const stem = backupFileName(createdAt).replace(/\.json$/, '');
  // `listAppFiles` answers `[]` for a folder that was never created, so the
  // very first backup on a fresh install takes this path without special casing.
  const taken = new Set(await listAppFiles(BACKUP_DIR, '.json'));
  if (!taken.has(`${stem}.json`)) return `${stem}.json`;
  for (let suffix = 2; suffix <= 99; suffix++) {
    const candidate = `${stem}-${suffix}.json`;
    if (!taken.has(candidate)) return candidate;
  }
  throw new Error(
    'Ninety-nine snapshots already exist for that minute. Wait a moment and take the backup again.',
  );
}

function summarise(backup: BackupFile, fileName?: string): BackupSummary {
  return {
    fileName,
    createdAt: backup.createdAt,
    counts: backup.counts,
    totalRecords: Object.values(backup.counts).reduce((sum, n) => sum + n, 0),
  };
}

/** Take a snapshot of every collection. Read-only; touches nothing. */
export async function buildBackup(): Promise<BackupFile> {
  const repo = await initDataStore();
  const data: Record<string, BackupDocuments[]> = {};
  const counts: BackupCounts = {};

  await repo.transaction(async tx => {
    for (const collection of BACKUP_COLLECTIONS) {
      const docs = await tx.list(collection);
      data[collection] = docs.map(doc => toBackupDoc(doc.id, doc.data()));
      counts[collection] = docs.length;
    }
  });

  return {
    app: 'PathoMitra',
    kind: 'backup',
    schemaVersion: BACKUP_SCHEMA_VERSION,
    createdAt: new Date().toISOString(),
    counts,
    data,
  };
}

/**
 * Write a snapshot into the app's backup folder.
 *
 * @param options.passphrase seals the file (AES-256-GCM). Omit it, or pass an
 *   empty string, and the snapshot is written readable — the explicit opt-out for
 *   a lab that needs to open the file on another system without the app.
 * @returns where it went, plus the file name for {@link shareBackup}.
 */
export async function createBackup(
  options: { passphrase?: string } = {},
): Promise<{ summary: BackupSummary; fileName: string }> {
  const backup = await buildBackup();
  const fileName = await uniqueBackupFileName(new Date(backup.createdAt));
  const passphrase = options.passphrase ?? '';
  const payload = passphrase
    ? await sealPayload(JSON.stringify(backup), passphrase)
    : JSON.stringify(backup, null, 2);
  const saved = await writeAppTextFile(`${BACKUP_DIR}/${fileName}`, payload);
  return {
    summary: { ...summarise(backup, saved.name), ...(passphrase ? { encrypted: true } : {}) },
    fileName,
  };
}

/** Hand a stored snapshot to the system share sheet, so a copy can leave. */
export async function shareBackup(fileName: string): Promise<void> {
  const summary = await readBackup(fileName);
  await shareAppFile(
    await backupPathFor(fileName),
    fileName,
    'PathoMitra backup',
    summary.encrypted
      ? 'Encrypted backup — needs the passphrase to restore'
      : `${summary.totalRecords} records, taken ${summary.createdAt}`,
  );
}

/**
 * Snapshots on the device, newest first.
 *
 * Only the *name* is known here: opening every file to read its record counts
 * would serialise and parse the whole database on each visit to Settings, and
 * the panel lists names, not counts. A name is also not a date the user can
 * trust once a file has been copied around — so `shareBackup` and the restore
 * path re-read the file itself, and that is where the record count and the
 * sealed/plaintext distinction come from. A file that cannot be parsed is still
 * listed, because the user may well want to delete it.
 */
export async function listBackups(): Promise<BackupSummary[]> {
  const listings = await Promise.all(
    [BACKUP_DIR, LEGACY_BACKUP_DIR].map(dir => listAppFiles(dir, '.json')),
  );
  // Newest-first across both folders; the timestamped name sorts lexically.
  const names = [...new Set(listings.flat())].sort((a, b) => b.localeCompare(a));
  return names.map(name => ({
    fileName: name,
    createdAt: name,
    counts: {},
    totalRecords: 0,
  }));
}

async function readBackup(fileName: string): Promise<BackupSummary> {
  const raw = await readAppTextFile(await backupPathFor(fileName));
  if (isSealedPayload(raw)) {
    // Describing a sealed file needs no passphrase: the envelope carries when it
    // was sealed. The counts stay hidden until it is actually opened.
    const envelope = JSON.parse(raw) as EncryptedBackupEnvelope;
    return {
      fileName,
      createdAt: envelope.createdAt,
      counts: {},
      totalRecords: 0,
      encrypted: true,
    };
  }
  return summarise(parseBackup(raw), fileName);
}

/**
 * Turn file text into a validated snapshot, opening the seal first if there is
 * one. Throws {@link PassphraseRequiredError} when a sealed file meets no
 * passphrase, so the caller can ask for one instead of rejecting a file that is
 * perfectly valid.
 */
async function openBackup(raw: string, passphrase?: string): Promise<BackupFile> {
  if (!isSealedPayload(raw)) return parseBackup(raw);
  if (!passphrase) throw new PassphraseRequiredError();
  return parseBackup(await openPayload(raw, passphrase));
}

/** Validate a snapshot before a single row is written. */
export function parseBackup(raw: string): BackupFile {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error('That file is not valid JSON, so it cannot be a PathoMitra backup.');
  }
  const result = BackupFileSchema.safeParse(json);
  if (!result.success) {
    throw new Error(
      'This is not a PathoMitra backup file, or it came from a newer version. ' +
        result.error.issues
          .slice(0, 2)
          .map(issue => `${issue.path.join('.')}: ${issue.message}`)
          .join('; '),
    );
  }
  return result.data;
}

export interface RestoreResult extends BackupSummary {
  /** Collections in the file that this build does not recognise. */
  skipped: string[];
  conflicts: number;
}

/**
 * Turn the validated snapshot into a write plan, rejecting anything that must
 * not reach the store. Runs entirely before the first write so a malformed file
 * cannot leave a half-applied database behind.
 */
interface RestorePlanStep {
  entity: EntityName;
  docs: BackupDocuments[];
}
function planRestore(backup: BackupFile): { steps: RestorePlanStep[]; skipped: string[] } {
  const known = new Set<string>(BACKUP_COLLECTIONS);
  const skipped: string[] = [];
  const steps: RestorePlanStep[] = [];
  for (const [collection, docs] of Object.entries(backup.data)) {
    if (!known.has(collection)) {
      skipped.push(collection);
      continue;
    }
    const ids = new Set<string>();
    for (const doc of docs) {
      if (typeof doc.id !== 'string' || doc.id.length === 0) {
        throw new Error(
          `Restore aborted before any change: a document in "${collection}" has no valid id.`,
        );
      }
      if (ids.has(doc.id)) throw new Error(`Backup contains a duplicate record in ${collection}.`);
      ids.add(doc.id);
    }
    steps.push({ entity: collection as EntityName, docs });
  }
  return { steps, skipped };
}

export interface RestorePreview {
  backup: BackupFile;
  newRecords: number;
  conflicts: number;
  skipped: string[];
  missingLinks: number;
}

function countMissingRestoreLinks(steps: RestorePlanStep[], existing: Map<string, Set<string>>): number {
  const available = new Map([...existing].map(([entity, ids]) => [entity, new Set(ids)]));
  for (const { entity, docs } of steps) {
    const ids = available.get(entity) ?? new Set<string>();
    docs.forEach(row => ids.add(row.id));
    available.set(entity, ids);
  }
  let missing = 0;
  for (const { entity, docs } of steps) {
    for (const row of docs) {
      if (existing.get(entity)?.has(row.id)) continue;
      const snapshot = row.issuedSnapshot as { settingsId?: unknown } | undefined;
      const links: [string, unknown][] =
        entity === 'reports' || entity === 'reportVersions' || entity === 'invoices'
          ? [['patients', row.patientId]] : [];
      if (entity === 'reports' || entity === 'reportVersions') links.push(['meta', snapshot?.settingsId]);
      if (entity === 'reportVersions' || entity === 'reportNotes') links.push(['reports', row.reportId]);
      for (const [table, id] of links) {
        if (typeof id === 'string' && id && !available.get(table)?.has(id)) missing++;
      }
    }
  }
  return missing;
}

const linkedTables = ['patients', 'reports', 'meta'] as const;

export async function previewRestore(backup: BackupFile): Promise<RestorePreview> {
  const repo = await initDataStore();
  const { steps, skipped } = planRestore(backup);
  const existing = new Map<string, Set<string>>();
  for (const entity of new Set([...linkedTables, ...steps.map(step => step.entity)])) {
    existing.set(entity, new Set((await repo.list(entity)).map(row => row.id)));
  }
  let newRecords = 0;
  let conflicts = 0;
  for (const { entity, docs } of steps) {
    const existingIds = existing.get(entity)!;
    for (const doc of docs) {
      if (existingIds.has(doc.id)) conflicts++;
      else newRecords++;
    }
  }
  return { backup, newRecords, conflicts, skipped, missingLinks: countMissingRestoreLinks(steps, existing) };
}

export async function previewRestoreByName(fileName: string, passphrase?: string) {
  return previewRestore(await openBackup(await readAppTextFile(await backupPathFor(fileName)), passphrase));
}

export async function previewRestoreFromText(raw: string, passphrase?: string) {
  return previewRestore(await openBackup(raw, passphrase));
}

/** Recover missing records and preserve every record already on the device. */
export async function restoreBackup(backup: BackupFile): Promise<RestoreResult> {
  const repo = await initDataStore();
  const { steps, skipped } = planRestore(backup);

  const counts: BackupCounts = {};
  let restored = 0;
  let conflicts = 0;

  await repo.transaction(async tx => {
    const existing = new Map<string, Set<string>>();
    for (const entity of new Set([...linkedTables, ...steps.map(step => step.entity)])) {
      existing.set(entity, new Set((await tx.list(entity)).map(row => row.id)));
    }
    if (countMissingRestoreLinks(steps, existing)) {
      throw new Error('Recovery blocked. The backup is missing linked patients, reports, or report settings. Use a complete backup.');
    }
    for (const { entity, docs } of steps) {
      const existingIds = existing.get(entity)!;
      counts[entity] = 0;
      for (const doc of docs) {
        const { id, ...value } = doc;
        if (existingIds.has(id)) {
          conflicts++;
          continue;
        }
        await tx.set(entity, id, value);
        restored += 1;
        counts[entity] += 1;
      }
    }
  });

  // Anything cached from the store has to be re-read: `meta/price-list` is in
  // the snapshot, so a restored lab would otherwise keep billing from the prices
  // it had before the restore — silently the wrong tariff, with no error.
  await loadPriceList({ force: true });

  return { createdAt: backup.createdAt, counts, totalRecords: restored, skipped, conflicts };
}

/** Restore the named snapshot from the device's backup folder. */
export async function restoreBackupByName(
  fileName: string,
  passphrase?: string,
): Promise<RestoreResult> {
  const raw = await readAppTextFile(await backupPathFor(fileName));
  return restoreBackup(await openBackup(raw, passphrase));
}

/** Restore from text the user supplied through a browser file picker. */
export async function restoreBackupFromText(
  raw: string,
  passphrase?: string,
): Promise<RestoreResult> {
  return restoreBackup(await openBackup(raw, passphrase));
}

/** Remove one snapshot. Used by the "delete old backups" housekeeping. */
export async function deleteBackup(fileName: string): Promise<void> {
  try {
    // Routed through the same platform split as every other app-file action:
    // the desktop shell deletes via the bridge (the snapshots live in the
    // main process's userData, which the Capacitor plugin cannot see), the
    // APK and the web build through the filesystem they wrote to.
    await deleteAppFile(await backupPathFor(fileName));
  } catch (err) {
    captureError(err, { scope: 'backup/delete', file: fileName });
    throw err;
  }
}

/**
 * How much data there is to lose, for the "back up soon" nudge. Counting rows is
 * far cheaper than serialising them.
 */
export async function countRecords(): Promise<number> {
  const repo = await initDataStore();
  let total = 0;
  for (const collection of ['patients', 'reports', 'doctors', 'invoices'] as const) {
    total += await repo.count(collection);
  }
  return total;
}
