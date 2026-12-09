import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  ImagePlus,
  LogOut,
  Plus,
  RotateCcw,
  Save,
  Send,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  AttendanceRecord,
  AttendanceStatus,
  DayOfWeek,
  LearningScoreEntry,
  LearningScoreType,
  MessageCategory,
  ParentTeacherMessage,
  ScheduleItem,
  SchoolSettings,
  StudentRecord,
  SubjectGrade,
} from '../types';

type TeacherTab = 'grades' | 'attendance' | 'schedule' | 'messages' | 'settings';

interface TeacherOverviewPayload {
  schoolSettings: SchoolSettings;
  maxStudentsPerClass: number;
  students: StudentRecord[];
  learningScores: LearningScoreEntry[];
  grades: SubjectGrade[];
  attendance: AttendanceRecord[];
  schedule: ScheduleItem[];
  messages: ParentTeacherMessage[];
}

interface TeacherPortalProps {
  token: string;
  onLogout: () => void;
}

const DAYS: DayOfWeek[] = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

type GradeEntryMode = 'learning-bulk' | 'learning-single' | 'rapor-publish';
type RaporEditorMode = 'bulk' | 'single';
type AttendanceEntryMode = 'bulk' | 'single';

interface BulkLearningRow {
  nis: string;
  selected: boolean;
  score: number;
  note: string;
}

interface BulkGradeRow {
  nis: string;
  selected: boolean;
  tugas: number;
  uh: number;
  uts: number;
  uas: number;
  description: string;
}

interface BulkAttendanceRow {
  nis: string;
  status: AttendanceStatus;
  note: string;
}

const LEARNING_SCORE_TYPES: LearningScoreType[] = [
  'Tugas',
  'Ulangan Harian',
  'Kuis',
  'Praktik',
  'Proyek',
];

const SD_GRADE_6_SUBJECTS = [
  'Matematika',
  'Bahasa Indonesia',
  'Ilmu Pengetahuan Alam dan Sosial (IPAS)',
  'Pendidikan Pancasila',
  'Pendidikan Agama dan Budi Pekerti',
  'Bahasa Inggris',
  'Seni Budaya dan Prakarya (SBdP)',
  'PJOK',
  'Bahasa Jawa',
];

const ATTENDANCE_STATUS_OPTIONS: AttendanceStatus[] = ['Hadir', 'Izin', 'Sakit', 'Alpha'];

export function TeacherPortal({ token, onLogout }: TeacherPortalProps) {
  const [data, setData] = useState<TeacherOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<TeacherTab>('grades');
  const [selectedNis, setSelectedNis] = useState<string>('');
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Add Student Modal
  const [showAddStudent, setShowAddStudent] = useState(false);
  const [confirmDeleteNis, setConfirmDeleteNis] = useState<string | null>(null);
  const [newStudent, setNewStudent] = useState({
    nis: '',
    name: '',
    birthDate: '',
    className: '6',
    parentName: '',
  });

  // Grade & Learning Score Modes
  const [gradeMode, setGradeMode] = useState<GradeEntryMode>('learning-bulk');
  const [raporEditorMode, setRaporEditorMode] = useState<RaporEditorMode>('bulk');

  // Learning Score Bulk Form
  const [learningBulkSubject, setLearningBulkSubject] = useState('Matematika');
  const [learningBulkType, setLearningBulkType] = useState<LearningScoreType>('Tugas');
  const [learningBulkTitle, setLearningBulkTitle] = useState('');
  const [learningBulkDate, setLearningBulkDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [learningBulkTeacher, setLearningBulkTeacher] = useState('Ibu Ratna Dewi, S.Pd.');
  const [learningBulkKkm, setLearningBulkKkm] = useState(75);
  const [learningBulkDefaultNote, setLearningBulkDefaultNote] = useState('');
  const [learningQuickScore, setLearningQuickScore] = useState(85);
  const [learningBulkRows, setLearningBulkRows] = useState<Record<string, BulkLearningRow>>({});
  const [savingBulkLearning, setSavingBulkLearning] = useState(false);

  // Learning Score Single Form
  const [learningSingleForm, setLearningSingleForm] = useState<{
    subject: string;
    assessmentType: LearningScoreType;
    title: string;
    score: number;
    kkm: number;
    teacherName: string;
    date: string;
    note: string;
  }>({
    subject: 'Matematika',
    assessmentType: 'Tugas',
    title: '',
    score: 85,
    kkm: 75,
    teacherName: 'Ibu Ratna Dewi, S.Pd.',
    date: new Date().toISOString().slice(0, 10),
    note: '',
  });
  const [savingSingleLearning, setSavingSingleLearning] = useState(false);

  // Rapor Publish State
  const [publishingRaporNis, setPublishingRaporNis] = useState<string | null>(null);
  const [publishingBulkRapor, setPublishingBulkRapor] = useState(false);

  // Rapor Grade Single Form
  const [editingGradeId, setEditingGradeId] = useState<string | null>(null);
  const [gradeForm, setGradeForm] = useState({
    subject: '',
    teacherName: 'Ibu Ratna Dewi, S.Pd.',
    kkm: 75,
    tugas: 85,
    uh: 85,
    uts: 85,
    uas: 85,
    description: '',
  });

  // Bulk / Group Rapor Grade State
  const [bulkGradeSubject, setBulkGradeSubject] = useState('Matematika');
  const [bulkGradeTeacher, setBulkGradeTeacher] = useState('Ibu Ratna Dewi, S.Pd.');
  const [bulkGradeKkm, setBulkGradeKkm] = useState(75);
  const [bulkGradeDefaultDesc, setBulkGradeDefaultDesc] = useState(
    'Menunjukkan penguasaan kompetensi dasar dengan baik pada semester ini.',
  );
  const [bulkQuickScores, setBulkQuickScores] = useState({
    tugas: 85,
    uh: 85,
    uts: 85,
    uas: 85,
  });
  const [bulkGradeRows, setBulkGradeRows] = useState<Record<string, BulkGradeRow>>({});
  const [savingBulkGrades, setSavingBulkGrades] = useState(false);

  // Attendance Mode & Single Form
  const [attendanceMode, setAttendanceMode] = useState<AttendanceEntryMode>('bulk');
  const [attForm, setAttForm] = useState<{
    date: string;
    status: AttendanceStatus;
    note: string;
  }>({
    date: new Date().toISOString().slice(0, 10),
    status: 'Hadir',
    note: 'Tepat waktu',
  });

  // Bulk Whole-Class Attendance State
  const [bulkAttDate, setBulkAttDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [bulkAttRows, setBulkAttRows] = useState<Record<string, BulkAttendanceRow>>({});
  const [savingBulkAtt, setSavingBulkAtt] = useState(false);

  // Homeroom Note Form
  const [noteDraft, setNoteDraft] = useState('');

  // Schedule Form
  const [schedForm, setSchedForm] = useState<{
    day: DayOfWeek;
    startTime: string;
    endTime: string;
    subject: string;
    teacher: string;
    room: string;
  }>({
    day: 'Senin',
    startTime: '07:30',
    endTime: '09:00',
    subject: '',
    teacher: 'Ibu Ratna Dewi, S.Pd.',
    room: 'Ruang Kelas 6',
  });

  // Message Reply Form
  const [replyCategory, setReplyCategory] = useState<MessageCategory>('Konsultasi');
  const [replyContent, setReplyContent] = useState('');

  // School Settings Form
  const [schoolNameDraft, setSchoolNameDraft] = useState('SDN 2 Barukan');
  const [academicYearDraft, setAcademicYearDraft] = useState('2026/2027');
  const [uploadingImage, setUploadingImage] = useState(false);

  const flashSuccess = useCallback((msg: string) => {
    setErrorBanner(null);
    setFeedbackBanner(msg);
    window.setTimeout(() => {
      setFeedbackBanner((cur) => (cur === msg ? null : cur));
    }, 4500);
  }, []);

  const fetchOverview = useCallback(async () => {
    try {
      const res = await fetch('/api/teacher/overview', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        onLogout();
        return;
      }
      const payload = (await res.json()) as TeacherOverviewPayload;
      setData(payload);
      if (payload.schoolSettings?.schoolName) {
        setSchoolNameDraft(payload.schoolSettings.schoolName);
      }
      if (payload.schoolSettings?.academicYear) {
        setAcademicYearDraft(payload.schoolSettings.academicYear);
      }
      setSelectedNis((prev) =>
        prev && payload.students.some((s) => s.nis === prev)
          ? prev
          : payload.students[0]?.nis ?? '',
      );
    } catch {
      setErrorBanner('Gagal memuat data wali kelas.');
    } finally {
      setLoading(false);
    }
  }, [token, onLogout]);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  const currentStudent = useMemo(
    () => data?.students.find((s) => s.nis === selectedNis) ?? null,
    [data?.students, selectedNis],
  );

  useEffect(() => {
    if (currentStudent) {
      setNoteDraft(currentStudent.homeroomNote);
    }
  }, [currentStudent]);

  // Real-time WebSocket listener for incoming parent messages
  useEffect(() => {
    let ws: WebSocket | null = null;
    let isDisposed = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (isDisposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      ws.onopen = () => {
        ws?.send(JSON.stringify({ type: 'auth', token }));
      };
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as {
            type: string;
            message?: ParentTeacherMessage;
          };
          if (msg.type === 'message:new' && msg.message) {
            const incoming = msg.message;
            setData((prev) => {
              if (!prev) return prev;
              if (prev.messages.some((m) => m.id === incoming.id)) return prev;
              return { ...prev, messages: [...prev.messages, incoming] };
            });
            if (incoming.senderRole === 'parent') {
              flashSuccess(`Pesan baru masuk dari ${incoming.senderName}.`);
            }
          }
        } catch {
          // ignore
        }
      };
      ws.onclose = () => {
        if (!isDisposed) reconnectTimer = window.setTimeout(connect, 2500);
      };
    };

    connect();
    return () => {
      isDisposed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [token, flashSuccess]);

  const activeClassName = currentStudent?.className ?? data?.students[0]?.className ?? '6';

  const classStudents = useMemo(
    () =>
      (data?.students ?? [])
        .filter((s) => s.className === activeClassName)
        .sort((a, b) => a.name.localeCompare(b.name, 'id')),
    [data?.students, activeClassName],
  );

  // Sync bulk attendance rows when date, class students, or saved attendance change
  const syncBulkAttendanceFromSaved = useCallback(() => {
    if (!data) return;
    const nextRows: Record<string, BulkAttendanceRow> = {};
    for (const s of classStudents) {
      const existing = data.attendance.find(
        (a) => a.nis === s.nis && a.date === bulkAttDate,
      );
      nextRows[s.nis] = existing
        ? { nis: s.nis, status: existing.status, note: existing.note }
        : { nis: s.nis, status: 'Hadir', note: 'Tepat waktu' };
    }
    setBulkAttRows(nextRows);
  }, [data, classStudents, bulkAttDate]);

  useEffect(() => {
    syncBulkAttendanceFromSaved();
  }, [syncBulkAttendanceFromSaved]);

  // Sync bulk grade rows when subject or class students change
  const syncBulkGradesFromSaved = useCallback(() => {
    if (!data) return;
    const cleanSubj = bulkGradeSubject.trim().toLowerCase();
    const nextRows: Record<string, BulkGradeRow> = {};
    for (const s of classStudents) {
      const existing = cleanSubj
        ? data.grades.find(
            (g) => g.nis === s.nis && g.subject.toLowerCase() === cleanSubj,
          )
        : undefined;
      nextRows[s.nis] = existing
        ? {
            nis: s.nis,
            selected: true,
            tugas: existing.tugas,
            uh: existing.uh,
            uts: existing.uts,
            uas: existing.uas,
            description: existing.description,
          }
        : {
            nis: s.nis,
            selected: true,
            tugas: 85,
            uh: 85,
            uts: 85,
            uas: 85,
            description: '',
          };
    }
    setBulkGradeRows(nextRows);
  }, [data, classStudents, bulkGradeSubject]);

  useEffect(() => {
    syncBulkGradesFromSaved();
  }, [syncBulkGradesFromSaved]);

  // Sync bulk learning rows when classStudents change
  useEffect(() => {
    setLearningBulkRows((prev) => {
      const next: Record<string, BulkLearningRow> = {};
      for (const s of classStudents) {
        next[s.nis] = prev[s.nis] ?? {
          nis: s.nis,
          selected: true,
          score: 85,
          note: '',
        };
      }
      return next;
    });
  }, [classStudents]);

  const studentLearningScores = useMemo(
    () =>
      (data?.learningScores ?? [])
        .filter((l) => l.nis === selectedNis)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [data?.learningScores, selectedNis],
  );

  const studentGrades = useMemo(
    () =>
      (data?.grades ?? [])
        .filter((g) => g.nis === selectedNis)
        .sort((a, b) => a.subject.localeCompare(b.subject, 'id')),
    [data?.grades, selectedNis],
  );

  const studentAttendance = useMemo(
    () =>
      (data?.attendance ?? [])
        .filter((a) => a.nis === selectedNis)
        .sort((a, b) => b.date.localeCompare(a.date)),
    [data?.attendance, selectedNis],
  );

  const studentSchedule = useMemo(() => {
    if (!currentStudent || !data) return [];
    return data.schedule.filter((s) => s.className === currentStudent.className);
  }, [currentStudent, data]);

  const studentMessages = useMemo(
    () => (data?.messages ?? []).filter((m) => m.nis === selectedNis),
    [data?.messages, selectedNis],
  );

  const bulkAttSummary = useMemo(() => {
    const counts: Record<AttendanceStatus, number> = {
      Hadir: 0,
      Izin: 0,
      Sakit: 0,
      Alpha: 0,
    };
    for (const s of classStudents) {
      const status = bulkAttRows[s.nis]?.status ?? 'Hadir';
      counts[status]++;
    }
    return counts;
  }, [classStudents, bulkAttRows]);

  const selectedBulkLearningCount = useMemo(
    () => classStudents.filter((s) => learningBulkRows[s.nis]?.selected).length,
    [classStudents, learningBulkRows],
  );

  const selectedBulkGradeCount = useMemo(
    () => classStudents.filter((s) => bulkGradeRows[s.nis]?.selected).length,
    [classStudents, bulkGradeRows],
  );

  const publishedRaporCount = useMemo(
    () => classStudents.filter((s) => s.raporPublished).length,
    [classStudents],
  );

  const previewFinalScore = Math.round(
    gradeForm.tugas * 0.2 +
      gradeForm.uh * 0.25 +
      gradeForm.uts * 0.25 +
      gradeForm.uas * 0.3,
  );
  const previewPredicate =
    previewFinalScore >= 90
      ? 'A'
      : previewFinalScore >= 80
      ? 'B'
      : previewFinalScore >= 75
      ? 'C'
      : 'D';

  async function handleSaveBulkLearningScores(e: React.FormEvent) {
    e.preventDefault();
    if (!learningBulkSubject.trim() || !learningBulkTitle.trim() || !learningBulkTeacher.trim()) {
      setErrorBanner('Lengkapi mata pelajaran, judul materi, dan guru pengampu.');
      return;
    }

    const entries = classStudents
      .filter((s) => learningBulkRows[s.nis]?.selected)
      .map((s) => {
        const row = learningBulkRows[s.nis];
        return {
          nis: s.nis,
          score: row.score,
          note: row.note.trim() || undefined,
        };
      });

    if (entries.length === 0) {
      setErrorBanner('Pilih minimal satu siswa untuk diinput nilainya.');
      return;
    }

    setSavingBulkLearning(true);
    setErrorBanner(null);
    try {
      const res = await fetch('/api/teacher/learning-scores/bulk', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          subject: learningBulkSubject.trim(),
          assessmentType: learningBulkType,
          title: learningBulkTitle.trim(),
          kkm: learningBulkKkm,
          teacherName: learningBulkTeacher.trim(),
          date: learningBulkDate,
          defaultNote: learningBulkDefaultNote.trim(),
          entries,
        }),
      });
      const result = await res.json();
      if (!res.ok) {
        setErrorBanner(result.error || 'Gagal menyimpan nilai pembelajaran kelompok.');
        return;
      }

      const savedList = (result.learningScores ?? []) as LearningScoreEntry[];
      setData((prev) => {
        if (!prev) return prev;
        const mapById = new Map((prev.learningScores ?? []).map((l) => [l.id, l]));
        for (const item of savedList) {
          mapById.set(item.id, item);
        }
        return {
          ...prev,
          learningScores: Array.from(mapById.values()).sort((a, b) =>
            b.createdAt.localeCompare(a.createdAt),
          ),
        };
      });

      setLearningBulkTitle('');
      setLearningBulkDefaultNote('');
      flashSuccess(
        `Nilai ${learningBulkType} ${learningBulkSubject.trim()} untuk ${savedList.length} siswa tersimpan & langsung masuk ke daftar 10 nilai terbaru orang tua.`,
      );
    } catch {
      setErrorBanner('Terjadi kesalahan jaringan saat menyimpan nilai pembelajaran.');
    } finally {
      setSavingBulkLearning(false);
    }
  }

  async function handleSaveSingleLearningScore(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedNis) return;
    if (!learningSingleForm.subject.trim() || !learningSingleForm.title.trim()) {
      setErrorBanner('Isi mata pelajaran dan judul materi penilaian.');
      return;
    }

    setSavingSingleLearning(true);
    setErrorBanner(null);
    try {
      const res = await fetch('/api/teacher/learning-scores', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          nis: selectedNis,
          ...learningSingleForm,
          subject: learningSingleForm.subject.trim(),
          title: learningSingleForm.title.trim(),
          teacherName: learningSingleForm.teacherName.trim(),
          note: learningSingleForm.note.trim(),
        }),
      });
      const result = await res.json();
      if (!res.ok) {
        setErrorBanner(result.error || 'Gagal menyimpan nilai pembelajaran.');
        return;
      }

      const created = result.learningScore as LearningScoreEntry;
      setData((prev) => {
        if (!prev) return prev;
        const nextList = [created, ...(prev.learningScores ?? []).filter((l) => l.id !== created.id)];
        return {
          ...prev,
          learningScores: nextList.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        };
      });

      setLearningSingleForm((prev) => ({
        ...prev,
        title: '',
        note: '',
      }));
      flashSuccess(
        `Nilai ${created.assessmentType} ${created.subject} (${created.score}) tersimpan & tampil di akun orang tua.`,
      );
    } catch {
      setErrorBanner('Terjadi kesalahan jaringan saat menyimpan nilai pembelajaran.');
    } finally {
      setSavingSingleLearning(false);
    }
  }

  async function handleDeleteLearningScore(id: string) {
    const res = await fetch(`/api/teacher/learning-scores/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      setData((prev) =>
        prev
          ? {
              ...prev,
              learningScores: (prev.learningScores ?? []).filter((l) => l.id !== id),
            }
          : prev,
      );
      flashSuccess('Nilai pembelajaran dihapus.');
    }
  }

  async function handleToggleStudentRaporPublish(nis: string, published: boolean) {
    setPublishingRaporNis(nis);
    setErrorBanner(null);
    try {
      const res = await fetch(`/api/teacher/students/${nis}/rapor-publish`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ published }),
      });
      const result = await res.json();
      if (!res.ok) {
        setErrorBanner(result.error || 'Gagal mengubah status publikasi rapor.');
        return;
      }
      const updatedStudent = result.student as StudentRecord;
      setData((prev) =>
        prev
          ? {
              ...prev,
              students: prev.students.map((s) =>
                s.nis === updatedStudent.nis ? updatedStudent : s,
              ),
            }
          : prev,
      );
      flashSuccess(
        published
          ? `Rapor ${updatedStudent.name} berhasil dipublikasikan ke orang tua.`
          : `Publikasi rapor ${updatedStudent.name} ditarik kembali ke status draf.`,
      );
    } catch {
      setErrorBanner('Terjadi kesalahan jaringan saat mengubah publikasi rapor.');
    } finally {
      setPublishingRaporNis(null);
    }
  }

  async function handleBulkRaporPublish(published: boolean) {
    setPublishingBulkRapor(true);
    setErrorBanner(null);
    try {
      const res = await fetch('/api/teacher/rapor-publish/bulk', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          className: activeClassName,
          published,
        }),
      });
      const result = await res.json();
      if (!res.ok) {
        setErrorBanner(result.error || 'Gagal memperbarui publikasi rapor massal.');
        return;
      }
      const updatedList = (result.students ?? []) as StudentRecord[];
      const mapByNis = new Map(updatedList.map((s) => [s.nis, s]));
      setData((prev) =>
        prev
          ? {
              ...prev,
              students: prev.students.map((s) => mapByNis.get(s.nis) ?? s),
            }
          : prev,
      );
      flashSuccess(
        published
          ? `Rapor ${result.updatedCount} siswa Kelas ${activeClassName} dipublikasikan serentak ke orang tua.`
          : `Publikasi rapor ${result.updatedCount} siswa Kelas ${activeClassName} ditarik ke status draf.`,
      );
    } catch {
      setErrorBanner('Terjadi kesalahan jaringan saat mempublikasikan rapor.');
    } finally {
      setPublishingBulkRapor(false);
    }
  }

  async function handleSaveGrade(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedNis) return;
    setErrorBanner(null);

    const res = await fetch('/api/teacher/grades', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        id: editingGradeId ?? undefined,
        nis: selectedNis,
        ...gradeForm,
      }),
    });
    const result = await res.json();
    if (!res.ok) {
      setErrorBanner(result.error || 'Gagal menyimpan nilai.');
      return;
    }

    const saved = result.grade as SubjectGrade;
    setData((prev) => {
      if (!prev) return prev;
      const exists = prev.grades.some((g) => g.id === saved.id);
      const nextGrades = exists
        ? prev.grades.map((g) => (g.id === saved.id ? saved : g))
        : [...prev.grades, saved];
      return { ...prev, grades: nextGrades };
    });

    setEditingGradeId(null);
    setGradeForm({
      subject: '',
      teacherName: 'Ibu Ratna Dewi, S.Pd.',
      kkm: 75,
      tugas: 85,
      uh: 85,
      uts: 85,
      uas: 85,
      description: '',
    });
    flashSuccess(
      currentStudent?.raporPublished
        ? `Nilai rapor ${saved.subject} (${saved.finalScore}) diperbarui ke tampilan orang tua.`
        : `Nilai rapor ${saved.subject} (${saved.finalScore}) disimpan sebagai draf (belum dipublikasikan).`,
    );
  }

  async function handleDeleteGrade(id: string) {
    const res = await fetch(`/api/teacher/grades/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      setData((prev) =>
        prev ? { ...prev, grades: prev.grades.filter((g) => g.id !== id) } : prev,
      );
      flashSuccess('Nilai mata pelajaran rapor dihapus.');
    }
  }

  async function handleSaveAttendance(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedNis) return;
    setErrorBanner(null);

    const res = await fetch('/api/teacher/attendance', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        nis: selectedNis,
        ...attForm,
      }),
    });
    const result = await res.json();
    if (!res.ok) {
      setErrorBanner(result.error || 'Gagal mencatat absensi.');
      return;
    }

    const saved = result.record as AttendanceRecord;
    setData((prev) => {
      if (!prev) return prev;
      const exists = prev.attendance.some((a) => a.id === saved.id);
      const nextAtt = exists
        ? prev.attendance.map((a) => (a.id === saved.id ? saved : a))
        : [saved, ...prev.attendance];
      return { ...prev, attendance: nextAtt };
    });

    flashSuccess(
      `Absensi tanggal ${saved.date} (${saved.status}) tercatat & notifikasi dikirim ke orang tua.`,
    );
  }

  async function handleSaveBulkGrades(e: React.FormEvent) {
    e.preventDefault();
    if (!bulkGradeSubject.trim() || !bulkGradeTeacher.trim()) {
      setErrorBanner('Isi mata pelajaran dan guru pengampu terlebih dahulu.');
      return;
    }
    const entries = classStudents
      .filter((s) => bulkGradeRows[s.nis]?.selected)
      .map((s) => {
        const row = bulkGradeRows[s.nis];
        return {
          nis: s.nis,
          tugas: row.tugas,
          uh: row.uh,
          uts: row.uts,
          uas: row.uas,
          description: row.description.trim() || undefined,
        };
      });

    if (entries.length === 0) {
      setErrorBanner('Pilih minimal satu siswa untuk disimpan nilainya.');
      return;
    }

    setSavingBulkGrades(true);
    setErrorBanner(null);
    try {
      const res = await fetch('/api/teacher/grades/bulk', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          subject: bulkGradeSubject.trim(),
          teacherName: bulkGradeTeacher.trim(),
          kkm: bulkGradeKkm,
          defaultDescription: bulkGradeDefaultDesc.trim(),
          entries,
        }),
      });
      const result = await res.json();
      if (!res.ok) {
        setErrorBanner(result.error || 'Gagal menyimpan nilai kelompok.');
        return;
      }

      const savedList = (result.grades ?? []) as SubjectGrade[];
      setData((prev) => {
        if (!prev) return prev;
        const mapById = new Map(prev.grades.map((g) => [g.id, g]));
        for (const g of savedList) {
          mapById.set(g.id, g);
        }
        return { ...prev, grades: Array.from(mapById.values()) };
      });
      flashSuccess(
        `Nilai rapor ${bulkGradeSubject.trim()} untuk ${savedList.length} siswa tersimpan. Klik "Publish Rapor" bila siap ditampilkan ke orang tua.`,
      );
    } catch {
      setErrorBanner('Terjadi kesalahan jaringan saat menyimpan nilai kelompok.');
    } finally {
      setSavingBulkGrades(false);
    }
  }

  async function handleSaveBulkAttendance(e: React.FormEvent) {
    e.preventDefault();
    if (classStudents.length === 0) return;
    setSavingBulkAtt(true);
    setErrorBanner(null);

    try {
      const entries = classStudents.map((s) => {
        const row = bulkAttRows[s.nis];
        return {
          nis: s.nis,
          status: row?.status ?? 'Hadir',
          note: row?.note ?? '',
        };
      });

      const res = await fetch('/api/teacher/attendance/bulk', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          date: bulkAttDate,
          entries,
        }),
      });
      const result = await res.json();
      if (!res.ok) {
        setErrorBanner(result.error || 'Gagal menyimpan absensi massal.');
        return;
      }

      const savedList = (result.records ?? []) as AttendanceRecord[];
      setData((prev) => {
        if (!prev) return prev;
        const mapById = new Map(prev.attendance.map((a) => [a.id, a]));
        for (const rec of savedList) {
          mapById.set(rec.id, rec);
        }
        return {
          ...prev,
          attendance: Array.from(mapById.values()).sort((a, b) =>
            b.date.localeCompare(a.date),
          ),
        };
      });

      flashSuccess(
        `Absensi harian massal tanggal ${bulkAttDate} (${savedList.length} siswa) tersimpan & otomatis terintegrasi ke akun orang tua.`,
      );
    } catch {
      setErrorBanner('Terjadi kesalahan jaringan saat menyimpan absensi massal.');
    } finally {
      setSavingBulkAtt(false);
    }
  }

  async function handleSaveNote(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedNis) return;
    const res = await fetch(`/api/teacher/students/${selectedNis}/note`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ homeroomNote: noteDraft }),
    });
    const result = await res.json();
    if (!res.ok) {
      setErrorBanner(result.error || 'Gagal memperbarui catatan wali kelas.');
      return;
    }
    setData((prev) =>
      prev
        ? {
            ...prev,
            students: prev.students.map((s) =>
              s.nis === selectedNis ? { ...s, homeroomNote: noteDraft.trim() } : s,
            ),
          }
        : prev,
    );
    flashSuccess('Catatan wali kelas disimpan & diberitahukan ke orang tua.');
  }

  async function handleAddSchedule(e: React.FormEvent) {
    e.preventDefault();
    if (!currentStudent) return;
    const res = await fetch('/api/teacher/schedule', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        className: currentStudent.className,
        ...schedForm,
      }),
    });
    const result = await res.json();
    if (!res.ok) {
      setErrorBanner(result.error || 'Gagal menambah jadwal.');
      return;
    }
    setData((prev) =>
      prev ? { ...prev, schedule: [...prev.schedule, result as ScheduleItem] } : prev,
    );
    setSchedForm((prev) => ({ ...prev, subject: '' }));
    flashSuccess('Jadwal pelajaran baru berhasil ditambahkan.');
  }

  async function handleDeleteSchedule(id: string) {
    const res = await fetch(`/api/teacher/schedule/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      setData((prev) =>
        prev ? { ...prev, schedule: prev.schedule.filter((s) => s.id !== id) } : prev,
      );
    }
  }

  async function handleSendReply(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedNis || !replyContent.trim()) return;
    const res = await fetch('/api/teacher/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        nis: selectedNis,
        category: replyCategory,
        content: replyContent.trim(),
      }),
    });
    const result = await res.json();
    if (!res.ok) {
      setErrorBanner(result.error || 'Gagal mengirim balasan.');
      return;
    }
    const created = result.message as ParentTeacherMessage;
    setData((prev) => {
      if (!prev) return prev;
      if (prev.messages.some((m) => m.id === created.id)) return prev;
      return { ...prev, messages: [...prev.messages, created] };
    });
    setReplyContent('');
    flashSuccess('Balasan terkirim secara real-time ke orang tua.');
  }

  async function handleCreateStudent(e: React.FormEvent) {
    e.preventDefault();
    setErrorBanner(null);
    const res = await fetch('/api/teacher/students', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(newStudent),
    });
    const result = await res.json();
    if (!res.ok) {
      setErrorBanner(result.error || 'Gagal menambah siswa.');
      return;
    }
    const created = result as StudentRecord;
    setData((prev) =>
      prev ? { ...prev, students: [...prev.students, created] } : prev,
    );
    setSelectedNis(created.nis);
    setShowAddStudent(false);
    setNewStudent({
      nis: '',
      name: '',
      birthDate: '',
      className: '6',
      parentName: '',
    });
    flashSuccess(`Siswa ${created.name} (NIS ${created.nis}) berhasil didaftarkan.`);
  }

  async function handleDeleteStudent(nisToDelete: string) {
    setErrorBanner(null);
    const res = await fetch(`/api/teacher/students/${nisToDelete}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    const result = await res.json();
    if (!res.ok) {
      setErrorBanner(result.error || 'Gagal menghapus data siswa.');
      return;
    }
    setConfirmDeleteNis(null);
    setData((prev) => {
      if (!prev) return prev;
      const nextStudents = prev.students.filter((s) => s.nis !== nisToDelete);
      if (selectedNis === nisToDelete) {
        setSelectedNis(nextStudents[0]?.nis ?? '');
      }
      return {
        ...prev,
        students: nextStudents,
        learningScores: (prev.learningScores ?? []).filter((l) => l.nis !== nisToDelete),
        grades: prev.grades.filter((g) => g.nis !== nisToDelete),
        attendance: prev.attendance.filter((a) => a.nis !== nisToDelete),
        messages: prev.messages.filter((m) => m.nis !== nisToDelete),
      };
    });
    flashSuccess('Data siswa dihapus dari daftar kelas.');
  }

  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setErrorBanner('Pilih berkas gambar berformat PNG, JPG, atau WebP.');
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setErrorBanner('Ukuran gambar maksimal 3 MB.');
      return;
    }

    setUploadingImage(true);
    setErrorBanner(null);

    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
        reader.readAsDataURL(file);
      });

      const res = await fetch('/api/teacher/school-image', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ dataUrl }),
      });
      const result = await res.json();
      if (!res.ok) {
        setErrorBanner(result.error || 'Gagal mengunggah gambar.');
        return;
      }
      setData((prev) =>
        prev ? { ...prev, schoolSettings: result as SchoolSettings } : prev,
      );
      flashSuccess('Gambar halaman utama berhasil diperbarui.');
    } catch {
      setErrorBanner('Terjadi kesalahan saat mengunggah gambar.');
    } finally {
      setUploadingImage(false);
    }
  }

  async function handleSaveSchoolSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!schoolNameDraft.trim() || !academicYearDraft.trim()) return;
    setErrorBanner(null);
    const res = await fetch('/api/teacher/school-settings', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        schoolName: schoolNameDraft.trim(),
        academicYear: academicYearDraft.trim(),
      }),
    });
    const result = await res.json();
    if (!res.ok) {
      setErrorBanner(result.error || 'Gagal menyimpan pengaturan sekolah.');
      return;
    }
    const updated = result as SchoolSettings;
    setData((prev) =>
      prev
        ? {
            ...prev,
            schoolSettings: updated,
            students: prev.students.map((s) => ({
              ...s,
              schoolName: updated.schoolName,
              academicYear: updated.academicYear,
            })),
          }
        : prev,
    );
    flashSuccess(
      `Identitas ${updated.schoolName} (Tahun Pelajaran ${updated.academicYear}) disimpan.`,
    );
  }

  async function handleResetHeroImage() {
    setErrorBanner(null);
    const res = await fetch('/api/teacher/school-settings', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ resetHeroImage: true }),
    });
    const result = await res.json();
    if (!res.ok) {
      setErrorBanner(result.error || 'Gagal mengembalikan gambar bawaan.');
      return;
    }
    setData((prev) =>
      prev ? { ...prev, schoolSettings: result as SchoolSettings } : prev,
    );
    flashSuccess('Gambar halaman utama dikembalikan ke gambar bawaan.');
  }

  if (loading || !data) {
    return (
      <div className="min-h-screen bg-slate-50 p-6 max-w-7xl mx-auto">
        <div className="h-14 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* 3-Zone Top Bar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            RaporKu
          </span>

          <nav
            className="hidden md:flex items-center gap-6 text-sm font-medium h-full"
            aria-label="Navigasi wali kelas"
          >
            {(
              [
                ['grades', 'Input Nilai'],
                ['attendance', 'Absensi Harian'],
                ['schedule', 'Jadwal & Catatan'],
                ['messages', 'Pesan Orang Tua'],
                ['settings', 'Pengaturan'],
              ] as [TeacherTab, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`h-full inline-flex items-center border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === key
                    ? 'border-blue-700 text-slate-900'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <button
            type="button"
            onClick={onLogout}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar</span>
          </button>
        </div>

        {/* Mobile Tab Bar */}
        <div className="md:hidden border-t border-slate-100 px-4 py-2 flex items-center gap-2 overflow-x-auto">
          {(
            [
              ['grades', 'Input Nilai'],
              ['attendance', 'Absensi'],
              ['schedule', 'Jadwal & Catatan'],
              ['messages', 'Pesan'],
              ['settings', 'Pengaturan'],
            ] as [TeacherTab, string][]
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

      {/* Workspace Student Selector Strip */}
      <div className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="student-select" className="text-xs font-medium text-slate-600">
              Wali Kelas 6 · Pilih Siswa:
            </label>
            <select
              id="student-select"
              value={selectedNis}
              onChange={(e) => {
                setSelectedNis(e.target.value);
                setEditingGradeId(null);
                setConfirmDeleteNis(null);
              }}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
            >
              {data.students.map((s) => (
                <option key={s.nis} value={s.nis}>
                  {s.name} — NIS {s.nis} (Kelas {s.className})
                </option>
              ))}
            </select>
            <span className="text-xs font-mono tabular-nums text-slate-600">
              Kapasitas: {data.students.length} / {data.maxStudentsPerClass || 35} Siswa
            </span>
            {currentStudent && (
              <span className="text-xs text-slate-500">
                · Wali: {currentStudent.parentName} · Lahir{' '}
                <span className="font-mono tabular-nums">{currentStudent.birthDate}</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
            {currentStudent && data.students.length > 1 && (
              confirmDeleteNis === currentStudent.nis ? (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleDeleteStudent(currentStudent.nis)}
                    className="px-2.5 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors whitespace-nowrap"
                  >
                    Konfirmasi Hapus
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteNis(null)}
                    className="px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                  >
                    Batal
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteNis(currentStudent.nis)}
                  className="px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus Siswa</span>
                </button>
              )
            )}

            <button
              type="button"
              disabled={data.students.length >= (data.maxStudentsPerClass || 35)}
              onClick={() => setShowAddStudent(true)}
              className="px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>
                {data.students.length >= (data.maxStudentsPerClass || 35)
                  ? 'Kuota Penuh (35/35)'
                  : 'Tambah Siswa'}
              </span>
            </button>
          </div>
        </div>
      </div>

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-7 space-y-6">
        {feedbackBanner && (
          <div
            role="status"
            className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedbackBanner}</span>
          </div>
        )}

        {errorBanner && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700"
          >
            {errorBanner}
          </div>
        )}

        {/* TAB 1: LEARNING SCORES & RAPOR MANAGEMENT */}
        {activeTab === 'grades' && currentStudent && (
          <div className="space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div className="inline-flex flex-wrap items-center p-1 bg-slate-200/70 rounded-lg self-start gap-1">
                <button
                  type="button"
                  onClick={() => setGradeMode('learning-bulk')}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    gradeMode === 'learning-bulk'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Nilai Pembelajaran (Kelompok)
                </button>
                <button
                  type="button"
                  onClick={() => setGradeMode('learning-single')}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    gradeMode === 'learning-single'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Nilai Pembelajaran (Per Siswa)
                </button>
                <button
                  type="button"
                  onClick={() => setGradeMode('rapor-publish')}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    gradeMode === 'rapor-publish'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Rapor Nilai & Publikasi
                </button>
              </div>
              <span className="text-xs text-slate-500">
                {gradeMode === 'learning-bulk'
                  ? `Orang tua otomatis menerima maks. 10 nilai pembelajaran terbaru (${classStudents.length} siswa Kelas ${activeClassName}).`
                  : gradeMode === 'learning-single'
                  ? `Riwayat nilai pembelajaran ${currentStudent.name} (${studentLearningScores.length} catatan).`
                  : `Rapor terbit ke orang tua: ${publishedRaporCount} / ${classStudents.length} siswa Kelas ${activeClassName}.`}
              </span>
            </div>

            {gradeMode === 'learning-bulk' && (
              <form
                onSubmit={handleSaveBulkLearningScores}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden"
              >
                <div className="p-6 border-b border-slate-200 space-y-5">
                  <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                    <div>
                      <h2 className="font-display text-base font-semibold text-slate-900">
                        Input Nilai Pembelajaran Kelompok — Kelas {activeClassName}
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Nilai yang diinput langsung masuk ke menu Nilai orang tua (maksimal 10 nilai terbaru).
                      </p>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-slate-600">
                      Terpilih: {selectedBulkLearningCount} / {classStudents.length} Siswa
                    </span>
                  </div>

                  {/* Quick subject selection */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {SD_GRADE_6_SUBJECTS.map((subj) => (
                      <button
                        key={subj}
                        type="button"
                        onClick={() => setLearningBulkSubject(subj)}
                        className={`px-2.5 py-1 text-xs rounded-md border transition-colors whitespace-nowrap ${
                          learningBulkSubject.trim().toLowerCase() === subj.toLowerCase()
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {subj}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Mata Pelajaran
                      </label>
                      <input
                        type="text"
                        list="sd6-learning-subjects-list"
                        required
                        value={learningBulkSubject}
                        onChange={(e) => setLearningBulkSubject(e.target.value)}
                        placeholder="Pilih atau ketik mapel"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                      />
                      <datalist id="sd6-learning-subjects-list">
                        {SD_GRADE_6_SUBJECTS.map((subj) => (
                          <option key={subj} value={subj} />
                        ))}
                      </datalist>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Jenis Penilaian
                      </label>
                      <select
                        value={learningBulkType}
                        onChange={(e) =>
                          setLearningBulkType(e.target.value as LearningScoreType)
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        {LEARNING_SCORE_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Judul / Materi Pembelajaran
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={160}
                        value={learningBulkTitle}
                        onChange={(e) => setLearningBulkTitle(e.target.value)}
                        placeholder="Contoh: Latihan Operasi Pecahan"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Tanggal Pembelajaran
                      </label>
                      <input
                        type="date"
                        required
                        value={learningBulkDate}
                        onChange={(e) => setLearningBulkDate(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Guru Pengampu
                      </label>
                      <input
                        type="text"
                        required
                        value={learningBulkTeacher}
                        onChange={(e) => setLearningBulkTeacher(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        KKM
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        required
                        value={learningBulkKkm}
                        onChange={(e) => setLearningBulkKkm(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Catatan Default (Opsional)
                    </label>
                    <input
                      type="text"
                      maxLength={400}
                      value={learningBulkDefaultNote}
                      onChange={(e) => setLearningBulkDefaultNote(e.target.value)}
                      placeholder="Dipakai jika kolom catatan tiap siswa dikosongkan"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>

                  {/* Quick group score applicator */}
                  <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-medium text-slate-700">Isi Cepat Nilai:</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={learningQuickScore}
                        onChange={(e) =>
                          setLearningQuickScore(
                            Math.max(0, Math.min(100, Number(e.target.value))),
                          )
                        }
                        className="w-20 px-2.5 py-1 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setLearningBulkRows((prev) => {
                            const next = { ...prev };
                            for (const s of classStudents) {
                              const row = next[s.nis];
                              if (row?.selected) {
                                next[s.nis] = {
                                  ...row,
                                  score: learningQuickScore,
                                };
                              }
                            }
                            return next;
                          });
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-md whitespace-nowrap"
                      >
                        Terapkan ke Siswa Terpilih
                      </button>
                    </div>

                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() =>
                          setLearningBulkRows((prev) => {
                            const next = { ...prev };
                            for (const s of classStudents) {
                              if (next[s.nis]) next[s.nis] = { ...next[s.nis], selected: true };
                            }
                            return next;
                          })
                        }
                        className="text-blue-700 hover:underline font-medium"
                      >
                        Pilih Semua
                      </button>
                      <span className="text-slate-300">·</span>
                      <button
                        type="button"
                        onClick={() =>
                          setLearningBulkRows((prev) => {
                            const next = { ...prev };
                            for (const s of classStudents) {
                              if (next[s.nis]) next[s.nis] = { ...next[s.nis], selected: false };
                            }
                            return next;
                          })
                        }
                        className="text-slate-600 hover:underline"
                      >
                        Kosongkan Pilihan
                      </button>
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <th className="py-2.5 px-4 w-10">Pilih</th>
                        <th className="py-2.5 px-3 w-12 font-mono">No</th>
                        <th className="py-2.5 px-3">Siswa</th>
                        <th className="py-2.5 px-3 text-right font-mono w-28">Nilai</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">Ketuntasan</th>
                        <th className="py-2.5 px-4">Catatan Pembelajaran</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {classStudents.map((s, idx) => {
                        const row = learningBulkRows[s.nis] ?? {
                          nis: s.nis,
                          selected: true,
                          score: 85,
                          note: '',
                        };
                        const passed = row.score >= learningBulkKkm;
                        return (
                          <tr
                            key={s.nis}
                            className={
                              row.selected
                                ? 'bg-white hover:bg-slate-50'
                                : 'bg-slate-50/50 opacity-65'
                            }
                          >
                            <td className="py-2.5 px-4">
                              <input
                                type="checkbox"
                                aria-label={`Pilih ${s.name}`}
                                checked={row.selected}
                                onChange={(e) =>
                                  setLearningBulkRows((prev) => ({
                                    ...prev,
                                    [s.nis]: { ...row, selected: e.target.checked },
                                  }))
                                }
                                className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                              />
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500">
                              {idx + 1}
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-medium text-slate-900">{s.name}</div>
                              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                                NIS {s.nis}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                required={row.selected}
                                disabled={!row.selected}
                                value={row.score}
                                onChange={(e) =>
                                  setLearningBulkRows((prev) => ({
                                    ...prev,
                                    [s.nis]: {
                                      ...row,
                                      score: Math.max(
                                        0,
                                        Math.min(100, Number(e.target.value)),
                                      ),
                                    },
                                  }))
                                }
                                className="w-20 px-2.5 py-1.5 text-right font-mono tabular-nums border border-slate-300 rounded-md bg-white disabled:bg-slate-100"
                              />
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <span
                                className={
                                  passed
                                    ? 'text-emerald-700 font-medium'
                                    : 'text-amber-700 font-medium'
                                }
                              >
                                {passed ? 'Tuntas' : 'Perlu Bimbingan'}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 min-w-56">
                              <input
                                type="text"
                                maxLength={400}
                                disabled={!row.selected}
                                value={row.note}
                                onChange={(e) =>
                                  setLearningBulkRows((prev) => ({
                                    ...prev,
                                    [s.nis]: { ...row, note: e.target.value },
                                  }))
                                }
                                placeholder="Otomatis jika dikosongkan"
                                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white disabled:bg-slate-100"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="p-5 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <span className="text-xs text-slate-600">
                    Nilai pembelajaran kelompok langsung tampil pada daftar 10 nilai terbaru orang tua dan mengirim notifikasi.
                  </span>
                  <button
                    type="submit"
                    disabled={savingBulkLearning || selectedBulkLearningCount === 0}
                    className="px-5 py-2.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
                  >
                    <Save className="w-4 h-4" />
                    <span>
                      {savingBulkLearning
                        ? 'Menyimpan Nilai...'
                        : `Simpan Nilai Pembelajaran (${selectedBulkLearningCount} Siswa)`}
                    </span>
                  </button>
                </div>
              </form>
            )}

            {gradeMode === 'learning-single' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="p-5 border-b border-slate-200 flex items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-base font-semibold text-slate-900">
                        Riwayat Nilai Pembelajaran — {currentStudent.name}
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Hanya 10 nilai terbaru yang ditampilkan kepada orang tua
                      </p>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-slate-500">
                      Total {studentLearningScores.length}
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                          <th className="py-2.5 px-4">Tanggal & Materi</th>
                          <th className="py-2.5 px-3">Jenis</th>
                          <th className="py-2.5 px-3 text-right font-mono">Nilai</th>
                          <th className="py-2.5 px-3">Tampilan Ortu</th>
                          <th className="py-2.5 px-3 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {studentLearningScores.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-10 text-center text-slate-500">
                              Belum ada nilai pembelajaran untuk siswa ini.
                            </td>
                          </tr>
                        ) : (
                          studentLearningScores.map((item, idx) => {
                            const visibleToParent = idx < 10;
                            return (
                              <tr key={item.id} className="hover:bg-slate-50">
                                <td className="py-3 px-4">
                                  <div className="font-medium text-slate-900">
                                    {item.subject} — {item.title}
                                  </div>
                                  <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                                    {item.date} · {item.teacherName}
                                  </div>
                                </td>
                                <td className="py-3 px-3 text-slate-700 whitespace-nowrap">
                                  {item.assessmentType}
                                </td>
                                <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                                  {item.score}{' '}
                                  <span className="font-normal text-slate-400">
                                    / {item.kkm}
                                  </span>
                                </td>
                                <td className="py-3 px-3 whitespace-nowrap">
                                  <span
                                    className={
                                      visibleToParent
                                        ? 'text-emerald-700 font-medium'
                                        : 'text-slate-400'
                                    }
                                  >
                                    {visibleToParent ? 'Tampil (10 Terbaru)' : 'Arsip (>10)'}
                                  </span>
                                </td>
                                <td className="py-3 px-3 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteLearningScore(item.id)}
                                    className="text-red-600 hover:underline"
                                  >
                                    Hapus
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
                  <div className="pb-4 border-b border-slate-100">
                    <h3 className="font-display text-base font-semibold text-slate-900">
                      Input Nilai Pembelajaran Baru
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Untuk {currentStudent.name} (NIS {currentStudent.nis})
                    </p>
                  </div>

                  <form onSubmit={handleSaveSingleLearningScore} className="mt-4 space-y-3.5">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Mata Pelajaran
                      </label>
                      <input
                        type="text"
                        list="sd6-single-learning-subjects"
                        required
                        value={learningSingleForm.subject}
                        onChange={(e) =>
                          setLearningSingleForm((p) => ({ ...p, subject: e.target.value }))
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <datalist id="sd6-single-learning-subjects">
                        {SD_GRADE_6_SUBJECTS.map((subj) => (
                          <option key={subj} value={subj} />
                        ))}
                      </datalist>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Jenis Penilaian
                        </label>
                        <select
                          value={learningSingleForm.assessmentType}
                          onChange={(e) =>
                            setLearningSingleForm((p) => ({
                              ...p,
                              assessmentType: e.target.value as LearningScoreType,
                            }))
                          }
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                        >
                          {LEARNING_SCORE_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Tanggal
                        </label>
                        <input
                          type="date"
                          required
                          value={learningSingleForm.date}
                          onChange={(e) =>
                            setLearningSingleForm((p) => ({ ...p, date: e.target.value }))
                          }
                          className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Judul / Materi Pembelajaran
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={160}
                        value={learningSingleForm.title}
                        onChange={(e) =>
                          setLearningSingleForm((p) => ({ ...p, title: e.target.value }))
                        }
                        placeholder="Contoh: Kuis Pemahaman Bacaan"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Nilai
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          required
                          value={learningSingleForm.score}
                          onChange={(e) =>
                            setLearningSingleForm((p) => ({
                              ...p,
                              score: Number(e.target.value),
                            }))
                          }
                          className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          KKM
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          required
                          value={learningSingleForm.kkm}
                          onChange={(e) =>
                            setLearningSingleForm((p) => ({
                              ...p,
                              kkm: Number(e.target.value),
                            }))
                          }
                          className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Guru
                        </label>
                        <input
                          type="text"
                          required
                          value={learningSingleForm.teacherName}
                          onChange={(e) =>
                            setLearningSingleForm((p) => ({
                              ...p,
                              teacherName: e.target.value,
                            }))
                          }
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Catatan (Opsional)
                      </label>
                      <textarea
                        rows={2}
                        maxLength={400}
                        value={learningSingleForm.note}
                        onChange={(e) =>
                          setLearningSingleForm((p) => ({ ...p, note: e.target.value }))
                        }
                        placeholder="Catatan perkembangan singkat..."
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={savingSingleLearning}
                      className="w-full py-2.5 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors inline-flex items-center justify-center gap-2"
                    >
                      <Save className="w-4 h-4" />
                      <span>
                        {savingSingleLearning
                          ? 'Menyimpan...'
                          : 'Simpan Nilai & Kirim Notifikasi'}
                      </span>
                    </button>
                  </form>
                </section>
              </div>
            )}

            {gradeMode === 'rapor-publish' && (
              <div className="space-y-6">
                {/* Publish Control Panel */}
                <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="p-6 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                    <div>
                      <h2 className="font-display text-base font-semibold text-slate-900">
                        Publikasi Rapor Nilai Semester — Kelas {activeClassName}
                      </h2>
                      <p className="text-xs text-slate-500 mt-1">
                        Selama berstatus Draf, orang tua hanya dapat memantau 10 nilai pembelajaran. Rapor nilai dan fitur unduh PDF terbuka otomatis begitu Anda mempublikasikannya.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={publishingBulkRapor || classStudents.length === 0}
                        onClick={() => handleBulkRaporPublish(true)}
                        className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Publish Rapor Semua Siswa</span>
                      </button>
                      <button
                        type="button"
                        disabled={publishingBulkRapor || publishedRaporCount === 0}
                        onClick={() => handleBulkRaporPublish(false)}
                        className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>Tarik Semua ke Draf</span>
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                          <th className="py-2.5 px-4 w-12 font-mono">No</th>
                          <th className="py-2.5 px-3">Siswa & NIS</th>
                          <th className="py-2.5 px-3 text-right font-mono">Mapel Rapor</th>
                          <th className="py-2.5 px-3">Status di Akun Orang Tua</th>
                          <th className="py-2.5 px-4 text-right">Aksi Publikasi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {classStudents.map((s, idx) => {
                          const subjectCount = data.grades.filter((g) => g.nis === s.nis).length;
                          const isBusy = publishingRaporNis === s.nis;
                          return (
                            <tr key={s.nis} className="hover:bg-slate-50/70">
                              <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500">
                                {idx + 1}
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="font-medium text-slate-900">{s.name}</div>
                                <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                                  NIS {s.nis}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                                {subjectCount} mapel
                              </td>
                              <td className="py-2.5 px-3">
                                {s.raporPublished ? (
                                  <span className="text-emerald-700 font-medium">
                                    Terbit ke Orang Tua
                                    {s.raporPublishedAt && (
                                      <span className="text-slate-500 font-normal font-mono tabular-nums">
                                        {' '}
                                        · {s.raporPublishedAt.slice(0, 10)}
                                      </span>
                                    )}
                                  </span>
                                ) : (
                                  <span className="text-slate-500">
                                    Draf (Belum Ditampilkan)
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-4 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    handleToggleStudentRaporPublish(s.nis, !s.raporPublished)
                                  }
                                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors inline-flex items-center gap-1.5 disabled:opacity-50 ${
                                    s.raporPublished
                                      ? 'text-slate-700 bg-slate-100 hover:bg-slate-200'
                                      : 'text-white bg-blue-700 hover:bg-blue-800'
                                  }`}
                                >
                                  {s.raporPublished ? (
                                    <>
                                      <EyeOff className="w-3.5 h-3.5" />
                                      <span>Tarik ke Draf</span>
                                    </>
                                  ) : (
                                    <>
                                      <Eye className="w-3.5 h-3.5" />
                                      <span>Publish Rapor</span>
                                    </>
                                  )}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>

                {/* Sub-toggle for Editing Official Rapor Grades */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-2">
                  <div className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg self-start">
                    <button
                      type="button"
                      onClick={() => setRaporEditorMode('bulk')}
                      className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        raporEditorMode === 'bulk'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Input Rapor Kelompok
                    </button>
                    <button
                      type="button"
                      onClick={() => setRaporEditorMode('single')}
                      className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        raporEditorMode === 'single'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Edit Rapor Per Siswa
                    </button>
                  </div>
                  <span className="text-xs text-slate-500">
                    {raporEditorMode === 'bulk'
                      ? `Pengisian nilai akhir rapor per mata pelajaran untuk ${classStudents.length} siswa.`
                      : `Daftar mapel rapor milik ${currentStudent.name} (${currentStudent.raporPublished ? 'Sudah Terbit' : 'Draf'}).`}
                  </span>
                </div>

                {raporEditorMode === 'bulk' ? (
                  <form
                    onSubmit={handleSaveBulkGrades}
                    className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                  >
                    <div className="p-6 border-b border-slate-200 space-y-5">
                      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                        <div>
                          <h2 className="font-display text-base font-semibold text-slate-900">
                            Input Nilai Rapor Secara Kelompok — Kelas {activeClassName}
                          </h2>
                          <p className="text-xs text-slate-500 mt-0.5">
                            Isi mata pelajaran, pilih siswa dalam kelompok atau seluruh kelas, lalu simpan ke draf rapor.
                          </p>
                        </div>
                        <span className="text-xs font-mono tabular-nums text-slate-600">
                          Terpilih: {selectedBulkGradeCount} / {classStudents.length} Siswa
                        </span>
                      </div>

                      {/* Quick subject selection */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {SD_GRADE_6_SUBJECTS.map((subj) => (
                          <button
                            key={subj}
                            type="button"
                            onClick={() => setBulkGradeSubject(subj)}
                            className={`px-2.5 py-1 text-xs rounded-md border transition-colors whitespace-nowrap ${
                              bulkGradeSubject.trim().toLowerCase() === subj.toLowerCase()
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {subj}
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Mata Pelajaran
                          </label>
                          <input
                            type="text"
                            list="sd6-subjects-list"
                            required
                            value={bulkGradeSubject}
                            onChange={(e) => setBulkGradeSubject(e.target.value)}
                            placeholder="Pilih atau ketik mapel"
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                          />
                          <datalist id="sd6-subjects-list">
                            {SD_GRADE_6_SUBJECTS.map((subj) => (
                              <option key={subj} value={subj} />
                            ))}
                          </datalist>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Guru Pengampu
                          </label>
                          <input
                            type="text"
                            required
                            value={bulkGradeTeacher}
                            onChange={(e) => setBulkGradeTeacher(e.target.value)}
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            KKM
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            required
                            value={bulkGradeKkm}
                            onChange={(e) => setBulkGradeKkm(Number(e.target.value))}
                            className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Deskripsi Capaian Default
                          </label>
                          <input
                            type="text"
                            maxLength={600}
                            value={bulkGradeDefaultDesc}
                            onChange={(e) => setBulkGradeDefaultDesc(e.target.value)}
                            placeholder="Dipakai jika deskripsi baris dikosongkan"
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                          />
                        </div>
                      </div>

                      {/* Quick group score applicator */}
                      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-medium text-slate-700 mr-1">
                            Isi Cepat Kelompok:
                          </span>
                          {(
                            [
                              ['tugas', 'Tugas'],
                              ['uh', 'UH'],
                              ['uts', 'UTS'],
                              ['uas', 'UAS'],
                            ] as const
                          ).map(([field, label]) => (
                            <label
                              key={field}
                              className="inline-flex items-center gap-1.5 text-slate-600"
                            >
                              <span>{label}</span>
                              <input
                                type="number"
                                min={0}
                                max={100}
                                value={bulkQuickScores[field]}
                                onChange={(e) =>
                                  setBulkQuickScores((p) => ({
                                    ...p,
                                    [field]: Math.max(0, Math.min(100, Number(e.target.value))),
                                  }))
                                }
                                className="w-16 px-2 py-1 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md"
                              />
                            </label>
                          ))}
                          <button
                            type="button"
                            onClick={() => {
                              setBulkGradeRows((prev) => {
                                const next = { ...prev };
                                for (const s of classStudents) {
                                  const row = next[s.nis];
                                  if (row?.selected) {
                                    next[s.nis] = {
                                      ...row,
                                      tugas: bulkQuickScores.tugas,
                                      uh: bulkQuickScores.uh,
                                      uts: bulkQuickScores.uts,
                                      uas: bulkQuickScores.uas,
                                      description:
                                        row.description.trim() || bulkGradeDefaultDesc.trim(),
                                    };
                                  }
                                }
                                return next;
                              });
                            }}
                            className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-md whitespace-nowrap"
                          >
                            Terapkan ke Siswa Terpilih
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() =>
                              setBulkGradeRows((prev) => {
                                const next = { ...prev };
                                for (const s of classStudents) {
                                  if (next[s.nis]) next[s.nis] = { ...next[s.nis], selected: true };
                                }
                                return next;
                              })
                            }
                            className="text-blue-700 hover:underline font-medium"
                          >
                            Pilih Semua
                          </button>
                          <span className="text-slate-300">·</span>
                          <button
                            type="button"
                            onClick={() => {
                              const cleanSubj = bulkGradeSubject.trim().toLowerCase();
                              setBulkGradeRows((prev) => {
                                const next = { ...prev };
                                for (const s of classStudents) {
                                  const hasExisting = data.grades.some(
                                    (g) =>
                                      g.nis === s.nis &&
                                      g.subject.toLowerCase() === cleanSubj,
                                  );
                                  if (next[s.nis]) {
                                    next[s.nis] = { ...next[s.nis], selected: !hasExisting };
                                  }
                                }
                                return next;
                              });
                            }}
                            className="text-blue-700 hover:underline font-medium"
                          >
                            Pilih Belum Dinilai
                          </button>
                          <span className="text-slate-300">·</span>
                          <button
                            type="button"
                            onClick={() =>
                              setBulkGradeRows((prev) => {
                                const next = { ...prev };
                                for (const s of classStudents) {
                                  if (next[s.nis]) next[s.nis] = { ...next[s.nis], selected: false };
                                }
                                return next;
                              })
                            }
                            className="text-slate-600 hover:underline"
                          >
                            Kosongkan Pilihan
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                            <th className="py-2.5 px-4 w-10">Pilih</th>
                            <th className="py-2.5 px-3 w-12 font-mono">No</th>
                            <th className="py-2.5 px-3">Siswa</th>
                            <th className="py-2.5 px-2 text-right font-mono w-20">Tugas</th>
                            <th className="py-2.5 px-2 text-right font-mono w-20">UH</th>
                            <th className="py-2.5 px-2 text-right font-mono w-20">UTS</th>
                            <th className="py-2.5 px-2 text-right font-mono w-20">UAS</th>
                            <th className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                              Akhir
                            </th>
                            <th className="py-2.5 px-4">Deskripsi Capaian</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          {classStudents.map((s, idx) => {
                            const row = bulkGradeRows[s.nis] ?? {
                              nis: s.nis,
                              selected: true,
                              tugas: 85,
                              uh: 85,
                              uts: 85,
                              uas: 85,
                              description: '',
                            };
                            const finalVal = Math.round(
                              row.tugas * 0.2 + row.uh * 0.25 + row.uts * 0.25 + row.uas * 0.3,
                            );
                            const predVal =
                              finalVal >= 90
                                ? 'A'
                                : finalVal >= 80
                                ? 'B'
                                : finalVal >= 75
                                ? 'C'
                                : 'D';
                            const hasExisting = data.grades.some(
                              (g) =>
                                g.nis === s.nis &&
                                g.subject.toLowerCase() === bulkGradeSubject.trim().toLowerCase(),
                            );

                            return (
                              <tr
                                key={s.nis}
                                className={
                                  row.selected
                                    ? 'bg-white hover:bg-slate-50'
                                    : 'bg-slate-50/50 opacity-65'
                                }
                              >
                                <td className="py-2.5 px-4">
                                  <input
                                    type="checkbox"
                                    aria-label={`Pilih ${s.name}`}
                                    checked={row.selected}
                                    onChange={(e) =>
                                      setBulkGradeRows((prev) => ({
                                        ...prev,
                                        [s.nis]: { ...row, selected: e.target.checked },
                                      }))
                                    }
                                    className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                                  />
                                </td>
                                <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500">
                                  {idx + 1}
                                </td>
                                <td className="py-2.5 px-3">
                                  <div className="font-medium text-slate-900">{s.name}</div>
                                  <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                                    NIS {s.nis} ·{' '}
                                    <span
                                      className={
                                        hasExisting
                                          ? 'text-emerald-700 font-sans'
                                          : 'text-slate-400 font-sans'
                                      }
                                    >
                                      {hasExisting ? 'Sudah ada nilai (perbarui)' : 'Nilai baru'}
                                    </span>
                                  </div>
                                </td>
                                {(['tugas', 'uh', 'uts', 'uas'] as const).map((field) => (
                                  <td key={field} className="py-2.5 px-2 text-right">
                                    <input
                                      type="number"
                                      min={0}
                                      max={100}
                                      required={row.selected}
                                      disabled={!row.selected}
                                      value={row[field]}
                                      onChange={(e) =>
                                        setBulkGradeRows((prev) => ({
                                          ...prev,
                                          [s.nis]: {
                                            ...row,
                                            [field]: Math.max(
                                              0,
                                              Math.min(100, Number(e.target.value)),
                                            ),
                                          },
                                        }))
                                      }
                                      className="w-16 px-2 py-1.5 text-right font-mono tabular-nums border border-slate-300 rounded-md bg-white disabled:bg-slate-100"
                                    />
                                  </td>
                                ))}
                                <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                                  <div className="font-semibold text-slate-900">
                                    {finalVal} ({predVal})
                                  </div>
                                  <div
                                    className={`text-[11px] font-sans ${
                                      finalVal >= bulkGradeKkm ? 'text-emerald-700' : 'text-amber-700'
                                    }`}
                                  >
                                    {finalVal >= bulkGradeKkm ? 'Tuntas' : '< KKM'}
                                  </div>
                                </td>
                                <td className="py-2.5 px-4 min-w-52">
                                  <input
                                    type="text"
                                    maxLength={600}
                                    disabled={!row.selected}
                                    value={row.description}
                                    onChange={(e) =>
                                      setBulkGradeRows((prev) => ({
                                        ...prev,
                                        [s.nis]: { ...row, description: e.target.value },
                                      }))
                                    }
                                    placeholder="Otomatis pakai deskripsi default"
                                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white disabled:bg-slate-100"
                                  />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    <div className="p-5 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <span className="text-xs text-slate-600">
                        Nilai rapor disimpan per siswa; orang tua baru melihatnya setelah tombol Publish Rapor diaktifkan.
                      </span>
                      <button
                        type="submit"
                        disabled={savingBulkGrades || selectedBulkGradeCount === 0}
                        className="px-5 py-2.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
                      >
                        <Save className="w-4 h-4" />
                        <span>
                          {savingBulkGrades
                            ? 'Menyimpan Rapor...'
                            : `Simpan Nilai Rapor (${selectedBulkGradeCount} Siswa)`}
                        </span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
                      <div className="p-5 border-b border-slate-200">
                        <h2 className="font-display text-base font-semibold text-slate-900">
                          Daftar Mapel Rapor — {currentStudent.name}
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Klik Edit pada baris mata pelajaran untuk memperbarui nilai rapor
                        </p>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                              <th className="py-2.5 px-4">Mata Pelajaran</th>
                              <th className="py-2.5 px-2 text-right font-mono">Tgs</th>
                              <th className="py-2.5 px-2 text-right font-mono">UH</th>
                              <th className="py-2.5 px-2 text-right font-mono">UTS</th>
                              <th className="py-2.5 px-2 text-right font-mono">UAS</th>
                              <th className="py-2.5 px-2 text-right font-mono">Akhir</th>
                              <th className="py-2.5 px-3 text-right">Aksi</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-xs">
                            {studentGrades.length === 0 ? (
                              <tr>
                                <td colSpan={7} className="py-10 text-center text-slate-500">
                                  Belum ada nilai rapor untuk siswa ini. Input nilai di formulir sebelah.
                                </td>
                              </tr>
                            ) : (
                              studentGrades.map((g) => (
                                <tr key={g.id} className="hover:bg-slate-50">
                                  <td className="py-3 px-4">
                                    <div className="font-medium text-slate-900">{g.subject}</div>
                                    <div className="text-slate-500">{g.teacherName}</div>
                                  </td>
                                  <td className="py-3 px-2 text-right font-mono tabular-nums">
                                    {g.tugas}
                                  </td>
                                  <td className="py-3 px-2 text-right font-mono tabular-nums">
                                    {g.uh}
                                  </td>
                                  <td className="py-3 px-2 text-right font-mono tabular-nums">
                                    {g.uts}
                                  </td>
                                  <td className="py-3 px-2 text-right font-mono tabular-nums">
                                    {g.uas}
                                  </td>
                                  <td className="py-3 px-2 text-right font-mono tabular-nums font-semibold text-slate-900">
                                    {g.finalScore} ({g.predicate})
                                  </td>
                                  <td className="py-3 px-3 text-right space-x-2 whitespace-nowrap">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingGradeId(g.id);
                                        setGradeForm({
                                          subject: g.subject,
                                          teacherName: g.teacherName,
                                          kkm: g.kkm,
                                          tugas: g.tugas,
                                          uh: g.uh,
                                          uts: g.uts,
                                          uas: g.uas,
                                          description: g.description,
                                        });
                                      }}
                                      className="text-blue-700 hover:underline font-medium"
                                    >
                                      Edit
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteGrade(g.id)}
                                      className="text-red-600 hover:underline"
                                    >
                                      Hapus
                                    </button>
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </section>

                    <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
                      <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100">
                        <h3 className="font-display text-base font-semibold text-slate-900">
                          {editingGradeId ? 'Perbarui Nilai Rapor' : 'Input Nilai Rapor Baru'}
                        </h3>
                        {editingGradeId && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingGradeId(null);
                              setGradeForm({
                                subject: '',
                                teacherName: 'Ibu Ratna Dewi, S.Pd.',
                                kkm: 75,
                                tugas: 85,
                                uh: 85,
                                uts: 85,
                                uas: 85,
                                description: '',
                              });
                            }}
                            className="text-xs text-slate-500 hover:text-slate-800"
                          >
                            Batal Edit
                          </button>
                        )}
                      </div>

                      <form onSubmit={handleSaveGrade} className="mt-4 space-y-3.5">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Mata Pelajaran
                          </label>
                          <input
                            type="text"
                            required
                            value={gradeForm.subject}
                            onChange={(e) =>
                              setGradeForm((p) => ({ ...p, subject: e.target.value }))
                            }
                            placeholder="Contoh: Matematika"
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Guru Pengampu
                            </label>
                            <input
                              type="text"
                              required
                              value={gradeForm.teacherName}
                              onChange={(e) =>
                                setGradeForm((p) => ({ ...p, teacherName: e.target.value }))
                              }
                              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              KKM
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              required
                              value={gradeForm.kkm}
                              onChange={(e) =>
                                setGradeForm((p) => ({ ...p, kkm: Number(e.target.value) }))
                              }
                              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-4 gap-2.5">
                          {(
                            [
                              ['tugas', 'Tugas'],
                              ['uh', 'UH'],
                              ['uts', 'UTS'],
                              ['uas', 'UAS'],
                            ] as const
                          ).map(([field, label]) => (
                            <div key={field}>
                              <label className="block text-xs font-medium text-slate-700 mb-1">
                                {label}
                              </label>
                              <input
                                type="number"
                                min={0}
                                max={100}
                                required
                                value={gradeForm[field]}
                                onChange={(e) =>
                                  setGradeForm((p) => ({
                                    ...p,
                                    [field]: Number(e.target.value),
                                  }))
                                }
                                className="w-full px-2.5 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                              />
                            </div>
                          ))}
                        </div>

                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between text-xs">
                          <span className="text-slate-600">
                            Pratinjau Nilai Akhir (20/25/25/30%):
                          </span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900">
                            {previewFinalScore} · Predikat {previewPredicate}
                          </span>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Deskripsi Capaian Kompetensi
                          </label>
                          <textarea
                            rows={3}
                            required
                            value={gradeForm.description}
                            onChange={(e) =>
                              setGradeForm((p) => ({ ...p, description: e.target.value }))
                            }
                            placeholder="Contoh: Sangat menguasai materi pecahan dan aljabar..."
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                          />
                        </div>

                        <button
                          type="submit"
                          className="w-full py-2.5 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors inline-flex items-center justify-center gap-2"
                        >
                          <Save className="w-4 h-4" />
                          <span>
                            {currentStudent.raporPublished
                              ? 'Simpan & Perbarui Rapor Terbit'
                              : 'Simpan ke Draf Rapor'}
                          </span>
                        </button>
                      </form>
                    </section>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: ATTENDANCE */}
        {activeTab === 'attendance' && currentStudent && (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg self-start">
                <button
                  type="button"
                  onClick={() => setAttendanceMode('bulk')}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    attendanceMode === 'bulk'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Absensi Massal Satu Kelas
                </button>
                <button
                  type="button"
                  onClick={() => setAttendanceMode('single')}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    attendanceMode === 'single'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Input & Riwayat Per Siswa
                </button>
              </div>
              <span className="text-xs text-slate-500">
                {attendanceMode === 'bulk'
                  ? `Absensi harian serentak untuk ${classStudents.length} siswa Kelas ${activeClassName}.`
                  : `Riwayat lengkap kehadiran ${currentStudent.name}.`}
              </span>
            </div>

            {attendanceMode === 'bulk' ? (
              <form
                onSubmit={handleSaveBulkAttendance}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden"
              >
                <div className="p-6 border-b border-slate-200 space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                    <div>
                      <h2 className="font-display text-base font-semibold text-slate-900">
                        Isian Absensi Massal — Kelas {activeClassName}
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Atur kehadiran seluruh siswa dalam satu layar. Data otomatis terintegrasi ke riwayat tiap siswa dan akun orang tua.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <div className="flex items-center gap-2">
                        <label
                          htmlFor="bulk-att-date"
                          className="text-xs font-medium text-slate-700 whitespace-nowrap"
                        >
                          Tanggal:
                        </label>
                        <input
                          id="bulk-att-date"
                          type="date"
                          required
                          value={bulkAttDate}
                          onChange={(e) => setBulkAttDate(e.target.value)}
                          className="px-3 py-1.5 text-xs font-mono tabular-nums border border-slate-300 rounded-lg bg-white"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setBulkAttRows((prev) => {
                            const next = { ...prev };
                            for (const s of classStudents) {
                              next[s.nis] = {
                                nis: s.nis,
                                status: 'Hadir',
                                note: 'Tepat waktu',
                              };
                            }
                            return next;
                          });
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap"
                      >
                        Tandai Semua Hadir
                      </button>

                      <button
                        type="button"
                        onClick={syncBulkAttendanceFromSaved}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                      >
                        Muat Data Tersimpan
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-slate-600 pt-1">
                    <span>Total {classStudents.length} Siswa</span>
                    <span className="text-slate-300">·</span>
                    <span className="text-emerald-700 font-medium">
                      Hadir {bulkAttSummary.Hadir}
                    </span>
                    <span className="text-blue-700 font-medium">
                      Izin {bulkAttSummary.Izin}
                    </span>
                    <span className="text-amber-700 font-medium">
                      Sakit {bulkAttSummary.Sakit}
                    </span>
                    <span className="text-red-700 font-medium">
                      Alpha {bulkAttSummary.Alpha}
                    </span>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <th className="py-2.5 px-4 w-12 font-mono">No</th>
                        <th className="py-2.5 px-3 font-mono">NIS</th>
                        <th className="py-2.5 px-3">Nama Siswa</th>
                        <th className="py-2.5 px-3">Status Kehadiran</th>
                        <th className="py-2.5 px-4">Keterangan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {classStudents.map((s, idx) => {
                        const row = bulkAttRows[s.nis] ?? {
                          nis: s.nis,
                          status: 'Hadir' as AttendanceStatus,
                          note: 'Tepat waktu',
                        };
                        const alreadySaved = data.attendance.some(
                          (a) => a.nis === s.nis && a.date === bulkAttDate,
                        );

                        return (
                          <tr key={s.nis} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500">
                              {idx + 1}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              {s.nis}
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-medium text-slate-900">{s.name}</div>
                              <div className="text-[11px] text-slate-500">
                                {alreadySaved ? 'Sudah tercatat pada tanggal ini' : 'Belum dicatat'}
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg">
                                {ATTENDANCE_STATUS_OPTIONS.map((st) => {
                                  const active = row.status === st;
                                  const activeStyle =
                                    st === 'Hadir'
                                      ? 'bg-emerald-700 text-white'
                                      : st === 'Izin'
                                      ? 'bg-blue-700 text-white'
                                      : st === 'Sakit'
                                      ? 'bg-amber-600 text-white'
                                      : 'bg-red-600 text-white';
                                  return (
                                    <button
                                      key={st}
                                      type="button"
                                      onClick={() =>
                                        setBulkAttRows((prev) => {
                                          const currentNote = row.note.trim();
                                          let nextNote = row.note;
                                          if (st === 'Hadir' && (currentNote === '-' || currentNote === '')) {
                                            nextNote = 'Tepat waktu';
                                          } else if (st !== 'Hadir' && currentNote === 'Tepat waktu') {
                                            nextNote = '-';
                                          }
                                          return {
                                            ...prev,
                                            [s.nis]: { nis: s.nis, status: st, note: nextNote },
                                          };
                                        })
                                      }
                                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                                        active
                                          ? activeStyle
                                          : 'text-slate-600 hover:text-slate-900'
                                      }`}
                                    >
                                      {st}
                                    </button>
                                  );
                                })}
                              </div>
                            </td>
                            <td className="py-2.5 px-4 min-w-52">
                              <input
                                type="text"
                                maxLength={300}
                                value={row.note}
                                onChange={(e) =>
                                  setBulkAttRows((prev) => ({
                                    ...prev,
                                    [s.nis]: { ...row, note: e.target.value },
                                  }))
                                }
                                placeholder="Catatan kehadiran..."
                                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="p-5 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <span className="text-xs text-slate-600 font-mono tabular-nums">
                    Tanggal {bulkAttDate} · {classStudents.length} siswa Kelas {activeClassName}
                  </span>
                  <button
                    type="submit"
                    disabled={savingBulkAtt || classStudents.length === 0}
                    className="px-5 py-2.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
                  >
                    <Save className="w-4 h-4" />
                    <span>
                      {savingBulkAtt
                        ? 'Menyimpan Absensi...'
                        : `Simpan Absensi Massal (${classStudents.length} Siswa)`}
                    </span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Catat Absensi Harian
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Data kehadiran {currentStudent.name} otomatis tersinkron ke akun orang tua.
                  </p>

                  <form onSubmit={handleSaveAttendance} className="mt-5 space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Tanggal
                      </label>
                      <input
                        type="date"
                        required
                        value={attForm.date}
                        onChange={(e) => setAttForm((p) => ({ ...p, date: e.target.value }))}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Status Kehadiran
                      </label>
                      <select
                        value={attForm.status}
                        onChange={(e) =>
                          setAttForm((p) => ({
                            ...p,
                            status: e.target.value as AttendanceStatus,
                          }))
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      >
                        <option value="Hadir">Hadir</option>
                        <option value="Izin">Izin</option>
                        <option value="Sakit">Sakit</option>
                        <option value="Alpha">Alpha (Tanpa Keterangan)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Keterangan
                      </label>
                      <input
                        type="text"
                        value={attForm.note}
                        onChange={(e) => setAttForm((p) => ({ ...p, note: e.target.value }))}
                        placeholder="Contoh: Tepat waktu / Surat izin diterima"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>

                    <button
                      type="submit"
                      className="w-full py-2.5 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
                    >
                      Simpan Absensi & Notifikasi Orang Tua
                    </button>
                  </form>
                </section>

                <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
                  <h3 className="font-display text-base font-semibold text-slate-900 pb-3 border-b border-slate-100">
                    Riwayat Kehadiran — {currentStudent.name}
                  </h3>
                  <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                    {studentAttendance.map((rec) => (
                      <div
                        key={rec.id}
                        className="py-3 flex items-center justify-between gap-4 text-xs"
                      >
                        <div>
                          <div className="font-mono tabular-nums font-medium text-slate-900">
                            {rec.date}
                          </div>
                          <div className="text-slate-500 mt-0.5">{rec.note}</div>
                        </div>
                        <span className="font-medium text-slate-800">{rec.status}</span>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: SCHEDULE & HOMEROOM NOTE */}
        {activeTab === 'schedule' && currentStudent && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Catatan Wali Kelas — {currentStudent.name}
              </h2>
              <form onSubmit={handleSaveNote} className="mt-4 space-y-4">
                <textarea
                  rows={5}
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  className="w-full py-2.5 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
                >
                  Simpan Catatan Wali Kelas
                </button>
              </form>
            </section>

            <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Jadwal Pelajaran Kelas {currentStudent.className}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tambahkan atau hapus jadwal mata pelajaran harian
                </p>
              </div>

              <form
                onSubmit={handleAddSchedule}
                className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-4 bg-slate-50 border border-slate-200 rounded-lg"
              >
                <select
                  value={schedForm.day}
                  onChange={(e) =>
                    setSchedForm((p) => ({ ...p, day: e.target.value as DayOfWeek }))
                  }
                  className="px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  {DAYS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                <input
                  type="time"
                  value={schedForm.startTime}
                  onChange={(e) =>
                    setSchedForm((p) => ({ ...p, startTime: e.target.value }))
                  }
                  className="px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                />
                <input
                  type="time"
                  value={schedForm.endTime}
                  onChange={(e) =>
                    setSchedForm((p) => ({ ...p, endTime: e.target.value }))
                  }
                  className="px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  required
                  placeholder="Mata Pelajaran"
                  value={schedForm.subject}
                  onChange={(e) =>
                    setSchedForm((p) => ({ ...p, subject: e.target.value }))
                  }
                  className="px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  required
                  placeholder="Nama Guru"
                  value={schedForm.teacher}
                  onChange={(e) =>
                    setSchedForm((p) => ({ ...p, teacher: e.target.value }))
                  }
                  className="px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  className="px-3 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center justify-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tambah Jadwal</span>
                </button>
              </form>

              <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                {studentSchedule.map((item) => (
                  <div
                    key={item.id}
                    className="py-2.5 flex items-center justify-between gap-4 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-slate-900">{item.day}</span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      <span className="font-mono tabular-nums text-slate-600">
                        {item.startTime}–{item.endTime}
                      </span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      <span className="font-medium text-slate-900">{item.subject}</span>
                      <span className="text-slate-500"> ({item.teacher})</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteSchedule(item.id)}
                      aria-label={`Hapus jadwal ${item.subject}`}
                      className="text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* TAB 4: MESSAGES */}
        {activeTab === 'messages' && currentStudent && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="p-5 border-b border-slate-200">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Percakapan dengan {currentStudent.parentName}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Orang tua dari {currentStudent.name} (NIS {currentStudent.nis})
                </p>
              </div>
              <div className="p-5 space-y-4 max-h-96 overflow-y-auto bg-slate-50/50">
                {studentMessages.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500">
                    Belum ada pesan masuk dari orang tua siswa ini.
                  </div>
                ) : (
                  studentMessages.map((m) => {
                    const isTeacher = m.senderRole === 'teacher';
                    return (
                      <div
                        key={m.id}
                        className={`flex flex-col ${
                          isTeacher ? 'items-end' : 'items-start'
                        }`}
                      >
                        <div className="text-[11px] text-slate-500 mb-1">
                          {m.senderName} · {m.category}
                        </div>
                        <div
                          className={`max-w-lg px-4 py-2.5 rounded-xl text-sm ${
                            isTeacher
                              ? 'bg-slate-900 text-white'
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
                Balas Pesan Orang Tua
              </h3>
              <form onSubmit={handleSendReply} className="mt-4 space-y-4">
                <select
                  value={replyCategory}
                  onChange={(e) => setReplyCategory(e.target.value as MessageCategory)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="Konsultasi">Konsultasi</option>
                  <option value="Pertanyaan Nilai">Penjelasan Nilai</option>
                  <option value="Izin / Absensi">Konfirmasi Absensi</option>
                  <option value="Masukan">Tanggapan Masukan</option>
                </select>
                <textarea
                  rows={4}
                  required
                  value={replyContent}
                  onChange={(e) => setReplyContent(e.target.value)}
                  placeholder="Tulis balasan untuk orang tua..."
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  className="w-full py-2.5 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg inline-flex items-center justify-center gap-2"
                >
                  <Send className="w-4 h-4" />
                  <span>Kirim Balasan Real-Time</span>
                </button>
              </form>
            </section>
          </div>
        )}

        {/* TAB 5: SCHOOL SETTINGS & HERO IMAGE */}
        {activeTab === 'settings' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Gambar Halaman Login Sekolah
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Ubah foto atau ilustrasi utama yang tampil di halaman masuk orang tua.
                </p>
              </div>

              <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-100 aspect-[4/3] max-h-80 w-full">
                <img
                  src={data.schoolSettings.heroImageUrl}
                  alt={`Pratinjau gambar ${data.schoolSettings.schoolName}`}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="px-4 py-2.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors inline-flex items-center gap-2 cursor-pointer">
                  <ImagePlus className="w-4 h-4" />
                  <span>{uploadingImage ? 'Mengunggah...' : 'Unggah Gambar Baru'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={uploadingImage}
                    onChange={handleImageUpload}
                    className="sr-only"
                  />
                </label>

                <button
                  type="button"
                  onClick={handleResetHeroImage}
                  className="px-4 py-2.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors inline-flex items-center gap-2"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Kembalikan Gambar Bawaan</span>
                </button>
              </div>
              <p className="text-xs text-slate-500">
                Format yang didukung: PNG, JPG, atau WebP dengan ukuran maksimal 3 MB.
              </p>
            </section>

            <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Identitas & Tahun Pelajaran
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Nama sekolah dan tahun pelajaran tampil di Dashboard orang tua dan kop rapor PDF.
              </p>

              <form onSubmit={handleSaveSchoolSettings} className="mt-5 space-y-4">
                <div>
                  <label
                    htmlFor="school-name-input"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Nama Sekolah
                  </label>
                  <input
                    id="school-name-input"
                    type="text"
                    required
                    maxLength={120}
                    value={schoolNameDraft}
                    onChange={(e) => setSchoolNameDraft(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                  />
                </div>

                <div>
                  <label
                    htmlFor="academic-year-input"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Tahun Pelajaran
                  </label>
                  <input
                    id="academic-year-input"
                    type="text"
                    required
                    maxLength={32}
                    placeholder="Contoh: 2026/2027"
                    value={academicYearDraft}
                    onChange={(e) => setAcademicYearDraft(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full py-2.5 px-4 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors inline-flex items-center justify-center gap-2"
                >
                  <Save className="w-4 h-4" />
                  <span>Simpan Identitas & Tahun Pelajaran</span>
                </button>
              </form>
            </section>
          </div>
        )}
      </main>

      {/* Add Student Modal */}
      {showAddStudent && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Daftarkan Siswa Baru Kelas 6
                </h3>
                <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                  Terisi {data.students.length} / {data.maxStudentsPerClass || 35} siswa (tersisa{' '}
                  {Math.max(0, (data.maxStudentsPerClass || 35) - data.students.length)} slot)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddStudent(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateStudent} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  NIS
                </label>
                <input
                  type="text"
                  required
                  value={newStudent.nis}
                  onChange={(e) => setNewStudent((p) => ({ ...p, nis: e.target.value }))}
                  placeholder="Contoh: 2024004"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Lengkap Siswa
                </label>
                <input
                  type="text"
                  required
                  value={newStudent.name}
                  onChange={(e) => setNewStudent((p) => ({ ...p, name: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tanggal Lahir
                  </label>
                  <input
                    type="date"
                    required
                    value={newStudent.birthDate}
                    onChange={(e) =>
                      setNewStudent((p) => ({ ...p, birthDate: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Kelas
                  </label>
                  <input
                    type="text"
                    required
                    value={newStudent.className}
                    onChange={(e) =>
                      setNewStudent((p) => ({ ...p, className: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Orang Tua / Wali
                </label>
                <input
                  type="text"
                  required
                  value={newStudent.parentName}
                  onChange={(e) =>
                    setNewStudent((p) => ({ ...p, parentName: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddStudent(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 bg-slate-100 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg"
                >
                  Simpan Siswa
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
