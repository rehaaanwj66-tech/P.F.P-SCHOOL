import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {onAuthStateChanged, signOut as firebaseSignOut, type User as FirebaseUser} from 'firebase/auth';
import {
  AlertTriangle,
  Award,
  BarChart3,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Cloud,
  CloudOff,
  CreditCard,
  Database,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  IdCard,
  Keyboard,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  Phone,
  Receipt,
  RefreshCw,
  Search,
  Settings,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {LoginScreen, SplashScreen} from './components/auth/SplashAndLogin';
import {CommandPaletteModal, KeyboardShortcutsModal} from './components/common/CommandPalette';
import {OfflineIndicator, PWAInstallButton} from './components/common/PWAInstallButton';
import {ThemePopoverButton} from './components/common/ThemeSelector';
import {SchoolLogoImg, ToastStack, type ToastMessage} from './components/common/UIPrimitives';
import {AcademicsOpsModule} from './components/modules/AcademicsOpsModule';
import {AttendanceModule} from './components/modules/AttendanceModule';
import {DashboardModule} from './components/modules/DashboardModule';
import {DocumentsModule} from './components/modules/DocumentsModule';
import {ExamsModule} from './components/modules/ExamsModule';
import {FeesModule} from './components/modules/FeesModule';
import {FinanceReportsModule} from './components/modules/FinanceReportsModule';
import {StandalonePublicParentsPortal} from './components/modules/PublicParentsPortal';
import {StaffModule} from './components/modules/StaffModule';
import {StudentsModule} from './components/modules/StudentsModule';
import {SystemAdminModule} from './components/modules/SystemAdminModule';
import {useOnlineStatus} from './hooks/usePWAInstall';
import {
  apiRequest,
  discardSyncConflict,
  isDemoMode,
  resolveConflictForceOverwrite,
  saveBootstrapCache,
  setAuthToken,
  setCurrentErpAuthUser,
  setDemoMode,
  subscribeSyncStatus,
  syncOfflineQueue,
  type SyncSnapshot,
} from './lib/api';
import {rememberDeviceAccount} from './lib/deviceSession';
import {
  applyDynamicAppIcon,
  clearCachedDynamicAppIcon,
  getCachedAppIconUrl,
} from './lib/dynamicAppIcon';
import {auth, mapFriendlyErrorMessage} from './lib/firebase';
import {
  fetchAppControlStatus,
  resolveOrBootstrapUserProfile,
  subscribeAppControlStatus,
  type AppControlStatusState,
} from './lib/firestoreErp';
import {NAV_ITEMS, t} from './lib/i18n';
import {getQueuedMutations, getSyncConflicts, type QueuedMutation} from './lib/offlineDb';
import {
  getSavedVerifiedParentSession,
  parseParentPortalUrlParams,
} from './lib/parentPortalService';
import {
  focusShortcutTarget,
  isEditableElement,
  type ShortcutDefinition,
} from './lib/shortcuts';
import {
  applyThemePreferences,
  getSavedThemePreferences,
  subscribeThemePreferences,
} from './lib/themeEngine';
import type {AuthUser, FullBackupData, NavModuleId, Student, SyncConflictItem} from './types/erp';

const MODULE_ICONS: Record<NavModuleId, React.ComponentType<{className?: string}>> = {
  dashboard: LayoutDashboard,
  students: GraduationCap,
  'new-admission': UserPlus,
  attendance: ClipboardCheck,
  'fee-management': CreditCard,
  'fee-challans': FileText,
  'payment-receipts': Receipt,
  'teachers-staff': Users,
  'staff-attendance': UserCheck,
  'salary-management': Wallet,
  examinations: FileCheck2,
  'marks-entry': BookOpen,
  'result-cards': Award,
  'roll-number-slips': FileSpreadsheet,
  'id-cards': IdCard,
  certificates: Award,
  timetable: Clock,
  homework: BookOpen,
  'sms-notifications': MessageSquare,
  'parents-portal': Users,
  'accounts-ledger': Wallet,
  'reports-hub': BarChart3,
  'school-calendar': Calendar,
  'backup-restore': Database,
  'school-settings': Settings,
};

const DEFAULT_BRANDING = {
  schoolName: 'PAK FLAG PUBLIC SCHOOL SALEEM KHEL MIANWALI',
  principalName: 'Rehan Khan',
  campusPhone: '+92 308 2036600',
  address: 'Saleem Khel, Tehsil & District Mianwali, Punjab, Pakistan',
  academicSession: '2026-2027',
  logoDataUrl: '/school-logo.png',
};

export default function App() {
  const initialDeepLink = useMemo(() => parseParentPortalUrlParams(), []);
  const [showSplash, setShowSplash] = useState(true);
  const [publicParentsPortalOpen, setPublicParentsPortalOpen] = useState(
    () => Boolean(initialDeepLink.openParentPortal || getSavedVerifiedParentSession()),
  );
  const [branding, setBranding] = useState(() => ({
    ...DEFAULT_BRANDING,
    logoDataUrl: getCachedAppIconUrl(),
  }));
  const [authReady, setAuthReady] = useState(false);
  const [pendingVerifyUser, setPendingVerifyUser] = useState<FirebaseUser | null>(null);
  const [authError, setAuthError] = useState('');
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [appControl, setAppControl] = useState<AppControlStatusState | null>(null);
  const [checkingControl, setCheckingControl] = useState(false);
  const [erpData, setErpData] = useState<FullBackupData | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [dataLoadError, setDataLoadError] = useState('');

  const [activeModule, setActiveModule] = useState<NavModuleId>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [shortcutsHelpOpen, setShortcutsHelpOpen] = useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncSnap, setSyncSnap] = useState<SyncSnapshot>({
    status: 'online',
    pendingCount: 0,
    conflictCount: 0,
    lastSyncAt: null,
    lastError: null,
  });
  const [queuedItems, setQueuedItems] = useState<QueuedMutation[]>([]);
  const [syncConflicts, setSyncConflicts] = useState<SyncConflictItem[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const isOnline = useOnlineStatus();

  const pushToast = useCallback((type: ToastMessage['type'], text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, {id, type, text}]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  const hydrateSignedInFirebaseUser = useCallback(async (fbUser: FirebaseUser) => {
    setAuthError('');
    if (!fbUser.emailVerified) {
      setPendingVerifyUser(fbUser);
      setCurrentErpAuthUser(null);
      setAuthUser(null);
      setAuthReady(true);
      return;
    }
    setPendingVerifyUser(null);
    setCheckingControl(true);
    try {
      const control = await fetchAppControlStatus();
      setAppControl(control);

      if (control.isLocked || control.isExpired) {
        setCurrentErpAuthUser(null);
        setAuthUser({
          id: 0,
          username: fbUser.email?.split('@')[0] || 'user',
          fullName: fbUser.displayName || fbUser.email || 'School User',
          email: fbUser.email || '',
          role: 'admin',
        });
        setAuthReady(true);
        return;
      }

      const pendingName = localStorage.getItem(`pakflag_pending_name_${fbUser.uid}`) || undefined;
      const profile = await resolveOrBootstrapUserProfile(fbUser, {fullName: pendingName});
      if (pendingName) localStorage.removeItem(`pakflag_pending_name_${fbUser.uid}`);

      setDemoMode(false);
      setPublicParentsPortalOpen(false);
      setCurrentErpAuthUser(profile);
      setAuthUser(profile);
      rememberDeviceAccount({
        uid: fbUser.uid,
        email: profile.email || fbUser.email || '',
        fullName: profile.fullName,
        role: profile.role,
      });
    } catch (err) {
      setCurrentErpAuthUser(null);
      setAuthUser(null);
      setAuthError(mapFriendlyErrorMessage(err));
    } finally {
      setCheckingControl(false);
      setAuthReady(true);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      if (isDemoMode()) {
        setAuthReady(true);
        return;
      }
      if (!fbUser) {
        setPendingVerifyUser(null);
        setCurrentErpAuthUser(null);
        setAuthUser(null);
        setAppControl(null);
        setErpData(null);
        setDataLoadError('');
        setAuthReady(true);
        return;
      }
      void hydrateSignedInFirebaseUser(fbUser);
    });
    return () => unsub();
  }, [hydrateSignedInFirebaseUser]);

  useEffect(() => {
    if (!authUser || isDemoMode()) return;
    const unsub = subscribeAppControlStatus((status) => {
      setAppControl(status);
    });
    return () => unsub();
  }, [authUser]);

  const refreshErpData = useCallback(async () => {
    setLoadingData(true);
    setDataLoadError('');
    try {
      const data = await apiRequest<FullBackupData>('/api/bootstrap');
      setErpData(data);
      const resolvedLogo = data.settings.logoDataUrl || '/school-logo.png';
      setBranding({
        schoolName: data.settings.schoolName,
        principalName: data.settings.principalName,
        campusPhone: data.settings.campusPhone,
        address: data.settings.address,
        academicSession: data.settings.academicSession,
        logoDataUrl: resolvedLogo,
      });
      if (!data.settings.logoDataUrl || data.settings.logoDataUrl === '/school-logo.png') {
        clearCachedDynamicAppIcon();
      } else {
        void applyDynamicAppIcon(resolvedLogo, data.settings.schoolName);
      }
      await saveBootstrapCache(data);
    } catch (err) {
      const msg = mapFriendlyErrorMessage(err);
      setDataLoadError(msg);
      pushToast('error', `Could not refresh Cloud Firestore: ${msg}`);
    } finally {
      setLoadingData(false);
    }
  }, [pushToast]);

  useEffect(() => {
    return subscribeSyncStatus((snap) => {
      setSyncSnap(snap);
    });
  }, []);

  const loadSyncDetails = useCallback(async () => {
    const [q, c] = await Promise.all([getQueuedMutations(), getSyncConflicts()]);
    setQueuedItems(q);
    setSyncConflicts(c);
  }, []);

  useEffect(() => {
    if (syncModalOpen) {
      void loadSyncDetails();
    }
  }, [syncModalOpen, loadSyncDetails]);

  useEffect(() => {
    if (!authUser) return;
    if (!isDemoMode() && (appControl?.isLocked || appControl?.isExpired)) return;
    if (authUser.role === 'parent') {
      setActiveModule('parents-portal');
    } else if (authUser.role === 'attendance_operator') {
      setActiveModule('attendance');
    }
    void refreshErpData();
  }, [authUser, appControl?.isLocked, appControl?.isExpired, refreshErpData]);

  useEffect(() => {
    if (isOnline && authUser && !isDemoMode() && !appControl?.isLocked && !appControl?.isExpired) {
      syncOfflineQueue()
        .then(({synced, conflicts}) => {
          if (synced > 0) {
            pushToast('success', `Synced ${synced} offline changes to Cloud Firestore.`);
            void refreshErpData();
          }
          if (conflicts > 0) {
            pushToast('error', `${conflicts} offline edit conflict(s) detected. Open Sync Status to review.`);
          }
        })
        .catch(() => {});
    }
  }, [isOnline, authUser, appControl?.isLocked, appControl?.isExpired, pushToast, refreshErpData]);

  useEffect(() => {
    const syncTheme = () => {
      applyThemePreferences(getSavedThemePreferences());
    };
    syncTheme();
    const unsubTheme = subscribeThemePreferences(() => syncTheme());
    const mq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null;
    const onMediaChange = () => syncTheme();
    mq?.addEventListener?.('change', onMediaChange);
    const interval = window.setInterval(syncTheme, 60 * 60 * 1000);
    return () => {
      unsubTheme();
      mq?.removeEventListener?.('change', onMediaChange);
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    if (branding.logoDataUrl && branding.logoDataUrl.startsWith('data:image/')) {
      void applyDynamicAppIcon(branding.logoDataUrl, branding.schoolName);
    }
  }, [branding.logoDataUrl, branding.schoolName, authUser?.email]);

  const visibleNavItems = useMemo(() => {
    if (!authUser) return [];
    if (authUser.role === 'parent') {
      return NAV_ITEMS.filter((item) =>
        ['parents-portal', 'school-calendar', 'homework'].includes(item.id),
      );
    }
    if (authUser.role === 'accountant') {
      return NAV_ITEMS.filter((item) =>
        [
          'dashboard',
          'students',
          'fee-management',
          'fee-challans',
          'payment-receipts',
          'salary-management',
          'accounts-ledger',
          'reports-hub',
        ].includes(item.id),
      );
    }
    if (authUser.role === 'attendance_operator') {
      return NAV_ITEMS.filter((item) => ['dashboard', 'students', 'attendance'].includes(item.id));
    }
    if (authUser.role === 'teacher') {
      return NAV_ITEMS.filter(
        (item) => !['school-settings', 'backup-restore', 'salary-management'].includes(item.id),
      );
    }
    return NAV_ITEMS;
  }, [authUser]);

  const allowedModulesSet = useMemo(
    () => new Set<NavModuleId>(visibleNavItems.map((i) => i.id)),
    [visibleNavItems],
  );

  const navigateWithShortcut = useCallback(
    (moduleId: NavModuleId, focusTarget?: string) => {
      if (!allowedModulesSet.has(moduleId)) {
        pushToast('info', 'That shortcut module is not enabled for your user role.');
        return;
      }
      setMobileMenuOpen(false);
      setCommandPaletteOpen(false);
      setShortcutsHelpOpen(false);
      if (moduleId === 'new-admission') {
        window.dispatchEvent(new CustomEvent('pakflag:new-admission'));
      }
      setActiveModule(moduleId);
      if (focusTarget) {
        focusShortcutTarget(focusTarget);
      }
    },
    [allowedModulesSet, pushToast],
  );

  const handleTriggerShortcut = useCallback(
    (sc: ShortcutDefinition) => {
      if (sc.id === 'command-palette') {
        setCommandPaletteOpen((v) => !v);
        return;
      }
      if (sc.id === 'shortcuts-help') {
        setShortcutsHelpOpen((v) => !v);
        return;
      }
      if (sc.id === 'toggle-sidebar') {
        setSidebarCollapsed((c) => !c);
        return;
      }
      if (sc.moduleId) {
        navigateWithShortcut(sc.moduleId, sc.focusTarget);
      }
    },
    [navigateWithShortcut],
  );

  const handleSelectStudentFromPalette = useCallback(
    (student: Student, target: 'students' | 'fee-management') => {
      if (target === 'fee-management') {
        navigateWithShortcut('fee-management', 'fee-search');
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('pakflag:set-fee-search', {detail: student.rollNumber || student.name}));
        }, 40);
      } else {
        navigateWithShortcut('students', 'student-search');
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('pakflag:set-student-search', {detail: student.studentUid || student.name}));
        }, 40);
      }
    },
    [navigateWithShortcut],
  );

  useEffect(() => {
    if (!authUser || !erpData) return;

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      const editable = isEditableElement(e.target);

      if (e.key === 'Escape') {
        if (commandPaletteOpen) {
          e.preventDefault();
          setCommandPaletteOpen(false);
        } else if (shortcutsHelpOpen) {
          e.preventDefault();
          setShortcutsHelpOpen(false);
        } else if (mobileMenuOpen) {
          e.preventDefault();
          setMobileMenuOpen(false);
        }
        return;
      }

      // Ctrl/Cmd + K -> Command Palette
      if (mod && !e.altKey && key === 'k') {
        e.preventDefault();
        setShortcutsHelpOpen(false);
        setCommandPaletteOpen((prev) => !prev);
        return;
      }

      // Ctrl/Cmd + N or Alt + N -> New Admission
      if (((mod && !e.shiftKey && !e.altKey) || (e.altKey && !mod && !e.shiftKey)) && key === 'n') {
        e.preventDefault();
        navigateWithShortcut('new-admission', 'new-admission-name');
        return;
      }

      // Ctrl/Cmd + F or Alt + F -> Fee Search
      if (((mod && !e.shiftKey && !e.altKey) || (e.altKey && !mod && !e.shiftKey)) && key === 'f') {
        e.preventDefault();
        const feeTarget: NavModuleId =
          activeModule === 'fee-challans' || activeModule === 'payment-receipts'
            ? activeModule
            : 'fee-management';
        navigateWithShortcut(feeTarget, 'fee-search');
        return;
      }

      // Ctrl/Cmd + Shift + S or Alt + S -> Student Search
      if (((mod && e.shiftKey && !e.altKey) || (e.altKey && !mod && !e.shiftKey)) && key === 's') {
        e.preventDefault();
        navigateWithShortcut('students', 'student-search');
        return;
      }

      // Alt-based fast module navigation
      if (e.altKey && !mod && !e.shiftKey) {
        const altModuleMap: Record<string, {id: NavModuleId; focus?: string}> = {
          d: {id: 'dashboard'},
          a: {id: 'attendance'},
          c: {id: 'fee-challans', focus: 'fee-search'},
          p: {id: 'payment-receipts', focus: 'fee-search'},
          e: {id: 'examinations'},
          m: {id: 'marks-entry'},
          l: {id: 'accounts-ledger'},
          r: {id: 'reports-hub'},
          b: {id: 'backup-restore'},
        };
        if (key === 'x') {
          e.preventDefault();
          setSidebarCollapsed((c) => !c);
          return;
        }
        const match = altModuleMap[key];
        if (match) {
          e.preventDefault();
          navigateWithShortcut(match.id, match.focus);
          return;
        }
      }

      // Single-key shortcuts only when NOT typing inside an input/textarea/select
      if (!editable && !mod && !e.altKey) {
        if (e.key === '?' || (e.shiftKey && e.key === '/')) {
          e.preventDefault();
          setCommandPaletteOpen(false);
          setShortcutsHelpOpen((prev) => !prev);
          return;
        }
        if (e.key === '/' && !e.shiftKey) {
          e.preventDefault();
          setShortcutsHelpOpen(false);
          setCommandPaletteOpen(true);
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [authUser, erpData, activeModule, commandPaletteOpen, shortcutsHelpOpen, mobileMenuOpen, navigateWithShortcut]);

  const handleLogout = async () => {
    setDemoMode(false);
    setAuthToken(null);
    setCurrentErpAuthUser(null);
    setAuthUser(null);
    setAppControl(null);
    setErpData(null);
    setDataLoadError('');
    setActiveModule('dashboard');
    try {
      await firebaseSignOut(auth);
    } catch {
      // ignore
    }
  };

  const handleEnterDemoMode = () => {
    setDemoMode(true);
    setAuthToken(null);
    const demoUser: AuthUser = {
      id: -1,
      username: 'demo-preview',
      fullName: 'Demo Sandbox Viewer',
      email: '',
      role: 'admin',
    };
    setCurrentErpAuthUser(demoUser);
    setAuthUser(demoUser);
  };

  const toggleLanguage = async () => {
    if (!erpData || authUser?.role !== 'admin') return;
    const nextLang = erpData.settings.language === 'en' ? 'ur' : 'en';
    try {
      await apiRequest('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({...erpData.settings, language: nextLang}),
      });
      await refreshErpData();
    } catch (err) {
      pushToast('error', (err as Error).message);
    }
  };

  if (showSplash) {
    return <SplashScreen branding={branding} onComplete={() => setShowSplash(false)} />;
  }

  if (!authReady || checkingControl) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 gap-3 px-4 text-center">
        <div className="w-14 h-14 rounded-xl bg-[#0B1F3A] p-2 shadow-lg">
          <img src={branding.logoDataUrl || '/school-logo.png'} alt="Logo" className="w-full h-full object-contain" />
        </div>
        <div className="text-sm font-bold text-[#0B1F3A] dark:text-white">
          Connecting to PAK FLAG SCHOOL Cloud...
        </div>
        <div className="text-xs text-slate-500">Verifying Firebase session and school access status.</div>
      </div>
    );
  }

  if (!authUser) {
    if (publicParentsPortalOpen) {
      return (
        <>
          <StandalonePublicParentsPortal
            initialStudentId={initialDeepLink.studentId}
            initialSampleMode={initialDeepLink.sampleModeRequested}
            onExitToLogin={() => {
              setPublicParentsPortalOpen(false);
              try {
                const url = new URL(window.location.href);
                if (url.searchParams.has('portal') || url.searchParams.has('studentId') || url.searchParams.has('mode')) {
                  url.searchParams.delete('portal');
                  url.searchParams.delete('studentId');
                  url.searchParams.delete('studentUid');
                  url.searchParams.delete('mode');
                  window.history.replaceState({}, '', url.toString());
                }
              } catch {
                // ignore history errors
              }
            }}
            onToast={pushToast}
          />
          <ToastStack toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((x) => x.id !== id))} />
        </>
      );
    }
    return (
      <>
        <LoginScreen
          branding={branding}
          pendingVerificationUser={pendingVerifyUser}
          authError={authError}
          onVerificationReloaded={(u) => void hydrateSignedInFirebaseUser(u)}
          onEnterDemoMode={handleEnterDemoMode}
          onOpenPublicParentsPortal={() => setPublicParentsPortalOpen(true)}
        />
        <ToastStack toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((x) => x.id !== id))} />
      </>
    );
  }

  if (!isDemoMode() && (appControl?.isLocked || appControl?.isExpired)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0B1F3A] p-6">
        <div className="max-w-md w-full rounded-2xl bg-white dark:bg-slate-900 border-2 border-amber-500 p-7 shadow-2xl text-center space-y-5">
          <div className="w-16 h-16 rounded-2xl bg-red-100 dark:bg-red-950 text-red-600 mx-auto flex items-center justify-center">
            <Lock className="w-8 h-8" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
              Trial Ended / App Locked — Contact Admin
            </h1>
            <p className="text-sm font-semibold text-amber-700 dark:text-amber-400" dir="rtl">
              ٹرائل ختم / ایپ لاک ہے — ایڈمن سے رابطہ کریں
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-4 text-xs text-slate-600 dark:text-slate-300 space-y-1.5">
            <p>
              {appControl.reason ||
                (appControl.isExpired
                  ? `School ERP trial period expired on ${appControl.trialExpiresAt}.`
                  : 'Access to this school portal has been temporarily locked by the Administrator.')}
            </p>
            <p className="font-semibold text-emerald-700 dark:text-emerald-400">
              All school records remain safely stored in Cloud Firestore.
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <Phone className="w-4 h-4 text-amber-600" />
            <span>Admin Contact: {branding.campusPhone} ({branding.principalName})</span>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <button
              type="button"
              onClick={async () => {
                setCheckingControl(true);
                try {
                  const status = await fetchAppControlStatus();
                  setAppControl(status);
                  if (!status.isLocked && !status.isExpired && auth.currentUser) {
                    await hydrateSignedInFirebaseUser(auth.currentUser);
                  }
                } catch (err) {
                  pushToast('error', mapFriendlyErrorMessage(err));
                } finally {
                  setCheckingControl(false);
                }
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0B1F3A] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#13315C] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 text-amber-400" /> Check Status Again
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign Out
            </button>
          </div>
        </div>
        <ToastStack toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((x) => x.id !== id))} />
      </div>
    );
  }

  if (dataLoadError && !erpData) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="max-w-md w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-600 mx-auto flex items-center justify-center">
            <CloudOff className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Unable to Load School Records
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {dataLoadError}
          </p>
          <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
            Your Cloud Firestore records are safe and were not modified.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void refreshErpData()}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0B1F3A] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#13315C] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Retry
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!erpData || (loadingData && !erpData)) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 gap-3 px-4 text-center">
        <div className="w-12 h-12 rounded-xl bg-[#0B1F3A] p-2">
          <img src={branding.logoDataUrl || '/school-logo.png'} alt="Logo" className="w-full h-full object-contain" />
        </div>
        <div className="text-sm font-semibold">Loading PAK FLAG SCHOOL ERP Cloud Firestore...</div>
        <div className="text-xs text-slate-500">Syncing students, fees, attendance, exams, and settings.</div>
      </div>
    );
  }

  const settings = erpData.settings;
  const lang = settings.language;

  const renderModule = () => {
    switch (activeModule) {
      case 'dashboard':
        return (
          <DashboardModule
            settings={settings}
            students={erpData.students}
            staff={erpData.staff}
            attendance={erpData.attendance}
            feeChallans={erpData.feeChallans}
            feePayments={erpData.feePayments}
            exams={erpData.exams}
            examMarks={erpData.examMarks}
            homework={erpData.homework}
            calendarEvents={erpData.calendarEvents}
            onNavigate={setActiveModule}
          />
        );
      case 'students':
      case 'new-admission':
        return (
          <StudentsModule
            mode={activeModule === 'new-admission' ? 'admission' : 'list'}
            settings={settings}
            students={erpData.students}
            attendance={erpData.attendance}
            feeChallans={erpData.feeChallans}
            feePayments={erpData.feePayments}
            exams={erpData.exams}
            examMarks={erpData.examMarks}
            onRefresh={refreshErpData}
            onToast={pushToast}
            onNavigate={setActiveModule}
          />
        );
      case 'attendance':
        return (
          <AttendanceModule
            settings={settings}
            students={erpData.students}
            attendance={erpData.attendance}
            onRefresh={refreshErpData}
            onToast={pushToast}
          />
        );
      case 'fee-management':
      case 'fee-challans':
      case 'payment-receipts':
        return (
          <FeesModule
            activeView={activeModule}
            settings={settings}
            students={erpData.students}
            feeChallans={erpData.feeChallans}
            feePayments={erpData.feePayments}
            onRefresh={refreshErpData}
            onToast={pushToast}
          />
        );
      case 'teachers-staff':
      case 'staff-attendance':
      case 'salary-management':
        return (
          <StaffModule
            activeView={activeModule}
            settings={settings}
            staff={erpData.staff}
            staffAttendance={erpData.staffAttendance}
            staffSalaries={erpData.staffSalaries}
            onRefresh={refreshErpData}
            onToast={pushToast}
          />
        );
      case 'examinations':
      case 'marks-entry':
      case 'result-cards':
      case 'roll-number-slips':
        return (
          <ExamsModule
            activeView={activeModule}
            settings={settings}
            students={erpData.students}
            exams={erpData.exams}
            examMarks={erpData.examMarks}
            attendance={erpData.attendance}
            onRefresh={refreshErpData}
            onToast={pushToast}
          />
        );
      case 'id-cards':
      case 'certificates':
        return (
          <DocumentsModule
            activeView={activeModule}
            settings={settings}
            students={erpData.students}
            certificates={erpData.certificates}
            onRefresh={refreshErpData}
            onToast={pushToast}
          />
        );
      case 'timetable':
      case 'homework':
      case 'sms-notifications':
      case 'parents-portal':
      case 'school-calendar':
        return (
          <AcademicsOpsModule
            activeView={activeModule}
            settings={settings}
            authUser={authUser}
            students={erpData.students}
            staff={erpData.staff}
            attendance={erpData.attendance}
            feeChallans={erpData.feeChallans}
            feePayments={erpData.feePayments}
            exams={erpData.exams}
            examMarks={erpData.examMarks}
            timetable={erpData.timetable}
            homework={erpData.homework}
            smsLogs={erpData.smsLogs}
            calendarEvents={erpData.calendarEvents}
            onRefresh={refreshErpData}
            onToast={pushToast}
          />
        );
      case 'accounts-ledger':
      case 'reports-hub':
        return (
          <FinanceReportsModule
            activeView={activeModule}
            settings={settings}
            students={erpData.students}
            attendance={erpData.attendance}
            feeChallans={erpData.feeChallans}
            feePayments={erpData.feePayments}
            staff={erpData.staff}
            staffAttendance={erpData.staffAttendance}
            staffSalaries={erpData.staffSalaries}
            exams={erpData.exams}
            examMarks={erpData.examMarks}
            ledgerEntries={erpData.ledgerEntries}
            onRefresh={refreshErpData}
            onToast={pushToast}
          />
        );
      case 'backup-restore':
      case 'school-settings':
        return (
          <SystemAdminModule
            activeView={activeModule}
            settings={settings}
            students={erpData.students}
            staff={erpData.staff}
            auditLogs={erpData.auditLogs}
            onRefresh={refreshErpData}
            onToast={pushToast}
          />
        );
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Dynamic Official ERP Header */}
      <header className="no-print sticky top-0 z-40 erp-chrome-bg text-white border-b pt-safe">
        <div className="h-14 px-3 sm:px-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Open Navigation Menu"
              className="md:hidden p-2 rounded-lg hover:bg-white/10 cursor-pointer min-w-[40px] min-h-[40px] flex items-center justify-center"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <SchoolLogoImg settings={settings} className="w-8 h-8 shrink-0" />
            <div className="min-w-0">
              <span className="font-display font-bold text-sm sm:text-base tracking-tight whitespace-nowrap truncate block">
                PAK FLAG SCHOOL ERP
              </span>
              <span className="hidden sm:block text-[10px] erp-accent-fg truncate">
                {settings.schoolName}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <ThemePopoverButton />
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              title="Quick Jump & Student Search (Ctrl+K)"
              className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-white/15 hover:text-white transition-colors cursor-pointer min-h-[36px]"
            >
              <Search className="w-3.5 h-3.5 erp-accent-fg" />
              <span className="hidden lg:inline">Quick Jump...</span>
              <kbd className="hidden md:inline-flex items-center rounded erp-chrome-deep px-1.5 py-0.5 text-[10px] font-mono erp-accent-fg border border-white/15">
                Ctrl+K
              </kbd>
            </button>
            <button
              type="button"
              onClick={() => setShortcutsHelpOpen(true)}
              title="Keyboard Shortcuts (?)"
              aria-label="Keyboard Shortcuts"
              className="hidden sm:inline-flex items-center gap-1 rounded-lg border border-white/20 bg-white/5 px-2 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/15 hover:text-white transition-colors cursor-pointer min-h-[36px]"
            >
              <Keyboard className="w-3.5 h-3.5 erp-accent-fg" />
              <span className="hidden xl:inline">Shortcuts</span>
            </button>
            <button
              type="button"
              onClick={() => setSyncModalOpen(true)}
              title="Database Sync Status & Offline Queue"
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer min-h-[36px] ${
                syncSnap.conflictCount > 0 || syncSnap.status === 'sync-failed'
                  ? 'border-red-400/50 bg-red-500/20 text-red-200'
                  : !isOnline || syncSnap.status === 'saved-local' || syncSnap.status === 'waiting-sync'
                    ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
                    : 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
              }`}
            >
              {!isOnline ? (
                <CloudOff className="w-3.5 h-3.5" />
              ) : syncSnap.conflictCount > 0 || syncSnap.status === 'sync-failed' ? (
                <AlertTriangle className="w-3.5 h-3.5" />
              ) : syncSnap.status === 'syncing' ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              <span className="hidden lg:inline">
                {!isOnline
                  ? syncSnap.pendingCount > 0
                    ? `Saved Locally (${syncSnap.pendingCount})`
                    : 'Offline'
                  : syncSnap.conflictCount > 0
                    ? `Conflicts (${syncSnap.conflictCount})`
                    : syncSnap.pendingCount > 0
                      ? `Waiting Sync (${syncSnap.pendingCount})`
                      : syncSnap.status === 'sync-failed'
                        ? 'Sync Failed'
                        : 'Synced'}
              </span>
            </button>
            <PWAInstallButton compact />
            {authUser.role === 'admin' && (
              <button
                type="button"
                onClick={toggleLanguage}
                className="rounded-lg border border-white/20 px-2.5 py-1.5 text-xs font-semibold erp-accent-fg hover:bg-white/10 whitespace-nowrap cursor-pointer min-h-[36px]"
              >
                {lang === 'en' ? 'اردو' : 'EN'}
              </button>
            )}
            <div className="hidden sm:block text-right text-xs leading-tight">
              <div className="font-semibold text-white">{authUser.fullName}</div>
              <div className="text-[10px] erp-accent-fg uppercase">{authUser.role}</div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="Sign Out"
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-red-600 transition-colors whitespace-nowrap cursor-pointer min-h-[36px]"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {isDemoMode() && (
        <div className="no-print bg-amber-500 text-slate-950 px-4 py-1.5 text-xs font-bold flex items-center justify-between gap-2">
          <span>
            DEMO SANDBOX MODE — Preview data only. Changes are NOT saved to Cloud Firestore.
          </span>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="rounded erp-primary-btn px-2.5 py-0.5 text-xs font-semibold cursor-pointer"
          >
            Exit Demo
          </button>
        </div>
      )}

      <div className="flex flex-1 min-h-0">
        {/* Desktop Collapsible Sidebar */}
        <aside
          className={`no-print hidden md:flex flex-col erp-chrome-bg text-slate-200 border-r shrink-0 transition-all duration-200 ${
            sidebarCollapsed ? 'w-[72px]' : 'w-[248px]'
          }`}
        >
          <div className="p-2.5 flex justify-end border-b border-white/10">
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-label={sidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 cursor-pointer"
            >
              {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            </button>
          </div>
          <nav className="flex-1 overflow-y-auto p-2 space-y-1">
            {visibleNavItems.map((item) => {
              const Icon = MODULE_ICONS[item.id];
              const isActive = activeModule === item.id;
              const hintMap: Partial<Record<NavModuleId, string>> = {
                'new-admission': 'Ctrl+N',
                'fee-management': 'Ctrl+F',
                students: 'Alt+S',
                attendance: 'Alt+A',
              };
              const hint = hintMap[item.id];
              return (
                <button
                  key={item.id}
                  type="button"
                  title={
                    hint
                      ? `${t(lang, item.labelEn, item.labelUr)} (${hint})`
                      : t(lang, item.labelEn, item.labelUr)
                  }
                  onClick={() => setActiveModule(item.id)}
                  className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    isActive
                      ? 'erp-accent-bg text-white'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    {!sidebarCollapsed && (
                      <span className="truncate">{t(lang, item.labelEn, item.labelUr)}</span>
                    )}
                  </span>
                  {!sidebarCollapsed && hint && (
                    <kbd
                      className={`text-[9px] font-mono px-1 py-0.5 rounded shrink-0 ${
                        isActive
                          ? 'bg-black/25 text-white'
                          : 'bg-white/10 text-slate-300'
                      }`}
                    >
                      {hint}
                    </kbd>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Mobile Full Navigation Drawer */}
        {mobileMenuOpen && (
          <div className="no-print fixed inset-0 z-50 md:hidden flex">
            <div className="w-72 erp-chrome-bg text-white h-full overflow-y-auto p-4 pt-safe pb-safe space-y-1 shadow-2xl">
              <div className="flex items-center justify-between pb-3 mb-3 border-b border-white/10">
                <span className="font-bold text-sm">All Modules ({visibleNavItems.length})</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-2 rounded-lg hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              {visibleNavItems.map((item) => {
                const Icon = MODULE_ICONS[item.id];
                const isActive = activeModule === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveModule(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-xs font-semibold cursor-pointer min-h-[42px] ${
                      isActive ? 'erp-accent-bg text-white' : 'text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{t(lang, item.labelEn, item.labelUr)}</span>
                  </button>
                );
              })}
            </div>
            <div
              onClick={() => setMobileMenuOpen(false)}
              className="flex-1 bg-black/60"
            />
          </div>
        )}

        {/* Main Viewport */}
        <main className="flex-1 min-w-0 p-4 sm:p-6 pb-24 md:pb-8 max-w-[1440px] mx-auto w-full">
          {renderModule()}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="no-print md:hidden fixed bottom-0 inset-x-0 z-40 erp-chrome-bg text-slate-200 border-t pb-safe">
        <div className={`h-14 grid ${authUser.role === 'parent' ? 'grid-cols-3' : 'grid-cols-5'}`}>
          {(authUser.role === 'parent'
            ? ([
                {id: 'parents-portal', label: 'Portal', icon: Users},
                {id: 'homework', label: 'Homework', icon: BookOpen},
                {id: 'school-calendar', label: 'Calendar', icon: Calendar},
              ] as Array<{id: NavModuleId; label: string; icon: React.ComponentType<{className?: string}>}>)
            : ([
                {id: 'dashboard', label: 'Home', icon: LayoutDashboard},
                {id: 'students', label: 'Students', icon: GraduationCap},
                {id: 'attendance', label: 'Attend', icon: ClipboardCheck},
                {id: 'fee-management', label: 'Fees', icon: CreditCard},
              ] as Array<{id: NavModuleId; label: string; icon: React.ComponentType<{className?: string}>}>)
          ).map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveModule(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer ${
                  active ? 'erp-accent-fg' : 'text-slate-300'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
          {authUser.role !== 'parent' && (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-slate-300 cursor-pointer"
            >
              <Menu className="w-4 h-4" />
              <span>More</span>
            </button>
          )}
        </div>
      </nav>

      <CommandPaletteModal
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        navItems={visibleNavItems}
        students={erpData.students}
        lang={lang}
        onSelectModule={navigateWithShortcut}
        onSelectStudent={handleSelectStudentFromPalette}
      />
      <KeyboardShortcutsModal
        open={shortcutsHelpOpen}
        onClose={() => setShortcutsHelpOpen(false)}
        allowedModules={allowedModulesSet}
        onTriggerShortcut={handleTriggerShortcut}
      />

      {syncModalOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Cloud className="w-5 h-5 text-[#0B1F3A] dark:text-amber-400" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Offline Queue &amp; Sync Monitor
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSyncModalOpen(false)}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 text-xs">
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-3">
                <div className="text-slate-500">Connection</div>
                <div className="mt-1 font-bold">{isOnline ? 'Online' : 'Offline (IndexedDB)'}</div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-3">
                <div className="text-slate-500">Queued Offline</div>
                <div className="mt-1 font-bold tabular-nums">{queuedItems.length}</div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-3">
                <div className="text-slate-500">Conflicts</div>
                <div className="mt-1 font-bold tabular-nums text-red-600">{syncConflicts.length}</div>
              </div>
            </div>

            {syncSnap.lastError && (
              <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                {syncSnap.lastError}
              </div>
            )}

            {queuedItems.length > 0 && (
              <div>
                <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">Pending Changes Queue</h4>
                <div className="max-h-40 overflow-y-auto space-y-1.5">
                  {queuedItems.map((q) => (
                    <div
                      key={q.id}
                      className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs"
                    >
                      <span className="font-mono font-semibold">{q.label || `${q.method} ${q.url}`}</span>
                      <span className="text-slate-400">{q.createdAt.slice(0, 19).replace('T', ' ')}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {syncConflicts.length > 0 && (
              <div>
                <h4 className="text-xs font-bold uppercase text-red-600 mb-2">
                  Unresolved Sync Conflicts (Admin Review)
                </h4>
                <div className="max-h-48 overflow-y-auto space-y-2">
                  {syncConflicts.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50/50 dark:bg-red-950/20 p-3 text-xs space-y-2"
                    >
                      <div className="font-bold text-slate-900 dark:text-white">{c.label}</div>
                      <div className="text-red-700 dark:text-red-300">{c.reason}</div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await resolveConflictForceOverwrite(c);
                              await loadSyncDetails();
                              await refreshErpData();
                              pushToast('success', 'Applied offline edit over server copy.');
                            } catch (err) {
                              pushToast('error', (err as Error).message);
                            }
                          }}
                          className="rounded bg-amber-600 px-2.5 py-1 text-white font-semibold hover:bg-amber-700 cursor-pointer"
                        >
                          Keep My Offline Edit
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await discardSyncConflict(c.id);
                            await loadSyncDetails();
                            pushToast('info', 'Kept server version and discarded conflicting offline edit.');
                          }}
                          className="rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 font-semibold cursor-pointer"
                        >
                          Keep Server Version
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              {settings.cloudSyncUrl && authUser.role === 'admin' && !isDemoMode() && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await apiRequest<{syncedAt: string; studentCount: number}>('/api/sync/remote', {
                        method: 'POST',
                      });
                      pushToast('success', `Remote cloud sync complete (${res.studentCount} students).`);
                    } catch (err) {
                      pushToast('error', (err as Error).message);
                    }
                  }}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Push to Cloud Endpoint
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  const res = await syncOfflineQueue();
                  await loadSyncDetails();
                  if (res.synced > 0) await refreshErpData();
                  pushToast(
                    res.conflicts > 0 ? 'error' : 'info',
                    `Sync run: ${res.synced} synced, ${res.conflicts} conflicts.`,
                  );
                }}
                className="rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#13315C] cursor-pointer"
              >
                Sync Now
              </button>
            </div>
          </div>
        </div>
      )}

      <OfflineIndicator />
      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((p) => p.filter((x) => x.id !== id))}
      />
    </div>
  );
}
