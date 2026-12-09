import { useEffect, useState } from 'react';
import { BookOpen, Calendar, Lock, ShieldCheck, UserCheck } from 'lucide-react';

export interface ParentAuthResult {
  token: string;
  role: 'parent';
  nis: string;
  parentName: string;
  studentName: string;
}

export interface TeacherAuthResult {
  token: string;
  role: 'teacher';
}

interface LoginViewProps {
  onParentLogin: (result: ParentAuthResult) => void;
  onTeacherLogin: (result: TeacherAuthResult) => void;
}

const SAMPLE_PARENTS = [
  {
    nis: '2024001',
    birthDate: '2014-05-14',
    name: 'Aisyah Putri Maharani',
    className: 'Kelas 6',
  },
  {
    nis: '2024002',
    birthDate: '2014-09-21',
    name: 'Bima Pratama Putra',
    className: 'Kelas 6',
  },
  {
    nis: '2024003',
    birthDate: '2014-02-08',
    name: 'Nadia Kirana Sari',
    className: 'Kelas 6',
  },
];

export function LoginView({ onParentLogin, onTeacherLogin }: LoginViewProps) {
  const [mode, setMode] = useState<'parent' | 'teacher'>('parent');
  const [imgFailed, setImgFailed] = useState(false);
  const [schoolSettings, setSchoolSettings] = useState({
    schoolName: 'SDN 2 Barukan',
    academicYear: '2026/2027',
    heroImageUrl: '/src/assets/images/hero_school_portal_1796806861476.jpg',
  });

  // Parent state
  const [nis, setNis] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [parentError, setParentError] = useState<string | null>(null);
  const [parentLoading, setParentLoading] = useState(false);

  // Teacher state
  const [teacherStatus, setTeacherStatus] = useState<{
    configured: boolean;
    source: 'env' | 'claimed' | 'unclaimed';
  } | null>(null);
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [teacherError, setTeacherError] = useState<string | null>(null);
  const [teacherLoading, setTeacherLoading] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/school-settings')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (
          active &&
          data &&
          typeof data.schoolName === 'string' &&
          typeof data.heroImageUrl === 'string'
        ) {
          setSchoolSettings({
            schoolName: data.schoolName,
            academicYear:
              typeof data.academicYear === 'string' ? data.academicYear : '2026/2027',
            heroImageUrl: data.heroImageUrl,
          });
          setImgFailed(false);
        }
      })
      .catch(() => {
        // Keep default fallback
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (mode !== 'teacher') return;
    let active = true;
    fetch('/api/auth/teacher-status')
      .then((res) => res.json())
      .then((data) => {
        if (active) setTeacherStatus(data);
      })
      .catch(() => {
        if (active) setTeacherError('Gagal memeriksa status akses wali kelas.');
      });
    return () => {
      active = false;
    };
  }, [mode]);

  async function handleParentSubmit(e: React.FormEvent) {
    e.preventDefault();
    setParentError(null);
    if (!nis.trim() || !birthDate.trim()) {
      setParentError('Mohon isi NIS dan tanggal lahir anak.');
      return;
    }

    setParentLoading(true);
    try {
      const res = await fetch('/api/auth/parent-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nis: nis.trim(), birthDate: birthDate.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setParentError(data.error || 'Gagal masuk. Periksa kembali NIS dan tanggal lahir.');
        return;
      }
      onParentLogin(data as ParentAuthResult);
    } catch {
      setParentError('Tidak dapat terhubung ke server sekolah.');
    } finally {
      setParentLoading(false);
    }
  }

  async function handleTeacherSubmit(e: React.FormEvent) {
    e.preventDefault();
    setTeacherError(null);

    if (!passcode.trim()) {
      setTeacherError('Masukkan kode akses wali kelas.');
      return;
    }

    const isSetup = teacherStatus?.source === 'unclaimed';
    if (isSetup) {
      if (passcode.trim().length < 6) {
        setTeacherError('Kode akses minimal 6 karakter.');
        return;
      }
      if (passcode.trim() !== confirmPasscode.trim()) {
        setTeacherError('Konfirmasi kode akses tidak cocok.');
        return;
      }
    }

    setTeacherLoading(true);
    try {
      const endpoint = isSetup ? '/api/auth/teacher-setup' : '/api/auth/teacher-login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: passcode.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTeacherError(data.error || 'Kode akses ditolak.');
        return;
      }
      onTeacherLogin(data as TeacherAuthResult);
    } catch {
      setTeacherError('Tidak dapat terhubung ke server sekolah.');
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
            <div className="absolute inset-0 w-full h-full bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 flex items-center justify-center p-8">
              <BookOpen className="w-16 h-16 text-blue-300/60" />
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/95 via-slate-950/55 to-slate-950/10" />
          <div className="relative z-10 w-full px-5 pb-5 pt-24 sm:px-7 sm:pb-7 sm:pt-32 lg:px-8 lg:pb-8 lg:pt-36 xl:px-9 xl:pb-9 text-white">
            <p className="text-[11px] sm:text-xs lg:text-[13px] font-medium text-blue-200 leading-snug">
              Portal Akademik Orang Tua & Wali Kelas 6
            </p>
            <h1 className="mt-1.5 sm:mt-2 font-display text-xl sm:text-2xl md:text-[28px] lg:text-[30px] xl:text-[32px] font-semibold tracking-tight leading-snug lg:leading-tight max-w-xl [text-wrap:balance]">
              Pantau rapor nilai, grafik perkembangan belajar, dan absensi anak secara langsung.
            </h1>
            <div className="mt-4 pt-4 sm:mt-5 sm:pt-5 lg:mt-6 border-t border-white/15 grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 lg:gap-5 text-slate-200">
              <div>
                <div className="text-xs sm:text-[13px] lg:text-sm font-semibold text-white">
                  Rapor Digital & PDF
                </div>
                <div className="mt-0.5 text-[11px] sm:text-xs lg:text-[13px] text-slate-300 leading-relaxed">
                  Nilai resmi dari wali kelas siap diunduh kapan saja
                </div>
              </div>
              <div>
                <div className="text-xs sm:text-[13px] lg:text-sm font-semibold text-white">
                  Notifikasi Real-Time
                </div>
                <div className="mt-0.5 text-[11px] sm:text-xs lg:text-[13px] text-slate-300 leading-relaxed">
                  Pembaruan nilai dan absensi harian langsung terkirim
                </div>
              </div>
              <div>
                <div className="text-xs sm:text-[13px] lg:text-sm font-semibold text-white">
                  Komunikasi Langsung
                </div>
                <div className="mt-0.5 text-[11px] sm:text-xs lg:text-[13px] text-slate-300 leading-relaxed">
                  Kirim masukan atau konsultasi ke wali kelas
                </div>
              </div>
            </div>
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
                  Masuk ke Rapor Anak
                </h2>
                <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                  Masukkan Nomor Induk Siswa (NIS) dan tanggal lahir anak untuk membuka laporan nilai dan kehadiran.
                </p>

                <form onSubmit={handleParentSubmit} className="mt-6 space-y-4">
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
                      autoComplete="off"
                      value={nis}
                      onChange={(e) => setNis(e.target.value)}
                      placeholder="Contoh: 2024001"
                      className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="dob-input"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Tanggal Lahir Anak
                    </label>
                    <div className="relative">
                      <input
                        id="dob-input"
                        type="date"
                        value={birthDate}
                        onChange={(e) => setBirthDate(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                      />
                    </div>
                  </div>

                  {parentError && (
                    <div
                      role="alert"
                      className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700"
                    >
                      {parentError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={parentLoading}
                    className="w-full py-2.5 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors flex items-center justify-center gap-2"
                  >
                    <UserCheck className="w-4 h-4" />
                    <span>{parentLoading ? 'Memverifikasi...' : 'Buka Rapor Digital'}</span>
                  </button>
                </form>

                {/* Helpful sample presets for quick demo */}
                <div className="mt-6 pt-5 border-t border-slate-100">
                  <div className="text-xs font-medium text-slate-500 mb-2.5">
                    Data Contoh Siswa (Klik untuk mengisi cepat):
                  </div>
                  <div className="space-y-1.5">
                    {SAMPLE_PARENTS.map((item) => (
                      <button
                        key={item.nis}
                        type="button"
                        onClick={() => {
                          setNis(item.nis);
                          setBirthDate(item.birthDate);
                          setParentError(null);
                        }}
                        className="w-full text-left px-3 py-2 rounded-lg border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 transition-colors flex items-center justify-between gap-3 text-xs"
                      >
                        <span className="font-medium text-slate-800 truncate">
                          {item.name} · {item.className}
                        </span>
                        <span className="font-mono tabular-nums text-slate-500 shrink-0">
                          {item.nis} / {item.birthDate}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div>
                <h2 className="font-display text-xl font-semibold text-slate-900">
                  {teacherStatus?.source === 'unclaimed'
                    ? 'Buat Kode Akses Wali Kelas'
                    : 'Portal Wali Kelas'}
                </h2>
                <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                  {teacherStatus?.source === 'unclaimed'
                    ? 'Pengaturan awal: buat kode akses wali kelas untuk mengelola nilai, absensi harian, jadwal, dan pesan orang tua.'
                    : 'Masuk untuk menginput nilai rapor, mencatat absensi harian, dan membalas pesan orang tua secara real-time.'}
                </p>

                <form onSubmit={handleTeacherSubmit} className="mt-6 space-y-4">
                  <div>
                    <label
                      htmlFor="teacher-passcode"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Kode Akses Wali Kelas
                    </label>
                    <input
                      id="teacher-passcode"
                      type="password"
                      value={passcode}
                      onChange={(e) => setPasscode(e.target.value)}
                      placeholder="Minimal 6 karakter"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                    />
                  </div>

                  {teacherStatus?.source === 'unclaimed' && (
                    <div>
                      <label
                        htmlFor="teacher-passcode-confirm"
                        className="block text-xs font-medium text-slate-700 mb-1.5"
                      >
                        Konfirmasi Kode Akses
                      </label>
                      <input
                        id="teacher-passcode-confirm"
                        type="password"
                        value={confirmPasscode}
                        onChange={(e) => setConfirmPasscode(e.target.value)}
                        placeholder="Ulangi kode akses"
                        className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                      />
                    </div>
                  )}

                  {teacherError && (
                    <div
                      role="alert"
                      className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700"
                    >
                      {teacherError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={teacherLoading || teacherStatus === null}
                    className="w-full py-2.5 px-4 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors flex items-center justify-center gap-2"
                  >
                    <Lock className="w-4 h-4" />
                    <span>
                      {teacherLoading
                        ? 'Memproses...'
                        : teacherStatus?.source === 'unclaimed'
                        ? 'Simpan & Masuk Portal Wali Kelas'
                        : 'Masuk sebagai Wali Kelas'}
                    </span>
                  </button>
                </form>

                <div className="mt-6 pt-5 border-t border-slate-100 flex items-start gap-2.5 text-xs text-slate-500">
                  <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                  <span>
                    Perubahan nilai dan absensi dari wali kelas otomatis mengirim notifikasi real-time ke akun orang tua terkait.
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
            <span>Akses Terverifikasi NIS</span>
          </div>
        </section>
      </main>
    </div>
  );
}
