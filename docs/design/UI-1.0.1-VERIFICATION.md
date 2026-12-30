# PathoMitra 1.0.1 UI verification

The workspace now uses one Settings action bar and shared control shapes, section spacing, table headers, form feedback, and confirmation actions. Windows keeps its navigation rail. Narrow layouts use a bottom navigation region outside the content scroller. The app retains its existing themes and corner preference.

## Checks

- 814 tests passed. Type checking and lint passed within the existing warning limit.
- Settings passed at 1440 × 900, 360 × 800, and 800 × 360 in a browser. The checks covered Save placement, report template editing, Security, the backup section, discarding an edit, and the bounds of the content, action bar, and navigation.
- An isolated Windows Electron test saved settings, restarted and unlocked the app, and reopened a fictional record from the encrypted database.
- Windows Installer extracted the final MSI into the workspace. The extracted app archive matched the built package byte for byte.
- The signed APK passed signature and alignment checks, installed and launched on the Android emulator, and completed a fictional account setup. The native Settings screen displayed the new Save bar.
- A browser test issued a fictional report and confirmed that its original patient and test information and print settings were stored.

The APK uses the existing PathoMitra Android release key. The MSI uses the existing Windows application identity and is unsigned. Full physical-device testing, printer checks, and manual Narrator and TalkBack reviews are outside this verification.
