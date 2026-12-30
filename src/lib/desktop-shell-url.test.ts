import { describe, expect, it } from 'vitest';
import { isShellUrl } from '../../electron/shell-url';

describe('desktop shell URL', () => {
  it.each(['pathomitra://app/index.html', 'pathomitra://app/auth', 'pathomitra://app/dashboard/reports'])(
    'accepts the application route %s',
    url => expect(isShellUrl(url)).toBe(true),
  );

  it.each([
    'pathomitra://app.evil/auth',
    'pathomitra://appevil/auth',
    'pathomitra://app:80/auth',
    'pathomitra://someone@app/auth',
    'pathomitra:/auth',
    'https://app/auth',
    'about:blank',
    '',
  ])('refuses %s', url => expect(isShellUrl(url)).toBe(false));
});
