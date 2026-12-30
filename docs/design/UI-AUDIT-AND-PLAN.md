# PathoMitra UI audit and proposed interface guide

**Status** — Approved and applied in 1.0.1. See the [verification notes](UI-1.0.1-VERIFICATION.md). The original audit below reviews the shared React interface, dashboard and settings screens, and existing Windows-size and phone-size screenshots. Device testing is part of the proposed rollout.

## What is inconsistent today

| Priority | Area | Finding | Proposed fix |
| --- | --- | --- | --- |
| P0 | Settings and Report Templates | Templates has a compact Save in its top toolbar and a different Save or Done in the mobile preview sheet. Other settings use a larger Save Changes at the end of the content. | Give editable settings sections one shared bottom action bar. Keep template Undo, Redo, Reset, and Preview next to the editor tools. |
| P0 | Security and inline settings | Security has its own passcode, biometric, and erase actions alongside a generic Save Changes button. Data & Diagnostics already omits that generic button. The page's existing navigation warning focuses on template edits. | Provide one commit point per form. Give each independent security action a specific label and confirmation where applicable. Apply consistent handling of unsaved changes across deferred settings. |
| P0 | Forms and sheets | Shared buttons are pill-shaped while some screen-local buttons and inputs use different radii. Shared buttons define three heights, and confirmation sheets implement separate button styles. | Use shared buttons, fields, and a form footer with consistent focus, disabled, pending, and error states. |
| P1 | Page headings and lists | The dashboard shell has a title, some screens add a second title, and Overview uses the shared section heading component while the patient and doctor tables lay out their spacing separately. | Use one title per page, a shared list header and filter row, and one spacing rule between the toolbar and results. |
| P1 | Reports, Patients, Bills, and Doctors | Reports uses cards while other screens mix tables and lists with local spacing and action placement. | Use tables for wide records lists and stacked rows at narrow widths. Keep the same labels and action order. Retain cards for report content and summary widgets where they help scanning. |
| P1 | Android and narrow windows | The floating bottom navigation and page padding already reserve edge space. A new sticky footer could cover a field, navigation, or the keyboard if those offsets are handled separately. | Coordinate page content, keyboard and safe areas, navigation, and the action bar in the app shell. |
| P2 | Visual choices and feedback | A corner preference already exists, plus screen-local rounded classes. Success wording and button states vary. | Apply semantic radius tokens throughout. Preserve the existing rounded and sharp choices, with one consistent radius per control type in each mode. Use shared feedback patterns. |

### Code reviewed

- [Settings and template actions](../../src/pages/dashboard/SettingsPage.tsx#L1312) and [general settings footer](../../src/pages/dashboard/SettingsPage.tsx#L1696).
- [Buttons](../../src/components/ui/Button.tsx), [section headings](../../src/components/ui/Card.tsx), [sheet actions](../../src/components/ui/Sheet.tsx#L316), and [radius tokens](../../src/index.css#L308).
- [Dashboard shell](../../src/pages/dashboard/DashboardLayout.tsx#L648), [overview sections](../../src/pages/dashboard/OverviewPage.tsx#L331), [patient table](../../src/pages/dashboard/PatientsPage.tsx#L834), [doctor table](../../src/pages/dashboard/DoctorsPage.tsx#L505), and [bills title](../../src/pages/dashboard/BillsPage.tsx#L416).

## Proposed PathoMitra human interface guide

### Layout and geometry

| Decision | Proposed default |
| --- | --- |
| Spacing scale | 4, 8, 12, 16, 24, and 32 CSS px. Use 8 within a related control group, 16 from a heading to its table, filter row, or content, and 24 between sections. |
| Page gutters | 16 px in narrow layouts, 24 px in wide layouts. Align headings, filters, table edges, and footer controls to the same content grid. |
| Shape | 8 px default radius for buttons, inputs, and selects. Use 12 px for cards and tables, 16 px for dialogs and sheets. Use fully rounded shapes for avatars, switches, and status pills. Sharp mode uses corresponding smaller shared tokens. |
| Controls | 40 px standard control height on desktop. Android controls and icon actions get at least a 48 px interactive area, checked against Android's 48 dp touch target guidance. Desktop table rows can be compact while remaining comfortably clickable. |
| Typography | Use the existing offline font stack, with shared roles for page titles, section titles, body text, labels, and numeric data. Align numeric table columns to the end and use tabular numerals for amounts. |
| Color and icons | Keep the existing palettes and dark mode. Use one primary action within an action group. Pair status colors with labels. Use the existing icon family and accessible names for icon-only controls. |

### Actions, saving, and navigation

| Situation | Rule |
| --- | --- |
| Editable settings page | One persistent bottom action bar. On Windows it aligns to the right edge of the content. On Android it sits above bottom navigation and device insets, with a full-width Save when space is tight. |
| Button sizing | Save has the standard control height and a consistent minimum width on desktop. Keep its slot and width stable when disabled or saving. Show success beside the action or through accessible feedback. |
| Save state | Keep the bar in the same place on clean and dirty forms. Enable Save only when the form has valid changes. Preserve entries on failure, explain the error, and announce the outcome. |
| Settings that act immediately | Keep explicitly immediate controls inline, with clear feedback. Retain the current persistence behavior during the UI refactor. Use labels such as Change passcode, Create backup, and Restore backup for independent tasks. |
| Template preview | Keep preview controls with the preview. Closing the preview returns to the editor and its shared Save position. |
| Dialogs and sheets | Put commit and cancel actions in the shared footer. Use the same order and sizing within the same layout. Restore focus after closing and keep the focused field visible when the keyboard opens. |
| Lists | Put the main create action in the page header, filters above results, and item-specific actions on the row or its menu. Keep equivalent labels and status order on both platforms. |

The visual rules draw on Fluent 2 for spacing and action hierarchy. Android guidance informs touch targets and adapting to window size. WCAG informs keyboard focus and avoiding content hidden under sticky bars. [Fluent layout](https://fluent2.microsoft.design/layout), [Fluent buttons](https://fluent2.microsoft.design/components/web/react/core/button/usage), [Android accessibility](https://developer.android.com/guide/topics/ui/accessibility/apps), [Android adaptive layouts](https://developer.android.com/develop/ui/compose/layouts/adaptive/get-started-with-adaptive-apps), [WCAG focus visibility](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum).

## Approved implementation sequence

1. **Create the shared pieces.** Extend the existing CSS tokens and Button, Field, Card, and Sheet components. Add shared page headings, list headings and filters, and a form action bar. Record examples for light, dark, compact, and wide layouts.
2. **Prove the pattern in Settings.** Migrate Report Templates, profile and lab details, appearance, notifications, security, test settings, and Data & Diagnostics. Check unsaved edits, preview, validation, and security actions with fictional records and settings. Capture Windows and Android comparisons.
3. **Apply it to daily work.** Standardize Overview, Patients, Reports, Bills, Doctors, and Analytics. Carry the same controls into sign-in, record details, report preview, print, and confirmations. Preserve the workflow and printed report formats.
4. **Review on installed apps.** Check Windows at its minimum window width and common display scaling. Check Android in narrow portrait, landscape, and with the keyboard open. Test large text, dark mode, keyboard navigation, and representative Narrator and TalkBack journeys. Compare before and after screenshots and run the existing regression suite before packaging updated installers.

## How we will know it is done

- Save appears once, in the same place and size, across editable settings pages. Security, backup, and other independent actions have clear labels tied to their own task.
- A user can move between Patients, Reports, and Bills without relearning where search, filters, or the main action live.
- The last field and its validation message stay visible above bottom actions and the on-screen keyboard. Narrow layouts have no page-wide horizontal scroll. Wide tables may scroll inside their own region.
- Buttons and fields use the same radius within each appearance mode. Pages use shared spacing and headings, and any intentional exception is documented.
- Sign-in, saving settings, template preview, registering a patient, issuing and printing a report, taking a payment, and previewing a backup recovery work with fictional records in the installed builds.

The proposal covers the installed app interface. It preserves the stored data model, passcodes, report templates, billing logic, and existing appearance choices. This approval covers UI work and verification on Windows and Android.
