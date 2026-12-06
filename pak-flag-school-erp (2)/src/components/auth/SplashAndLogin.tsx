import React, {useEffect, useState} from 'react';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  CheckCircle2,
  GraduationCap,
  Lock,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import {
  forgetRememberedAccount,
  getLastRememberedEmail,
  getRememberedAccounts,
  getRememberOnDeviceEnabled,
  setRememberOnDeviceEnabled,
  type RememberedAccount,
} from '../../lib/deviceSession';
import {auth, mapFriendlyErrorMessage} from '../../lib/firebase';
import {PWAInstallButton} from '../common/PWAInstallButton';
import {ThemePopoverButton} from '../common/ThemeSelector';

interface PublicBranding {
  schoolName: string;
  principalName: string;
  campusPhone: string;
  address: string;
  academicSession: string;
  logoDataUrl: string;
}

export const SplashScreen: React.FC<{
  branding: PublicBranding;
  onComplete: () => void;
}> = ({branding, onComplete}) => {
  useEffect(() => {
    const timer = setTimeout(onComplete, 700);
    return () => clearTimeout(timer);
  }, [onComplete]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center erp-chrome-bg text-white px-6 pt-safe pb-safe">
      <div className="flex flex-col items-center text-center max-w-md">
        <div className="w-24 h-24 rounded-2xl bg-white p-2 shadow-2xl border-2 border-amber-500 flex items-center justify-center">
          <img
            src={branding.logoDataUrl || '/school-logo.png'}
            alt={branding.schoolName}
            referrerPolicy="no-referrer"
            className="w-full h-full object-contain"
          />
        </div>
        <h1 className="mt-6 text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
          PAK FLAG SCHOOL ERP
        </h1>
        <p className="mt-2 text-sm erp-accent-fg font-medium">{branding.schoolName}</p>
        <p className="mt-1 text-xs text-slate-300">
          Academic Session {branding.academicSession} · Principal: {branding.principalName}
        </p>
        <div className="mt-8 w-44 h-1.5 rounded-full bg-white/15 overflow-hidden">
          <div className="h-full erp-accent-bg w-full transition-all duration-700" />
        </div>
      </div>
    </div>
  );
};

export const LoginScreen: React.FC<{
  branding: PublicBranding;
  pendingVerificationUser?: FirebaseUser | null;
  authError?: string;
  onVerificationReloaded?: (user: FirebaseUser) => void;
  onEnterDemoMode?: () => void;
  onOpenPublicParentsPortal?: () => void;
}> = ({
  branding,
  pendingVerificationUser,
  authError,
  onVerificationReloaded,
  onEnterDemoMode,
  onOpenPublicParentsPortal,
}) => {
  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>('login');
  const [email, setEmail] = useState(() => getLastRememberedEmail());
  const [fullName, setFullName] = useState(branding.principalName || 'Rehan Khan');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [rememberDevice, setRememberDevice] = useState(() => getRememberOnDeviceEnabled());
  const [savedAccounts, setSavedAccounts] = useState<RememberedAccount[]>(() =>
    getRememberedAccounts(),
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (authError) setError(authError);
  }, [authError]);

  const handleToggleRemember = (checked: boolean) => {
    setRememberDevice(checked);
    setRememberOnDeviceEnabled(checked);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setRememberOnDeviceEnabled(rememberDevice);
    setLoading(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err) {
      setError(mapFriendlyErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      if (fullName.trim()) {
        localStorage.setItem(`pakflag_pending_name_${cred.user.uid}`, fullName.trim());
      }
      try {
        await sendEmailVerification(cred.user);
        setNotice(
          `Account created for ${cred.user.email}. We sent a verification link to your inbox — click it, then press "I Verified My Email".`,
        );
      } catch {
        setNotice('Account created. Click "Resend Verification Email" if you did not receive a link.');
      }
    } catch (err) {
      setError(mapFriendlyErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!email.trim()) {
      setError('Enter your registered email address first.');
      return;
    }
    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setNotice(`Password reset link sent to ${email.trim()}. Check your inbox and spam folder.`);
    } catch (err) {
      setError(mapFriendlyErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
    } catch (err) {
      setError(mapFriendlyErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleCheckVerification = async () => {
    if (!pendingVerificationUser) return;
    setLoading(true);
    setError('');
    try {
      await pendingVerificationUser.reload();
      if (pendingVerificationUser.emailVerified) {
        onVerificationReloaded?.(pendingVerificationUser);
      } else {
        setError('Email is still not verified. Please click the verification link in your email inbox first.');
      }
    } catch (err) {
      setError(mapFriendlyErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!pendingVerificationUser) return;
    setLoading(true);
    setError('');
    try {
      await sendEmailVerification(pendingVerificationUser);
      setNotice(`Verification link re-sent to ${pendingVerificationUser.email}.`);
    } catch (err) {
      setError(mapFriendlyErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-white dark:bg-slate-950">
      {/* Left Institutional Panel */}
      <div className="relative hidden lg:flex flex-col justify-between erp-chrome-bg text-white p-12 overflow-hidden">
        <img
          src="/src/assets/images/school_campus_banner_1795918740676.jpg"
          alt="Pak Flag Public School Campus"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-20"
        />
        <div className="relative z-10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-xl bg-white p-1.5 shadow-lg border border-amber-400">
              <img
                src={branding.logoDataUrl || '/school-logo.png'}
                alt={branding.schoolName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
              />
            </div>
            <div>
              <div className="text-xl font-extrabold tracking-tight">PAK FLAG SCHOOL ERP</div>
              <div className="text-xs erp-accent-fg font-medium">{branding.schoolName}</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <PWAInstallButton compact />
            <ThemePopoverButton />
          </div>
        </div>

        <div className="relative z-10 max-w-lg">
          <h2 className="text-3xl font-bold leading-tight text-balance">
            Complete Academic, Financial &amp; Document Management System
          </h2>
          <p className="mt-4 text-sm text-slate-200 leading-relaxed">
            Built for {branding.schoolName}. Powered by Cloud Firestore &amp; Firebase Auth so all student
            records, fees, attendance, exams, staff salaries, and notices stay safely synced across updates and devices.
          </p>
          <div className="mt-8 grid grid-cols-2 gap-4 border-t border-white/15 pt-6 text-xs text-slate-200">
            <div>
              <div className="text-slate-300">Principal</div>
              <div className="mt-1 font-semibold text-white">{branding.principalName}</div>
            </div>
            <div>
              <div className="text-slate-300">Academic Session</div>
              <div className="mt-1 font-semibold text-white tabular-nums">{branding.academicSession}</div>
            </div>
            <div>
              <div className="text-slate-300">Campus Phone</div>
              <div className="mt-1 font-semibold text-white tabular-nums">{branding.campusPhone}</div>
            </div>
            <div>
              <div className="text-slate-300">Location</div>
              <div className="mt-1 font-semibold text-white">Saleem Khel, Mianwali</div>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-slate-300">{branding.address}</div>
      </div>

      {/* Right Auth & Public Parents Portal Panel */}
      <div className="flex flex-col items-center justify-center p-5 sm:p-10 bg-slate-50 dark:bg-slate-950 pt-safe pb-safe">
        <div className="w-full max-w-md space-y-4">
          {/* Direct Parents Portal Card OUTSIDE Staff Login Menu */}
          {onOpenPublicParentsPortal && (
            <div className="rounded-2xl erp-chrome-bg text-white p-4 sm:p-5 shadow-md border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <GraduationCap className="w-5 h-5 erp-accent-fg" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold">Parents Portal (والدین پورٹل)</div>
                  <div className="text-[11px] text-slate-200">
                    Check Fee, Result, Attendance, Homework &amp; Notices
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenPublicParentsPortal}
                className="rounded-lg erp-accent-bg px-4 py-2.5 text-xs font-bold text-white whitespace-nowrap cursor-pointer min-h-[42px]"
              >
                Open Parents Portal
              </button>
            </div>
          )}

          <div className="w-full bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 shadow-sm text-slate-900 dark:text-slate-100">
            <div className="flex items-center justify-between gap-3 lg:hidden mb-5 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={branding.logoDataUrl || '/school-logo.png'}
                  alt={branding.schoolName}
                  referrerPolicy="no-referrer"
                  className="w-11 h-11 rounded-lg border border-slate-200 dark:border-slate-700 bg-white object-contain p-1 shrink-0"
                />
                <div className="min-w-0">
                  <div className="font-bold text-slate-900 dark:text-white text-sm truncate">
                    PAK FLAG SCHOOL ERP
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">{branding.schoolName}</div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <PWAInstallButton compact />
                <div className="erp-chrome-bg rounded-lg">
                  <ThemePopoverButton />
                </div>
              </div>
            </div>

            {pendingVerificationUser ? (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-slate-900 dark:text-white">
                  <MailCheck className="w-6 h-6 text-amber-600" />
                  <h1 className="text-xl font-bold">Verify Your Email</h1>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Signed in as <strong>{pendingVerificationUser.email}</strong>. To protect school records,
                  please verify your email address via the link sent to your inbox, then click below.
                </p>

                {error && (
                  <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-3 py-2 text-xs font-medium text-red-800 dark:text-red-300">
                    {error}
                  </div>
                )}
                {notice && (
                  <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 px-3 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-300">
                    {notice}
                  </div>
                )}

                <button
                  type="button"
                  disabled={loading}
                  onClick={handleCheckVerification}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer min-h-[44px]"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {loading ? 'Checking...' : 'I Verified My Email — Continue'}
                </button>

                <button
                  type="button"
                  disabled={loading}
                  onClick={handleResendVerification}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer min-h-[42px]"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Resend Verification Email
                </button>

                <button
                  type="button"
                  onClick={() => void signOut(auth)}
                  className="w-full text-center text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline cursor-pointer pt-1"
                >
                  Use a different email account
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div className="flex items-center gap-2">
                    {mode === 'signup' ? (
                      <ShieldCheck className="w-5 h-5 text-amber-600" />
                    ) : (
                      <Lock className="w-5 h-5 text-amber-600" />
                    )}
                    <h1 className="text-lg font-bold">
                      {mode === 'login'
                        ? 'Staff & Principal Sign In'
                        : mode === 'signup'
                          ? 'Create Principal / Staff Account'
                          : 'Reset Account Password'}
                    </h1>
                  </div>
                </div>

                {/* Saved Accounts Quick Access on This Device (Email/Role metadata only — no passwords saved) */}
                {mode === 'login' && savedAccounts.length > 0 && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3 space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Saved Quick Access on Device
                    </div>
                    <div className="space-y-1.5">
                      {savedAccounts.map((acc) => (
                        <div
                          key={acc.email}
                          className="flex items-center justify-between gap-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2"
                        >
                          <button
                            type="button"
                            onClick={() => setEmail(acc.email)}
                            className="flex-1 text-left min-w-0 cursor-pointer"
                          >
                            <div className="text-xs font-bold truncate">
                              {acc.fullName} · <span className="uppercase text-amber-600">{acc.role}</span>
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">{acc.email}</div>
                          </button>
                          <button
                            type="button"
                            title="Remove saved account from device"
                            onClick={() => {
                              forgetRememberedAccount(acc.email);
                              setSavedAccounts(getRememberedAccounts());
                            }}
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {error && (
                  <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-3 py-2 text-xs font-medium text-red-800 dark:text-red-300">
                    {error}
                  </div>
                )}
                {notice && (
                  <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 px-3 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-300">
                    {notice}
                  </div>
                )}

                {mode === 'login' && (
                  <form onSubmit={handleLogin} className="space-y-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Email Address
                      </label>
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="principal@pakflagschool.edu.pk"
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm focus:border-amber-600 focus:outline-none min-h-[44px]"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Password
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setMode('reset');
                            setError('');
                            setNotice('');
                          }}
                          className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                        >
                          Forgot Password?
                        </button>
                      </div>
                      <input
                        type="password"
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm focus:border-amber-600 focus:outline-none min-h-[44px]"
                      />
                    </div>

                    <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rememberDevice}
                        onChange={(e) => handleToggleRemember(e.target.checked)}
                      />
                      <span>Keep me signed in across restarts &amp; save quick access on this device</span>
                    </label>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full rounded-lg erp-accent-bg px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60 cursor-pointer min-h-[44px]"
                    >
                      {loading ? 'Signing In...' : 'Sign In with Email & Password'}
                    </button>

                    <button
                      type="button"
                      disabled={loading}
                      onClick={handleGoogleSignIn}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer min-h-[42px]"
                    >
                      Continue with Google Account
                    </button>

                    <div className="text-center text-xs text-slate-600 dark:text-slate-400 pt-1">
                      First-time Principal setup?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setMode('signup');
                          setError('');
                          setNotice('');
                        }}
                        className="font-semibold text-slate-900 dark:text-amber-300 hover:underline cursor-pointer"
                      >
                        Register Email Account
                      </button>
                    </div>
                  </form>
                )}

                {mode === 'signup' && (
                  <form onSubmit={handleSignup} className="space-y-3.5">
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      Register your Principal Admin email with Firebase Auth. All records are saved permanently to Cloud Firestore.
                    </p>
                    <div>
                      <label className="block text-xs font-semibold mb-1">Full Name</label>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1">Email Address</label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="principal@pakflagschool.edu.pk"
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1">Password (min 6 characters)</label>
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1">Confirm Password</label>
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full flex items-center justify-center gap-2 rounded-lg erp-accent-bg px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60 cursor-pointer min-h-[44px]"
                    >
                      <UserCheck className="w-4 h-4" />
                      {loading ? 'Creating Account...' : 'Create Account & Continue'}
                    </button>
                    <div className="text-center text-xs text-slate-600 dark:text-slate-400">
                      Already registered?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setMode('login');
                          setError('');
                          setNotice('');
                        }}
                        className="font-semibold text-slate-900 dark:text-amber-300 hover:underline cursor-pointer"
                      >
                        Back to Sign In
                      </button>
                    </div>
                  </form>
                )}

                {mode === 'reset' && (
                  <form onSubmit={handleResetPassword} className="space-y-3.5">
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Enter your registered email address to receive a Firebase password reset link.
                    </p>
                    <div>
                      <label className="block text-xs font-semibold mb-1">Email Address</label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="principal@pakflagschool.edu.pk"
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm min-h-[44px]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full rounded-lg erp-primary-btn px-4 py-2.5 text-sm font-semibold disabled:opacity-60 cursor-pointer min-h-[44px]"
                    >
                      {loading ? 'Sending Reset Link...' : 'Send Password Reset Email'}
                    </button>
                    <div className="text-center text-xs text-slate-600 dark:text-slate-400">
                      <button
                        type="button"
                        onClick={() => {
                          setMode('login');
                          setError('');
                          setNotice('');
                        }}
                        className="font-semibold text-slate-900 dark:text-amber-300 hover:underline cursor-pointer"
                      >
                        Back to Sign In
                      </button>
                    </div>
                  </form>
                )}

                {onEnterDemoMode && (
                  <button
                    type="button"
                    onClick={onEnterDemoMode}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer min-h-[40px]"
                  >
                    Open Staff Demo Sandbox (No Firestore Writes)
                  </button>
                )}

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 flex items-center justify-between">
                  <span>Session {branding.academicSession}</span>
                  <span className="tabular-nums">{branding.campusPhone}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
