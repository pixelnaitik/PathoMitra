# Dependency upgrade (2026-12-29)

All existing direct npm dependencies were checked against npm's stable latest tag and updated. Node 26 is now required and used in CI. Capacitor and its plugins use version 9 (biometric auth 11), with Android SDK 37, AGP 9.5.3 and Gradle 9.9.4. The existing Android minimum remains API 28.

TypeScript 7.1.2 supplies the tsc command through the @typescript/native npm alias. The typescript alias points to Microsoft's stable @typescript/typescript6 compatibility package (6.0.2), preserving the API required by typescript-eslint. See https://devblogs.microsoft.com/typescript/announcing-typescript-7.0/ .

The printer patch is retained for 9.0.2 to preserve portrait A4 output. Cordova runtime references were removed because this app uses only Capacitor plugins. AGP's removed applicationVariants API was replaced with a public artifact API copy task: default APKs remain in outputs/apk, and versioned copies are written to outputs/versioned-apk/<variant>.

The marketing website now uses a local GitHub brand icon because Lucide no longer exports it. A Vite type declaration enables TypeScript 7 checking of CSS imports. The placeholder build validator now handles missing environment values without crashing; submission builds still require real release settings.

Validation: the original upgraded set passed 799 tests and coverage thresholds, lint with the existing 23-warning limit, application and marketing production builds, desktop bundling, marketing typechecking and Android asset sync. Full verification was repeated after compatible npm audit fixes; see local logs under .dependency-upgrade-backup. Android project configuration succeeds, but APK compilation requires installing/configuring the Android SDK (API 37). Real-device printing, biometrics, encrypted database upgrade and desktop installer smoke tests remain necessary before release. Signing credentials and release identity are absent in this checkout.

Backups of the initial manifests and selected edited configuration files are kept locally in .dependency-upgrade-backup, which is ignored by Git. npm audit still reports upstream packaging dependency findings; no forced downgrade or untested dependency override was applied.
