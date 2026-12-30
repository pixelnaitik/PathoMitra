export const SHELL_SCHEME = 'pathomitra';
export const SHELL_HOST = 'app';

/** Node reports an opaque origin for custom schemes, even when Electron registers them. */
export function isShellUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === `${SHELL_SCHEME}:` &&
      url.host === SHELL_HOST &&
      url.username === '' &&
      url.password === '';
  } catch {
    return false;
  }
}
