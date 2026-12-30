import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { motion } from 'motion/react';
import {
  User,
  Building2,
  Bell,
  Shield,
  ShieldCheck,
  KeyRound,
  Check,
  FileSignature,
  Activity,
  Trash2,
  Palette,
  Sun,
  Moon,
  Undo2,
  Redo2,
  RotateCcw,
  SlidersHorizontal,
  AlertTriangle,
  DatabaseBackup,
  ImagePlus,
  Microscope,
} from 'lucide-react';
import { useAuth, isValidPasscode, PIN_ERROR } from '../../contexts/AuthContext';
import { isNative } from '../../data';
import { THEME_OPTIONS, applyAppearance, applyTheme } from '../../lib/theme';
import {
  SegmentedControl,
  Switch,
  Sheet,
  Button,
  IconButton,
  ConfirmSheet,
  SaveBar,
  Select,
  Field,
  TextInput,
  FormActions,
  useToast,
} from '../../components/ui';
import { cn } from '../../lib/utils';
import { WORKSPACE_NAVIGATION } from '../../lib/workspace-navigation';
import AvatarIcon from '../../components/AvatarIcon';
import { avatarPresetLabel } from '../../components/avatarPresets';
import ReportPreview from '../../components/ReportPreview';
import { ReportSettingsPanel } from '../../components/ReportSettingsPanel';
import { PrivacyPolicySheet } from '../../components/PrivacyPolicy';
import DataBackupPanel from '../../components/DataBackupPanel';
import { readSettings, writeSettings, readCustomTests, type LabSettings } from '../../lib/settings';
import { processLogoFile } from '../../lib/brand-logo';
import { RECOMMENDED_LAYOUT_DEFAULTS } from '../../lib/report-layout';
import { buildReportLegalLines } from '../../lib/report-compliance';
import {
  CATEGORY_LABEL,
  resolvePrefs,
  type NotificationCategory,
  type NotificationPrefsPatch,
} from '../../lib/notification-engine';
import {
  currentPermission,
  isSupported,
  requestPermission,
  type BannerPermission,
} from '../../lib/desktop-notifications';
import { useEditHistory, useHistoryShortcuts } from '../../lib/use-edit-history';
import { openSampleReportPdf } from '../../lib/report-sample-pdf';
import { operatorStamp } from '../../lib/models';
import ManageTestsPanel from '../../components/ManageTestsPanel';
import type { PathologyTest } from '../../lib/pathology-tests';

/** Keys that make up the report-layout slice of the settings — the part the
 * templates tab edits, previews, saves and undoes. */
const TEMPLATE_SETTING_KEYS = [
  'reportTemplate',
  'shareTemplate',
  'reportMarginTop',
  'reportMarginBottom',
  'reportMarginLeft',
  'reportMarginRight',
  'shareMarginTop',
  'shareMarginBottom',
  'shareMarginLeft',
  'shareMarginRight',
  'reportTableBodyFontSize',
  'shareTableBodyFontSize',
  'tableBodyFontSize',
  'reportTitleFontSize',
  'patientInfoFontSize',
  'patientLineHeight',
  'reportSectionGap',
  'tableHeaderFontSize',
  'tableCellPadding',
  'notesFontSize',
  'footerFontSize',
  'sharingTemplateImage',
] as const;

type TemplateSettings = Pick<LabSettings, (typeof TEMPLATE_SETTING_KEYS)[number]>;

const pickTemplateSettings = (s: LabSettings): TemplateSettings => {
  const out = {} as TemplateSettings;
  for (const k of TEMPLATE_SETTING_KEYS) (out as Record<string, unknown>)[k] = s[k];
  return out;
};

/** The four alert families the engine can produce, in the order the panel shows them. */
const ALERT_TYPES: { value: NotificationCategory; label: string; help: string }[] = [
  {
    value: 'overdue',
    label: CATEGORY_LABEL.overdue,
    help: 'A patient whose collected tests still have no report.',
  },
  {
    value: 'draft',
    label: CATEGORY_LABEL.draft,
    help: 'A report saved as draft that was never signed and issued.',
  },
  {
    value: 'amended',
    label: CATEGORY_LABEL.amended,
    help: 'An already-issued report that somebody changed afterwards.',
  },
  {
    value: 'due',
    label: CATEGORY_LABEL.due,
    help: 'An invoice still marked pending after its payment window.',
  },
];

type ThresholdKey = 'overdueHours' | 'draftHours' | 'dueDays';

/** Editable lateness thresholds, bounded exactly like `sanitizeNotificationPrefs`. */
const THRESHOLD_FIELDS: {
  key: ThresholdKey;
  label: string;
  unit: string;
  min: number;
  max: number;
  fallback: number;
  help: string;
}[] = [
  {
    key: 'overdueHours',
    label: 'Awaiting report',
    unit: 'hrs',
    min: 1,
    max: 336,
    fallback: 24,
    help: 'Tests collected, no report issued.',
  },
  {
    key: 'draftHours',
    label: 'Unissued draft',
    unit: 'hrs',
    min: 1,
    max: 336,
    fallback: 24,
    help: 'Draft untouched since its last edit.',
  },
  {
    key: 'dueDays',
    label: 'Payment due',
    unit: 'days',
    min: 1,
    max: 90,
    fallback: 7,
    help: 'Invoice left pending after issue.',
  },
];

/** Patch that changes one threshold without touching the other two. */
const thresholdPatch = (key: ThresholdKey, value: number): NotificationPrefsPatch =>
  key === 'overdueHours'
    ? { overdueHours: value }
    : key === 'draftHours'
      ? { draftHours: value }
      : { dueDays: value };

/** Patch that changes one category flag without touching its siblings. */
const categoryPatch = (category: NotificationCategory, on: boolean): NotificationPrefsPatch => ({
  categories: { [category]: on } as NotificationPrefsPatch['categories'],
});

/**
 * One delivery-channel row: what it does, and whether this device can do it.
 *
 * There used to be a `missingHint` + jump-to-My-Profile affordance here, because
 * Email / SMS / WhatsApp each needed a destination saved on the profile. Those
 * channels were removed on 2026-10-11, and the one that is left — a system
 * banner — needs no destination, only the OS's permission, which the row reports
 * through `description`.
 */
function ChannelRow({
  title,
  description,
  checked,
  onChange,
  switchLabel,
  disabled,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  switchLabel: string;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4 p-4 bg-surface-container-low border border-outline-variant/30 rounded-2xl">
      <div className="min-w-0">
        <h4 className="font-bold text-primary">{title}</h4>
        <p className="text-xs text-on-surface-variant mt-1">{description}</p>
      </div>
      <Switch checked={checked} onChange={onChange} disabled={disabled} label={switchLabel} />
    </div>
  );
}

/** Settings sections in nav order — the single source for both the nav rail and
 * the ids a deep link is validated against. */
const SETTINGS_TABS = [
  { id: 'profile', label: 'My Profile', icon: User },
  { id: 'theme', label: 'Theme Settings', icon: Palette },
  { id: 'organization', label: 'Lab Organization', icon: Building2 },
  { id: 'templates', label: 'Report Templates', icon: FileSignature },
  { id: 'tests', label: 'Manage Tests', icon: Activity },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'security', label: 'Security', icon: Shield },
  { id: 'data', label: 'Data & Diagnostics', icon: DatabaseBackup },
];

const SETTINGS_SECTIONS = SETTINGS_TABS.map(tab => tab.id);

export default function SettingsPage({
  initialSection,
}: {
  /**
   * Section to open, from `?section=` — used by the Notification Center's
   * "Alert settings" link. Unknown values fall back to the profile.
   */
  initialSection?: string | null;
}) {
  const {
    user,
    role,
    eraseAllData,
    changePassword,
    renameAccount,
    setBiometric,
    biometricEnabled,
    biometricAvailable,
  } = useAuth();
  const toast = useToast();

  const [activeTab, setActiveTab] = useState(() =>
    initialSection && SETTINGS_SECTIONS.includes(initialSection) ? initialSection : 'profile',
  );
  const [activeTemplateTab, setActiveTemplateTab] = useState<'print' | 'share'>('print');
  const [saving, setSaving] = useState(false);
  const [settingsSheetOpen, setSettingsSheetOpen] = useState(false);
  const [openingSample, setOpeningSample] = useState(false);
  // Security tab: privacy-policy modal + account/data erasure (Play requires a
  // user-reachable deletion path — see Settings → Security → Danger zone).
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [eraseOpen, setEraseOpen] = useState(false);
  const [erasing, setErasing] = useState(false);

  const handleEraseAllData = useCallback(async () => {
    setErasing(true);
    try {
      await eraseAllData();
      toast.success('All data erased and account deleted.');
    } catch {
      toast.error('Could not erase data. Please try again.');
    } finally {
      setErasing(false);
      setEraseOpen(false);
    }
  }, [eraseAllData, toast]);

  const [formData, setFormData] = useState<LabSettings>(() => ({
    ...readSettings(),
    name: user?.displayName || '',
    // The email is *not* mirrored from the account — the local account has no
    // email field at all (`AuthContext.toUser()` returns `email: null`), so
    // seeding from it used to blank the saved address on every single save and
    // made the Email alert channel unreachable. It is the lab's own contact
    // address now, edited below like the phone number is.
    avatarSeed: user?.photoURL || readSettings().avatarSeed || 'default',
  }));

  /**
   * The exact lines the report footer will print for the *unsaved* form, so the
   * "Will print as" preview cannot drift from what `lib/report-layout` resolves
   * at export time — both call the same builder.
   */
  const formLegal = buildReportLegalLines(formData);

  // ---- Passcode change --------------------------------------------------
  // This panel used to be inert markup: uncontrolled inputs and a button with no
  // handler. An operator who believed they had rotated their passcode here had
  // changed nothing, which for a device holding patient records is worse than not
  // offering the control at all. Wired to the real local-account path now.
  const [currentPasscode, setCurrentPasscode] = useState('');
  const [newPasscode, setNewPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [passcodeError, setPasscodeError] = useState<string | null>(null);
  const [passcodeBusy, setPasscodeBusy] = useState(false);

  const handlePasscodeChange = useCallback(async () => {
    setPasscodeError(null);
    if (!currentPasscode || !newPasscode) {
      setPasscodeError('Enter your current passcode and the new one.');
      return;
    }
    if (!isValidPasscode(newPasscode)) {
      setPasscodeError(PIN_ERROR);
      return;
    }
    if (newPasscode !== confirmPasscode) {
      setPasscodeError('New passcodes do not match.');
      return;
    }
    if (newPasscode === currentPasscode) {
      setPasscodeError('Choose a passcode different from the current one.');
      return;
    }
    setPasscodeBusy(true);
    try {
      // The current passcode is verified inside the account store, through the
      // same escalating backoff as unlocking, so repeated guesses here are not a
      // free oracle. It is verified once: checking it here as well as there would
      // count a single typo as two failures.
      await changePassword(newPasscode, currentPasscode);
      setCurrentPasscode('');
      setNewPasscode('');
      setConfirmPasscode('');
      toast.success('Passcode updated.');
    } catch (e) {
      setPasscodeError((e as Error).message || 'Could not update the passcode.');
    } finally {
      setPasscodeBusy(false);
    }
  }, [currentPasscode, newPasscode, confirmPasscode, changePassword, toast]);

  const [biometricBusy, setBiometricBusy] = useState(false);
  const handleBiometricToggle = useCallback(
    async (enabled: boolean) => {
      // Enabling adds a permanent unlock factor, so it is authorised with the
      // current app passcode, not just the device credential. The field above is
      // reused rather than adding a second modal for one value.
      if (enabled && !currentPasscode) {
        toast.error('Enter your current passcode above to enable biometric unlock.');
        return;
      }
      setBiometricBusy(true);
      try {
        await setBiometric(enabled, enabled ? currentPasscode : undefined);
        toast.success(enabled ? 'Biometric unlock enabled.' : 'Biometric unlock turned off.');
        if (enabled) setCurrentPasscode('');
      } catch (e) {
        toast.error((e as Error).message || 'Could not change biometric unlock.');
      } finally {
        setBiometricBusy(false);
      }
    },
    [setBiometric, toast, currentPasscode],
  );

  const [showAvatarOptions, setShowAvatarOptions] = useState(false);
  const avatarOptions = [
    'microscope',
    'droplets',
    'activity',
    'flask',
    'syringe',
    'dna',
    'stethoscope',
    'pill',
    user?.photoURL?.startsWith('http') ? user.photoURL : 'user',
  ];

  // ---- App logo (branding) ----------------------------------------------
  // The file is validated + downscaled in the browser (lib/brand-logo) and
  // held in formData like every other setting: nothing is applied until
  // Save changes, so a rejected upload or a abandoned form can never leave a
  // half-installed brand behind.
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const handleLogoFile = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      // Allow re-picking the same file after a change of mind.
      e.target.value = '';
      if (!file) return;
      setLogoBusy(true);
      try {
        const dataUrl = await processLogoFile(file);
        setFormData(prev => ({ ...prev, brandLogoUrl: dataUrl }));
        toast.info('Logo ready — press Save Changes to apply it.');
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Could not read that logo file.');
      } finally {
        setLogoBusy(false);
      }
    },
    [toast],
  );

  const [customTests, setCustomTests] = useState<PathologyTest[]>(() => readCustomTests());

  const {
    themeId,
    themeMode,
    textSize,
    reduceMotion,
    reduceTransparency,
    cornerStyle,
    hapticsEnabled,
  } = formData;
  useEffect(() => {
    if (themeId) applyTheme(themeId, themeMode === 'dark' ? 'dark' : 'light');
    applyAppearance({
      textSize,
      reduceMotion,
      reduceTransparency,
      cornerStyle,
      hapticsEnabled,
    });
  }, [themeId, themeMode, textSize, reduceMotion, reduceTransparency, cornerStyle, hapticsEnabled]);

  // A second deep link while this page is already mounted (opening another
  // alert from the bell) must still switch sections.
  useEffect(() => {
    if (initialSection && SETTINGS_SECTIONS.includes(initialSection)) {
      setActiveTab(initialSection);
    }
  }, [initialSection]);

  const handleSave = async () => {
    if (saving || !settingsDirty) return;
    const name = formData.name.trim();
    if (activeTab === 'profile' && !name) {
      toast.error('Enter your full name before saving.');
      return;
    }
    setSaving(true);
    try {
      const wasRenamed = activeTab === 'profile' && name !== user?.displayName;
      if (wasRenamed) await renameAccount(name);
      const settings = wasRenamed ? { ...formData, name, labName: readSettings().labName } : formData;
      if (!writeSettings(settings)) {
        throw new Error('Could not save all settings. Your edits are still available. Try again.');
      }
      const next = readSettings();
      setFormData(next);
      setSavedSnapshot(next);
      templateHistory.reset(pickTemplateSettings(next));
      toast.success('Settings saved.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save settings.');
    } finally {
      setSaving(false);
    }
  };

  // ---- Report-template editing: history, dirty state, sample PDF ----------
  const [savedSnapshot, setSavedSnapshot] = useState<LabSettings>(formData);
  const templateSlice = useMemo(() => pickTemplateSettings(formData), [formData]);
  const templateHistory = useEditHistory<TemplateSettings>(templateSlice);
  // Latest formData for event handlers (assigned in an effect, never during
  // render). History entries are pushed from handlers — never from inside a
  // state updater, which StrictMode double-invokes.
  const latestFormRef = useRef(formData);
  useEffect(() => {
    latestFormRef.current = formData;
  }, [formData]);
  useHistoryShortcuts({
    undo: templateHistory.undo,
    redo: templateHistory.redo,
  });

  // Undo/redo restore: `current` only changes when the cursor moves, so the
  // edit flow (push) never loops through this effect.
  useEffect(() => {
    setFormData(prev => {
      const cur = templateHistory.current;
      return JSON.stringify(cur) === JSON.stringify(pickTemplateSettings(prev))
        ? prev
        : { ...prev, ...cur };
    });
  }, [templateHistory.current]);

  const patchTemplate = (patch: Partial<LabSettings>, commit: boolean) => {
    setFormData(prev => ({ ...prev, ...patch }));
    if (commit) templateHistory.push(pickTemplateSettings({ ...latestFormRef.current, ...patch }));
  };

  /**
   * Edit one slice of the notification preferences. `channels` and `categories`
   * are nested, so a partial patch is merged instead of replacing the group —
   * flipping SMS off must not switch WhatsApp on.
   */
  const patchPrefs = useCallback((patch: NotificationPrefsPatch) => {
    setFormData(prev => {
      const current = resolvePrefs(prev.notificationPrefs);
      return {
        ...prev,
        notificationPrefs: {
          ...current,
          ...patch,
          channels: { ...current.channels, ...(patch.channels ?? {}) },
          categories: { ...current.categories, ...(patch.categories ?? {}) },
        },
      };
    });
  }, []);

  /**
   * Banners need the *system's* permission, not just our preference — so the
   * toggle asks for it and reflects whatever the user actually answered. The
   * answer is async because on the app it comes from the notification plugin
   * rather than a browser global, so it is held in state and re-read on mount.
   */
  const [bannerPermission, setBannerPermission] = useState<BannerPermission>('prompt');

  useEffect(() => {
    let cancelled = false;
    void currentPermission().then(value => {
      if (!cancelled) setBannerPermission(value);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const toggleDesktopChannel = useCallback(
    async (next: boolean) => {
      if (!next) {
        patchPrefs({ channels: { desktop: false } });
        return;
      }
      if (!isSupported()) {
        toast.error('This device cannot show alert banners.');
        return;
      }
      const result = await requestPermission();
      setBannerPermission(result);
      patchPrefs({ channels: { desktop: result === 'granted' } });
      if (result === 'granted') {
        toast.success('Banners allowed. Press Save Changes to keep them on.');
      } else if (result === 'denied') {
        toast.warning(
          'Notifications are blocked for PathoMitra. Allow them in your settings first.',
        );
      } else if (result === 'unsupported') {
        toast.error('This device cannot show alert banners.');
      } else {
        toast.warning('Choose “Allow” to get alert banners.');
      }
    },
    [patchPrefs, toast],
  );

  const notificationPrefs = resolvePrefs(formData.notificationPrefs);

  const bannerDescription =
    bannerPermission === 'granted'
      ? 'Allowed. Critical and warning alerts appear as system banners.'
      : bannerPermission === 'denied'
        ? 'Notifications are blocked for PathoMitra. Allow them in your device or site settings, then switch this back on.'
        : bannerPermission === 'unsupported'
          ? 'This device offers no way for the app to post a banner, so the switch is unavailable.'
          : 'Asks your device or browser for permission when you switch this on.';

  const isDirty = useMemo(
    () =>
      JSON.stringify(pickTemplateSettings(formData)) !==
      JSON.stringify(pickTemplateSettings(savedSnapshot)),
    [formData, savedSnapshot],
  );

  const resetToRecommended = () => {
    const next = { ...latestFormRef.current, ...RECOMMENDED_LAYOUT_DEFAULTS };
    setFormData(next);
    templateHistory.push(pickTemplateSettings(next), true);
  };

  const handlePreviewPdf = async () => {
    setOpeningSample(true);
    try {
      // The panel's Print / Share choice decides which margins, template and
      // font sizes the sample must be drawn with — previewing the other one is
      // how the button used to disagree with the page on screen.
      const message = await openSampleReportPdf(formData, activeTemplateTab);
      if (message) toast.warning(message);
    } catch (err) {
      console.error('Could not build the sample PDF:', err);
      toast.error('Could not build the sample PDF. Check the margin values first.');
    } finally {
      setOpeningSample(false);
    }
  };

  const settingsDirty = JSON.stringify(formData) !== JSON.stringify(savedSnapshot);
  const showSaveBar = activeTab !== 'data' && activeTab !== 'tests';
  const [discardTarget, setDiscardTarget] = useState<string | null>(null);
  const [pendingNavigation, setPendingNavigation] = useState<(() => void) | null>(null);

  useEffect(() => {
    if (!settingsDirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    const guard = (event: Event) => {
      const proceed = (event as CustomEvent<() => void>).detail;
      event.preventDefault();
      setPendingNavigation(() => proceed);
    };
    window.addEventListener('beforeunload', warn);
    window.addEventListener(WORKSPACE_NAVIGATION, guard);
    return () => {
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener(WORKSPACE_NAVIGATION, guard);
    };
  }, [settingsDirty]);

  const goToTab = (nextTab: string) => {
    if (nextTab === activeTab || saving) return;
    if (settingsDirty) {
      setDiscardTarget(nextTab);
      return;
    }
    if (activeTab === 'data') {
      const next = readSettings();
      setFormData(next);
      setSavedSnapshot(next);
      templateHistory.reset(pickTemplateSettings(next));
    }
    setActiveTab(nextTab);
  };

  return (
    <div className="settings-workspace mx-auto max-w-5xl">
      <div className="grid gap-6 xl:grid-cols-[14rem_minmax(0,1fr)] xl:gap-8">
        <nav aria-label="Settings sections" className="min-w-0">
          <div className="xl:hidden">
            <Select aria-label="Settings section" value={activeTab} onChange={event => goToTab(event.target.value)}>
              {SETTINGS_TABS.map(tab => <option key={tab.id} value={tab.id}>{tab.label}</option>)}
            </Select>
          </div>
          <div className="hidden flex-col gap-2 xl:flex">
            {SETTINGS_TABS.map(tab => (
              <button
                key={tab.id}
                onClick={() => goToTab(tab.id)}
                aria-current={activeTab === tab.id ? 'true' : undefined}
                className={cn(
                  'ui-control flex min-h-11 shrink-0 items-center gap-3 px-3 py-2.5 text-left text-sm font-semibold whitespace-nowrap transition xl:w-full',
                  activeTab === tab.id
                    ? 'bg-primary-container text-on-primary-container shadow-card'
                    : 'border border-outline-variant/30 bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-low hover:text-primary',
                )}
              >
                <tab.icon className="h-5 w-5 shrink-0" />
                {tab.label}
              </button>
            ))}
          </div>
        </nav>

        <div className="min-w-0">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.14, ease: 'easeOut' }}
            className="settings-content min-w-0"
          >
            {activeTab === 'profile' && (
              <div className="max-w-[40rem] space-y-4">
                <div>
                  <h2 className="ui-section-title mb-1">My Profile</h2>
                  <p className="text-sm text-on-surface-variant">
                    Update your personal information and contact details.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 border-b border-outline-variant/20 pb-4">
                  <div className="h-14 w-14 shrink-0 rounded-full bg-surface-container border border-outline-variant/30 overflow-hidden shadow-inner flex items-center justify-center">
                    <AvatarIcon seed={formData.avatarSeed} pad="p-3" />
                  </div>
                  <div className="relative">
                    <Button variant="outline" aria-expanded={showAvatarOptions} aria-controls="profile-avatar-options"
                      onClick={() => setShowAvatarOptions(open => !open)}>
                      Change avatar
                    </Button>
                    {showAvatarOptions && (
                      <div id="profile-avatar-options" className="absolute left-0 top-full z-50 mt-2 grid w-48 grid-cols-3 gap-2 rounded-xl border border-outline-variant/30 bg-surface-container-lowest p-2 shadow-float">
                        {avatarOptions.map(seed => (
                          <button
                            key={seed}
                            title={avatarPresetLabel(seed)}
                            aria-label={avatarPresetLabel(seed)}
                            aria-pressed={formData.avatarSeed === seed}
                            onClick={() => {
                              setFormData({ ...formData, avatarSeed: seed });
                              setShowAvatarOptions(false);
                            }}
                            className={`h-12 w-12 flex items-center justify-center rounded-full overflow-hidden border-2 transition-transform duration-150 hover:scale-105 active:scale-95 ${formData.avatarSeed === seed ? 'border-primary shadow-card' : 'border-transparent hover:border-outline-variant/60'}`}
                          >
                            <AvatarIcon seed={seed} pad="p-3" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
                  <Field label="Full name">
                    <TextInput autoComplete="name" value={formData.name}
                      onChange={event => setFormData({ ...formData, name: event.target.value })} />
                  </Field>
                  <Field label="Email address" hint="For email alerts and daily summaries.">
                    <TextInput type="email" autoComplete="email" value={formData.email} placeholder="lab@example.com"
                      onChange={event => setFormData({ ...formData, email: event.target.value })} />
                  </Field>
                  <Field label="Phone number">
                    <TextInput type="tel" autoComplete="tel" value={formData.phone} placeholder="+91 98765 43210"
                      onChange={event => setFormData({ ...formData, phone: event.target.value })} />
                  </Field>
                  <Field label="Role">
                    <TextInput readOnly value={role ? role[0].toUpperCase() + role.slice(1) : 'Staff'} />
                  </Field>
                </div>
              </div>
            )}

            {activeTab === 'theme' && (
              <div className="space-y-6">
                <div>
                  <h2 className="ui-section-title mb-1">Theme Settings</h2>
                  <p className="text-sm text-on-surface-variant">
                    Personalize the workspace — appearance and accent palette update instantly.
                  </p>
                </div>

                {/* Appearance — light / dark */}
                <div className="rounded-2xl border border-outline-variant/40 bg-surface-container-lowest p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                    <div>
                      <p className="text-sm font-bold text-on-surface">Appearance</p>
                      <p className="text-xs text-on-surface-variant mt-0.5">
                        Choose light or dark mode. Preview updates as you edit.
                      </p>
                    </div>
                    <div className="w-full sm:w-56 sm:shrink-0">
                      <SegmentedControl
                        id="appearance"
                        aria-label="Color mode"
                        value={
                          (formData.themeMode === 'dark' ? 'dark' : 'light') as 'light' | 'dark'
                        }
                        onChange={v => setFormData({ ...formData, themeMode: v })}
                        items={[
                          { value: 'light', label: 'Light', icon: <Sun className="w-3.5 h-3.5" /> },
                          { value: 'dark', label: 'Dark', icon: <Moon className="w-3.5 h-3.5" /> },
                        ]}
                      />
                    </div>
                  </div>
                </div>

                {/* Comfort & accessibility — text scale, corners, motion */}
                <div className="rounded-2xl border border-outline-variant/40 bg-surface-container-lowest p-5 space-y-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                    <div>
                      <p className="text-sm font-bold text-on-surface">Text size</p>
                      <p className="text-xs text-on-surface-variant mt-0.5">
                        Scales interface text across the whole app.
                      </p>
                    </div>
                    <div className="w-full sm:w-56 sm:shrink-0">
                      <SegmentedControl
                        id="text-size"
                        aria-label="Text size"
                        value={formData.textSize}
                        onChange={v => setFormData({ ...formData, textSize: v })}
                        items={[
                          { value: 'sm', label: 'Small' },
                          { value: 'md', label: 'Default' },
                          { value: 'lg', label: 'Large' },
                        ]}
                      />
                    </div>
                  </div>
                  <div className="flex flex-col gap-3 border-t border-outline-variant/30 pt-5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                    <div>
                      <p className="text-sm font-bold text-on-surface">Corner style</p>
                      <p className="text-xs text-on-surface-variant mt-0.5">
                        Rounded or sharp corners on cards and controls.
                      </p>
                    </div>
                    <div className="w-full sm:w-56 sm:shrink-0">
                      <SegmentedControl
                        id="corner-style"
                        aria-label="Corner style"
                        value={formData.cornerStyle}
                        onChange={v => setFormData({ ...formData, cornerStyle: v })}
                        items={[
                          { value: 'rounded', label: 'Rounded' },
                          { value: 'sharp', label: 'Sharp' },
                        ]}
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-4 border-t border-outline-variant/30 pt-5">
                    <div>
                      <p className="text-sm font-bold text-on-surface">Reduce motion</p>
                      <p className="text-xs text-on-surface-variant mt-0.5">
                        Minimise animations and transitions everywhere.
                      </p>
                    </div>
                    <Switch
                      checked={!!formData.reduceMotion}
                      onChange={v => setFormData({ ...formData, reduceMotion: v })}
                      label="Reduce motion"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4 border-t border-outline-variant/30 pt-5">
                    <div>
                      <p className="text-sm font-bold text-on-surface">Reduce transparency</p>
                      <p className="text-xs text-on-surface-variant mt-0.5">
                        Replace frosted blur with solid surfaces — lighter on older phones.
                      </p>
                    </div>
                    <Switch
                      checked={!!formData.reduceTransparency}
                      onChange={v => setFormData({ ...formData, reduceTransparency: v })}
                      label="Reduce transparency"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4 border-t border-outline-variant/30 pt-5">
                    <div>
                      <p className="text-sm font-bold text-on-surface">Haptic feedback</p>
                      <p className="text-xs text-on-surface-variant mt-0.5">
                        Subtle vibration on taps and alerts (on supported devices).
                      </p>
                    </div>
                    <Switch
                      checked={formData.hapticsEnabled !== false}
                      onChange={v => setFormData({ ...formData, hapticsEnabled: v })}
                      label="Haptic feedback"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 fold:grid-cols-2 gap-4">
                  {THEME_OPTIONS.map(theme => {
                    const isSelected = (formData.themeId || 'navy') === theme.id;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => setFormData({ ...formData, themeId: theme.id })}
                        className={`p-5 rounded-2xl border text-left flex items-center justify-between transition duration-250 cursor-pointer ${
                          isSelected
                            ? 'border-primary bg-primary/5 ring-1 ring-primary shadow-card scale-[1.01]'
                            : 'border-outline-variant/30 bg-surface-container-lowest hover:bg-surface-container-low hover:border-primary/45'
                        }`}
                      >
                        <div className="flex items-center gap-4">
                          <div
                            className="w-10 h-10 rounded-full border border-black/10 shadow-card flex items-center justify-center transition-transform"
                            style={{ backgroundColor: theme.swatches[1] }}
                          >
                            {isSelected && <Check className="w-5 h-5 text-white" />}
                          </div>
                          <div>
                            <span
                              className={`font-bold block text-sm ${isSelected ? 'text-primary' : 'text-on-surface'}`}
                            >
                              {theme.name}
                            </span>
                            <span className="text-xs text-on-surface-variant font-medium">
                              {(theme.id === 'navy' && 'Confident blue — the signature look') ||
                                (theme.id === 'teal' && 'Calm clinical teal for busy benches') ||
                                (theme.id === 'amethyst' && 'Refined violet with depth') ||
                                (theme.id === 'slate' && 'Neutral graphite, zero noise') ||
                                (theme.id === 'maroon' && 'Bold hematology crimson')}
                            </span>
                          </div>
                        </div>

                        <div className="flex gap-1 shrink-0 bg-surface-container/50 p-2 rounded-xl border border-outline-variant/10">
                          <span
                            className="w-4 h-4 rounded-full border border-black/5"
                            style={{ backgroundColor: theme.swatches[0] }}
                          />
                          <span
                            className="w-4 h-4 rounded-full border border-black/5"
                            style={{ backgroundColor: theme.swatches[1] }}
                          />
                          <span
                            className="w-4 h-4 rounded-full border border-black/5"
                            style={{ backgroundColor: theme.swatches[2] }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {activeTab === 'organization' && (
              <div className="space-y-6">
                <div>
                  <h2 className="ui-section-title mb-1">Lab Organization</h2>
                  <p className="text-sm text-on-surface-variant">
                    Manage your laboratory details and facility information.
                  </p>
                </div>

                <div className="space-y-6">
                  <div className="space-y-1">
                    <label
                      htmlFor="lab-name"
                      className="text-xs font-black text-primary uppercase ml-1"
                    >
                      Laboratory Name
                    </label>
                    <input
                      id="lab-name"
                      type="text"
                      value={formData.labName}
                      onChange={e => setFormData({ ...formData, labName: e.target.value })}
                      className="w-full px-4 py-3 bg-surface-container-low border border-outline-variant/30 rounded-xl focus:border-accent"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="lab-address"
                      className="text-xs font-black text-primary uppercase ml-1"
                    >
                      Physical Address
                    </label>
                    <textarea
                      id="lab-address"
                      value={formData.address}
                      onChange={e => setFormData({ ...formData, address: e.target.value })}
                      placeholder="Enter full lab address..."
                      className="w-full px-4 py-3 bg-surface-container-low border border-outline-variant/30 rounded-xl focus:border-accent resize-none min-h-[100px]"
                    />
                  </div>
                </div>

                {/* App logo. Once saved it replaces the built-in microscope on
                    the start-up splash, the sign-in tile, the tab icon and the
                    dashboard — except the logged-in Overview home page, which
                    keeps the splash-screen microscope mark by owner decision
                    (2026-10-11). Stored inline as a data URL, so it works
                    offline and travels with backups. */}
                <div className="space-y-4 rounded-2xl border border-outline-variant/30 bg-surface-container-low p-5">
                  <div className="flex items-center gap-4">
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-[18px] bg-primary text-on-primary shadow-card">
                      {formData.brandLogoUrl ? (
                        <img
                          src={formData.brandLogoUrl}
                          alt=""
                          aria-hidden="true"
                          className="h-full w-full object-contain p-1"
                        />
                      ) : (
                        <Microscope className="h-7 w-7" aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-sm font-bold text-on-surface">App logo</h4>
                      <p className="text-xs text-on-surface-variant leading-relaxed mt-1">
                        Your logo appears on the start-up splash, the sign-in screen, the browser
                        tab icon and the dashboard — except the Overview home page, which keeps the
                        default microscope mark. PNG, JPG, WebP, GIF or SVG, up to 5 MB.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                      className="hidden"
                      onChange={handleLogoFile}
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={logoBusy}
                      onClick={() => logoInputRef.current?.click()}
                    >
                      <ImagePlus className="h-4 w-4 mr-1.5" aria-hidden="true" />
                      {logoBusy
                        ? 'Processing…'
                        : formData.brandLogoUrl
                          ? 'Replace logo'
                          : 'Upload logo'}
                    </Button>
                    {formData.brandLogoUrl && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setFormData({ ...formData, brandLogoUrl: '' })}
                      >
                        Use default logo
                      </Button>
                    )}
                  </div>

                  <p className="text-[11px] text-on-surface-variant">
                    Preview above updates immediately; press <b>Save Changes</b> to apply the logo
                    across the app.
                  </p>
                </div>

                {/* Report credentials & legal footer.
                    PathoMitra cannot verify an accreditation or sign a report —
                    there is no signing service and no registry check. So the
                    accreditation line is opt-in, gated on an explicit
                    attestation, and prints nothing at all when unset. */}
                <div className="space-y-4 rounded-2xl border border-outline-variant/30 bg-surface-container-low p-5">
                  <div>
                    <h4 className="text-sm font-bold text-on-surface">Report footer credentials</h4>
                    <p className="text-xs text-on-surface-variant leading-relaxed mt-1">
                      What appears on every issued report under your laboratory name. Leave this
                      empty unless you personally hold the credential — the app prints exactly what
                      you enter here and nothing else.
                    </p>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="lab-licence-number"
                      className="text-xs font-black text-primary uppercase ml-1"
                    >
                      Lab Registration / Licence No.
                    </label>
                    <input
                      id="lab-licence-number"
                      type="text"
                      maxLength={120}
                      value={formData.licenceNumber}
                      onChange={e => setFormData({ ...formData, licenceNumber: e.target.value })}
                      placeholder="e.g. the number your state authority issued to this lab"
                      className="w-full px-4 py-3 bg-surface-container-low border border-outline-variant/30 rounded-xl focus:border-accent"
                    />
                  </div>

                  <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-outline-variant/40 bg-surface p-4">
                    <input
                      type="checkbox"
                      checked={formData.accreditationAttestedAt !== ''}
                      onChange={e => {
                        if (e.target.checked) {
                          setFormData({
                            ...formData,
                            accreditationAttestedAt: new Date().toISOString(),
                          });
                        } else {
                          // Claim withdrawn: clear the credential too, so a stale
                          // body/number can't keep printing after the tick is gone.
                          setFormData({
                            ...formData,
                            accreditationAttestedAt: '',
                            accreditationBody: '',
                            accreditationNumber: '',
                          });
                        }
                      }}
                      className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--md-sys-color-primary,#0a5ea6)]"
                      aria-describedby="accreditation-attestation-help"
                    />
                    <span
                      className="text-xs leading-relaxed text-on-surface"
                      id="accreditation-attestation-help"
                    >
                      I confirm this laboratory personally holds the accreditation entered below,
                      and I accept full responsibility for that claim appearing on issued patient
                      reports.
                    </span>
                  </label>

                  {formData.accreditationAttestedAt !== '' && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <label
                          htmlFor="lab-accreditation-body"
                          className="text-xs font-black text-primary uppercase ml-1"
                        >
                          Accrediting Body
                        </label>
                        <input
                          id="lab-accreditation-body"
                          type="text"
                          maxLength={120}
                          value={formData.accreditationBody}
                          onChange={e =>
                            setFormData({ ...formData, accreditationBody: e.target.value })
                          }
                          className="w-full px-4 py-3 bg-surface-container-low border border-outline-variant/30 rounded-xl focus:border-accent"
                        />
                      </div>
                      <div className="space-y-1">
                        <label
                          htmlFor="lab-accreditation-number"
                          className="text-xs font-black text-primary uppercase ml-1"
                        >
                          Accreditation No.
                        </label>
                        <input
                          id="lab-accreditation-number"
                          type="text"
                          maxLength={120}
                          value={formData.accreditationNumber}
                          onChange={e =>
                            setFormData({ ...formData, accreditationNumber: e.target.value })
                          }
                          className="w-full px-4 py-3 bg-surface-container-low border border-outline-variant/30 rounded-xl focus:border-accent"
                        />
                      </div>
                    </div>
                  )}

                  <div className="rounded-xl bg-surface-container-lowest p-3.5">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-on-surface-variant mb-1.5">
                      Will print as
                    </p>
                    <div className="space-y-0.5 text-[11px] italic leading-relaxed text-on-surface-variant">
                      {[
                        formLegal.tagline,
                        formData.licenceNumber.trim()
                          ? `Registration no. ${formData.licenceNumber.trim()}`
                          : '',
                        formLegal.signer,
                        formLegal.disclaimer,
                      ]
                        .filter(Boolean)
                        .map(line => (
                          <p key={line} className="break-words">
                            {line}
                          </p>
                        ))}
                    </div>
                    {formData.accreditationAttestedAt !== '' &&
                      !formData.accreditationBody.trim() && (
                        <p className="mt-2 text-[10.5px] font-semibold text-warning">
                          Accreditation is ticked but no body and number are entered, so nothing
                          prints yet.
                        </p>
                      )}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'notifications' && (
              <div className="space-y-8">
                <div>
                  <h2 className="ui-section-title mb-1">Notifications</h2>
                  <p className="text-sm text-on-surface-variant">
                    Alerts are computed from your own records — nothing is scheduled or pushed by a
                    server. Choose what the lab should be told about, how long it may take, and
                    where an alert can be sent from the bell in the header.
                  </p>
                </div>

                {/* --- What to alert on --- */}
                <section className="space-y-3">
                  <h4 className="text-xs font-black text-primary uppercase ml-1">Alert types</h4>
                  <div className="space-y-3">
                    {ALERT_TYPES.map(type => (
                      <div
                        key={type.value}
                        className="flex items-center justify-between gap-4 p-4 bg-surface-container-low border border-outline-variant/30 rounded-2xl"
                      >
                        <div className="min-w-0">
                          <h4 className="font-bold text-primary">{type.label}</h4>
                          <p className="text-xs text-on-surface-variant mt-1">{type.help}</p>
                        </div>
                        <Switch
                          checked={notificationPrefs.categories[type.value]}
                          onChange={v => patchPrefs(categoryPatch(type.value, v))}
                          label={`Alert me about ${type.label.toLowerCase()}`}
                        />
                      </div>
                    ))}
                  </div>
                </section>

                {/* --- Thresholds --- */}
                <section className="space-y-3">
                  <h4 className="text-xs font-black text-primary uppercase ml-1">
                    How long before something counts as late
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    {THRESHOLD_FIELDS.map(field => (
                      <div key={field.key} className="space-y-1">
                        <label
                          htmlFor={`notification-${field.key}`}
                          className="text-xs font-black text-primary uppercase ml-1"
                        >
                          {field.label}
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            id={`notification-${field.key}`}
                            type="number"
                            inputMode="numeric"
                            min={field.min}
                            max={field.max}
                            step={1}
                            value={notificationPrefs[field.key]}
                            onChange={e =>
                              patchPrefs(
                                thresholdPatch(field.key, Number(e.target.value) || field.fallback),
                              )
                            }
                            className="w-full px-4 py-3 bg-surface-container-low border border-outline-variant/30 rounded-xl focus:border-accent"
                          />
                          <span className="text-xs font-bold text-on-surface-variant shrink-0">
                            {field.unit}
                          </span>
                        </div>
                        <p className="text-[11px] text-on-surface-variant ml-1">{field.help}</p>
                      </div>
                    ))}
                  </div>
                  <p className="text-xs text-on-surface-variant ml-1">
                    Anything past twice these limits is escalated to <strong>critical</strong> and
                    shows a red badge.
                  </p>
                </section>

                {/* --- Delivery --- */}
                <section className="space-y-3">
                  <h4 className="text-xs font-black text-primary uppercase ml-1">
                    How alerts reach you
                  </h4>
                  <div className="space-y-3">
                    <ChannelRow
                      title="Alert banners"
                      description={bannerDescription}
                      checked={notificationPrefs.channels.desktop}
                      onChange={toggleDesktopChannel}
                      disabled={bannerPermission === 'unsupported' || bannerPermission === 'denied'}
                      switchLabel="Show alert banners"
                    />
                  </div>
                  <p className="text-[11px] text-on-surface-variant ml-1 leading-relaxed">
                    A banner is posted by your own device or browser and repeats the alert already
                    listed in the notification centre — the lab never sends anything anywhere.
                  </p>
                </section>
              </div>
            )}

            {activeTab === 'templates' && (
              <div className="@container space-y-4">
                <h2 className="ui-section-title">Report Templates</h2>
                <div className="template-toolbar">
                  <div className="template-mode">
                    <SegmentedControl
                      id="report-template-tab"
                      aria-label="Report template type"
                      className="w-full"
                      size="sm"
                      value={activeTemplateTab}
                      onChange={v => setActiveTemplateTab(v)}
                      items={[
                        { value: 'print', label: 'Print' },
                        { value: 'share', label: 'Share' },
                      ]}
                    />
                  </div>
                  <div className="template-edit-actions">
                    <IconButton
                      label="Undo"
                      size="sm"
                      variant="neutral"
                      disabled={!templateHistory.canUndo}
                      onClick={templateHistory.undo}
                    >
                      <Undo2 className="h-4 w-4" />
                    </IconButton>
                    <IconButton
                      label="Redo"
                      size="sm"
                      variant="neutral"
                      disabled={!templateHistory.canRedo}
                      onClick={templateHistory.redo}
                    >
                      <Redo2 className="h-4 w-4" />
                    </IconButton>
                    <IconButton
                      label="Reset layout"
                      variant="neutral"
                      onClick={resetToRecommended}
                    >
                      <RotateCcw className="h-4 w-4" />
                    </IconButton>
                  </div>
                </div>

                {/* Side-by-side splits the remaining width roughly in half. The
                    old 1fr / 360-440px split starved the controls column: on a
                    1280px screen (sidebar + section nav already spent) the editor
                    collapsed to ~215px while the preview kept 440px. The 18rem
                    floor keeps the sliders legible; the preview re-fits itself to
                    whatever width is left.

                    Split on the COLUMN, not the viewport (`@container` is on the
                    wrapper above): the column has already paid for the nav rail, this
                    page's section nav and the card's own padding, so a viewport `xl:`
                    edge was 1280px of *window* for whatever width happened to be
                    left — it fired too early behind an expanded rail (a 616px column
                    starved both halves) and too late behind a collapsed one. `@xl` =
                    36rem = 576px of real editing width gets the split with a 15rem
                    controls floor; from `@2xl` (42rem) the 18rem floor takes over.
                    Below 576 the preview owns the column and the settings live in
                    the sheet — a 455px column cannot hold an A4 page and a slider.
                    Note the `1fr` split is weighted to the preview, which is the
                    point of the tab. */}
                <div className="grid grid-cols-1 items-start gap-6 @xl:grid-cols-[minmax(15rem,0.85fr)_minmax(0,1.15fr)] @2xl:grid-cols-[minmax(18rem,1fr)_minmax(0,1fr)]">
                  {/* Live preview first — it is the point of the whole tab */}
                  <div className="@xl:order-2 @xl:sticky @xl:top-6">
                    <ReportPreview
                      settings={formData}
                      mode={activeTemplateTab}
                      onPreviewPdf={handlePreviewPdf}
                      previewBusy={openingSample}
                      onMarginChange={(patch, commit) => patchTemplate(patch, commit)}
                    />
                  </div>

                  {/* Wide column: controls inline */}
                  <div className="hidden @xl:order-1 @xl:block">
                    <ReportSettingsPanel
                      settings={formData}
                      mode={activeTemplateTab}
                      onChange={patch => patchTemplate(patch, false)}
                      onCommit={patch => patchTemplate(patch, true)}
                    />
                  </div>

                  {/* Narrow column: preview owns the screen, settings live in a sheet */}
                  <div className="@xl:hidden">
                    <Button
                      fullWidth
                      size="lg"
                      variant="primary"
                      onClick={() => setSettingsSheetOpen(true)}
                    >
                      <SlidersHorizontal className="h-4 w-4" /> Edit layout
                      {isDirty && (
                        <span className="ml-1 h-2 w-2 rounded-full bg-warning" aria-hidden="true" />
                      )}
                    </Button>
                  </div>
                </div>

                <Sheet
                  open={settingsSheetOpen}
                  onClose={() => setSettingsSheetOpen(false)}
                  title={activeTemplateTab === 'print' ? 'Print template' : 'Share template'}
                  description="Changes appear live on the report behind this panel."
                  width="md"
                  footer={
                    <FormActions>
                      <Button variant="outline" onClick={resetToRecommended}>
                        <RotateCcw className="h-4 w-4" /> Reset layout
                      </Button>
                      <Button onClick={() => setSettingsSheetOpen(false)}>Done</Button>
                    </FormActions>
                  }
                >
                  <ReportSettingsPanel
                    settings={formData}
                    mode={activeTemplateTab}
                    onChange={patch => patchTemplate(patch, false)}
                    onCommit={patch => patchTemplate(patch, true)}
                  />
                </Sheet>
              </div>
            )}

            {activeTab === 'tests' && (
              <ManageTestsPanel
                customTests={customTests}
                onCustomTestsChange={setCustomTests}
                actor={operatorStamp(user)}
              />
            )}

            {activeTab === 'security' && (
              <div className="space-y-6">
                <div>
                  <h2 className="ui-section-title mb-1">Security</h2>
                  <p className="text-sm text-on-surface-variant">
                    Manage your passcode, auto-lock and account protection.
                  </p>
                </div>

                <div className="space-y-4">
                  <div className="p-4 bg-surface-container-low border border-outline-variant/30 rounded-2xl space-y-4">
                    <h4 className="font-bold text-primary flex items-center gap-2">
                      <KeyRound className="w-4 h-4" aria-hidden="true" /> Change passcode
                    </h4>
                    {passcodeError && (
                      <p
                        role="alert"
                        className="rounded-xl bg-error-container px-3 py-2 text-xs font-semibold text-on-error-container"
                      >
                        {passcodeError}
                      </p>
                    )}
                    <div className="grid grid-cols-1 gap-3">
                      <div>
                        <label
                          htmlFor="current-passcode"
                          className="mb-1 block text-[11px] font-bold uppercase text-on-surface-variant"
                        >
                          Current passcode
                        </label>
                        <input
                          id="current-passcode"
                          type="password"
                          autoComplete="current-password"
                          value={currentPasscode}
                          onChange={e => setCurrentPasscode(e.target.value)}
                          className="w-full px-4 py-2 bg-surface-container-lowest border border-outline-variant/30 rounded-xl focus:border-accent"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="new-passcode"
                          className="mb-1 block text-[11px] font-bold uppercase text-on-surface-variant"
                        >
                          New passcode
                        </label>
                        <input
                          id="new-passcode"
                          type="password"
                          autoComplete="new-password"
                          value={newPasscode}
                          onChange={e => setNewPasscode(e.target.value)}
                          aria-describedby="passcode-policy-help"
                          className="w-full px-4 py-2 bg-surface-container-lowest border border-outline-variant/30 rounded-xl focus:border-accent"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="confirm-passcode"
                          className="mb-1 block text-[11px] font-bold uppercase text-on-surface-variant"
                        >
                          Confirm new passcode
                        </label>
                        <input
                          id="confirm-passcode"
                          type="password"
                          autoComplete="new-password"
                          value={confirmPasscode}
                          onChange={e => setConfirmPasscode(e.target.value)}
                          className="w-full px-4 py-2 bg-surface-container-lowest border border-outline-variant/30 rounded-xl focus:border-accent"
                        />
                      </div>
                    </div>
                    <p id="passcode-policy-help" className="text-xs text-on-surface-variant">
                      {PIN_ERROR}
                    </p>
                    <button
                      type="button"
                      onClick={handlePasscodeChange}
                      disabled={passcodeBusy}
                      className="px-4 py-2 bg-primary-container hover:opacity-90 disabled:opacity-50 text-on-primary-container text-sm font-bold rounded-xl transition"
                    >
                      {passcodeBusy ? 'Updating…' : 'Update passcode'}
                    </button>
                  </div>

                  {/* Auto-lock. Before this the only way to lock the console was
                      the manual Log out button, so an abandoned desk kept every
                      patient record open indefinitely. */}
                  <div className="p-4 bg-surface-container-low border border-outline-variant/30 rounded-2xl space-y-3">
                    <h4 className="font-bold text-primary flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4" aria-hidden="true" /> Auto-lock
                    </h4>
                    <div>
                      <label
                        htmlFor="auto-lock-select"
                        className="mb-1 block text-[11px] font-bold uppercase text-on-surface-variant"
                      >
                        Re-lock after inactivity
                      </label>
                      <select
                        id="auto-lock-select"
                        value={String(formData.autoLockSeconds)}
                        onChange={e =>
                          setFormData({ ...formData, autoLockSeconds: Number(e.target.value) })
                        }
                        className="w-full px-4 py-2 bg-surface-container-lowest border border-outline-variant/30 rounded-xl focus:border-accent"
                      >
                        <option value="30">30 seconds</option>
                        <option value="120">2 minutes</option>
                        <option value="300">5 minutes</option>
                        <option value="900">15 minutes</option>
                        <option value="0">Never on idle</option>
                      </select>
                    </div>
                    <p className="text-xs text-on-surface-variant">
                      Swapping to another app always locks the console, whatever you choose here.
                      Save these settings to apply the new interval.
                    </p>
                  </div>

                  {biometricAvailable && (
                    <div className="flex items-center justify-between gap-4 p-4 bg-surface-container-low border border-outline-variant/30 rounded-2xl">
                      <div>
                        <h4 className="font-bold text-primary">Biometric / screen-lock unlock</h4>
                        <p className="text-xs text-on-surface-variant mt-1">
                          Verified by the operating system; your biometrics never leave the device
                          and are not stored by this app.
                        </p>
                      </div>
                      <Switch
                        checked={biometricEnabled}
                        disabled={biometricBusy}
                        onChange={v => void handleBiometricToggle(v)}
                        label="Use biometric or screen-lock unlock"
                      />
                    </div>
                  )}

                  {/* Screen capture is a native window flag (Android's FLAG_SECURE);
                      a browser tab has nothing to protect, so the control only
                      appears where it can actually be honoured. */}
                  {isNative && (
                    <div className="flex items-center justify-between gap-4 p-4 bg-surface-container-low border border-outline-variant/30 rounded-2xl">
                      <div>
                        <h4 className="font-bold text-primary">Screenshot protection</h4>
                        <p className="text-xs text-on-surface-variant mt-1">
                          While on, screenshots, screen recordings, screen sharing and the
                          recent-apps preview show a blank screen, so a patient list cannot be
                          captured or forwarded off this device. Turn it off only if you need to
                          capture a report screen.
                        </p>
                      </div>
                      <Switch
                        checked={!formData.screenshotsAllowed}
                        onChange={v => setFormData({ ...formData, screenshotsAllowed: !v })}
                        label="Block screenshots and screen recording"
                      />
                    </div>
                  )}

                  <div className="p-4 bg-surface-container-low border border-outline-variant/30 rounded-2xl space-y-3">
                    <h4 className="font-bold text-primary flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4" /> Data &amp; privacy
                    </h4>
                    <p className="text-xs text-on-surface-variant">
                      Your records never leave this device — the app has no network access. Read how
                      your data and your patients&rsquo; health information are stored and
                      protected.
                    </p>
                    <button
                      type="button"
                      onClick={() => setPrivacyOpen(true)}
                      className="px-4 py-2 bg-primary-container hover:opacity-90 text-on-primary-container text-sm font-bold rounded-xl transition"
                    >
                      View Privacy Policy
                    </button>
                  </div>

                  <div className="p-4 bg-error-container/40 border border-error/30 rounded-2xl space-y-3">
                    <h4 className="font-bold text-error flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4" /> Danger zone
                    </h4>
                    <p className="text-xs text-on-surface-variant">
                      Permanently delete this account and wipe the entire local clinical database —
                      every patient, report and invoice on this device. Export anything you need
                      first; this cannot be undone.
                    </p>
                    <button
                      type="button"
                      onClick={() => setEraseOpen(true)}
                      className="ui-control inline-flex min-h-10 items-center gap-2 px-4 bg-error hover:brightness-110 text-on-error text-sm font-semibold transition"
                    >
                      <Trash2 className="w-4 h-4" /> Erase all data &amp; delete account
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'data' && <DataBackupPanel />}
          </motion.div>
        </div>
      </div>

      {showSaveBar && (
        <SaveBar dirty={settingsDirty} saving={saving} onSave={() => void handleSave()} />
      )}

      <ConfirmSheet
        open={discardTarget !== null || pendingNavigation !== null}
        onClose={() => { setDiscardTarget(null); setPendingNavigation(null); }}
        onConfirm={() => {
          setFormData(savedSnapshot);
          templateHistory.reset(pickTemplateSettings(savedSnapshot));
          if (discardTarget) setActiveTab(discardTarget);
          setDiscardTarget(null);
          setPendingNavigation(null);
          pendingNavigation?.();
        }}
        title="Discard unsaved changes?"
        message="Your edits in this section will be discarded. Choose Cancel to keep editing and save them."
        confirmLabel="Discard changes"
      />

      <PrivacyPolicySheet open={privacyOpen} onClose={() => setPrivacyOpen(false)} />

      <ConfirmSheet
        open={eraseOpen}
        onClose={() => setEraseOpen(false)}
        onConfirm={handleEraseAllData}
        loading={erasing}
        title="Erase all data & delete account?"
        message="This permanently deletes your account and wipes every patient record, report and invoice stored on this device. It cannot be undone. Export anything you need first."
        confirmLabel="Erase everything"
      />
    </div>
  );
}
