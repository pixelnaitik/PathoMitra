/**
 * The IPC surface between the sandboxed renderer and the main process.
 *
 * Every channel is allow-listed here — the preload only exposes these shapes,
 * never raw ipcRenderer. Paths are validated in the MAIN process (the renderer
 * is the untrusted side in Electron's threat model): anything filesystem-ish
 * must resolve inside an app-owned root, so a compromised page cannot ask for
 * `C:\Users\...\Desktop\...` or walk out with `..`.
 *
 * Roots mirror the Android storage policy in `src/lib/native-files.ts`:
 *   private → app userData (the only root when public exports are off),
 *   public  → Documents/PathoMitra (opt-in per lab, world-readable).
 * The app-relative layout (`PathoMitra/Backups/...`) is kept identical so the
 * backup picker code paths look the same on both platforms.
 */
import { BrowserWindow, app, ipcMain, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { clearEntities, loadEntity, openDatabase, saveEntitiesBulk, saveEntity } from './db';
import { deleteSecret, getSecret, setSecret } from './keyring';
import { isRendererCredentialAccount } from '../src/lib/renderer-credentials';
import type { EntityName } from '../src/data/types';
import { printPdfFile } from './print';
import { type PrintJobRequest, type PrintJobResult, listPrinters, printJob } from './print-window';

/**
 * Collection names from src/data/types.ts — anything else is refused.
 *
 * Typed as `Record<EntityName, true>` on purpose. This drifted once: a new
 * `reportVersions` collection was added to the union but not to this list, which
 * silently broke backup creation, cascading deletes, report amendment and restore
 * on the desktop build (the renderer suite never caught it because its fake
 * bridge skips this check). Keying the record by the union means adding a
 * collection without listing it here is now a compile error.
 */
const ENTITY_NAMES: Record<EntityName, true> = {
  users: true,
  patients: true,
  doctors: true,
  reports: true,
  reportNotes: true,
  reportVersions: true,
  invoices: true,
  labSettings: true,
  notificationState: true,
  meta: true,
};

// `Set<string>` for the runtime guard (the argument arrives untyped over IPC);
// the compile-time completeness guarantee lives on `ENTITY_NAMES` above.
const ENTITIES = new Set<string>(Object.keys(ENTITY_NAMES));

function assertEntity(entity: unknown): string {
  if (typeof entity !== 'string' || !ENTITIES.has(entity)) {
    throw new Error(`unknown collection: ${String(entity)}`);
  }
  return entity;
}

/**
 * A db payload must be a JSON *object*. Parseability alone let `"null"`, `"[1,2]"`
 * and `"42"` through; the renderer then ran `Object.keys()` on it and the
 * collection became permanently unreadable until something overwrote it.
 */
function assertCollectionJson(json: unknown): string {
  if (typeof json !== 'string') throw new Error('db payload must be a JSON string');
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error('db payload must be valid JSON');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('db payload must be a JSON object keyed by document id');
  }
  return json;
}

/**
 * The renderer may only name credentials in its own namespace (see
 * `src/lib/renderer-credentials.ts`). The generic keyring channels used to
 * forward any account string, so `get('db-key')` would have handed a compromised
 * page the SQLCipher key; the allow-list refuses `db-key` and every unknown
 * name at the trusted (main-process) boundary.
 */
function assertRendererAccount(account: unknown): string {
  if (typeof account !== 'string') throw new Error('bad keyring args');
  if (!isRendererCredentialAccount(account)) {
    throw new Error(`credential not accessible from the renderer: ${account}`);
  }
  return account;
}

/** Containment test used by both guards; case-insensitive on Windows paths. */
function contains(root: string, abs: string): boolean {
  const r = process.platform === 'win32' ? root.toLowerCase() : root;
  const a = process.platform === 'win32' ? abs.toLowerCase() : abs;
  return a === r || a.startsWith(r + path.sep);
}

/**
 * Join `rel` onto `root`, refusing any escape. The first check is lexical;
 * when the target exists its *real* path is checked too, so a symlink or
 * directory junction placed inside the root cannot point out of it (this is
 * what the module header promises — the lexical check alone would not).
 */
function within(root: string, rel: string): string {
  const abs = path.resolve(root, rel);
  if (!contains(root, abs)) {
    throw new Error(`path escapes the app storage root: ${rel}`);
  }
  try {
    const real = fs.realpathSync(abs);
    if (!contains(fs.realpathSync(root), real)) {
      throw new Error(`path resolves outside the app storage root: ${rel}`);
    }
  } catch (err) {
    // "resolves outside" is a refusal; anything else (ENOENT for a file not
    // written yet, EINVAL on odd platforms) leaves the lexical guard in force.
    if (err instanceof Error && err.message.startsWith('path resolves')) throw err;
  }
  return abs;
}

const privateRoot = (): string => app.getPath('userData');

/** The public output folder, which is the only thing under Documents we write. */
const publicRoot = (): string => path.join(app.getPath('documents'), 'PathoMitra');

/**
 * Extensions this app actually produces: report/bill/statement PDFs, CSV exports,
 * JSON backups, the diagnostics text file and share-template images.
 *
 * Containment alone is not enough. `saveFile` and `pm:shell:show` are both on the
 * same preload surface, so a compromised renderer could write `x.bat` inside the
 * app root and then `shell.openPath` it — `ShellExecute` runs .bat/.cmd/.exe/.hta
 * and that is arbitrary code execution as the logged-in user. Restricting both
 * write and launch to these extensions closes that write-then-launch chain.
 */
const SAFE_EXTENSIONS = new Set(['.pdf', '.csv', '.json', '.txt', '.png']);

/**
 * The SQLCipher database and its WAL sidecars sit directly in `userData`, which
 * is also `privateRoot()`. A write of `pathlab.db` therefore passed containment
 * and replaced the encrypted clinical database with arbitrary bytes, leaving the
 * lab's entire history unrecoverable. The delete channel already narrows to the
 * backup folders for this reason; the write and launch channels needed the same.
 */
const DENIED_BASENAMES = /^(pathlab\.db|pathlab\.db-wal|pathlab\.db-shm|pathlab\.db-journal)$/i;

/** Refuse database files and anything that is not a document the app produces. */
function assertSafeFile(abs: string): string {
  const base = path.basename(abs);
  if (DENIED_BASENAMES.test(base)) {
    throw new Error(`refusing to touch a database file: ${base}`);
  }
  const ext = path.extname(abs).toLowerCase();
  if (!SAFE_EXTENSIONS.has(ext)) {
    throw new Error(`unsupported file type: ${ext || '(none)'}`);
  }
  return abs;
}

/**
 * Roots a renderer may name with an absolute path — only the folders the app
 * itself writes into (see `saveFile`). Anything else (a path to someone else's
 * document, a file on a network share) is refused: printing and `shell.openPath`
 * both launch things, so they are the most dangerous paths in the surface.
 */
function withinAppRoots(abs: string): string {
  const normalized = path.resolve(abs);
  // `publicRoot()` rather than the whole Documents tree: the app only ever writes
  // into `Documents/PathoMitra`, and a lab PC's Documents folder routinely holds
  // installers, .lnk files and other people's documents. Naming all of Documents
  // let a compromised renderer launch any of them.
  const roots = [privateRoot(), publicRoot()];
  if (!roots.some(root => contains(root, normalized))) {
    throw new Error(`path is outside the app's own folders: ${abs}`);
  }
  return normalized;
}

/**
 * Resolve whatever the renderer named for a print/open request. `{ filePath }`
 * is the print channel's shape; a bare string still works because the file
 * helpers pass app-relative paths (`PathoMitra/Backups/x.json`) to `pm:shell:show`.
 */
function resolveTarget(target: unknown): string {
  const value =
    typeof target === 'string'
      ? target
      : target && typeof target === 'object'
        ? (target as { filePath?: unknown }).filePath
        : undefined;
  if (typeof value !== 'string' || !value) throw new Error('a filePath is required');
  const abs = path.isAbsolute(value) ? withinAppRoots(value) : within(privateRoot(), value);
  // Printing and shell.openPath both launch the target, so the extension gate
  // applies here as well as on write.
  return assertSafeFile(abs);
}

interface SaveArgs {
  /** App-relative path, e.g. `PathoMitra/Report - John.pdf`; never absolute. */
  relPath: string;
  data: string;
  base64: boolean;
  /** Mirrors candidateDirectories(): public Documents first, step down to private. */
  publicFirst: boolean;
}

function saveFile(args: SaveArgs): { name: string; uri: string; path: string; isPrivate: boolean } {
  if (!args.relPath || path.isAbsolute(args.relPath) || /^[a-zA-Z]:/.test(args.relPath)) {
    throw new Error('save path must be app-relative');
  }
  const buffer = args.base64 ? Buffer.from(args.data, 'base64') : Buffer.from(args.data, 'utf8');
  const attempts: Array<{ root: string; isPrivate: boolean }> = args.publicFirst
    ? [
        { root: app.getPath('documents'), isPrivate: false },
        { root: privateRoot(), isPrivate: true },
      ]
    : [{ root: privateRoot(), isPrivate: true }];
  let lastError: unknown = null;
  for (const attempt of attempts) {
    try {
      const abs = assertSafeFile(within(attempt.root, args.relPath));
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, buffer);
      return {
        name: path.basename(abs),
        uri: pathToFileURL(abs).href,
        path: abs,
        isPrivate: attempt.isPrivate,
      };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('could not write the file');
}

/**
 * The origin the app's own renderer is served from — see `SCHEME` in
 * `electron/main.ts`. Every `pm:*` channel below can read the clinical database,
 * write to the app's storage roots, spool print jobs or touch the Windows
 * credential store, so an invocation is only accepted when the frame that sent
 * it is this page and nothing else.
 *
 * Without it, any frame that ends up inside the main window's webContents — a
 * future embedded <iframe>, a PDF viewer frame, a frame reached through a
 * navigation bug — could call `pm:db:save` and overwrite every patient record.
 * The path allow-lists and `assertEntity` guard *what* may be asked for; nothing
 * else in this file guarded *who* may ask.
 */
const TRUSTED_SENDER_ORIGIN = 'pathomitra://app';

/** True only for the app's own top-level page, in the main window. */
function isTrustedSender(event: Electron.IpcMainInvokeEvent): boolean {
  const frame = event.senderFrame;
  // `senderFrame` is null when the frame has already been destroyed — that call
  // cannot be attributed to anybody, so it is refused rather than assumed safe.
  if (!frame) return false;
  try {
    // Origin equality, not a prefix test. `href.startsWith('pathomitra://app')`
    // also accepts `pathomitra://app.evil/x` and `pathomitra://appevil/x`. CSP
    // currently stops such a frame from existing, but this is the single gate on
    // every clinical channel and must not depend on that.
    return new URL(frame.url).origin === TRUSTED_SENDER_ORIGIN;
  } catch {
    return false;
  }
}

/**
 * `ipcMain.handle` with the sender check welded in front of it.
 *
 * Every channel in `registerIpc()` is registered through this wrapper, so the
 * check is impossible to forget on a channel added later — which is the usual
 * way this class of hole survives review.
 *
 * Generic over the argument tuple so a channel can keep a typed signature
 * (`pm:files:save` takes a `SaveArgs`); the cast is the IPC boundary itself,
 * where the arguments arrive from the renderer as untyped JSON and every handler
 * validates them on its own.
 */
function handle<A extends unknown[]>(
  channel: string,
  listener: (event: Electron.IpcMainInvokeEvent, ...args: A) => unknown,
): void {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrustedSender(event)) {
      console.error(`PathoMitra desktop: refused ${channel} from an untrusted frame`);
      throw new Error(`Untrusted IPC sender for ${channel}.`);
    }
    return listener(event, ...(args as A));
  });
}

export function registerIpc(): void {
  /* Database façade -------------------------------------------------------- */
  handle('pm:db:init', async () => {
    await openDatabase();
  });
  handle('pm:db:load', (_e, entity: unknown) => loadEntity(assertEntity(entity)));
  handle('pm:db:save', (_e, entity: unknown, json: unknown) => {
    const name = assertEntity(entity);
    // Parse-on-write: the encrypted file must never hold something the renderer
    // could not have produced. Shape is checked too, not just parseability.
    saveEntity(name, assertCollectionJson(json));
  });
  handle('pm:db:clear', () => clearEntities());
  /**
   * Atomic multi-collection write (see `saveEntitiesBulk`). Each entry is
   * validated exactly like a single `pm:db:save` — allow-listed collection name,
   * JSON string payload — and the whole batch is committed inside one SQLite
   * transaction, so the renderer's `transaction()` is only ever atomic or not at
   * all, never half-applied.
   */
  handle('pm:db:commit', (_e, entries: unknown) => {
    if (!Array.isArray(entries)) throw new Error('db commit expects an array of collections');
    const rows = entries.map(entry => {
      const row = entry as { entity?: unknown; json?: unknown } | null;
      const name = assertEntity(row?.entity);
      return { entity: name, json: assertCollectionJson(row?.json) };
    });
    saveEntitiesBulk(rows);
  });

  /* Files ------------------------------------------------------------------ */
  handle('pm:files:save', (_e, args: SaveArgs) => saveFile(args));
  handle('pm:files:readText', (_e, rel: unknown) => {
    if (typeof rel !== 'string') throw new Error('bad path');
    return fs.readFileSync(within(privateRoot(), rel), 'utf8');
  });
  handle('pm:files:list', (_e, relDir: unknown, extension: unknown) => {
    if (typeof relDir !== 'string') throw new Error('bad path');
    const dir = within(privateRoot(), relDir);
    const ext = typeof extension === 'string' ? extension : '';
    try {
      return fs
        .readdirSync(dir, { withFileTypes: true })
        .filter(entry => entry.isFile() && (!ext || entry.name.endsWith(ext)))
        .map(entry => entry.name)
        .sort((a, b) => b.localeCompare(a));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw err;
    }
  });
  handle('pm:files:uri', (_e, rel: unknown) => {
    if (typeof rel !== 'string') throw new Error('bad path');
    return pathToFileURL(within(privateRoot(), rel)).href;
  });
  /**
   * Delete one app-owned file (the backup list's "delete old snapshots").
   * Confined to the private root like every other files channel, non-recursive
   * (a directory is refused), and narrowed further to the two backup folders
   * the renderer actually lists — a compromised page still cannot wipe the
   * Electron profile or the WAL sidecars of the database.
   */
  handle('pm:files:delete', (_e, rel: unknown) => {
    if (typeof rel !== 'string') throw new Error('bad path');
    const root = privateRoot();
    const abs = within(root, rel);
    const backupDirs = ['PathoMitra/Backups', 'PathLab OS/Backups'].map(dir =>
      path.resolve(root, dir),
    );
    if (!backupDirs.some(dir => abs.startsWith(dir + path.sep))) {
      throw new Error(`only backup snapshots may be deleted here: ${rel}`);
    }
    fs.rmSync(abs, { force: true });
  });

  /* Print + shell ---------------------------------------------------------- */
  /**
   * Print a file that already exists (the saved report): the native print-or-
   * open prompt lives in `print.ts`. Window-modal, so the prompt belongs to the
   * window that asked for it.
   */
  handle('pm:files:print', (event, target: unknown) => {
    const abs = resolveTarget(target);
    return printPdfFile(abs, BrowserWindow.fromWebContents(event.sender) ?? undefined);
  });
  /** Open with the user's default handler, or reveal in Explorer. */
  handle('pm:shell:show', async (_e, target: unknown) => {
    const abs = resolveTarget(target);
    const err = await shell.openPath(abs);
    if (err) throw new Error(err);
  });

  /* In-app print dialog ---------------------------------------------------- */
  /** Installed printers for the dialog's dropdown. */
  handle('pm:print:printers', event =>
    listPrinters(BrowserWindow.fromWebContents(event.sender) ?? undefined),
  );
  /**
   * Spool a job the dialog already rendered. The payload is a page list of PNG
   * data URLs — untrusted input by Electron's rules — so the shape is checked
   * here and every page is re-checked in `print-window.ts` before it reaches the
   * generated document. Failures come back as `{ ok: false }` rather than a
   * rejection: the dialog shows them inline, it does not crash on them.
   */
  handle('pm:print:job', (event, request: unknown): Promise<PrintJobResult> | PrintJobResult => {
    const job = request as Partial<PrintJobRequest> | null;
    if (
      !job ||
      !Array.isArray(job.pages) ||
      typeof job.options?.deviceName !== 'string' ||
      typeof job.sheetWidthMm !== 'number' ||
      typeof job.sheetHeightMm !== 'number'
    ) {
      return { ok: false, error: 'The print job was not well formed.' };
    }
    return printJob(
      job as PrintJobRequest,
      BrowserWindow.fromWebContents(event.sender) ?? undefined,
    );
  });

  /* Secure storage (Windows Credential Manager) ---------------------------- */
  /**
   * The auth records the UI legitimately needs, all namespaced `pathlab_*`. The
   * database key is deliberately unreachable here — `assertRendererAccount`
   * denies `db-key` and any name outside the renderer namespace, so this surface
   * cannot read, overwrite or delete the SQLCipher key.
   */
  handle('pm:keyring:set', (_e, account: unknown, secret: unknown) => {
    const name = assertRendererAccount(account);
    if (typeof secret !== 'string') throw new Error('bad keyring args');
    return setSecret(name, secret);
  });
  handle('pm:keyring:get', (_e, account: unknown) => getSecret(assertRendererAccount(account)));
  handle('pm:keyring:delete', (_e, account: unknown) =>
    deleteSecret(assertRendererAccount(account)),
  );
}
