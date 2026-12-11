import { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  Bell,
  BookOpen,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Download,
  LogOut,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  X,
  XCircle,
} from 'lucide-react';
import {
  DEFAULT_HOMEROOM_TEACHER,
  DEFAULT_SCHOOL_SETTINGS,
  markNotificationsRead,
  normalizeLegacyTeacherText,
  sendParentMessage,
  subscribeAttendance,
  subscribeClassSchedule,
  subscribeGrades,
  subscribeMessages,
  subscribeNotifications,
  subscribeProgressHistory,
  subscribeSchoolSettings,
  subscribeStudentRecord,
} from '../services/firestoreSchool';
import { ASAS_SUBJECTS, mapGradesToAsasSlots } from '../constants/asasSubjects';
import type {
  AppNotification,
  AttendanceRecord,
  AttendanceStatus,
  DayOfWeek,
  LearningProgressPoint,
  MessageCategory,
  ParentTeacherMessage,
  ScheduleItem,
  SchoolSettings,
  StudentRecord,
  SubjectGrade,
} from '../types';
import { downloadReportCardPdf } from '../utils/pdfExport';
import { LatestInfoTicker } from './LatestInfoTicker';
import { LearningProgressChart } from './LearningProgressChart';
import { SubjectScoreCards } from './SubjectScoreCards';

type ParentTab = 'overview' | 'grades' | 'progress' | 'schedule' | 'messages';

interface ParentDashboardProps {
  user: User;
  nis: string;
  onSwitchChild: () => Promise<void>;
  onAccessRevoked: () => Promise<void>;
  onLogout: () => Promise<void>;
}

const DAYS_OF_WEEK: DayOfWeek[] = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

function getTodayIndonesianDay(): DayOfWeek {
  const dayIndex = new Date().getDay();
  const map: Record<number, DayOfWeek> = {
    1: 'Senin',
    2: 'Selasa',
    3: 'Rabu',
    4: 'Kamis',
    5: 'Jumat',
    6: 'Sabtu',
  };
  return map[dayIndex] ?? 'Senin';
}

function formatDateTimeId(iso: string): string {
  try {
    return new Date(iso).toLocaleString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function formatDateId(isoDate: string): string {
  try {
    const [y, m, d] = isoDate.split('-').map((n) => parseInt(n, 10));
    if (!y || !m || !d) return isoDate;
    return new Date(y, m - 1, d).toLocaleDateString('id-ID', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return isoDate;
  }
}

function renderAttendanceStatus(status: AttendanceStatus) {
  switch (status) {
    case 'Hadir':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>Hadir</span>
        </span>
      );
    case 'Izin':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          <span>Izin</span>
        </span>
      );
    case 'Sakit':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>Sakit</span>
        </span>
      );
    case 'Alpha':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700">
          <XCircle className="w-3.5 h-3.5 shrink-0" />
          <span>Alpha</span>
        </span>
      );
  }
}

export function ParentDashboard({
  user,
  nis,
  onSwitchChild,
  onAccessRevoked,
  onLogout,
}: ParentDashboardProps) {
  const [student, setStudent] = useState<StudentRecord | null>(null);
  const [grades, setGrades] = useState<SubjectGrade[]>([]);
  const [progressHistory, setProgressHistory] = useState<LearningProgressPoint[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [schedule, setSchedule] = useState<ScheduleItem[]>([]);
  const [messages, setMessages] = useState<ParentTeacherMessage[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [schoolSettings, setSchoolSettings] = useState<SchoolSettings>(
    DEFAULT_SCHOOL_SETTINGS,
  );

  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<ParentTab>('overview');

  // Notifications UI
  const [notifOpen, setNotifOpen] = useState(false);
  const [liveToast, setLiveToast] = useState<AppNotification | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const initialNotifLoadedRef = useRef(false);

  // ASAS Grades view state
  const [gradeSearch, setGradeSearch] = useState('');
  const [gradeFilter, setGradeFilter] = useState<'all' | 'passed' | 'review'>('all');

  // Schedule & Attendance filters
  const [selectedDay, setSelectedDay] = useState<DayOfWeek>(getTodayIndonesianDay());
  const [attendanceFilter, setAttendanceFilter] = useState<'all' | AttendanceStatus>('all');

  // Messaging state
  const [msgCategory, setMsgCategory] = useState<MessageCategory>('Masukan');
  const [msgContent, setMsgContent] = useState('');
  const [msgSending, setMsgSending] = useState(false);
  const [msgError, setMsgError] = useState<string | null>(null);

  useEffect(() => {
    if (!user?.uid || !nis) return;

    initialNotifLoadedRef.current = false;
    seenNotifIdsRef.current = new Set();
    setLoading(true);

    let revokedTriggered = false;
    const handleDenied = () => {
      if (revokedTriggered) return;
      revokedTriggered = true;
      void onAccessRevoked();
    };

    const unsubStudent = subscribeStudentRecord(
      nis,
      (rec) => {
        setStudent(rec);
        setLoading(false);
      },
      handleDenied,
    );
    const unsubProgress = subscribeProgressHistory(nis, setProgressHistory, handleDenied);
    const unsubAtt = subscribeAttendance(nis, setAttendance, handleDenied);
    const unsubMsgs = subscribeMessages(nis, setMessages, handleDenied);
    const unsubNotifs = subscribeNotifications(
      nis,
      (list) => {
        setNotifications(list);
        if (!initialNotifLoadedRef.current) {
          initialNotifLoadedRef.current = true;
          for (const n of list) {
            seenNotifIdsRef.current.add(n.id);
          }
          return;
        }
        const newestUnread = list.find(
          (n) => !n.read && !seenNotifIdsRef.current.has(n.id),
        );
        for (const n of list) {
          seenNotifIdsRef.current.add(n.id);
        }
        if (newestUnread) {
          setLiveToast(newestUnread);
          if (toastTimerRef.current) {
            window.clearTimeout(toastTimerRef.current);
          }
          toastTimerRef.current = window.setTimeout(() => {
            setLiveToast(null);
          }, 6500);
        }
      },
      handleDenied,
    );

    return () => {
      unsubStudent();
      unsubProgress();
      unsubAtt();
      unsubMsgs();
      unsubNotifs();
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [user?.uid, nis, onAccessRevoked]);

  useEffect(() => {
    return subscribeSchoolSettings(setSchoolSettings);
  }, []);

  // Strict Firestore Rapor Gate: only subscribe to official grades when raporPublished === true
  const raporPublished = Boolean(student?.raporPublished);
  const raporPublishedAt = student?.raporPublishedAt ?? null;
  const studentClassName = student?.className ?? '';

  useEffect(() => {
    if (!user?.uid || !nis || !raporPublished) {
      setGrades([]);
      return;
    }
    return subscribeGrades(nis, setGrades, () => {
      void onAccessRevoked();
    });
  }, [user?.uid, nis, raporPublished, onAccessRevoked]);

  useEffect(() => {
    if (!user?.uid || !studentClassName) {
      setSchedule([]);
      return;
    }
    return subscribeClassSchedule(studentClassName, setSchedule, () => {
      void onAccessRevoked();
    });
  }, [user?.uid, studentClassName, onAccessRevoked]);

  async function handleMarkAllRead() {
    const unreadIds = notifications.filter((n) => !n.read).map((n) => n.id);
    if (unreadIds.length === 0) return;
    try {
      await markNotificationsRead(nis, unreadIds);
    } catch {
      // Error handled by Firestore handler
    }
  }

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    setMsgError(null);
    if (!msgContent.trim()) {
      setMsgError('Tulis pesan atau masukan terlebih dahulu.');
      return;
    }
    if (!student) return;

    setMsgSending(true);
    try {
      await sendParentMessage({
        nis: student.nis,
        senderName: student.parentName,
        senderUid: user.uid,
        category: msgCategory,
        content: msgContent.trim(),
      });
      setMsgContent('');
    } catch {
      setMsgError('Gagal mengirim pesan ke server.');
    } finally {
      setMsgSending(false);
    }
  }

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );

  const asasSlots = useMemo(() => mapGradesToAsasSlots(grades), [grades]);

  const filledAsasGrades = useMemo(
    () => asasSlots.map((s) => s.grade).filter((g): g is SubjectGrade => g !== null),
    [asasSlots],
  );

  const averageScore = useMemo(() => {
    if (!raporPublished || filledAsasGrades.length === 0) return 0;
    return (
      filledAsasGrades.reduce((acc, g) => acc + g.finalScore, 0) /
      filledAsasGrades.length
    );
  }, [raporPublished, filledAsasGrades]);

  const passedSubjectsCount = useMemo(() => {
    if (!raporPublished) return 0;
    return filledAsasGrades.filter((g) => g.finalScore >= g.kkm).length;
  }, [raporPublished, filledAsasGrades]);

  const latestAsasUpdate = useMemo(() => {
    if (filledAsasGrades.length === 0) return raporPublishedAt;
    return filledAsasGrades.reduce(
      (max, g) => (g.updatedAt > max ? g.updatedAt : max),
      '',
    );
  }, [filledAsasGrades, raporPublishedAt]);

  const attendanceStats = useMemo(() => {
    const hadir = attendance.filter((a) => a.status === 'Hadir').length;
    const izin = attendance.filter((a) => a.status === 'Izin').length;
    const sakit = attendance.filter((a) => a.status === 'Sakit').length;
    const alpha = attendance.filter((a) => a.status === 'Alpha').length;
    const total = attendance.length;
    const rate = total > 0 ? Math.round((hadir / total) * 100) : 100;
    return { hadir, izin, sakit, alpha, total, rate };
  }, [attendance]);

  const filteredAsasSlots = useMemo(() => {
    const q = gradeSearch.trim().toLowerCase();
    return asasSlots.filter(({ def, grade }) => {
      const matchesQuery =
        !q ||
        def.code.toLowerCase().includes(q) ||
        def.fullName.toLowerCase().includes(q) ||
        (grade?.teacherName.toLowerCase().includes(q) ?? false);
      if (!matchesQuery) return false;
      if (gradeFilter === 'passed') {
        return grade !== null && grade.finalScore >= grade.kkm;
      }
      if (gradeFilter === 'review') {
        return grade !== null && grade.finalScore < grade.kkm;
      }
      return true;
    });
  }, [asasSlots, gradeSearch, gradeFilter]);

  const daySchedule = useMemo(() => {
    return schedule
      .filter((s) => s.day === selectedDay)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
  }, [schedule, selectedDay]);

  const filteredAttendance = useMemo(() => {
    if (attendanceFilter === 'all') return attendance;
    return attendance.filter((a) => a.status === attendanceFilter);
  }, [attendance, attendanceFilter]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 p-6 max-w-7xl mx-auto space-y-6">
        <div className="h-14 bg-white border border-slate-200 rounded-xl animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (!student) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-md w-full text-center space-y-4">
          <p className="text-sm text-slate-700">
            Data siswa dengan NIS <span className="font-mono font-semibold">{nis}</span> tidak ditemukan atau telah diperbarui oleh wali kelas.
          </p>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={onSwitchChild}
              className="px-4 py-2 text-xs font-medium bg-blue-700 text-white rounded-lg"
            >
              Masukkan NIS Ulang
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="px-4 py-2 text-xs font-medium bg-slate-100 text-slate-700 rounded-lg"
            >
              Keluar
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            RaporKu
          </span>

          <nav
            className="hidden md:flex items-center gap-6 text-sm font-medium h-full"
            aria-label="Navigasi utama orang tua"
          >
            {(
              [
                ['overview', 'Ringkasan'],
                ['grades', 'Hasil ASAS'],
                ['progress', 'Grafik ASAS'],
                ['schedule', 'Jadwal & Absensi'],
                ['messages', 'Pesan Guru'],
              ] as [ParentTab, string][]
            ).map(([key, label]) => {
              const active = activeTab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  className={`h-full inline-flex items-center border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-blue-700 text-slate-900'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            disabled={!raporPublished}
            title={
              raporPublished
                ? 'Unduh hasil nilai ASAS Semester Ganjil dalam format PDF'
                : 'Hasil ASAS PDF tersedia setelah dipublikasikan oleh wali kelas'
            }
            onClick={() => {
              if (raporPublished) {
                downloadReportCardPdf(student, grades, attendance);
              }
            }}
            className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{raporPublished ? 'Unduh Hasil ASAS PDF' : 'ASAS Belum Terbit'}</span>
          </button>
        </div>

        {/* Mobile Secondary Tab Bar */}
        <div className="md:hidden border-t border-slate-100 px-4 py-2 flex items-center gap-2 overflow-x-auto">
          {(
            [
              ['overview', 'Ringkasan'],
              ['grades', 'Hasil ASAS'],
              ['progress', 'Grafik'],
              ['schedule', 'Jadwal & Absensi'],
              ['messages', 'Pesan Guru'],
            ] as [ParentTab, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                activeTab === key
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 bg-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      {schoolSettings.latestInfoActive && schoolSettings.latestInfo.trim() && (
        <section
          aria-label="Pengumuman penting di bagian atas dashboard"
          className="bg-amber-300 border-b border-amber-400"
        >
          <div className="max-w-7xl mx-auto px-0 sm:px-6">
            <LatestInfoTicker
              label={schoolSettings.latestInfoLabel}
              text={schoolSettings.latestInfo}
              updatedAt={schoolSettings.latestInfoUpdatedAt}
              defaultSpeed={schoolSettings.latestInfoSpeed}
              pauseOnHover={schoolSettings.latestInfoPauseOnHover}
              variant="dashboard"
              readOnly
            />
          </div>
        </section>
      )}

      {/* Workspace Student Context & Notification Strip */}
      <div className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-600">
            <span className="font-semibold text-sm text-slate-900">{student.name}</span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="font-mono tabular-nums">NIS {student.nis}</span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span>Kelas {student.className}</span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span>
              Semester {student.semester} · Tahun Pelajaran{' '}
              <span className="font-mono tabular-nums font-medium text-slate-800">
                {student.academicYear}
              </span>
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span>Wali Kelas: {student.homeroomTeacher}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0 relative">
            <button
              type="button"
              onClick={() => setNotifOpen((prev) => !prev)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>Notifikasi</span>
              {unreadCount > 0 && (
                <span className="font-mono tabular-nums font-semibold text-blue-700">
                  ({unreadCount})
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onSwitchChild}
              title="Beralih ke NIS siswa lain"
              className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Ganti Anak</span>
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Keluar</span>
            </button>

            {notifOpen && (
              <div className="absolute right-0 top-10 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-lg z-40 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900">
                    Pembaruan Nilai & Absensi
                  </span>
                  <div className="flex items-center gap-3">
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllRead}
                        className="text-xs text-blue-700 hover:underline font-medium"
                      >
                        Tandai semua dibaca
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      aria-label="Tutup panel notifikasi"
                      className="text-slate-400 hover:text-slate-700"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                  {notifications.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      Belum ada notifikasi pembaruan.
                    </div>
                  ) : (
                    notifications.slice(0, 15).map((n) => (
                      <div
                        key={n.id}
                        className={`p-3.5 text-xs ${n.read ? 'bg-white' : 'bg-blue-50/40'}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">{n.title}</span>
                          {!n.read && (
                            <span className="text-[11px] font-medium text-blue-700 shrink-0">
                              Baru
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-slate-600 leading-relaxed">
                          {normalizeLegacyTeacherText(n.message, student.homeroomTeacher)}
                        </p>
                        <div className="mt-1.5 text-[11px] text-slate-400 font-mono tabular-nums">
                          {formatDateTimeId(n.createdAt)}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Real-time Notification Toast */}
      {liveToast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 max-w-sm bg-slate-900 text-white rounded-xl p-4 shadow-lg border border-slate-800"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-blue-300">{liveToast.title}</div>
              <p className="mt-1 text-xs text-slate-200 leading-relaxed">
                {normalizeLegacyTeacherText(liveToast.message, student.homeroomTeacher)}
              </p>
              <button
                type="button"
                onClick={() => {
                  if (liveToast.type === 'rapor' || liveToast.type === 'grade') {
                    setActiveTab('grades');
                  } else if (liveToast.type === 'attendance') {
                    setActiveTab('schedule');
                  } else if (liveToast.type === 'message') {
                    setActiveTab('messages');
                  }
                  setLiveToast(null);
                }}
                className="mt-2 text-xs font-medium text-white underline underline-offset-2"
              >
                Lihat detail pembaruan
              </button>
            </div>
            <button
              type="button"
              onClick={() => setLiveToast(null)}
              aria-label="Tutup notifikasi"
              className="text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content Viewport */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-7 space-y-7">
        <div className="text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
          <span>
            {student.schoolName} · Akses Orang Tua ({student.parentName}) — Nilai dan absensi dikelola langsung oleh wali kelas.
          </span>
          <span className="font-mono tabular-nums text-slate-400">
            Pembaruan hasil ASAS terakhir:{' '}
            {latestAsasUpdate ? formatDateTimeId(latestAsasUpdate) : '-'}
          </span>
        </div>

        {/* VIEW 1: OVERVIEW */}
        {activeTab === 'overview' && (
          <div className="space-y-7">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs text-slate-500">Rata-Rata ASAS Ganjil</div>
                <div className="mt-2 font-display text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                  {raporPublished && filledAsasGrades.length > 0
                    ? averageScore.toFixed(1)
                    : 'Belum Terbit'}
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  {raporPublished
                    ? `${filledAsasGrades.length} dari ${ASAS_SUBJECTS.length} mapel ASAS terisi`
                    : 'Menunggu dipublikasikan wali kelas'}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs text-slate-500">Ketuntasan Mapel ASAS</div>
                <div className="mt-2 font-display text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                  {raporPublished
                    ? `${passedSubjectsCount} / ${ASAS_SUBJECTS.length}`
                    : '-'}
                </div>
                <div
                  className={`mt-1 text-xs ${
                    raporPublished ? 'text-emerald-700' : 'text-slate-500'
                  }`}
                >
                  {raporPublished
                    ? 'Mata pelajaran tuntas KKM masing-masing'
                    : 'Menunggu publikasi hasil ASAS'}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs text-slate-500">Kehadiran Semester</div>
                <div className="mt-2 font-display text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                  {attendanceStats.rate}%
                </div>
                <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                  Hadir {attendanceStats.hadir} · Izin {attendanceStats.izin} · Sakit{' '}
                  {attendanceStats.sakit} · Alpha {attendanceStats.alpha}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs text-slate-500">Notifikasi & Pesan</div>
                <div className="mt-2 font-display text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                  {unreadCount} Baru
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  {messages.length} percakapan bersama wali kelas
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7">
                <SubjectScoreCards
                  grades={grades}
                  raporPublished={raporPublished}
                  progressHistory={progressHistory}
                  onOpenGradesTab={() => setActiveTab('grades')}
                />
              </div>

              <div className="lg:col-span-5 space-y-6">
                <section className="bg-white border border-slate-200 rounded-xl p-6">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-base font-semibold text-slate-900">
                      Catatan Wali Kelas
                    </h3>
                    <span className="text-xs text-slate-500">
                      {normalizeLegacyTeacherText(
                        student.homeroomTeacher || DEFAULT_HOMEROOM_TEACHER,
                      )}
                    </span>
                  </div>
                  <p className="mt-3 text-sm text-slate-700 leading-relaxed">
                    {student.homeroomNote}
                  </p>
                  <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setActiveTab('messages')}
                      className="text-xs font-medium text-blue-700 hover:underline inline-flex items-center gap-1.5"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>Balas atau beri masukan ke wali kelas</span>
                    </button>
                  </div>
                </section>

                <section className="bg-white border border-slate-200 rounded-xl p-6">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                    <h3 className="text-base font-semibold text-slate-900">
                      Aktivitas Nilai & Absensi Terbaru
                    </h3>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllRead}
                        className="text-xs text-blue-700 hover:underline"
                      >
                        Tandai dibaca
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <div className="py-6 text-center text-xs text-slate-500">
                        Belum ada aktivitas terbaru.
                      </div>
                    ) : (
                      notifications.slice(0, 4).map((n) => (
                        <div key={n.id} className="py-3 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-slate-900">{n.title}</span>
                            <span className="text-slate-400 font-mono tabular-nums shrink-0">
                              {formatDateTimeId(n.createdAt)}
                            </span>
                          </div>
                          <p className="mt-1 text-slate-600">
                            {normalizeLegacyTeacherText(n.message, student.homeroomTeacher)}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>
            </div>
          </div>
        )}

        {/* VIEW 2: HASIL NILAI ASAS SEMESTER GANJIL (10 MATA PELAJARAN) */}
        {activeTab === 'grades' && (
          <div className="space-y-5">
            {!raporPublished ? (
              <section className="bg-white border border-slate-200 rounded-xl p-8 sm:p-10 text-center max-w-2xl mx-auto">
                <div className="mx-auto w-11 h-11 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600">
                  <Clock className="w-5 h-5" />
                </div>
                <h2 className="mt-4 font-display text-lg font-semibold text-slate-900">
                  Hasil Nilai ASAS Semester Ganjil Belum Dipublikasikan
                </h2>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Wali kelas ({student.homeroomTeacher}) sedang menyelesaikan rekap nilai hasil ASAS Semester {student.semester} untuk 10 mata pelajaran (PAI, Pancasila, Bahasa Indonesia, Matematika, IPAS, Seni, PJOK, Bahasa Inggris, Bahasa Jawa, dan BTQ). Daftar nilai dan unduh PDF akan tampil otomatis setelah guru memublikasikannya.
                </p>
              </section>
            ) : (
              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="p-6 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                  <div>
                    <h2 className="font-display text-lg font-semibold text-slate-900">
                      Daftar Nilai Hasil ASAS — Semester Ganjil
                    </h2>
                    <p className="mt-1 text-xs text-slate-500">
                      {raporPublishedAt
                        ? `Dipublikasikan oleh ${student.homeroomTeacher} pada ${formatDateTimeId(raporPublishedAt)} (Hanya Baca)`
                        : `Rekap resmi 10 mata pelajaran ASAS Semester Ganjil dari ${student.homeroomTeacher}`}
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={gradeSearch}
                        onChange={(e) => setGradeSearch(e.target.value)}
                        placeholder="Cari mata pelajaran..."
                        className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                      />
                    </div>

                    <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg self-start">
                      {(
                        [
                          ['all', 'Semua'],
                          ['passed', 'Tuntas'],
                          ['review', 'Perlu Bimbingan'],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setGradeFilter(val)}
                          className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                            gradeFilter === val
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => downloadReportCardPdf(student, grades, attendance)}
                      className="px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Unduh PDF</span>
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4 w-12 font-mono">No</th>
                        <th className="py-3 px-4">Mata Pelajaran</th>
                        <th className="py-3 px-3 text-right font-mono">KKM</th>
                        <th className="py-3 px-3 text-right font-mono">Nilai ASAS</th>
                        <th className="py-3 px-3 text-center">Predikat</th>
                        <th className="py-3 px-4">Status Capaian</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {filteredAsasSlots.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-12 text-center text-xs text-slate-500">
                            Tidak ada mata pelajaran yang sesuai dengan filter.
                          </td>
                        </tr>
                      ) : (
                        filteredAsasSlots.map(({ def, grade }, index) => {
                          const kkm = grade?.kkm ?? def.defaultKkm;
                          const score = grade?.finalScore ?? null;
                          const passed = score !== null && score >= kkm;

                          return (
                            <tr key={def.code} className="hover:bg-slate-50/70 transition-colors">
                              <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-500 align-top">
                                {index + 1}
                              </td>
                              <td className="py-3.5 px-4 align-top">
                                <div className="font-medium text-slate-900">{def.code}</div>
                                <div className="text-xs text-slate-500 mt-0.5">
                                  {def.fullName}
                                  {grade?.teacherName ? ` · ${grade.teacherName}` : ''}
                                </div>
                                {grade?.description && (
                                  <div className="text-xs text-slate-600 mt-1 max-w-lg leading-relaxed">
                                    {grade.description}
                                  </div>
                                )}
                              </td>
                              <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-500 align-top">
                                {kkm}
                              </td>
                              <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 align-top">
                                {score !== null ? score : '-'}
                              </td>
                              <td className="py-3.5 px-3 text-center font-mono font-semibold text-slate-900 align-top">
                                {grade ? grade.predicate : '-'}
                              </td>
                              <td className="py-3.5 px-4 align-top">
                                {score === null ? (
                                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 whitespace-nowrap">
                                    <Clock className="w-3.5 h-3.5" />
                                    <span>Belum Diinput</span>
                                  </span>
                                ) : passed ? (
                                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
                                    <Check className="w-3.5 h-3.5" />
                                    <span>Tuntas</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
                                    <AlertCircle className="w-3.5 h-3.5" />
                                    <span>Perlu Bimbingan</span>
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                    {filledAsasGrades.length > 0 && (
                      <tfoot>
                        <tr className="border-t border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900">
                          <td className="py-3 px-4" />
                          <td className="py-3 px-4">Rata-Rata Hasil ASAS Semester Ganjil</td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                            70 / 75
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-blue-700 text-sm">
                            {averageScore.toFixed(1)}
                          </td>
                          <td className="py-3 px-3 text-center font-mono">-</td>
                          <td className="py-3 px-4 text-slate-600">
                            {passedSubjectsCount} / {ASAS_SUBJECTS.length} mapel tuntas
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </section>
            )}
          </div>
        )}

        {/* VIEW 3: GRAFIK ASAS */}
        {activeTab === 'progress' && (
          <div className="space-y-6">
            <LearningProgressChart
              grades={grades}
              raporPublished={raporPublished}
              progressHistory={progressHistory}
            />
          </div>
        )}

        {/* VIEW 4: SCHEDULE & ATTENDANCE */}
        {activeTab === 'schedule' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6">
              <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Jadwal Pelajaran Harian
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Kelas {student.className} · Pilih hari untuk melihat jam pelajaran
                  </p>
                </div>
                <CalendarDays className="w-4 h-4 text-slate-400 shrink-0" />
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {DAYS_OF_WEEK.map((day) => (
                  <button
                    key={day}
                    type="button"
                    onClick={() => setSelectedDay(day)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      selectedDay === day
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {day}
                  </button>
                ))}
              </div>

              <div className="mt-5 divide-y divide-slate-100">
                {daySchedule.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500">
                    Tidak ada jadwal pelajaran tercatat untuk hari {selectedDay}.
                  </div>
                ) : (
                  daySchedule.map((item) => (
                    <div
                      key={item.id}
                      className="py-3.5 flex items-start justify-between gap-4"
                    >
                      <div>
                        <div className="text-sm font-medium text-slate-900">{item.subject}</div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          {item.teacher} · {item.room}
                        </div>
                      </div>
                      <div className="text-xs font-mono tabular-nums font-medium text-slate-700 shrink-0">
                        {item.startTime} – {item.endTime}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-100">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Rekap & Log Absensi Harian
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Terintegrasi otomatis dengan input harian wali kelas
                  </p>
                </div>
                <span className="text-sm font-mono tabular-nums font-semibold text-slate-900">
                  Kehadiran {attendanceStats.rate}%
                </span>
              </div>

              <div className="mt-4 grid grid-cols-4 gap-3 text-center">
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-100">
                  <div className="text-[11px] text-slate-500">Hadir</div>
                  <div className="mt-1 text-base font-semibold text-emerald-700 font-mono tabular-nums">
                    {attendanceStats.hadir}
                  </div>
                </div>
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-100">
                  <div className="text-[11px] text-slate-500">Izin</div>
                  <div className="mt-1 text-base font-semibold text-blue-700 font-mono tabular-nums">
                    {attendanceStats.izin}
                  </div>
                </div>
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-100">
                  <div className="text-[11px] text-slate-500">Sakit</div>
                  <div className="mt-1 text-base font-semibold text-amber-700 font-mono tabular-nums">
                    {attendanceStats.sakit}
                  </div>
                </div>
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-100">
                  <div className="text-[11px] text-slate-500">Alpha</div>
                  <div className="mt-1 text-base font-semibold text-red-700 font-mono tabular-nums">
                    {attendanceStats.alpha}
                  </div>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(['all', 'Hadir', 'Izin', 'Sakit', 'Alpha'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setAttendanceFilter(st)}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      attendanceFilter === st
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {st === 'all' ? 'Semua' : st}
                  </button>
                ))}
              </div>

              <div className="mt-4 divide-y divide-slate-100 max-h-96 overflow-y-auto">
                {filteredAttendance.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500">
                    Belum ada catatan absensi untuk filter ini.
                  </div>
                ) : (
                  filteredAttendance.map((rec) => (
                    <div
                      key={rec.id}
                      className="py-3 flex items-center justify-between gap-4 text-xs"
                    >
                      <div>
                        <div className="font-medium text-slate-900 font-mono tabular-nums">
                          {formatDateId(rec.date)}
                        </div>
                        <div className="mt-0.5 text-slate-500">{rec.note}</div>
                      </div>
                      <div className="shrink-0">{renderAttendanceStatus(rec.status)}</div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        )}

        {/* VIEW 5: DIRECT MESSAGING WITH TEACHER */}
        {activeTab === 'messages' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
              <div className="p-6 border-b border-slate-200">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Komunikasi dengan Wali Kelas
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  {student.homeroomTeacher} · Wali Kelas {student.className}
                </p>
              </div>

              <div className="p-6 space-y-4 max-h-[440px] overflow-y-auto bg-slate-50/50">
                {messages.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500">
                    Belum ada percakapan. Gunakan formulir di samping untuk menghubungi wali kelas.
                  </div>
                ) : (
                  messages.map((m) => {
                    const isParent = m.senderRole === 'parent';
                    return (
                      <div
                        key={m.id}
                        className={`flex flex-col ${isParent ? 'items-end' : 'items-start'}`}
                      >
                        <div className="text-[11px] text-slate-500 mb-1 flex items-center gap-1.5">
                          <span className="font-medium text-slate-700">{m.senderName}</span>
                          <span aria-hidden="true">·</span>
                          <span>{m.category}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {formatDateTimeId(m.createdAt)}
                          </span>
                        </div>
                        <div
                          className={`max-w-lg px-4 py-3 rounded-xl text-sm leading-relaxed ${
                            isParent
                              ? 'bg-blue-700 text-white'
                              : 'bg-white border border-slate-200 text-slate-800'
                          }`}
                        >
                          {m.content}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Kirim Masukan atau Pesan Langsung
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Pesan Anda langsung diteruskan secara real-time kepada wali kelas {student.name}.
              </p>

              <form onSubmit={handleSendMessage} className="mt-5 space-y-4">
                <div>
                  <label
                    htmlFor="msg-category"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Topik Pesan
                  </label>
                  <select
                    id="msg-category"
                    value={msgCategory}
                    onChange={(e) => setMsgCategory(e.target.value as MessageCategory)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                  >
                    <option value="Masukan">Masukan untuk Sekolah / Kelas</option>
                    <option value="Pertanyaan Nilai">Pertanyaan Nilai Rapor</option>
                    <option value="Izin / Absensi">Pemberitahuan Izin / Sakit</option>
                    <option value="Konsultasi">Konsultasi Perkembangan Anak</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="msg-content"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Isi Pesan / Masukan
                  </label>
                  <textarea
                    id="msg-content"
                    rows={5}
                    maxLength={1000}
                    value={msgContent}
                    onChange={(e) => setMsgContent(e.target.value)}
                    placeholder="Tulis pertanyaan, masukan, atau pemberitahuan kepada wali kelas..."
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                  />
                  <div className="mt-1 text-right text-[11px] text-slate-400 font-mono tabular-nums">
                    {msgContent.length} / 1000
                  </div>
                </div>

                {msgError && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700"
                  >
                    {msgError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={msgSending}
                  className="w-full py-2.5 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors inline-flex items-center justify-center gap-2"
                >
                  <Send className="w-4 h-4" />
                  <span>{msgSending ? 'Mengirim...' : 'Kirim ke Wali Kelas'}</span>
                </button>
              </form>

              <div className="mt-5 pt-4 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-500">
                <BookOpen className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>Riwayat komunikasi tersimpan otomatis untuk orang tua dan wali kelas.</span>
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
