import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Role } from '../lib/models';
import {
  createAccount as createLocalAccount,
  deleteAccount,
  getAccount,
  setBiometricEnabled as persistBiometricEnabled,
  changePassword as changeLocalPassword,
  updateAccountName,
  verifyAccountPassword,
  needsTermsAcceptance,
  acceptTerms as persistTermsAcceptance,
  type UnlockResult,
} from '../lib/local-account';
import { authenticate, checkBiometric } from '../lib/biometric';
import { getRepository } from '../data';
import { installSessionLock } from '../lib/session-lock';
import {
  SETTINGS_UPDATED_EVENT,
  DEFAULT_SETTINGS,
  readSettings,
  writeSettings,
} from '../lib/settings';

/**
 * Local, offline authentication for the single device admin.
 *
 * There is no Firebase, no server and no email verification. On a fresh
 * install the app shows onboarding (create a name + password); afterwards it
 * shows an unlock screen that accepts either the password or the device's
 * biometric / screen-lock credential. The account record (a PBKDF2 hash) lives
 * in the platform secure store; clinical data lives in the encrypted SQLCipher
 * database, which is independent of unlock.
 */

/** Fixed uid for the one local account. */
export const LOCAL_UID = 'local-admin';

/**
 * Unlock secret policy.
 *
 * A 4-digit floor capped the secret at 10,000 possibilities, and the escalating
 * lockout is the only thing standing between a stolen device and the clinical
 * database. Six digits raises the offline cost of the stored PBKDF2 hash by
 * roughly 100x and is still fast to type on a bench keypad.
 *
 * This policy applies only to secrets being *created or changed*. Installs made
 * before the floor keep working — see {@link canAttemptUnlock}.
 */
export const MIN_PIN_LENGTH = 6;
export const MAX_PIN_LENGTH = 32;
const DIGITS_RE = /^[0-9]{6,12}$/;
const PASSPHRASE_RE = /^[A-Za-z0-9!@#$%^&*.\-_]{6,32}$/;

export const PIN_ERROR = `Use 6–12 digits, or 6–32 characters (letters, numbers or . ! @ # $ % ^ & * - _).`;

/** True when `value` satisfies either tier of the policy for a NEW secret. */
export function isValidPasscode(value: string): boolean {
  return DIGITS_RE.test(value) || PASSPHRASE_RE.test(value);
}

/**
 * Whether an unlock attempt is worth submitting.
 *
 * Deliberately looser than {@link isValidPasscode}: accounts created before the
 * 6-digit floor still have 4-digit PINs, and gating the unlock button on the new
 * policy would lock those operators out of their own lab with no way back. The
 * stored hash in `verifyAccountPassword` is the real gate — this only avoids
 * firing a pointless attempt (which burns one of the free tries) at empty input.
 */
export function canAttemptUnlock(value: string): boolean {
  return value.length > 0 && value.length <= MAX_PIN_LENGTH;
}

export interface AuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

/** Kept as an alias so existing imports of `AuthRole` keep compiling. */
export type AuthRole = Role | null;

export type AuthStatus = 'loading' | 'onboarding' | 'locked' | 'unlocked' | 'error';

interface AuthContextType {
  /** Coarse lifecycle state — drives which auth screen (if any) shows. */
  status: AuthStatus;
  user: AuthUser | null;
  /** Always `'admin'` once unlocked; `null` otherwise. Single-account model. */
  role: Role | null;
  loading: boolean;
  isAdmin: boolean;
  /** Whether the device can offer biometric / screen-lock unlock. */
  biometricAvailable: boolean;
  /** Whether the user turned biometric unlock on for this account. */
  biometricEnabled: boolean;
  /**
   * True until the operator has accepted the current terms text. Set on first
   * run (nothing has been accepted yet) and again whenever `TERMS_VERSION`
   * changes, so a revised clause is never silently applied.
   */
  termsPending: boolean;
  /** First-run account creation. Throws with a readable message on failure. */
  createAccount: (
    name: string,
    password: string,
    enableBiometric: boolean,
    termsAccepted: boolean,
  ) => Promise<void>;
  /** Record acceptance of the current terms and clear `termsPending`. */
  acceptCurrentTerms: () => Promise<void>;
  unlockWithPassword: (password: string) => Promise<UnlockResult>;
  unlockWithBiometric: () => Promise<boolean>;
  /**
   * Turn biometric unlock on or off.
   *
   * Enabling adds a permanent new unlock factor, so it requires the current app
   * passcode — the same gate `changePassword` uses. Without it, anyone who reaches
   * an unlocked-but-unattended console on a shared lab handset can enrol their own
   * fingerprint and re-enter the app forever, because biometric unlock bypasses
   * the failed-attempt backoff entirely.
   */
  setBiometric: (enabled: boolean, currentPassword?: string) => Promise<void>;
  /**
   * Replace the unlock secret. Both secrets are required: the store verifies the
   * current one (through the same backoff as unlocking) before replacing it, so
   * an unlocked-but-unattended device cannot be permanently taken over.
   */
  changePassword: (nextPassword: string, currentPassword: string) => Promise<void>;
  renameAccount: (name: string) => Promise<void>;
  /** Lock the session (return to the unlock screen) without erasing data. */
  lock: () => void;
  /** Alias for `lock` — kept for existing call sites. */
  logout: () => Promise<void>;
  /** Erase the account and all local clinical data (settings → erase). */
  eraseAllData: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  status: 'loading',
  user: null,
  role: null,
  loading: true,
  isAdmin: false,
  biometricAvailable: false,
  biometricEnabled: false,
  termsPending: true,
  createAccount: async () => {},
  acceptCurrentTerms: async () => {},
  unlockWithPassword: async () => ({ ok: false, reason: 'wrong', attemptsLeft: 0 }),
  unlockWithBiometric: async () => false,
  setBiometric: async () => {},
  changePassword: async () => {},
  renameAccount: async () => {},
  lock: () => {},
  logout: async () => {},
  eraseAllData: async () => {},
});

export const useAuth = () => useContext(AuthContext);

function toUser(name: string): AuthUser {
  return { uid: LOCAL_UID, email: null, displayName: name, photoURL: null };
}

/**
 * Adopt the account's lab name into `settings.labName` while that field still
 * holds the built-in placeholder.
 *
 * The onboarding field carries the LAB name (owner 2026-10-14), but the printed
 * bill / report letterhead reads its name from `settings.labName`. The two were
 * disconnected, so a lab that named itself at setup still got a bill headed
 * "PathoMitra Lab". Seeding closes that gap for new and existing installs alike
 * — but only while the field is empty or still the default: a name the lab typed
 * in Settings is theirs and is never overwritten.
 */
function adoptLabNameFromAccount(accountName: string, previousName = ''): void {
  const trimmed = accountName.trim();
  if (!trimmed) return;
  const s = readSettings();
  const current = s.labName?.trim();
  const isPlaceholder = !current || current === DEFAULT_SETTINGS.labName;
  const wasMirroring = !!previousName && current === previousName.trim();
  if (isPlaceholder || wasMirroring) writeSettings({ ...s, labName: trimmed });
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [userName, setUserName] = useState<string>('');
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [biometricEnabled, setBiometricEnabled] = useState(false);
  const [termsPending, setTermsPending] = useState(true);

  // On boot: probe biometric capability and decide onboarding vs locked.
  useEffect(() => {
    let active = true;
    (async () => {
      // Biometric capability is a nice-to-have; a failure here must never gate
      // the unlock path, so it degrades to "unavailable" rather than erroring.
      let bio = { available: false };
      try {
        bio = await checkBiometric();
      } catch (error) {
        console.error('PathoMitra: biometric probe failed, continuing without it', error);
      }

      // The account read is the opposite: it decides whether an account exists.
      // A *returned null* means a genuine fresh install (offer onboarding). A
      // *thrown* error means secure storage could not be read — that is not
      // evidence of "no account", and routing it to onboarding would offer to
      // create/overwrite the very credential we failed to read. Fail closed.
      let account;
      try {
        account = await getAccount();
      } catch (error) {
        console.error('PathoMitra: secure storage could not be read', error);
        if (active) setStatus('error');
        return;
      }

      if (!active) return;
      setBiometricAvailable(bio.available);
      setTermsPending(needsTermsAcceptance(account));
      if (account) {
        setUserName(account.name);
        setBiometricEnabled(account.biometricEnabled && bio.available);
        // Existing installs: bring a bill/report still headed with the built-in
        // placeholder in line with the lab name captured at setup.
        adoptLabNameFromAccount(account.name);
        setStatus('locked');
      } else {
        setStatus('onboarding');
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const enterUnlocked = useCallback((name: string) => {
    setUserName(name);
    setStatus('unlocked');
  }, []);

  const createAccount = useCallback(
    async (name: string, password: string, enableBiometric: boolean, termsAccepted: boolean) => {
      const trimmed = name.trim();
      if (!trimmed) throw new Error('Please enter your name.');
      if (!isValidPasscode(password)) throw new Error(PIN_ERROR);
      // Refused here, not only in the UI: an operator processing patient data has
      // to affirmatively accept before the account exists.
      if (!termsAccepted) throw new Error('Please accept the Terms to continue.');

      let useBiometric = enableBiometric;
      if (enableBiometric) {
        const bio = await checkBiometric();
        if (!bio.available) useBiometric = false;
      }

      const account = await createLocalAccount(
        trimmed,
        password,
        useBiometric,
        new Date().toISOString(),
      );

      // Seed a `users` document so any profile reads keep working, and so the
      // encrypted DB has the admin's identity mirrored in it.
      try {
        await getRepository().set('users', LOCAL_UID, {
          name: account.name,
          email: '',
          role: 'admin',
          createdAt: account.createdAt,
        });
      } catch (error) {
        console.error('PathoMitra: failed to seed local user profile', error);
      }

      setBiometricAvailable(useBiometric ? true : biometricAvailable);
      setBiometricEnabled(useBiometric);
      setTermsPending(false);
      // The onboarding name IS the lab name — put it on the letterhead so the
      // first bill this lab prints carries its own name, not "PathoMitra Lab".
      adoptLabNameFromAccount(account.name);
      enterUnlocked(account.name);
    },
    [biometricAvailable, enterUnlocked],
  );

  const unlockWithPassword = useCallback(
    async (password: string): Promise<UnlockResult> => {
      const result = await verifyAccountPassword(password);
      if (result.ok) {
        const account = await getAccount();
        enterUnlocked(account?.name ?? userName);
      }
      return result;
    },
    [enterUnlocked, userName],
  );

  const unlockWithBiometric = useCallback(async (): Promise<boolean> => {
    const result = await authenticate('Unlock PathoMitra');
    if (result.ok) {
      const account = await getAccount();
      enterUnlocked(account?.name ?? userName);
      return true;
    }
    return false;
  }, [enterUnlocked, userName]);

  const setBiometric = useCallback(async (enabled: boolean, currentPassword?: string) => {
    if (enabled) {
      // Prove the user can actually authenticate before persisting the choice.
      const result = await authenticate('Enable biometric unlock');
      if (!result.ok) throw new Error(result.error || 'Biometric setup was cancelled.');
      // The device credential is not the app's boundary. Requiring the app
      // passcode here stops a colleague at an unattended console from adding
      // their own fingerprint as a permanent way in.
      if (!currentPassword) {
        throw new Error('Enter your current passcode to enable biometric unlock.');
      }
      const verified = await verifyAccountPassword(currentPassword);
      if (!verified.ok) {
        throw new Error(
          verified.reason === 'locked'
            ? `Too many attempts — try again in ${Math.ceil(verified.waitSeconds / 60)} min.`
            : 'Current passcode is incorrect.',
        );
      }
    }
    await persistBiometricEnabled(enabled);
    setBiometricEnabled(enabled);
  }, []);

  const changePassword = useCallback(async (nextPassword: string, currentPassword: string) => {
    // The new secret is checked here; the current one is checked by the store,
    // because validating a guess in the UI would let a wrong passcode through to
    // the write and back.
    if (!isValidPasscode(nextPassword)) throw new Error(PIN_ERROR);
    await changeLocalPassword(nextPassword, currentPassword);
  }, []);

  const renameAccount = useCallback(async (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Name cannot be empty.');
    const previous = (await getAccount())?.name ?? '';
    await updateAccountName(trimmed);
    setUserName(trimmed);
    try {
      await getRepository().update('users', LOCAL_UID, { name: trimmed });
    } catch {
      // non-fatal
    }
    // Keep the printed letterhead in step when it was mirroring the account name.
    adoptLabNameFromAccount(trimmed, previous);
  }, []);

  const lock = useCallback(() => {
    setStatus(prev => (prev === 'onboarding' ? 'onboarding' : 'locked'));
  }, []);

  const logout = useCallback(async () => {
    setStatus('locked');
  }, []);

  const acceptCurrentTerms = useCallback(async () => {
    await persistTermsAcceptance();
    setTermsPending(false);
  }, []);

  const eraseAllData = useCallback(async () => {
    // Clear the clinical store FIRST. The account credential is the only way
    // back into the app; if the wipe of records fails we must keep it, so the
    // operator stays protected and can retry or recover, rather than being left
    // with a half-erased database and no way to unlock or finish the erase.
    try {
      await getRepository().clearAll();
    } catch (error) {
      console.error('PathoMitra: failed to clear local data', error);
      throw new Error(
        "Clinical records could not be fully erased. Your account and this device's " +
          'lock were left in place — nothing was lost. Please try again.',
        { cause: error },
      );
    }
    // The records are verifiably gone; only now is it safe to drop the credential.
    await deleteAccount();
    setUserName('');
    setBiometricEnabled(false);
    // The account is gone, so there is no acceptance on record any more.
    setTermsPending(true);
    setStatus('onboarding');
  }, []);

  const unlocked = status === 'unlocked';
  const user = unlocked ? toUser(userName) : null;
  const role: Role | null = unlocked ? 'admin' : null;

  // Re-lock automatically while the session is open: on backgrounding, and after
  // the lab's chosen period of inactivity.
  //
  // `lockConfigVersion` exists because the interval lives in lab settings, which
  // can change mid-session. A settings write bumps the version so the effect
  // below tears down and reinstalls with the new value — without it, saving a new
  // interval would only ever *remove* the lock and leave the console unprotected,
  // which is worse than never offering the setting.
  const [lockConfigVersion, setLockConfigVersion] = useState(0);

  useEffect(() => {
    const resync = () => setLockConfigVersion(v => v + 1);
    window.addEventListener(SETTINGS_UPDATED_EVENT, resync);
    return () => window.removeEventListener(SETTINGS_UPDATED_EVENT, resync);
  }, []);

  useEffect(() => {
    if (status !== 'unlocked') return undefined;
    return installSessionLock({
      onLock: () => setStatus(prev => (prev === 'unlocked' ? 'locked' : prev)),
      idleMs: Math.max(0, readSettings().autoLockSeconds) * 1000,
    });
  }, [status, lockConfigVersion]);

  return (
    <AuthContext.Provider
      value={{
        status,
        user,
        role,
        loading: status === 'loading',
        isAdmin: unlocked,
        biometricAvailable,
        biometricEnabled,
        termsPending,
        createAccount,
        acceptCurrentTerms,
        unlockWithPassword,
        unlockWithBiometric,
        setBiometric,
        changePassword,
        renameAccount,
        lock,
        logout,
        eraseAllData,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
