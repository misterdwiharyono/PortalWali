import { useEffect, useState } from 'react';
import {
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  BookOpen,
  Calendar,
  Eye,
  EyeOff,
  KeyRound,
  LogIn,
  MailCheck,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { auth, googleProvider } from '../firebase';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  DEFAULT_SCHOOL_SETTINGS,
  TEACHER_ADMIN_EMAIL,
  checkIsTeacherUser,
  subscribeSchoolSettings,
} from '../services/firestoreSchool';
import { LatestInfoTicker } from './LatestInfoTicker';

const FIREBASE_AUTH_PROVIDERS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`;

interface LoginViewProps {
  teacherUser: User | null;
  parentNotice?: string | null;
  teacherSessionNotice?: string | null;
  onParentLogin: (nis: string, accessCode: string) => Promise<void>;
  onTeacherAuthenticated: (user: User) => void;
}

export function LoginView({
  teacherUser,
  parentNotice,
  teacherSessionNotice,
  onParentLogin,
  onTeacherAuthenticated,
}: LoginViewProps) {
  const [mode, setMode] = useState<'parent' | 'teacher'>(
    teacherSessionNotice ? 'teacher' : 'parent',
  );
  const [imgFailed, setImgFailed] = useState(false);
  const [schoolSettings, setSchoolSettings] = useState(DEFAULT_SCHOOL_SETTINGS);

  // Parent state (NIS + Kode Unik)
  const [nis, setNis] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [parentError, setParentError] = useState<string | null>(null);
  const [parentLoading, setParentLoading] = useState(false);

  // Teacher state (Username/Email + Password & Google Login)
  const [teacherEmail, setTeacherEmail] = useState(TEACHER_ADMIN_EMAIL);
  const [teacherPassword, setTeacherPassword] = useState('');
  const [showTeacherPassword, setShowTeacherPassword] = useState(false);
  const [teacherError, setTeacherError] = useState<string | null>(null);
  const [teacherNotice, setTeacherNotice] = useState<string | null>(null);
  const [unverifiedUser, setUnverifiedUser] = useState<User | null>(null);
  const [canOfferPasswordSetup, setCanOfferPasswordSetup] = useState(false);
  const [sendingPasswordReset, setSendingPasswordReset] = useState(false);
  const [resendingVerification, setResendingVerification] = useState(false);
  const [teacherLoading, setTeacherLoading] = useState(false);

  useEffect(() => {
    if (teacherSessionNotice) {
      setMode('teacher');
    }
  }, [teacherSessionNotice]);

  useEffect(() => {
    const unsubscribe = subscribeSchoolSettings((next) => {
      setSchoolSettings(next);
      setImgFailed(false);
    });
    return unsubscribe;
  }, []);

  async function handleParentSubmit(e: React.FormEvent) {
    e.preventDefault();
    setParentError(null);

    if (!nis.trim() || !accessCode.trim()) {
      setParentError('Mohon isi NIS siswa dan kode unik dari wali kelas.');
      return;
    }

    setParentLoading(true);
    try {
      await onParentLogin(nis.trim(), accessCode.trim().toUpperCase());
    } catch (err) {
      let message = 'Gagal memverifikasi NIS atau kode unik siswa.';
      if (err instanceof Error && err.message) {
        if (err.message.trim().startsWith('{')) {
          try {
            const parsed = JSON.parse(err.message) as { error?: string };
            if (parsed.error?.includes('offline')) {
              message = 'Koneksi ke server database terputus. Periksa internet Anda lalu coba lagi.';
            } else if (parsed.error) {
              message = `Gagal memverifikasi akses orang tua (${parsed.error}).`;
            }
          } catch {
            message = err.message;
          }
        } else {
          message = err.message;
        }
      }
      setParentError(message);
    } finally {
      setParentLoading(false);
    }
  }

  async function handleTeacherPasswordLogin(e: React.FormEvent) {
    e.preventDefault();
    setTeacherError(null);
    setTeacherNotice(null);
    setUnverifiedUser(null);
    setCanOfferPasswordSetup(false);

    const cleanEmail = teacherEmail.trim();
    if (!cleanEmail || !teacherPassword) {
      setTeacherError('Mohon isi username (email) dan password wali kelas.');
      return;
    }

    setTeacherLoading(true);
    try {
      if (teacherUser?.isAnonymous || auth.currentUser?.isAnonymous) {
        await signOut(auth);
      }

      const cred = await signInWithEmailAndPassword(auth, cleanEmail, teacherPassword);
      if (!cred.user.emailVerified) {
        setUnverifiedUser(cred.user);
        setTeacherError(
          `Email ${cred.user.email ?? cleanEmail} belum terverifikasi. Verifikasi email terlebih dahulu atau masuk 1x lewat tombol Google di bawah agar otomatis terverifikasi.`,
        );
        return;
      }

      const isTeacher = await checkIsTeacherUser(cred.user);
      if (!isTeacher) {
        setTeacherError(
          `Akun ${cred.user.email ?? cleanEmail} belum terdaftar sebagai Wali Kelas (${TEACHER_ADMIN_EMAIL}).`,
        );
        return;
      }

      onTeacherAuthenticated(cred.user);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/operation-not-allowed') {
        setTeacherError(
          'Login Email/Password belum diaktifkan di Firebase Console (Authentication → Sign-in method → Email/Password → Enable). Sementara itu, gunakan tombol Masuk dengan Google di bawah.',
        );
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setCanOfferPasswordSetup(true);
        setTeacherError(
          `Password untuk ${cleanEmail} salah atau belum pernah dibuat. Jika Anda sebelumnya hanya memakai Google Sign-In, klik tombol kirim link atur password ke email di bawah atau masuk 1x via Google lalu simpan password di Pengaturan.`,
        );
      } else if (code === 'auth/invalid-email') {
        setTeacherError('Format username / email tidak valid.');
      } else if (code === 'auth/too-many-requests') {
        setTeacherError('Terlalu banyak percobaan login. Silakan tunggu beberapa saat lalu coba lagi.');
      } else {
        setTeacherError(
          `Gagal masuk ke portal wali kelas${code ? ` (${code})` : ''}. Periksa kembali username dan password.`,
        );
      }
    } finally {
      setTeacherLoading(false);
    }
  }

  async function handleSendTeacherPasswordReset() {
    const cleanEmail = teacherEmail.trim();
    if (!cleanEmail) {
      setTeacherError('Isi Username / Email Wali Kelas terlebih dahulu.');
      return;
    }
    setSendingPasswordReset(true);
    setTeacherError(null);
    setTeacherNotice(null);
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      setCanOfferPasswordSetup(false);
      setTeacherNotice(
        `Tautan untuk membuat/mengatur ulang password telah dikirim ke ${cleanEmail}. Cek kotak masuk atau folder spam, simpan password baru Anda, lalu login kembali di sini.`,
      );
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      setTeacherError(
        `Gagal mengirim tautan atur password${code ? ` (${code})` : ''}. Anda dapat masuk lewat tombol Google di bawah lalu atur password dari tab Pengaturan.`,
      );
    } finally {
      setSendingPasswordReset(false);
    }
  }

  async function handleResendVerification() {
    if (!unverifiedUser) return;
    setResendingVerification(true);
    setTeacherError(null);
    setTeacherNotice(null);
    try {
      await sendEmailVerification(unverifiedUser);
      setTeacherNotice(
        `Tautan verifikasi dikirim ke ${unverifiedUser.email ?? teacherEmail}. Cek kotak masuk/spam lalu login ulang.`,
      );
    } catch {
      setTeacherError('Gagal mengirim email verifikasi. Coba beberapa saat lagi atau login via Google.');
    } finally {
      setResendingVerification(false);
    }
  }

  async function handleTeacherGoogleLogin() {
    setTeacherError(null);
    setTeacherNotice(null);
    setUnverifiedUser(null);
    setCanOfferPasswordSetup(false);
    setTeacherLoading(true);
    try {
      if (teacherUser) {
        const alreadyTeacher = await checkIsTeacherUser(teacherUser);
        if (alreadyTeacher) {
          onTeacherAuthenticated(teacherUser);
          return;
        }
        await signOut(auth);
      }

      const cred = await signInWithPopup(auth, googleProvider);
      const isTeacher = await checkIsTeacherUser(cred.user);
      if (!isTeacher) {
        setTeacherError(
          `Akun Google ${cred.user.email ?? ''} belum terdaftar sebagai Wali Kelas. Gunakan akun guru (${TEACHER_ADMIN_EMAIL}).`,
        );
        return;
      }
      onTeacherAuthenticated(cred.user);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-blocked') {
        setTeacherError(
          'Pop-up login Google diblokir oleh browser. Izinkan pop-up untuk situs ini atau buka aplikasi di tab browser baru lalu coba lagi.',
        );
      } else if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        setTeacherError(
          `Domain ${host} belum terdaftar di Firebase Console (Authentication → Settings → Authorized domains).`,
        );
      } else if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setTeacherError(
          `Gagal masuk ke portal wali kelas melalui Google${code ? ` (${code})` : ''}.`,
        );
      }
    } finally {
      setTeacherLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Clean 3-zone top bar */}
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            RaporKu
          </span>
          <nav className="hidden md:flex items-center gap-6 text-sm text-slate-600">
            <span className="whitespace-nowrap shrink-0">{schoolSettings.schoolName}</span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="whitespace-nowrap shrink-0">
              Tahun Pelajaran {schoolSettings.academicYear}
            </span>
          </nav>
          <button
            type="button"
            onClick={() => setMode(mode === 'parent' ? 'teacher' : 'parent')}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {mode === 'parent' ? 'Portal Wali Kelas' : 'Login Orang Tua'}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Visual Editorial Panel */}
        <section className="lg:col-span-7 relative rounded-2xl overflow-hidden border border-slate-200 bg-slate-900 min-h-[420px] sm:min-h-[460px] lg:min-h-[580px] flex flex-col justify-end">
          {!imgFailed ? (
            <img
              src={schoolSettings.heroImageUrl}
              alt={`Suasana belajar siswa di ${schoolSettings.schoolName}`}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="absolute inset-0 w-full h-full object-cover"
            />
          ) : (
            <span
              aria-hidden="true"
              className="absolute inset-0 w-full h-full bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 flex items-center justify-center p-8"
            >
              <BookOpen className="w-16 h-16 text-blue-300/60" />
            </span>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/95 via-slate-950/55 to-slate-950/10" />
          <div className="relative z-10 w-full px-5 pb-5 pt-16 sm:px-7 sm:pb-7 sm:pt-24 lg:px-8 lg:pb-8 lg:pt-28 xl:px-9 xl:pb-9 text-white">
            <p className="text-[11px] sm:text-xs lg:text-[13px] font-medium text-blue-200 leading-snug">
              Portal Hasil ASAS Semester Ganjil · Orang Tua & Wali Kelas 6
            </p>
            <h1 className="mt-1.5 sm:mt-2 font-display text-xl sm:text-2xl md:text-[28px] lg:text-[30px] xl:text-[32px] font-semibold tracking-tight leading-snug lg:leading-tight max-w-xl [text-wrap:balance]">
              Pantau hasil nilai ASAS Semester Ganjil, grafik belajar, dan absensi anak secara langsung.
            </h1>
            {schoolSettings.latestInfoActive && schoolSettings.latestInfo.trim() && (
              <div className="mt-4 pt-4 sm:mt-5 sm:pt-5 lg:mt-6 border-t border-white/15">
                <LatestInfoTicker
                  label={schoolSettings.latestInfoLabel}
                  text={schoolSettings.latestInfo}
                  updatedAt={schoolSettings.latestInfoUpdatedAt}
                  defaultSpeed={schoolSettings.latestInfoSpeed}
                  pauseOnHover={schoolSettings.latestInfoPauseOnHover}
                  variant="hero"
                />
              </div>
            )}
          </div>
        </section>

        {/* Auth Panel */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 flex flex-col justify-between">
          <div>
            <div
              className="grid grid-cols-2 p-1 bg-slate-100 rounded-lg mb-6"
              role="tablist"
              aria-label="Pilih peran login"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'parent'}
                onClick={() => setMode('parent')}
                className={`py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'parent'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Orang Tua / Wali
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'teacher'}
                onClick={() => setMode('teacher')}
                className={`py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'teacher'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Wali Kelas
              </button>
            </div>

            {mode === 'parent' ? (
              <div>
                <h2 className="font-display text-xl font-semibold text-slate-900">
                  Masuk ke Hasil ASAS Anak
                </h2>
                <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                  Masukkan NIS siswa dan kode unik yang dibagikan oleh wali kelas.
                </p>

                {parentNotice && (
                  <div
                    role="status"
                    className="mt-4 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800 leading-relaxed"
                  >
                    {parentNotice}
                  </div>
                )}

                <form onSubmit={handleParentSubmit} className="mt-5 space-y-4">
                  <div>
                    <label
                      htmlFor="nis-input"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Nomor Induk Siswa (NIS)
                    </label>
                    <input
                      id="nis-input"
                      type="text"
                      inputMode="numeric"
                      autoComplete="username"
                      required
                      value={nis}
                      onChange={(e) => setNis(e.target.value)}
                      placeholder="Contoh: 2024001"
                      className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="access-code-input"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Kode Unik / Password (dari Wali Kelas)
                    </label>
                    <div className="relative">
                      <input
                        id="access-code-input"
                        type={showCode ? 'text' : 'password'}
                        autoComplete="current-password"
                        required
                        value={accessCode}
                        onChange={(e) => setAccessCode(e.target.value.toUpperCase())}
                        placeholder="Contoh: RK-7M2P9K"
                        className="w-full pl-3.5 pr-10 py-2.5 text-sm font-mono uppercase tracking-wider bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 placeholder:normal-case placeholder:tracking-normal focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCode((prev) => !prev)}
                        aria-label={showCode ? 'Sembunyikan kode unik' : 'Tampilkan kode unik'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                      >
                        {showCode ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {parentError && (
                    <div
                      role="alert"
                      className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed space-y-2"
                    >
                      <p>{parentError}</p>
                      {parentError.includes('Anonymous') && (
                        <div className="pt-2 border-t border-red-200/80 text-[11px] text-red-800 space-y-1">
                          <p className="font-semibold">
                            Cara mengaktifkan oleh Admin / Wali Kelas (1x saja):
                          </p>
                          <ol className="list-decimal list-inside space-y-0.5">
                            <li>
                              Buka{' '}
                              <a
                                href={FIREBASE_AUTH_PROVIDERS_URL}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="underline font-medium hover:text-red-950"
                              >
                                Firebase Console → Authentication → Sign-in method
                              </a>
                            </li>
                            <li>
                              Klik <strong>Add new provider</strong> → pilih{' '}
                              <strong>Anonymous</strong> → aktifkan <strong>Enable</strong> →{' '}
                              <strong>Save</strong>.
                            </li>
                            <li>
                              Sekalian aktifkan <strong>Email/Password</strong> di halaman yang sama
                              jika Wali Kelas ingin login memakai username & password.
                            </li>
                          </ol>
                        </div>
                      )}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={parentLoading}
                    className="w-full py-2.5 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors flex items-center justify-center gap-2"
                  >
                    <UserCheck className="w-4 h-4" />
                    <span>{parentLoading ? 'Memverifikasi...' : 'Buka Hasil ASAS'}</span>
                  </button>
                </form>

                <div className="mt-6 pt-5 border-t border-slate-100 flex items-start gap-2.5 text-xs text-slate-500">
                  <KeyRound className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">
                    Belum memiliki kode unik atau lupa kode akses anak? Silakan hubungi wali kelas untuk meminta kode unik pribadi siswa.
                  </span>
                </div>
              </div>
            ) : (
              <div>
                <h2 className="font-display text-xl font-semibold text-slate-900">
                  Portal Wali Kelas 6
                </h2>
                <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                  Wali kelas: <strong className="text-slate-900">{schoolSettings.homeroomTeacher}</strong>. Masuk dengan username & password guru atau akun Google ({TEACHER_ADMIN_EMAIL}).
                </p>

                <div className="mt-5 space-y-4">
                  {teacherUser && !teacherUser.isAnonymous && teacherUser.email && (
                    <div className="px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
                      Akun aktif saat ini:{' '}
                      <strong className="text-slate-900">{teacherUser.email}</strong>
                    </div>
                  )}

                  {(teacherNotice || teacherSessionNotice) && (
                    <div
                      role="status"
                      className={`p-3 rounded-lg border text-xs leading-relaxed ${
                        teacherNotice
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-amber-50 border-amber-200 text-amber-800'
                      }`}
                    >
                      {teacherNotice ?? teacherSessionNotice}
                    </div>
                  )}

                  {teacherError && (
                    <div
                      role="alert"
                      className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed space-y-2"
                    >
                      <p>{teacherError}</p>
                      {teacherError.includes('Email/Password belum diaktifkan') && (
                        <p className="text-[11px]">
                          Buka{' '}
                          <a
                            href={FIREBASE_AUTH_PROVIDERS_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline font-semibold hover:text-red-950"
                          >
                            Firebase Console ({firebaseConfig.projectId}) → Sign-in method
                          </a>{' '}
                          lalu aktifkan penyedia <strong>Email/Password</strong>.
                        </p>
                      )}
                      {canOfferPasswordSetup && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            disabled={sendingPasswordReset}
                            onClick={handleSendTeacherPasswordReset}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-white border border-red-200 text-red-700 hover:bg-red-100/60 font-medium"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>
                              {sendingPasswordReset
                                ? 'Mengirim Link Email...'
                                : 'Kirim Link Atur Password ke Email'}
                            </span>
                          </button>
                        </div>
                      )}
                      {unverifiedUser && (
                        <button
                          type="button"
                          disabled={resendingVerification}
                          onClick={handleResendVerification}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-white border border-red-200 text-red-700 hover:bg-red-100/60 font-medium"
                        >
                          <MailCheck className="w-3.5 h-3.5" />
                          <span>
                            {resendingVerification
                              ? 'Mengirim ulang...'
                              : 'Kirim Ulang Email Verifikasi'}
                          </span>
                        </button>
                      )}
                    </div>
                  )}

                  <form onSubmit={handleTeacherPasswordLogin} className="space-y-3.5">
                    <div>
                      <label
                        htmlFor="teacher-email-input"
                        className="block text-xs font-medium text-slate-700 mb-1.5"
                      >
                        Username / Email Wali Kelas
                      </label>
                      <input
                        id="teacher-email-input"
                        type="email"
                        autoComplete="username"
                        required
                        value={teacherEmail}
                        onChange={(e) => setTeacherEmail(e.target.value)}
                        placeholder={TEACHER_ADMIN_EMAIL}
                        className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="teacher-password-input"
                        className="block text-xs font-medium text-slate-700 mb-1.5"
                      >
                        Password Wali Kelas
                      </label>
                      <div className="relative">
                        <input
                          id="teacher-password-input"
                          type={showTeacherPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          required
                          value={teacherPassword}
                          onChange={(e) => setTeacherPassword(e.target.value)}
                          placeholder="Masukkan password wali kelas"
                          className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                        />
                        <button
                          type="button"
                          onClick={() => setShowTeacherPassword((prev) => !prev)}
                          aria-label={
                            showTeacherPassword ? 'Sembunyikan password' : 'Tampilkan password'
                          }
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                        >
                          {showTeacherPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={teacherLoading}
                      className="w-full py-2.5 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors flex items-center justify-center gap-2"
                    >
                      <LogIn className="w-4 h-4" />
                      <span>
                        {teacherLoading ? 'Memeriksa Akses Guru...' : 'Masuk dengan Username & Password'}
                      </span>
                    </button>
                  </form>

                  <div className="relative py-1">
                    <div className="absolute inset-0 flex items-center" aria-hidden="true">
                      <div className="w-full border-t border-slate-200" />
                    </div>
                    <div className="relative flex justify-center">
                      <span className="bg-white px-2.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                        atau
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={teacherLoading}
                    onClick={handleTeacherGoogleLogin}
                    className="w-full py-2.5 px-4 text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 rounded-lg transition-colors flex items-center justify-center gap-2"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>
                      {teacherLoading
                        ? 'Memeriksa Akses Guru...'
                        : teacherUser && !teacherUser.isAnonymous
                        ? 'Masuk / Ganti Akun Google Wali Kelas'
                        : 'Masuk dengan Google (Wali Kelas)'}
                    </span>
                  </button>
                </div>

                <div className="mt-6 pt-5 border-t border-slate-100 flex items-start gap-2.5 text-xs text-slate-500">
                  <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">
                    Wali kelas membuat dan mengelola kode unik siswa secara langsung, sementara perubahan nilai dan nama wali kelas tersinkron real-time ke portal orang tua.
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="mt-8 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5" />
              <span>Semester Ganjil · Tahun Pelajaran {schoolSettings.academicYear}</span>
            </span>
            <span>Cloud Firestore</span>
          </div>
        </section>
      </main>
    </div>
  );
}
