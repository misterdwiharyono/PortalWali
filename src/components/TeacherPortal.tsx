import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  EmailAuthProvider,
  linkWithCredential,
  reauthenticateWithPopup,
  updatePassword,
  type User,
} from 'firebase/auth';
import {
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  ImagePlus,
  KeyRound,
  LockKeyhole,
  LogOut,
  Megaphone,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { auth, googleProvider } from '../firebase';
import {
  DEFAULT_HERO_IMAGE_URL,
  DEFAULT_HOMEROOM_TEACHER,
  DEFAULT_LATEST_INFO_LABEL,
  DEFAULT_LATEST_INFO_PAUSE_ON_HOVER,
  DEFAULT_LATEST_INFO_SPEED,
  DEFAULT_SCHOOL_SETTINGS,
  MAX_STUDENTS_PER_CLASS,
  addScheduleSlot,
  bulkToggleRaporPublish,
  checkIsTeacherUser,
  createStudentRecord,
  createStudentsBulk,
  deleteScheduleSlot,
  deleteStudentRecord,
  deleteSubjectGrade,
  ensureStudentsHaveAccessCodes,
  fetchAllClassGrades,
  fetchClassAttendanceForDate,
  generateUniqueAccessCode,
  normalizeAccessCode,
  saveBulkAsasMatrixScores,
  saveBulkAsasSubjectScores,
  saveBulkAttendance,
  saveHomeroomNote,
  saveSingleAttendance,
  saveStudentAllAsasScores,
  seedInitialSchoolData,
  sendTeacherReply,
  subscribeAllSchedules,
  subscribeAllStudents,
  subscribeAttendance,
  subscribeGrades,
  subscribeMessages,
  subscribeSchoolSettings,
  toggleStudentRaporPublish,
  updateLatestSchoolInfo,
  updateSchoolSettings,
  updateStudentAccessCode,
} from '../services/firestoreSchool';
import { LatestInfoTicker } from './LatestInfoTicker';
import {
  ASAS_SUBJECTS,
  computeAsasPredicate,
  createDefaultKkmBySubject,
  getDefaultKkmForSubject,
  mapGradesToAsasSlots,
  normalizeAsasSubject,
  type AsasSubjectCode,
} from '../constants/asasSubjects';
import {
  downloadAsasClassMatrixTemplate,
  downloadAsasSubjectTemplate,
  downloadStudentAccessCodesFile,
  downloadStudentAsasTemplate,
  parseAsasUploadFile,
} from '../utils/asasSpreadsheet';
import {
  downloadStudentImportTemplate,
  parseStudentImportFile,
  type ParsedStudentTemplateRow,
} from '../utils/studentSpreadsheet';
import type {
  AttendanceRecord,
  AttendanceStatus,
  DayOfWeek,
  MessageCategory,
  ParentTeacherMessage,
  RunningTextSpeed,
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
  grades: SubjectGrade[];
  attendance: AttendanceRecord[];
  schedule: ScheduleItem[];
  messages: ParentTeacherMessage[];
}

interface TeacherPortalProps {
  user: User;
  onLogout: () => Promise<void>;
  onSessionInvalidated?: () => void;
}

const DAYS: DayOfWeek[] = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

type GradeEntryMode = 'asas-bulk' | 'asas-student' | 'asas-publish';
type AttendanceEntryMode = 'bulk' | 'single';

interface BulkAsasRow {
  nis: string;
  selected: boolean;
  score: number;
  description: string;
}

interface StudentAsasRow {
  score: string;
  kkm: number;
  description: string;
}

interface BulkAttendanceRow {
  nis: string;
  status: AttendanceStatus;
  note: string;
}

const ATTENDANCE_STATUS_OPTIONS: AttendanceStatus[] = ['Hadir', 'Izin', 'Sakit', 'Alpha'];

export function TeacherPortal({
  user,
  onLogout,
  onSessionInvalidated,
}: TeacherPortalProps) {
  const [data, setData] = useState<TeacherOverviewPayload>({
    schoolSettings: DEFAULT_SCHOOL_SETTINGS,
    maxStudentsPerClass: MAX_STUDENTS_PER_CLASS,
    students: [],
    grades: [],
    attendance: [],
    schedule: [],
    messages: [],
  });
  const [loading, setLoading] = useState(true);
  const [seedingSample, setSeedingSample] = useState(false);
  const [activeTab, setActiveTab] = useState<TeacherTab>('grades');
  const [selectedNis, setSelectedNis] = useState<string>('');
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [subscriptionNonce, setSubscriptionNonce] = useState(0);
  const seenParentMsgIdsRef = useRef<Set<string>>(new Set());
  const initialMsgLoadedRef = useRef(false);
  const handlingDeniedRef = useRef(false);
  const retriedAfterRefreshRef = useRef(false);
  const onSessionInvalidatedRef = useRef(onSessionInvalidated);
  onSessionInvalidatedRef.current = onSessionInvalidated;

  // Add Student Modal & Access Code Manager
  const [showAddStudent, setShowAddStudent] = useState(false);
  const [confirmDeleteNis, setConfirmDeleteNis] = useState<string | null>(null);
  const [newStudent, setNewStudent] = useState({
    nis: '',
    name: '',
    birthDate: '',
    className: '6',
    parentName: '',
    homeroomTeacher: DEFAULT_HOMEROOM_TEACHER,
    accessCode: '',
  });
  const [showAccessCodesModal, setShowAccessCodesModal] = useState(false);
  const [accessCodeSearch, setAccessCodeSearch] = useState('');
  const [draftAccessCodes, setDraftAccessCodes] = useState<Record<string, string>>({});
  const [busyAccessNis, setBusyAccessNis] = useState<string | null>(null);
  const [copiedLoginNis, setCopiedLoginNis] = useState<string | null>(null);
  const backfilledAccessNisRef = useRef<Set<string>>(new Set());

  // Bulk Student Import via Template Modal State
  const [showStudentImportModal, setShowStudentImportModal] = useState(false);
  const [studentImportDragOver, setStudentImportDragOver] = useState(false);
  const [parsingStudentFile, setParsingStudentFile] = useState(false);
  const [savingBulkStudents, setSavingBulkStudents] = useState(false);
  const [studentImportFileName, setStudentImportFileName] = useState<string | null>(null);
  const [studentImportRows, setStudentImportRows] = useState<ParsedStudentTemplateRow[]>([]);
  const [studentImportError, setStudentImportError] = useState<string | null>(null);
  const studentImportInputRef = useRef<HTMLInputElement | null>(null);

  // ASAS Grade Entry Modes
  const [gradeMode, setGradeMode] = useState<GradeEntryMode>('asas-bulk');

  // Bulk ASAS Per Mapel (Kelas) State
  const [bulkAsasSubject, setBulkAsasSubject] = useState<AsasSubjectCode>('PAI');
  const [bulkAsasTeacher, setBulkAsasTeacher] = useState(DEFAULT_HOMEROOM_TEACHER);
  const [kkmBySubject, setKkmBySubject] = useState<Record<AsasSubjectCode, number>>(() =>
    createDefaultKkmBySubject(),
  );
  const bulkAsasKkm =
    kkmBySubject[bulkAsasSubject] ?? getDefaultKkmForSubject(bulkAsasSubject);
  const [bulkAsasDefaultDesc, setBulkAsasDefaultDesc] = useState(
    'Capaian ASAS Semester Ganjil sangat baik dan tuntas.',
  );
  const [bulkAsasQuickScore, setBulkAsasQuickScore] = useState(85);
  const [bulkAsasPublish, setBulkAsasPublish] = useState(true);
  const [bulkAsasRows, setBulkAsasRows] = useState<Record<string, BulkAsasRow>>({});
  const [savingBulkAsas, setSavingBulkAsas] = useState(false);

  // Per-Student 10 Mapel ASAS State
  const [studentAsasTeacher, setStudentAsasTeacher] = useState(DEFAULT_HOMEROOM_TEACHER);
  const [studentAsasPublish, setStudentAsasPublish] = useState(true);
  const [studentAsasRows, setStudentAsasRows] = useState<
    Record<AsasSubjectCode, StudentAsasRow>
  >(() => {
    const init = {} as Record<AsasSubjectCode, StudentAsasRow>;
    for (const def of ASAS_SUBJECTS) {
      init[def.code] = { score: '', kkm: def.defaultKkm, description: '' };
    }
    return init;
  });
  const [savingStudentAsas, setSavingStudentAsas] = useState(false);

  // Template Download & Auto-Fill Upload State
  const bulkUploadInputRef = useRef<HTMLInputElement | null>(null);
  const studentUploadInputRef = useRef<HTMLInputElement | null>(null);
  const [bulkTemplateDragOver, setBulkTemplateDragOver] = useState(false);
  const [studentTemplateDragOver, setStudentTemplateDragOver] = useState(false);
  const [uploadingTemplate, setUploadingTemplate] = useState(false);
  const [savingMatrixAsas, setSavingMatrixAsas] = useState(false);
  const [uploadedClassScores, setUploadedClassScores] = useState<{
    fileName: string;
    kind: 'per-subject' | 'matrix';
    detectedSubjects: AsasSubjectCode[];
    byNis: Record<
      string,
      Partial<Record<AsasSubjectCode, { score: number; description?: string }>>
    >;
    matchedCount: number;
    unmatchedNames: string[];
    invalidValues: string[];
  } | null>(null);
  const [studentUploadNotice, setStudentUploadNotice] = useState<{
    fileName: string;
    filledCount: number;
    unmatchedSubjects: string[];
    invalidValues: string[];
  } | null>(null);

  // ASAS Publication State
  const [publishingRaporNis, setPublishingRaporNis] = useState<string | null>(null);
  const [publishingBulkRapor, setPublishingBulkRapor] = useState(false);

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
    teacher: DEFAULT_HOMEROOM_TEACHER,
    room: 'Ruang Kelas 6',
  });

  // Message Reply Form
  const [replyCategory, setReplyCategory] = useState<MessageCategory>('Konsultasi');
  const [replyContent, setReplyContent] = useState('');

  // School Settings, Latest Info & Teacher Password Form
  const [schoolNameDraft, setSchoolNameDraft] = useState('SDN 2 Barukan');
  const [academicYearDraft, setAcademicYearDraft] = useState('2026/2027');
  const [homeroomTeacherDraft, setHomeroomTeacherDraft] = useState(DEFAULT_HOMEROOM_TEACHER);
  const [latestInfoDraft, setLatestInfoDraft] = useState(DEFAULT_SCHOOL_SETTINGS.latestInfo);
  const [latestInfoLabelDraft, setLatestInfoLabelDraft] = useState(DEFAULT_LATEST_INFO_LABEL);
  const [latestInfoActiveDraft, setLatestInfoActiveDraft] = useState(true);
  const [latestInfoSpeedDraft, setLatestInfoSpeedDraft] = useState<RunningTextSpeed>(
    DEFAULT_LATEST_INFO_SPEED,
  );
  const [latestInfoPauseOnHoverDraft, setLatestInfoPauseOnHoverDraft] = useState(
    DEFAULT_LATEST_INFO_PAUSE_ON_HOVER,
  );
  const [savingLatestInfo, setSavingLatestInfo] = useState(false);
  const [showLatestInfoModal, setShowLatestInfoModal] = useState(false);
  const prevDefaultTeacherRef = useRef(DEFAULT_HOMEROOM_TEACHER);
  const [uploadingImage, setUploadingImage] = useState(false);

  const [teacherPwdDraft, setTeacherPwdDraft] = useState('');
  const [teacherPwdConfirm, setTeacherPwdConfirm] = useState('');
  const [showTeacherPwd, setShowTeacherPwd] = useState(false);
  const [savingTeacherPwd, setSavingTeacherPwd] = useState(false);
  const [teacherPwdNotice, setTeacherPwdNotice] = useState<string | null>(null);
  const [teacherPwdError, setTeacherPwdError] = useState<string | null>(null);

  const flashSuccess = useCallback((msg: string) => {
    setErrorBanner(null);
    setFeedbackBanner(msg);
    window.setTimeout(() => {
      setFeedbackBanner((cur) => (cur === msg ? null : cur));
    }, 4500);
  }, []);

  const handlePermissionDenied = useCallback(async () => {
    if (handlingDeniedRef.current) return;
    handlingDeniedRef.current = true;
    try {
      const current = auth.currentUser;
      if (!current) {
        onSessionInvalidatedRef.current?.();
        return;
      }
      await current.getIdToken(true);
      const stillTeacher = await checkIsTeacherUser(current);
      if (stillTeacher && !retriedAfterRefreshRef.current) {
        retriedAfterRefreshRef.current = true;
        setSubscriptionNonce((prev) => prev + 1);
        return;
      }
      onSessionInvalidatedRef.current?.();
    } catch (err) {
      console.error('Teacher session validation failed after permission-denied:', err);
      onSessionInvalidatedRef.current?.();
    } finally {
      handlingDeniedRef.current = false;
    }
  }, []);

  useEffect(() => {
    retriedAfterRefreshRef.current = false;
  }, [user?.uid]);

  // Core teacher Firestore subscriptions (schoolSettings, students, schedules)
  useEffect(() => {
    if (!user?.uid) return;
    let mounted = true;
    let studentsReady = false;

    const unsubSettings = subscribeSchoolSettings((nextSettings) => {
      if (!mounted) return;
      const prevTeacher = prevDefaultTeacherRef.current;
      const nextTeacher = nextSettings.homeroomTeacher || DEFAULT_HOMEROOM_TEACHER;
      prevDefaultTeacherRef.current = nextTeacher;

      setData((prev) => ({ ...prev, schoolSettings: nextSettings }));
      setSchoolNameDraft(nextSettings.schoolName);
      setAcademicYearDraft(nextSettings.academicYear);
      setHomeroomTeacherDraft(nextTeacher);
      setLatestInfoDraft(nextSettings.latestInfo);
      setLatestInfoLabelDraft(nextSettings.latestInfoLabel || DEFAULT_LATEST_INFO_LABEL);
      setLatestInfoActiveDraft(nextSettings.latestInfoActive);
      setLatestInfoSpeedDraft(nextSettings.latestInfoSpeed || DEFAULT_LATEST_INFO_SPEED);
      setLatestInfoPauseOnHoverDraft(
        typeof nextSettings.latestInfoPauseOnHover === 'boolean'
          ? nextSettings.latestInfoPauseOnHover
          : DEFAULT_LATEST_INFO_PAUSE_ON_HOVER,
      );
      setBulkAsasTeacher((cur) =>
        cur === prevTeacher || cur === 'Ibu Ratna Dewi, S.Pd.' ? nextTeacher : cur,
      );
      setStudentAsasTeacher((cur) =>
        cur === prevTeacher || cur === 'Ibu Ratna Dewi, S.Pd.' ? nextTeacher : cur,
      );
      setSchedForm((cur) =>
        cur.teacher === prevTeacher || cur.teacher === 'Ibu Ratna Dewi, S.Pd.'
          ? { ...cur, teacher: nextTeacher }
          : cur,
      );
    });

    const unsubStudents = subscribeAllStudents(
      (studentsList) => {
        if (!mounted) return;
        studentsReady = true;
        retriedAfterRefreshRef.current = false;
        setData((prev) => ({ ...prev, students: studentsList }));
        setSelectedNis((prev) =>
          prev && studentsList.some((s) => s.nis === prev)
            ? prev
            : studentsList[0]?.nis ?? '',
        );
        setLoading(false);
      },
      () => {
        void handlePermissionDenied();
      },
    );

    const unsubSchedules = subscribeAllSchedules(
      (scheduleList) => {
        if (!mounted) return;
        setData((prev) => ({ ...prev, schedule: scheduleList }));
      },
      () => {
        void handlePermissionDenied();
      },
    );

    const fallbackTimer = window.setTimeout(() => {
      if (mounted && !studentsReady) setLoading(false);
    }, 3000);

    return () => {
      mounted = false;
      window.clearTimeout(fallbackTimer);
      unsubSettings();
      unsubStudents();
      unsubSchedules();
    };
  }, [user?.uid, subscriptionNonce, handlePermissionDenied]);

  const currentStudent = useMemo(
    () => data.students.find((s) => s.nis === selectedNis) ?? null,
    [data.students, selectedNis],
  );

  // Auto-backfill & sync access codes / claim keys for NIS + Kode Unik login
  useEffect(() => {
    if (!user?.uid || data.students.length === 0) return;
    const unchecked = data.students.filter(
      (s) => !backfilledAccessNisRef.current.has(s.nis),
    );
    if (unchecked.length === 0) return;
    for (const s of unchecked) {
      backfilledAccessNisRef.current.add(s.nis);
    }
    void ensureStudentsHaveAccessCodes(data.students).catch((err) => {
      console.error('Failed to backfill student access codes:', err);
    });
  }, [user?.uid, data.students]);

  // Sync draft access codes when students list updates
  useEffect(() => {
    setDraftAccessCodes((prev) => {
      const next: Record<string, string> = {};
      for (const s of data.students) {
        next[s.nis] = s.accessCode || prev[s.nis] || '';
      }
      return next;
    });
  }, [data.students]);

  useEffect(() => {
    if (currentStudent) {
      setNoteDraft(currentStudent.homeroomNote);
    }
  }, [currentStudent]);

  // Selected student's live Firestore subcollections
  useEffect(() => {
    if (!user?.uid || !selectedNis) {
      setData((prev) => ({
        ...prev,
        messages: [],
      }));
      return;
    }

    initialMsgLoadedRef.current = false;
    seenParentMsgIdsRef.current = new Set();

    const unsubGrades = subscribeGrades(
      selectedNis,
      (studentGrades) => {
        setData((prev) => {
          const others = prev.grades.filter((g) => g.nis !== selectedNis);
          return { ...prev, grades: [...others, ...studentGrades] };
        });
      },
      () => {
        void handlePermissionDenied();
      },
    );

    const unsubAtt = subscribeAttendance(
      selectedNis,
      (studentAtt) => {
        setData((prev) => {
          const others = prev.attendance.filter((a) => a.nis !== selectedNis);
          return { ...prev, attendance: [...others, ...studentAtt] };
        });
      },
      () => {
        void handlePermissionDenied();
      },
    );

    const unsubMsgs = subscribeMessages(
      selectedNis,
      (msgs) => {
        setData((prev) => ({ ...prev, messages: msgs }));
        if (!initialMsgLoadedRef.current) {
          initialMsgLoadedRef.current = true;
          for (const m of msgs) seenParentMsgIdsRef.current.add(m.id);
          return;
        }
        const newestParentMsg = msgs.find(
          (m) => m.senderRole === 'parent' && !seenParentMsgIdsRef.current.has(m.id),
        );
        for (const m of msgs) seenParentMsgIdsRef.current.add(m.id);
        if (newestParentMsg) {
          flashSuccess(`Pesan baru masuk dari ${newestParentMsg.senderName}.`);
        }
      },
      () => {
        void handlePermissionDenied();
      },
    );

    return () => {
      unsubGrades();
      unsubAtt();
      unsubMsgs();
    };
  }, [user?.uid, selectedNis, subscriptionNonce, flashSuccess, handlePermissionDenied]);

  const activeClassName = currentStudent?.className ?? data?.students[0]?.className ?? '6';

  const classStudents = useMemo(
    () =>
      (data?.students ?? [])
        .filter((s) => s.className === activeClassName)
        .sort((a, b) => a.name.localeCompare(b.name, 'id')),
    [data?.students, activeClassName],
  );

  // Fetch class-wide attendance for the active bulk date
  useEffect(() => {
    if (!user?.uid || classStudents.length === 0 || !bulkAttDate) return;
    let active = true;
    fetchClassAttendanceForDate(classStudents, bulkAttDate)
      .then((byNis) => {
        if (!active) return;
        setData((prev) => {
          const otherDates = prev.attendance.filter((a) => a.date !== bulkAttDate);
          return { ...prev, attendance: [...otherDates, ...Object.values(byNis)] };
        });
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('Missing or insufficient permissions') || msg.includes('permission-denied')) {
          void handlePermissionDenied();
        } else {
          console.error('Failed to fetch class attendance:', err);
        }
      });
    return () => {
      active = false;
    };
  }, [user?.uid, classStudents, bulkAttDate, subscriptionNonce, handlePermissionDenied]);

  // Fetch all class grades for ASAS bulk view and publication counts
  useEffect(() => {
    if (!user?.uid || classStudents.length === 0) return;
    let active = true;
    fetchAllClassGrades(classStudents)
      .then((allGrades) => {
        if (!active) return;
        setData((prev) => ({ ...prev, grades: allGrades }));
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('Missing or insufficient permissions') || msg.includes('permission-denied')) {
          void handlePermissionDenied();
        } else {
          console.error('Failed to fetch class grades:', err);
        }
      });
    return () => {
      active = false;
    };
  }, [user?.uid, classStudents, subscriptionNonce, handlePermissionDenied]);

  // Sync bulk attendance rows when date, class students, or saved attendance change
  const syncBulkAttendanceFromSaved = useCallback(() => {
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
  }, [data.attendance, classStudents, bulkAttDate]);

  useEffect(() => {
    syncBulkAttendanceFromSaved();
  }, [syncBulkAttendanceFromSaved]);

  // Sync bulk ASAS rows when subject, saved grades, or uploaded template draft change
  const syncBulkAsasFromSaved = useCallback(() => {
    const nextRows: Record<string, BulkAsasRow> = {};
    for (const s of classStudents) {
      const uploaded = uploadedClassScores?.byNis[s.nis]?.[bulkAsasSubject];
      const existing = data.grades.find(
        (g) => g.nis === s.nis && normalizeAsasSubject(g.subject) === bulkAsasSubject,
      );
      if (uploaded) {
        nextRows[s.nis] = {
          nis: s.nis,
          selected: true,
          score: uploaded.score,
          description: uploaded.description ?? existing?.description ?? '',
        };
      } else if (existing) {
        nextRows[s.nis] = {
          nis: s.nis,
          selected: true,
          score: existing.finalScore,
          description: existing.description,
        };
      } else {
        nextRows[s.nis] = {
          nis: s.nis,
          selected: true,
          score: 85,
          description: '',
        };
      }
    }
    setBulkAsasRows(nextRows);
  }, [data.grades, classStudents, bulkAsasSubject, uploadedClassScores]);

  useEffect(() => {
    syncBulkAsasFromSaved();
  }, [syncBulkAsasFromSaved]);

  const studentGrades = useMemo(
    () =>
      (data?.grades ?? [])
        .filter((g) => g.nis === selectedNis)
        .sort((a, b) => a.subject.localeCompare(b.subject, 'id')),
    [data?.grades, selectedNis],
  );

  // Sync 10-subject per-student ASAS rows when selected student or their grades change
  useEffect(() => {
    const slots = mapGradesToAsasSlots(studentGrades);
    const next = {} as Record<AsasSubjectCode, StudentAsasRow>;
    for (const { def, grade } of slots) {
      next[def.code] = {
        score: grade ? String(grade.finalScore) : '',
        kkm: grade?.kkm ?? def.defaultKkm,
        description: grade?.description ?? '',
      };
    }
    setStudentAsasRows(next);
    setStudentUploadNotice(null);
  }, [selectedNis, studentGrades]);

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

  const selectedBulkAsasCount = useMemo(
    () => classStudents.filter((s) => bulkAsasRows[s.nis]?.selected).length,
    [classStudents, bulkAsasRows],
  );

  const studentAsasSummary = useMemo(() => {
    const filledScores: number[] = [];
    for (const def of ASAS_SUBJECTS) {
      const raw = studentAsasRows[def.code]?.score.trim() ?? '';
      if (!raw) continue;
      const num = Number(raw);
      if (!Number.isNaN(num)) {
        filledScores.push(Math.max(0, Math.min(100, Math.round(num))));
      }
    }
    const avg =
      filledScores.length > 0
        ? (filledScores.reduce((a, b) => a + b, 0) / filledScores.length).toFixed(1)
        : '-';
    return { filledCount: filledScores.length, avg };
  }, [studentAsasRows]);

  const publishedRaporCount = useMemo(
    () => classStudents.filter((s) => s.raporPublished).length,
    [classStudents],
  );

  async function handleSeedSampleData() {
    setSeedingSample(true);
    setErrorBanner(null);
    try {
      const seeded = await seedInitialSchoolData(user.uid);
      if (seeded) {
        flashSuccess(
          'Data contoh ASAS Semester Ganjil Kelas 6 SDN 2 Barukan (3 siswa, 10 mapel ASAS, jadwal, absensi) berhasil dimuat ke Firestore.',
        );
      } else {
        flashSuccess('Data contoh sudah pernah dimuat sebelumnya.');
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Gagal memuat data contoh ke Firestore.',
      );
    } finally {
      setSeedingSample(false);
    }
  }

  async function handleSaveBulkAsas(e: React.FormEvent) {
    e.preventDefault();
    if (!bulkAsasTeacher.trim()) {
      setErrorBanner('Isi nama guru pengampu terlebih dahulu.');
      return;
    }

    const entries = classStudents
      .filter((s) => bulkAsasRows[s.nis]?.selected)
      .map((s) => {
        const row = bulkAsasRows[s.nis];
        return {
          nis: s.nis,
          score: row.score,
          description: row.description.trim() || undefined,
        };
      });

    if (entries.length === 0) {
      setErrorBanner('Pilih minimal satu siswa untuk disimpan nilai ASAS-nya.');
      return;
    }

    setSavingBulkAsas(true);
    setErrorBanner(null);
    try {
      const studentsByNis = new Map(classStudents.map((s) => [s.nis, s]));
      const count = await saveBulkAsasSubjectScores({
        subject: bulkAsasSubject,
        teacherName: bulkAsasTeacher.trim(),
        kkm: bulkAsasKkm,
        defaultDescription: bulkAsasDefaultDesc.trim(),
        publishToParents: bulkAsasPublish,
        studentsByNis,
        entries,
      });

      const allGrades = await fetchAllClassGrades(classStudents);
      setData((prev) => ({ ...prev, grades: allGrades }));
      if (uploadedClassScores?.kind === 'per-subject') {
        setUploadedClassScores(null);
      }

      flashSuccess(
        bulkAsasPublish
          ? `Nilai ASAS ${bulkAsasSubject} untuk ${count} siswa tersimpan & langsung tampil di akun orang tua.`
          : `Nilai ASAS ${bulkAsasSubject} untuk ${count} siswa tersimpan sebagai draf.`,
      );
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Gagal menyimpan nilai ASAS per mapel.',
      );
    } finally {
      setSavingBulkAsas(false);
    }
  }

  async function processBulkTemplateFile(file: File) {
    if (classStudents.length === 0) {
      setErrorBanner('Belum ada daftar siswa di kelas untuk dicocokkan dengan file upload.');
      return;
    }

    setUploadingTemplate(true);
    setErrorBanner(null);
    try {
      const parsed = await parseAsasUploadFile({
        file,
        students: classStudents,
        preferredMode: 'class',
        targetStudent: currentStudent,
      });

      if (parsed.kind === 'per-subject') {
        if (parsed.entries.length === 0) {
          setErrorBanner(
            `Tidak ada baris nilai valid yang cocok dengan daftar siswa Kelas ${activeClassName}. Pastikan kolom NIS atau Nama Siswa sesuai template.`,
          );
          return;
        }
        const targetSubj = parsed.detectedSubject ?? bulkAsasSubject;
        const byNis: Record<
          string,
          Partial<Record<AsasSubjectCode, { score: number; description?: string }>>
        > = {};
        for (const row of parsed.entries) {
          byNis[row.nis] = {
            [targetSubj]: { score: row.score, description: row.description },
          };
        }
        setUploadedClassScores({
          fileName: parsed.fileName,
          kind: 'per-subject',
          detectedSubjects: [targetSubj],
          byNis,
          matchedCount: parsed.entries.length,
          unmatchedNames: parsed.unmatchedNames,
          invalidValues: parsed.invalidValues,
        });
        if (targetSubj !== bulkAsasSubject) {
          setBulkAsasSubject(targetSubj);
        }
        flashSuccess(
          `${parsed.entries.length} nilai ASAS ${targetSubj} otomatis terisi ke formulir dari "${parsed.fileName}".`,
        );
        return;
      }

      if (parsed.kind === 'matrix') {
        if (parsed.entries.length === 0) {
          setErrorBanner(
            `Tidak ada nilai siswa yang cocok pada file 10 mapel "${parsed.fileName}".`,
          );
          return;
        }
        const byNis: Record<
          string,
          Partial<Record<AsasSubjectCode, { score: number; description?: string }>>
        > = {};
        for (const row of parsed.entries) {
          const mapForStudent: Partial<
            Record<AsasSubjectCode, { score: number; description?: string }>
          > = {};
          for (const subj of parsed.detectedSubjects) {
            const val = row.scores[subj];
            if (typeof val === 'number') {
              mapForStudent[subj] = { score: val };
            }
          }
          byNis[row.nis] = mapForStudent;
        }
        setUploadedClassScores({
          fileName: parsed.fileName,
          kind: 'matrix',
          detectedSubjects: parsed.detectedSubjects,
          byNis,
          matchedCount: parsed.entries.length,
          unmatchedNames: parsed.unmatchedNames,
          invalidValues: parsed.invalidValues,
        });
        if (
          parsed.detectedSubjects.length > 0 &&
          !parsed.detectedSubjects.includes(bulkAsasSubject)
        ) {
          setBulkAsasSubject(parsed.detectedSubjects[0]);
        }
        flashSuccess(
          `${parsed.entries.length} siswa (${parsed.detectedSubjects.length} mapel ASAS) terisi otomatis dari "${parsed.fileName}".`,
        );
        return;
      }

      // If teacher uploaded a per-student file while on class view
      if (parsed.kind === 'per-student' && currentStudent) {
        if (parsed.entries.length === 0) {
          setErrorBanner('Tidak ada nilai valid ditemukan pada berkas tersebut.');
          return;
        }
        const byNis: Record<
          string,
          Partial<Record<AsasSubjectCode, { score: number; description?: string }>>
        > = { [currentStudent.nis]: {} };
        const detectedSubjects: AsasSubjectCode[] = [];
        for (const entry of parsed.entries) {
          byNis[currentStudent.nis][entry.subject] = {
            score: entry.score,
            description: entry.description,
          };
          detectedSubjects.push(entry.subject);
        }
        setUploadedClassScores({
          fileName: parsed.fileName,
          kind: 'matrix',
          detectedSubjects,
          byNis,
          matchedCount: 1,
          unmatchedNames: [],
          invalidValues: parsed.invalidValues,
        });
        if (!detectedSubjects.includes(bulkAsasSubject) && detectedSubjects[0]) {
          setBulkAsasSubject(detectedSubjects[0]);
        }
        flashSuccess(
          `${parsed.entries.length} nilai ASAS milik ${currentStudent.name} otomatis terisi dari "${parsed.fileName}".`,
        );
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Gagal membaca file nilai yang diupload.',
      );
    } finally {
      setUploadingTemplate(false);
    }
  }

  async function handleSaveUploadedMatrix() {
    if (!uploadedClassScores) return;
    setSavingMatrixAsas(true);
    setErrorBanner(null);
    try {
      const studentsByNis = new Map(classStudents.map((s) => [s.nis, s]));
      const entries = Object.entries(uploadedClassScores.byNis).map(([nis, subjMap]) => ({
        nis,
        scores: Object.entries(subjMap)
          .filter(([, v]) => Boolean(v))
          .map(([subject, v]) => ({ subject, score: v!.score })),
      }));

      const { studentCount, gradeCount } = await saveBulkAsasMatrixScores({
        teacherName: bulkAsasTeacher.trim(),
        kkmBySubject,
        publishToParents: bulkAsasPublish,
        studentsByNis,
        entries,
      });

      const allGrades = await fetchAllClassGrades(classStudents);
      setData((prev) => ({ ...prev, grades: allGrades }));
      setUploadedClassScores(null);

      flashSuccess(
        bulkAsasPublish
          ? `${gradeCount} nilai ASAS (${studentCount} siswa) tersimpan & langsung dipublikasikan ke akun orang tua.`
          : `${gradeCount} nilai ASAS (${studentCount} siswa) tersimpan sebagai draf.`,
      );
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Gagal menyimpan seluruh nilai ASAS dari file.',
      );
    } finally {
      setSavingMatrixAsas(false);
    }
  }

  async function processStudentTemplateFile(file: File) {
    if (!currentStudent) return;
    setUploadingTemplate(true);
    setErrorBanner(null);
    try {
      const parsed = await parseAsasUploadFile({
        file,
        students: classStudents,
        preferredMode: 'student',
        targetStudent: currentStudent,
      });

      if (parsed.kind === 'per-student') {
        if (parsed.entries.length === 0) {
          setErrorBanner(
            `Tidak ada nilai mapel ASAS yang cocok pada berkas "${parsed.fileName}".`,
          );
          return;
        }
        setStudentAsasRows((prev) => {
          const next = { ...prev };
          for (const entry of parsed.entries) {
            next[entry.subject] = {
              score: String(entry.score),
              kkm:
                entry.kkm ??
                next[entry.subject]?.kkm ??
                getDefaultKkmForSubject(entry.subject),
              description: entry.description ?? next[entry.subject]?.description ?? '',
            };
          }
          return next;
        });
        setStudentUploadNotice({
          fileName: parsed.fileName,
          filledCount: parsed.entries.length,
          unmatchedSubjects: parsed.unmatchedSubjects,
          invalidValues: parsed.invalidValues,
        });
        flashSuccess(
          `${parsed.entries.length} nilai ASAS untuk ${currentStudent.name} otomatis terisi dari "${parsed.fileName}".`,
        );
        return;
      }

      if (parsed.kind === 'per-subject') {
        const matched = parsed.entries.find((e) => e.nis === currentStudent.nis);
        const subj = parsed.detectedSubject;
        if (!matched || !subj) {
          setErrorBanner(
            `File tidak memuat baris untuk ${currentStudent.name} atau kolom mata pelajaran tidak dikenali. Gunakan "Template 10 Mapel Siswa".`,
          );
          return;
        }
        setStudentAsasRows((prev) => ({
          ...prev,
          [subj]: {
            score: String(matched.score),
            kkm: prev[subj]?.kkm ?? getDefaultKkmForSubject(subj),
            description: matched.description ?? prev[subj]?.description ?? '',
          },
        }));
        setStudentUploadNotice({
          fileName: parsed.fileName,
          filledCount: 1,
          unmatchedSubjects: [],
          invalidValues: parsed.invalidValues,
        });
        flashSuccess(
          `Nilai ASAS ${subj} milik ${currentStudent.name} terisi otomatis (${matched.score}).`,
        );
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Gagal membaca file nilai siswa.',
      );
    } finally {
      setUploadingTemplate(false);
    }
  }

  async function handleSaveStudentAllAsas(e: React.FormEvent) {
    e.preventDefault();
    if (!currentStudent) return;

    const entries: Array<{
      subject: string;
      score: number;
      kkm: number;
      description?: string;
    }> = [];
    for (const def of ASAS_SUBJECTS) {
      const row = studentAsasRows[def.code];
      const rawScore = row?.score.trim() ?? '';
      if (!rawScore) continue;
      const numeric = Number(rawScore);
      if (Number.isNaN(numeric) || numeric < 0 || numeric > 100) {
        setErrorBanner(`Nilai ASAS ${def.code} harus berupa angka 0–100.`);
        return;
      }
      const subjectKkm = Math.max(
        0,
        Math.min(100, Math.round(Number(row.kkm ?? def.defaultKkm))),
      );
      entries.push({
        subject: def.code,
        score: Math.round(numeric),
        kkm: subjectKkm,
        description: row.description.trim() || undefined,
      });
    }

    if (entries.length === 0) {
      setErrorBanner('Isi minimal satu nilai mata pelajaran ASAS untuk disimpan.');
      return;
    }

    setSavingStudentAsas(true);
    setErrorBanner(null);
    try {
      const count = await saveStudentAllAsasScores({
        student: currentStudent,
        teacherName: studentAsasTeacher.trim() || currentStudent.homeroomTeacher,
        publishToParents: studentAsasPublish,
        entries,
      });

      const allGrades = await fetchAllClassGrades(classStudents);
      setData((prev) => ({ ...prev, grades: allGrades }));

      flashSuccess(
        studentAsasPublish
          ? `${count} nilai ASAS Semester Ganjil milik ${currentStudent.name} tersimpan & dipublikasikan ke orang tua.`
          : `${count} nilai ASAS milik ${currentStudent.name} tersimpan sebagai draf.`,
      );
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Gagal menyimpan nilai ASAS siswa.',
      );
    } finally {
      setSavingStudentAsas(false);
    }
  }

  async function handleDeleteGrade(id: string) {
    if (!selectedNis) return;
    try {
      await deleteSubjectGrade(selectedNis, id);
      const allGrades = await fetchAllClassGrades(classStudents);
      setData((prev) => ({ ...prev, grades: allGrades }));
      flashSuccess('Nilai ASAS mata pelajaran tersebut dihapus.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Gagal menghapus nilai ASAS.');
    }
  }

  async function handleToggleStudentRaporPublish(nis: string, published: boolean) {
    const target = data.students.find((s) => s.nis === nis);
    if (!target) return;
    setPublishingRaporNis(nis);
    setErrorBanner(null);
    try {
      await toggleStudentRaporPublish(target, published);
      flashSuccess(
        published
          ? `Hasil ASAS ${target.name} berhasil dipublikasikan ke orang tua.`
          : `Publikasi hasil ASAS ${target.name} ditarik kembali ke status draf.`,
      );
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Gagal mengubah status publikasi hasil ASAS.',
      );
    } finally {
      setPublishingRaporNis(null);
    }
  }

  async function handleBulkRaporPublish(published: boolean) {
    setPublishingBulkRapor(true);
    setErrorBanner(null);
    try {
      const updatedCount = await bulkToggleRaporPublish(classStudents, published);
      flashSuccess(
        published
          ? `Hasil ASAS ${updatedCount} siswa Kelas ${activeClassName} dipublikasikan serentak ke orang tua.`
          : `Publikasi hasil ASAS ${updatedCount} siswa Kelas ${activeClassName} ditarik ke status draf.`,
      );
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Gagal memperbarui publikasi hasil ASAS massal.',
      );
    } finally {
      setPublishingBulkRapor(false);
    }
  }

  async function handleSaveAttendance(e: React.FormEvent) {
    e.preventDefault();
    if (!currentStudent) return;
    setErrorBanner(null);

    try {
      await saveSingleAttendance({
        student: currentStudent,
        date: attForm.date,
        status: attForm.status,
        note: attForm.note,
      });
      flashSuccess(
        `Absensi tanggal ${attForm.date} (${attForm.status}) tercatat & notifikasi dikirim ke orang tua.`,
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Gagal mencatat absensi.');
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

      const studentsByNis = new Map(classStudents.map((s) => [s.nis, s]));
      const count = await saveBulkAttendance({
        date: bulkAttDate,
        studentsByNis,
        entries,
      });

      const refreshed = await fetchClassAttendanceForDate(classStudents, bulkAttDate);
      setData((prev) => {
        const otherDates = prev.attendance.filter((a) => a.date !== bulkAttDate);
        return { ...prev, attendance: [...otherDates, ...Object.values(refreshed)] };
      });

      flashSuccess(
        `Absensi harian massal tanggal ${bulkAttDate} (${count} siswa) tersimpan & otomatis terintegrasi ke akun orang tua.`,
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Gagal menyimpan absensi massal.');
    } finally {
      setSavingBulkAtt(false);
    }
  }

  async function handleSaveNote(e: React.FormEvent) {
    e.preventDefault();
    if (!currentStudent) return;
    try {
      await saveHomeroomNote(currentStudent, noteDraft);
      flashSuccess('Catatan wali kelas disimpan & diberitahukan ke orang tua.');
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Gagal memperbarui catatan wali kelas.',
      );
    }
  }

  async function handleAddSchedule(e: React.FormEvent) {
    e.preventDefault();
    if (!currentStudent || !schedForm.subject.trim()) return;
    try {
      await addScheduleSlot({
        className: currentStudent.className,
        ...schedForm,
      });
      setSchedForm((prev) => ({ ...prev, subject: '' }));
      flashSuccess('Jadwal pelajaran baru berhasil ditambahkan.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Gagal menambah jadwal.');
    }
  }

  async function handleDeleteSchedule(id: string) {
    try {
      await deleteScheduleSlot(id);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Gagal menghapus jadwal.');
    }
  }

  async function handleSendReply(e: React.FormEvent) {
    e.preventDefault();
    if (!currentStudent || !replyContent.trim()) return;
    try {
      await sendTeacherReply({
        student: currentStudent,
        senderUid: user.uid,
        category: replyCategory,
        content: replyContent.trim(),
      });
      setReplyContent('');
      flashSuccess('Balasan terkirim secara real-time ke orang tua.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Gagal mengirim balasan.');
    }
  }

  function openAddStudentModal() {
    const used = new Set(
      data.students.map((s) => normalizeAccessCode(s.accessCode)).filter(Boolean),
    );
    setNewStudent({
      nis: '',
      name: '',
      birthDate: '',
      className: activeClassName || '6',
      parentName: '',
      homeroomTeacher: data.schoolSettings.homeroomTeacher || DEFAULT_HOMEROOM_TEACHER,
      accessCode: generateUniqueAccessCode(used),
    });
    setShowAddStudent(true);
  }

  async function handleCreateStudent(e: React.FormEvent) {
    e.preventDefault();
    setErrorBanner(null);
    try {
      const created = await createStudentRecord({
        ...newStudent,
        schoolSettings: data.schoolSettings,
        existingStudents: data.students,
      });
      setSelectedNis(created.nis);
      setShowAddStudent(false);
      setNewStudent({
        nis: '',
        name: '',
        birthDate: '',
        className: '6',
        parentName: '',
        homeroomTeacher: data.schoolSettings.homeroomTeacher || DEFAULT_HOMEROOM_TEACHER,
        accessCode: '',
      });
      flashSuccess(
        `Siswa ${created.name} (NIS ${created.nis}) berhasil didaftarkan · Kode Unik Login: ${created.accessCode}`,
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Gagal menambah siswa.');
    }
  }

  function openStudentImportModal() {
    setStudentImportError(null);
    setShowStudentImportModal(true);
  }

  async function processStudentImportFile(file: File) {
    setParsingStudentFile(true);
    setStudentImportError(null);
    try {
      const result = await parseStudentImportFile({
        file,
        defaultClassName: activeClassName || '6',
      });
      const existingNisSet = new Set(
        data.students.map((s) => s.nis.trim().toLowerCase()),
      );
      const usedCodes = new Set(
        data.students.map((s) => normalizeAccessCode(s.accessCode)).filter(Boolean),
      );
      const seenNisInFile = new Set<string>();

      const enriched = result.rows.map((row) => {
        const nisKey = row.nis.trim().toLowerCase();
        const isExistingDup = existingNisSet.has(nisKey);
        const isFileDup = nisKey ? seenNisInFile.has(nisKey) : false;
        if (nisKey) seenNisInFile.add(nisKey);

        let code = row.accessCode ? normalizeAccessCode(row.accessCode) : '';
        if (!code) {
          code = generateUniqueAccessCode(usedCodes);
        }
        usedCodes.add(code);

        const nextWarnings = [...row.warnings];
        if (isExistingDup) {
          nextWarnings.push('NIS sudah terdaftar di kelas');
        } else if (isFileDup) {
          nextWarnings.push('NIS duplikat di dalam file');
        }

        return {
          ...row,
          accessCode: code,
          selected: row.selected && !isExistingDup && !isFileDup,
          warnings: nextWarnings,
        };
      });

      setStudentImportFileName(result.fileName);
      setStudentImportRows(enriched);
    } catch (err) {
      setStudentImportError(
        err instanceof Error ? err.message : 'Gagal membaca file template siswa.',
      );
    } finally {
      setParsingStudentFile(false);
    }
  }

  async function handleSaveBulkStudents(e: React.FormEvent) {
    e.preventDefault();
    const chosen = studentImportRows.filter((r) => r.selected);
    if (chosen.length === 0) {
      setStudentImportError('Pilih minimal 1 baris siswa yang valid untuk disimpan.');
      return;
    }

    setSavingBulkStudents(true);
    setStudentImportError(null);
    setErrorBanner(null);

    try {
      const result = await createStudentsBulk({
        rows: chosen.map((r) => ({
          nis: r.nis,
          name: r.name,
          birthDate: r.birthDate,
          className: r.className,
          parentName: r.parentName,
          accessCode: r.accessCode,
        })),
        schoolSettings: data.schoolSettings,
        existingStudents: data.students,
        homeroomTeacher:
          data.schoolSettings.homeroomTeacher || DEFAULT_HOMEROOM_TEACHER,
      });

      if (result.created.length > 0) {
        setSelectedNis(result.created[0].nis);
      }

      setShowStudentImportModal(false);
      setStudentImportRows([]);
      setStudentImportFileName(null);

      const skippedMsg =
        result.skippedNis.length > 0
          ? ` (${result.skippedNis.length} NIS duplikat dilewati)`
          : '';
      flashSuccess(
        `${result.created.length} siswa berhasil diimpor dari template beserta Kode Unik login otomatis${skippedMsg}.`,
      );
    } catch (err) {
      setStudentImportError(
        err instanceof Error ? err.message : 'Gagal menyimpan data siswa secara massal.',
      );
    } finally {
      setSavingBulkStudents(false);
    }
  }

  async function handleSaveStudentAccessCode(student: StudentRecord, customCode?: string) {
    setBusyAccessNis(student.nis);
    setErrorBanner(null);
    try {
      const savedCode = await updateStudentAccessCode({
        student,
        nextAccessCode: customCode,
        existingStudents: data.students,
      });
      setDraftAccessCodes((prev) => ({ ...prev, [student.nis]: savedCode }));
      flashSuccess(
        `Kode unik login untuk ${student.name} (NIS ${student.nis}) diperbarui menjadi ${savedCode}.`,
      );
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Gagal memperbarui kode unik siswa.',
      );
    } finally {
      setBusyAccessNis(null);
    }
  }

  async function handleCopyParentLoginInfo(student: StudentRecord) {
    const appOrigin =
      typeof window !== 'undefined' ? window.location.origin : 'Portal RaporKu';
    const text = [
      `Yth. ${student.parentName},`,
      `Berikut akses login Portal Hasil ASAS ${student.schoolName}:`,
      `Link Aplikasi: ${appOrigin}`,
      `Nama Siswa: ${student.name} (Kelas ${student.className})`,
      `NIS: ${student.nis}`,
      `Kode Unik / Password: ${student.accessCode || '(belum diatur)'}`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      setCopiedLoginNis(student.nis);
      window.setTimeout(() => {
        setCopiedLoginNis((cur) => (cur === student.nis ? null : cur));
      }, 2500);
      flashSuccess(`Info login orang tua ${student.name} tersalin ke clipboard.`);
    } catch {
      setErrorBanner('Browser tidak mengizinkan salin otomatis. Salin kode secara manual.');
    }
  }

  async function handleDeleteStudent(nisToDelete: string) {
    const target = data.students.find((s) => s.nis === nisToDelete);
    if (!target) return;
    setErrorBanner(null);
    try {
      await deleteStudentRecord(target);
      setConfirmDeleteNis(null);
      flashSuccess('Data siswa dihapus dari daftar kelas.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Gagal menghapus data siswa.');
    }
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

      const idToken = await user.getIdToken();
      const res = await fetch('/api/teacher/school-image', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ dataUrl }),
      });
      const result = await res.json();
      if (!res.ok || typeof result.heroImageUrl !== 'string') {
        setErrorBanner(result.error || 'Gagal mengunggah gambar.');
        return;
      }

      await updateSchoolSettings(
        {
          ...data.schoolSettings,
          heroImageUrl: result.heroImageUrl,
        },
        data.students,
      );
      flashSuccess('Gambar halaman utama berhasil diperbarui.');
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Terjadi kesalahan saat mengunggah gambar.',
      );
    } finally {
      setUploadingImage(false);
    }
  }

  async function handleSaveSchoolSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!schoolNameDraft.trim() || !academicYearDraft.trim() || !homeroomTeacherDraft.trim()) {
      return;
    }
    setErrorBanner(null);
    try {
      const nextSettings: SchoolSettings = {
        ...data.schoolSettings,
        schoolName: schoolNameDraft.trim(),
        academicYear: academicYearDraft.trim(),
        homeroomTeacher: homeroomTeacherDraft.trim(),
      };
      await updateSchoolSettings(nextSettings, data.students);
      flashSuccess(
        `Identitas ${nextSettings.schoolName}, wali kelas ${nextSettings.homeroomTeacher}, dan Tahun Pelajaran ${nextSettings.academicYear} disimpan.`,
      );
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Gagal menyimpan pengaturan sekolah.',
      );
    }
  }

  async function handleSaveLatestInfo(e: React.FormEvent) {
    e.preventDefault();
    const cleanText = latestInfoDraft.trim();
    if (latestInfoActiveDraft && !cleanText) {
      setErrorBanner('Isi teks Info Terbaru terlebih dahulu sebelum mengaktifkan tampilan.');
      return;
    }

    setSavingLatestInfo(true);
    setErrorBanner(null);
    try {
      await updateLatestSchoolInfo({
        latestInfo: cleanText,
        latestInfoLabel: latestInfoLabelDraft.trim() || DEFAULT_LATEST_INFO_LABEL,
        latestInfoActive: latestInfoActiveDraft && cleanText.length > 0,
        latestInfoSpeed: latestInfoSpeedDraft,
        latestInfoPauseOnHover: latestInfoPauseOnHoverDraft,
        currentSettings: data.schoolSettings,
      });
      setShowLatestInfoModal(false);
      flashSuccess(
        latestInfoActiveDraft && cleanText
          ? 'Info Terbaru (running text) berhasil disimpan dan langsung tampil untuk orang tua.'
          : 'Tampilan Info Terbaru (running text) dinonaktifkan.',
      );
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Gagal menyimpan Info Terbaru.',
      );
    } finally {
      setSavingLatestInfo(false);
    }
  }

  async function handleSaveTeacherPassword(e: React.FormEvent) {
    e.preventDefault();
    setTeacherPwdError(null);
    setTeacherPwdNotice(null);

    if (!user.email) {
      setTeacherPwdError('Email akun wali kelas tidak ditemukan.');
      return;
    }
    if (teacherPwdDraft.length < 6) {
      setTeacherPwdError('Password minimal 6 karakter.');
      return;
    }
    if (teacherPwdDraft !== teacherPwdConfirm) {
      setTeacherPwdError('Konfirmasi password tidak cocok.');
      return;
    }

    setSavingTeacherPwd(true);
    const hasPasswordProvider = user.providerData.some((p) => p.providerId === 'password');
    const hasGoogleProvider = user.providerData.some((p) => p.providerId === 'google.com');

    try {
      if (hasPasswordProvider) {
        try {
          await updatePassword(user, teacherPwdDraft);
        } catch (innerErr) {
          const code = (innerErr as { code?: string })?.code ?? '';
          if (code === 'auth/requires-recent-login' && hasGoogleProvider) {
            await reauthenticateWithPopup(user, googleProvider);
            await updatePassword(user, teacherPwdDraft);
          } else {
            throw innerErr;
          }
        }
      } else {
        const cred = EmailAuthProvider.credential(user.email, teacherPwdDraft);
        try {
          await linkWithCredential(user, cred);
        } catch (innerErr) {
          const code = (innerErr as { code?: string })?.code ?? '';
          if (code === 'auth/requires-recent-login' && hasGoogleProvider) {
            await reauthenticateWithPopup(user, googleProvider);
            await linkWithCredential(user, cred);
          } else if (code === 'auth/provider-already-linked') {
            await updatePassword(user, teacherPwdDraft);
          } else {
            throw innerErr;
          }
        }
      }

      await user.getIdToken(true);
      setTeacherPwdDraft('');
      setTeacherPwdConfirm('');
      const okMsg = `Password login untuk ${user.email} berhasil disimpan. Sekarang Anda dapat masuk memakai Username/Email & Password.`;
      setTeacherPwdNotice(okMsg);
      flashSuccess(okMsg);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/operation-not-allowed') {
        setTeacherPwdError(
          'Penyedia login Email/Password belum diaktifkan di Firebase Console (Authentication → Sign-in method → Email/Password → Enable).',
        );
      } else if (code === 'auth/requires-recent-login') {
        setTeacherPwdError(
          'Sesi login sudah terlalu lama. Silakan keluar lalu login kembali sebelum mengubah password.',
        );
      } else if (code === 'auth/weak-password') {
        setTeacherPwdError('Password terlalu lemah (minimal 6 karakter).');
      } else {
        setTeacherPwdError('Gagal menyimpan password login wali kelas.');
      }
    } finally {
      setSavingTeacherPwd(false);
    }
  }

  async function handleResetHeroImage() {
    setErrorBanner(null);
    try {
      await updateSchoolSettings(
        {
          ...data.schoolSettings,
          heroImageUrl: DEFAULT_HERO_IMAGE_URL,
        },
        data.students,
      );
      flashSuccess('Gambar halaman utama dikembalikan ke gambar bawaan.');
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Gagal mengembalikan gambar bawaan.',
      );
    }
  }

  if (loading) {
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
                ['grades', 'Nilai ASAS'],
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
              ['grades', 'Nilai ASAS'],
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
              <span className="text-xs text-slate-500 inline-flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>
                  · Wali Kelas:{' '}
                  <strong className="font-medium text-slate-800">
                    {currentStudent.homeroomTeacher}
                  </strong>{' '}
                  · Orang Tua: {currentStudent.parentName} · Lahir{' '}
                  <span className="font-mono tabular-nums">{currentStudent.birthDate}</span>
                </span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="inline-flex items-center gap-1.5 text-slate-700">
                  <span>Kode Unik:</span>
                  <strong className="font-mono tracking-wider text-slate-900">
                    {currentStudent.accessCode || 'Membuat...'}
                  </strong>
                  {currentStudent.accessCode && (
                    <button
                      type="button"
                      onClick={() => handleCopyParentLoginInfo(currentStudent)}
                      title="Salin NIS dan kode unik untuk dibagikan ke orang tua"
                      className="text-blue-700 hover:text-blue-800 inline-flex items-center gap-1 font-medium"
                    >
                      {copiedLoginNis === currentStudent.nis ? (
                        <Check className="w-3.5 h-3.5 text-emerald-700" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
            <button
              type="button"
              onClick={() => {
                setLatestInfoDraft(data.schoolSettings.latestInfo);
                setLatestInfoLabelDraft(
                  data.schoolSettings.latestInfoLabel || DEFAULT_LATEST_INFO_LABEL,
                );
                setLatestInfoActiveDraft(data.schoolSettings.latestInfoActive);
                setLatestInfoSpeedDraft(
                  data.schoolSettings.latestInfoSpeed || DEFAULT_LATEST_INFO_SPEED,
                );
                setLatestInfoPauseOnHoverDraft(
                  typeof data.schoolSettings.latestInfoPauseOnHover === 'boolean'
                    ? data.schoolSettings.latestInfoPauseOnHover
                    : DEFAULT_LATEST_INFO_PAUSE_ON_HOVER,
                );
                setShowLatestInfoModal(true);
              }}
              className="px-3 py-1.5 text-xs font-semibold text-slate-950 bg-amber-300 hover:bg-amber-400 border border-amber-400 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Megaphone className="w-3.5 h-3.5 text-red-700" />
              <span>Info Terbaru</span>
            </button>

            {data.students.length > 0 && (
              <button
                type="button"
                onClick={() => setShowAccessCodesModal(true)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <KeyRound className="w-3.5 h-3.5 text-slate-600" />
                <span>Kelola Kode Login</span>
              </button>
            )}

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
              onClick={openStudentImportModal}
              className="px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Input Siswa (Template)</span>
            </button>

            <button
              type="button"
              disabled={data.students.length >= (data.maxStudentsPerClass || 35)}
              onClick={openAddStudentModal}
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

        {data.students.length === 0 && activeTab !== 'settings' && (
          <section className="bg-white border border-slate-200 rounded-2xl p-8 text-center max-w-2xl mx-auto space-y-4">
            <div className="mx-auto w-11 h-11 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center">
              <Database className="w-5 h-5" />
            </div>
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Database Firestore Kelas 6 Masih Kosong
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed max-w-lg mx-auto">
              Anda sudah terhubung ke Firebase Firestore. Tambahkan siswa pertama secara manual atau muat data contoh SDN 2 Barukan Kelas 6 (Aisyah, Bima, Nadia) untuk langsung mencoba fitur bersama orang tua.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                disabled={seedingSample}
                onClick={handleSeedSampleData}
                className="px-4 py-2.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors inline-flex items-center gap-1.5"
              >
                <Database className="w-3.5 h-3.5" />
                <span>
                  {seedingSample ? 'Memuat Data Contoh...' : 'Muat Data Contoh Kelas 6'}
                </span>
              </button>
              <button
                type="button"
                onClick={openStudentImportModal}
                className="px-4 py-2.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors inline-flex items-center gap-1.5"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Import Siswa dari Template</span>
              </button>
              <button
                type="button"
                onClick={openAddStudentModal}
                className="px-4 py-2.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors inline-flex items-center gap-1.5"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Tambah Siswa Pertama</span>
              </button>
            </div>
          </section>
        )}

        {/* TAB 1: INPUT & PUBLIKASI HASIL ASAS SEMESTER GANJIL */}
        {activeTab === 'grades' && currentStudent && (
          <div className="space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div className="inline-flex flex-wrap items-center p-1 bg-slate-200/70 rounded-lg self-start gap-1">
                <button
                  type="button"
                  onClick={() => setGradeMode('asas-bulk')}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    gradeMode === 'asas-bulk'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Input ASAS per Mapel (Kelas)
                </button>
                <button
                  type="button"
                  onClick={() => setGradeMode('asas-student')}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    gradeMode === 'asas-student'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Input 10 Mapel ASAS (Per Siswa)
                </button>
                <button
                  type="button"
                  onClick={() => setGradeMode('asas-publish')}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    gradeMode === 'asas-publish'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Publikasi Hasil ASAS
                </button>
              </div>
              <span className="text-xs text-slate-500">
                {gradeMode === 'asas-bulk'
                  ? `Pengisian nilai ASAS per mata pelajaran untuk ${classStudents.length} siswa Kelas ${activeClassName}.`
                  : gradeMode === 'asas-student'
                  ? `10 mata pelajaran ASAS Semester Ganjil milik ${currentStudent.name} (Terisi ${studentAsasSummary.filledCount}/10).`
                  : `Hasil ASAS terbit ke orang tua: ${publishedRaporCount} / ${classStudents.length} siswa Kelas ${activeClassName}.`}
              </span>
            </div>

            {gradeMode === 'asas-bulk' && (
              <form
                onSubmit={handleSaveBulkAsas}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden"
              >
                <div className="p-6 border-b border-slate-200 space-y-5">
                  <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                    <div>
                      <h2 className="font-display text-base font-semibold text-slate-900">
                        Input Nilai ASAS per Mata Pelajaran — Kelas {activeClassName}
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Pilih salah satu dari 10 mata pelajaran ASAS Semester Ganjil lalu isi nilai siswa sekelas dalam satu layar.
                      </p>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-slate-600">
                      Terpilih: {selectedBulkAsasCount} / {classStudents.length} Siswa
                    </span>
                  </div>

                  {/* Quick 10 ASAS subject selector */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {ASAS_SUBJECTS.map((subj) => (
                      <button
                        key={subj.code}
                        type="button"
                        onClick={() => setBulkAsasSubject(subj.code)}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                          bulkAsasSubject === subj.code
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {subj.code}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Mata Pelajaran ASAS
                      </label>
                      <select
                        value={bulkAsasSubject}
                        onChange={(e) => setBulkAsasSubject(e.target.value as AsasSubjectCode)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                      >
                        {ASAS_SUBJECTS.map((subj) => (
                          <option key={subj.code} value={subj.code}>
                            {subj.code} — {subj.fullName}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Guru Pengampu
                      </label>
                      <input
                        type="text"
                        required
                        value={bulkAsasTeacher}
                        onChange={(e) => setBulkAsasTeacher(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        KKM ({bulkAsasSubject})
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        required
                        value={bulkAsasKkm}
                        onChange={(e) => {
                          const nextVal = Math.max(
                            0,
                            Math.min(100, Number(e.target.value)),
                          );
                          setKkmBySubject((prev) => ({
                            ...prev,
                            [bulkAsasSubject]: nextVal,
                          }));
                        }}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                      />
                      <p className="mt-1 text-[11px] text-slate-500">
                        Default: Matematika &amp; B. Jawa 70, mapel lain 75.
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Catatan Capaian Default
                      </label>
                      <input
                        type="text"
                        maxLength={600}
                        value={bulkAsasDefaultDesc}
                        onChange={(e) => setBulkAsasDefaultDesc(e.target.value)}
                        placeholder="Dipakai jika catatan baris dikosongkan"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>

                  {/* Template Download & Auto-Fill Upload Menu (Target Element) */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setBulkTemplateDragOver(true);
                    }}
                    onDragLeave={() => setBulkTemplateDragOver(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setBulkTemplateDragOver(false);
                      const droppedFile = e.dataTransfer.files?.[0];
                      if (droppedFile) {
                        void processBulkTemplateFile(droppedFile);
                      }
                    }}
                    className={`p-4 rounded-lg border transition-colors space-y-3 ${
                      bulkTemplateDragOver
                        ? 'bg-blue-50/70 border-blue-400 border-dashed'
                        : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        <FileSpreadsheet className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" />
                        <div>
                          <div className="text-xs font-semibold text-slate-900">
                            Input Nilai Siswa via Template (Otomatis Terisi saat Upload)
                          </div>
                          <p className="text-[11px] text-slate-600 mt-0.5">
                            Unduh template yang sudah berisi daftar siswa Kelas {activeClassName}, isi nilai di Excel/Sheets, lalu upload file (.xlsx / .xls / .csv) atau seret ke area ini.
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            downloadAsasSubjectTemplate({
                              subject: bulkAsasSubject,
                              className: activeClassName,
                              students: classStudents,
                              grades: data.grades,
                              format: 'xlsx',
                            })
                          }
                          className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          <Download className="w-3.5 h-3.5 text-slate-500" />
                          <span>Template {bulkAsasSubject} (.xlsx)</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            downloadAsasSubjectTemplate({
                              subject: bulkAsasSubject,
                              className: activeClassName,
                              students: classStudents,
                              grades: data.grades,
                              format: 'csv',
                            })
                          }
                          className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          <Download className="w-3.5 h-3.5 text-slate-500" />
                          <span>Template (.csv)</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            downloadAsasClassMatrixTemplate({
                              className: activeClassName,
                              students: classStudents,
                              grades: data.grades,
                              format: 'xlsx',
                            })
                          }
                          className="px-3 py-1.5 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Template 10 Mapel (.xlsx)</span>
                        </button>

                        <input
                          ref={bulkUploadInputRef}
                          type="file"
                          accept=".xlsx,.xls,.csv"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (file) {
                              void processBulkTemplateFile(file);
                            }
                          }}
                        />

                        <button
                          type="button"
                          disabled={uploadingTemplate}
                          onClick={() => bulkUploadInputRef.current?.click()}
                          className="px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>
                            {uploadingTemplate ? 'Membaca File...' : 'Upload File Nilai'}
                          </span>
                        </button>
                      </div>
                    </div>

                    {uploadedClassScores && (
                      <div className="pt-2.5 border-t border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 text-xs">
                        <div className="space-y-0.5 text-slate-700">
                          <div>
                            <span className="font-semibold text-emerald-700">
                              Terisi otomatis dari {uploadedClassScores.fileName}:
                            </span>{' '}
                            <span className="font-mono tabular-nums">
                              {uploadedClassScores.matchedCount}
                            </span>{' '}
                            siswa ·{' '}
                            <span className="font-mono tabular-nums">
                              {uploadedClassScores.detectedSubjects.length}
                            </span>{' '}
                            mapel ({uploadedClassScores.detectedSubjects.join(', ')})
                          </div>
                          {uploadedClassScores.unmatchedNames.length > 0 && (
                            <div className="text-[11px] text-amber-700">
                              Tidak ditemukan di kelas:{' '}
                              {uploadedClassScores.unmatchedNames.slice(0, 5).join(', ')}
                              {uploadedClassScores.unmatchedNames.length > 5
                                ? ` (+${uploadedClassScores.unmatchedNames.length - 5} lainnya)`
                                : ''}
                            </div>
                          )}
                          {uploadedClassScores.invalidValues.length > 0 && (
                            <div className="text-[11px] text-amber-700">
                              Nilai di luar 0–100 dilewati:{' '}
                              {uploadedClassScores.invalidValues.slice(0, 4).join(', ')}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {uploadedClassScores.kind === 'matrix' && (
                            <button
                              type="button"
                              disabled={savingMatrixAsas}
                              onClick={handleSaveUploadedMatrix}
                              className="px-3.5 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                            >
                              <Save className="w-3.5 h-3.5" />
                              <span>
                                {savingMatrixAsas
                                  ? 'Menyimpan Semua Mapel...'
                                  : `Simpan Semua (${uploadedClassScores.detectedSubjects.length} Mapel)`}
                              </span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setUploadedClassScores(null)}
                            className="px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap"
                          >
                            Reset Upload
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Quick group score applicator + selection */}
                  <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-medium text-slate-700">Isi Cepat Nilai ASAS:</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={bulkAsasQuickScore}
                        onChange={(e) =>
                          setBulkAsasQuickScore(
                            Math.max(0, Math.min(100, Number(e.target.value))),
                          )
                        }
                        className="w-20 px-2.5 py-1 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setBulkAsasRows((prev) => {
                            const next = { ...prev };
                            for (const s of classStudents) {
                              const row = next[s.nis];
                              if (row?.selected) {
                                next[s.nis] = {
                                  ...row,
                                  score: bulkAsasQuickScore,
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
                          setBulkAsasRows((prev) => {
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
                          setBulkAsasRows((prev) => {
                            const next = { ...prev };
                            for (const s of classStudents) {
                              const hasExisting = data.grades.some(
                                (g) =>
                                  g.nis === s.nis &&
                                  normalizeAsasSubject(g.subject) === bulkAsasSubject,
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
                          setBulkAsasRows((prev) => {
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
                        <th className="py-2.5 px-3 text-right font-mono w-28">Nilai ASAS</th>
                        <th className="py-2.5 px-3 text-center font-mono">Predikat</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">Ketuntasan</th>
                        <th className="py-2.5 px-4">Catatan Capaian</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {classStudents.map((s, idx) => {
                        const row = bulkAsasRows[s.nis] ?? {
                          nis: s.nis,
                          selected: true,
                          score: 85,
                          description: '',
                        };
                        const pred = computeAsasPredicate(row.score, bulkAsasKkm);
                        const passed = row.score >= bulkAsasKkm;
                        const hasExisting = data.grades.some(
                          (g) =>
                            g.nis === s.nis &&
                            normalizeAsasSubject(g.subject) === bulkAsasSubject,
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
                                  setBulkAsasRows((prev) => ({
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
                                    uploadedClassScores?.byNis[s.nis]?.[bulkAsasSubject]
                                      ? 'text-blue-700 font-sans font-medium'
                                      : hasExisting
                                      ? 'text-emerald-700 font-sans'
                                      : 'text-slate-400 font-sans'
                                  }
                                >
                                  {uploadedClassScores?.byNis[s.nis]?.[bulkAsasSubject]
                                    ? 'Terisi otomatis dari upload'
                                    : hasExisting
                                    ? 'Sudah ada nilai ASAS'
                                    : 'Belum diinput'}
                                </span>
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
                                  setBulkAsasRows((prev) => ({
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
                            <td className="py-2.5 px-3 text-center font-mono font-semibold text-slate-900">
                              {pred}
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
                                maxLength={600}
                                disabled={!row.selected}
                                value={row.description}
                                onChange={(e) =>
                                  setBulkAsasRows((prev) => ({
                                    ...prev,
                                    [s.nis]: { ...row, description: e.target.value },
                                  }))
                                }
                                placeholder="Otomatis pakai catatan default"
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
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={bulkAsasPublish}
                      onChange={(e) => setBulkAsasPublish(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                    />
                    <span>Langsung tampilkan ke akun orang tua (Publish)</span>
                  </label>
                  <button
                    type="submit"
                    disabled={savingBulkAsas || selectedBulkAsasCount === 0}
                    className="px-5 py-2.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
                  >
                    <Save className="w-4 h-4" />
                    <span>
                      {savingBulkAsas
                        ? 'Menyimpan Nilai ASAS...'
                        : `Simpan Nilai ASAS ${bulkAsasSubject} (${selectedBulkAsasCount} Siswa)`}
                    </span>
                  </button>
                </div>
              </form>
            )}

            {gradeMode === 'asas-student' && (
              <form
                onSubmit={handleSaveStudentAllAsas}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden"
              >
                <div className="p-6 border-b border-slate-200 space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                    <div>
                      <h2 className="font-display text-base font-semibold text-slate-900">
                        Input 10 Mata Pelajaran ASAS Semester Ganjil — {currentStudent.name}
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Lengkapi seluruh 10 nilai hasil ASAS Semester Ganjil (PAI hingga BTQ) untuk siswa terpilih sekaligus.
                      </p>
                    </div>
                    <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
                      <span className="text-slate-600">
                        Terisi: <strong className="text-slate-900">{studentAsasSummary.filledCount}/10</strong>
                      </span>
                      <span className="text-slate-600">
                        Rata-Rata: <strong className="text-blue-700">{studentAsasSummary.avg}</strong>
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-end">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Guru Pengampu / Wali Kelas
                      </label>
                      <input
                        type="text"
                        required
                        value={studentAsasTeacher}
                        onChange={(e) => setStudentAsasTeacher(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-slate-600">
                        KKM per mapel: <strong>Matematika &amp; B. Jawa 70</strong>, mapel lain <strong>75</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setStudentAsasRows((prev) => {
                            const next = { ...prev };
                            for (const def of ASAS_SUBJECTS) {
                              next[def.code] = {
                                ...next[def.code],
                                kkm: def.defaultKkm,
                              };
                            }
                            return next;
                          })
                        }
                        className="px-2.5 py-1 text-[11px] font-medium text-blue-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md whitespace-nowrap"
                      >
                        Reset KKM (70/75)
                      </button>
                    </div>
                  </div>

                  {/* Template Download & Auto-Fill Upload for Single Student */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setStudentTemplateDragOver(true);
                    }}
                    onDragLeave={() => setStudentTemplateDragOver(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setStudentTemplateDragOver(false);
                      const droppedFile = e.dataTransfer.files?.[0];
                      if (droppedFile) {
                        void processStudentTemplateFile(droppedFile);
                      }
                    }}
                    className={`p-4 rounded-lg border transition-colors space-y-2.5 ${
                      studentTemplateDragOver
                        ? 'bg-blue-50/70 border-blue-400 border-dashed'
                        : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        <FileSpreadsheet className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" />
                        <div>
                          <div className="text-xs font-semibold text-slate-900">
                            Template & Upload Nilai Siswa ({currentStudent.name})
                          </div>
                          <p className="text-[11px] text-slate-600 mt-0.5">
                            Unduh template 10 mapel siswa ini atau file matriks kelas, isi nilainya, lalu upload untuk mengisi ke-10 baris nilai secara otomatis.
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            downloadStudentAsasTemplate({
                              student: currentStudent,
                              grades: studentGrades,
                              kkmBySubject,
                              format: 'xlsx',
                            })
                          }
                          className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          <Download className="w-3.5 h-3.5 text-slate-500" />
                          <span>Template Siswa (.xlsx)</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            downloadStudentAsasTemplate({
                              student: currentStudent,
                              grades: studentGrades,
                              kkmBySubject,
                              format: 'csv',
                            })
                          }
                          className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          <Download className="w-3.5 h-3.5 text-slate-500" />
                          <span>Template (.csv)</span>
                        </button>

                        <input
                          ref={studentUploadInputRef}
                          type="file"
                          accept=".xlsx,.xls,.csv"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (file) {
                              void processStudentTemplateFile(file);
                            }
                          }}
                        />

                        <button
                          type="button"
                          disabled={uploadingTemplate}
                          onClick={() => studentUploadInputRef.current?.click()}
                          className="px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>
                            {uploadingTemplate ? 'Membaca File...' : 'Upload File Nilai'}
                          </span>
                        </button>
                      </div>
                    </div>

                    {studentUploadNotice && (
                      <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
                        <div>
                          <span className="font-semibold text-emerald-700">
                            Terisi otomatis dari {studentUploadNotice.fileName}:
                          </span>{' '}
                          <span className="font-mono tabular-nums">
                            {studentUploadNotice.filledCount}
                          </span>{' '}
                          mata pelajaran ASAS.
                          {studentUploadNotice.invalidValues.length > 0 && (
                            <span className="text-amber-700 ml-2">
                              (Nilai tidak valid: {studentUploadNotice.invalidValues.join(', ')})
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setStudentUploadNotice(null)}
                          className="text-[11px] text-slate-500 hover:underline"
                        >
                          Tutup info
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <th className="py-2.5 px-4 w-12 font-mono">No</th>
                        <th className="py-2.5 px-3">Mata Pelajaran ASAS</th>
                        <th className="py-2.5 px-3 text-right font-mono w-24">KKM</th>
                        <th className="py-2.5 px-3 text-right font-mono w-28">Nilai ASAS</th>
                        <th className="py-2.5 px-3 text-center font-mono">Predikat</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">Ketuntasan</th>
                        <th className="py-2.5 px-4">Catatan Capaian (Opsional)</th>
                        <th className="py-2.5 px-3 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {ASAS_SUBJECTS.map((def, idx) => {
                        const row = studentAsasRows[def.code] ?? {
                          score: '',
                          kkm: def.defaultKkm,
                          description: '',
                        };
                        const existingGrade = studentGrades.find(
                          (g) => normalizeAsasSubject(g.subject) === def.code,
                        );
                        const rowKkm = row.kkm ?? def.defaultKkm;
                        const hasScore = row.score.trim() !== '';
                        const numeric = hasScore ? Math.max(0, Math.min(100, Number(row.score))) : null;
                        const pred =
                          numeric !== null && !Number.isNaN(numeric)
                            ? computeAsasPredicate(numeric, rowKkm)
                            : '-';
                        const passed = numeric !== null && !Number.isNaN(numeric) && numeric >= rowKkm;

                        return (
                          <tr key={def.code} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500">
                              {idx + 1}
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-medium text-slate-900">{def.code}</div>
                              <div className="text-[11px] text-slate-500">{def.fullName}</div>
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                aria-label={`KKM ${def.code}`}
                                value={rowKkm}
                                onChange={(e) => {
                                  const nextKkm = Math.max(
                                    0,
                                    Math.min(100, Number(e.target.value)),
                                  );
                                  setStudentAsasRows((prev) => ({
                                    ...prev,
                                    [def.code]: { ...row, kkm: nextKkm },
                                  }));
                                }}
                                className="w-20 px-2.5 py-1.5 text-right font-mono tabular-nums border border-slate-300 rounded-md bg-white"
                              />
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                placeholder="0–100"
                                value={row.score}
                                onChange={(e) =>
                                  setStudentAsasRows((prev) => ({
                                    ...prev,
                                    [def.code]: { ...row, score: e.target.value },
                                  }))
                                }
                                className="w-24 px-2.5 py-1.5 text-right font-mono tabular-nums border border-slate-300 rounded-md bg-white"
                              />
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono font-semibold text-slate-900">
                              {pred}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              {numeric === null || Number.isNaN(numeric) ? (
                                <span className="text-slate-400">Kosong</span>
                              ) : passed ? (
                                <span className="text-emerald-700 font-medium">Tuntas</span>
                              ) : (
                                <span className="text-amber-700 font-medium">Perlu Bimbingan</span>
                              )}
                            </td>
                            <td className="py-2.5 px-4 min-w-56">
                              <input
                                type="text"
                                maxLength={600}
                                value={row.description}
                                onChange={(e) =>
                                  setStudentAsasRows((prev) => ({
                                    ...prev,
                                    [def.code]: { ...row, description: e.target.value },
                                  }))
                                }
                                placeholder={`Catatan capaian ${def.code}...`}
                                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                              />
                            </td>
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              {existingGrade ? (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteGrade(existingGrade.id)}
                                  className="text-red-600 hover:underline"
                                >
                                  Hapus
                                </button>
                              ) : (
                                <span className="text-slate-300">-</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="p-5 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={studentAsasPublish}
                      onChange={(e) => setStudentAsasPublish(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                    />
                    <span>Langsung tampilkan ke akun orang tua (Publish)</span>
                  </label>
                  <button
                    type="submit"
                    disabled={savingStudentAsas || studentAsasSummary.filledCount === 0}
                    className="px-5 py-2.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
                  >
                    <Save className="w-4 h-4" />
                    <span>
                      {savingStudentAsas
                        ? 'Menyimpan Nilai ASAS...'
                        : `Simpan ${studentAsasSummary.filledCount} Nilai ASAS (${currentStudent.name})`}
                    </span>
                  </button>
                </div>
              </form>
            )}

            {gradeMode === 'asas-publish' && (
              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="p-6 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                  <div>
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      Publikasi Hasil ASAS Semester Ganjil — Kelas {activeClassName}
                    </h2>
                    <p className="text-xs text-slate-500 mt-1">
                      Hasil nilai ASAS (10 mata pelajaran) dan unduh PDF hanya dapat dilihat orang tua setelah statusnya diubah menjadi Terbit.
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
                      <span>Publish Semua Siswa</span>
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
                        <th className="py-2.5 px-3 text-right font-mono">Mapel ASAS Terisi</th>
                        <th className="py-2.5 px-3 text-right font-mono">Rata-Rata ASAS</th>
                        <th className="py-2.5 px-3">Status di Akun Orang Tua</th>
                        <th className="py-2.5 px-4 text-right">Aksi Publikasi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {classStudents.map((s, idx) => {
                        const sGrades = data.grades.filter((g) => g.nis === s.nis);
                        const sSlots = mapGradesToAsasSlots(sGrades);
                        const filled = sSlots
                          .map((sl) => sl.grade)
                          .filter((g): g is SubjectGrade => g !== null);
                        const avg =
                          filled.length > 0
                            ? (
                                filled.reduce((sum, g) => sum + g.finalScore, 0) /
                                filled.length
                              ).toFixed(1)
                            : '-';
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
                              {filled.length} / {ASAS_SUBJECTS.length} mapel
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                              {avg}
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
                                    <span>Publish ASAS</span>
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

              <div className="pt-5 border-t border-slate-200 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900">
                      Info Terbaru (Running Teks)
                    </h3>
                    <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                      Teks pengumuman penting ini berjalan dengan highlight mencolok di halaman depan dan portal orang tua.
                    </p>
                  </div>
                  <Megaphone className="w-4 h-4 text-red-700 shrink-0 mt-1" />
                </div>

                <form onSubmit={handleSaveLatestInfo} className="space-y-4">
                  <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        Tampilkan Running Teks Penting
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Nonaktifkan sementara jika belum ada pengumuman mendesak.
                      </div>
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={latestInfoActiveDraft}
                        onChange={(e) => setLatestInfoActiveDraft(e.target.checked)}
                        className="rounded border-slate-300 text-blue-700"
                      />
                      <span>{latestInfoActiveDraft ? 'Aktif' : 'Nonaktif'}</span>
                    </label>
                  </div>

                  <div>
                    <label
                      htmlFor="settings-latest-info-label"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Label Highlight (Maks. 40 karakter)
                    </label>
                    <input
                      id="settings-latest-info-label"
                      type="text"
                      maxLength={40}
                      value={latestInfoLabelDraft}
                      onChange={(e) => setLatestInfoLabelDraft(e.target.value.toUpperCase())}
                      placeholder="INFO PENTING"
                      className="w-full px-3.5 py-2 text-sm font-semibold uppercase tracking-wide border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                    />
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {['INFO PENTING', 'PENGUMUMAN RESMI', 'SEGERA', 'PERHATIAN'].map(
                        (preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setLatestInfoLabelDraft(preset)}
                            className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors ${
                              latestInfoLabelDraft === preset
                                ? 'bg-red-700 text-white border-red-700'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            {preset}
                          </button>
                        ),
                      )}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="settings-latest-info-text"
                        className="block text-xs font-medium text-slate-700"
                      >
                        Isi Pengumuman / Info Terbaru
                      </label>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400">
                        {latestInfoDraft.length}/600
                      </span>
                    </div>
                    <textarea
                      id="settings-latest-info-text"
                      rows={3}
                      maxLength={600}
                      value={latestInfoDraft}
                      onChange={(e) => setLatestInfoDraft(e.target.value)}
                      placeholder="Contoh: Pembagian rapor ASAS Semester Ganjil dilaksanakan Jumat, 19 Desember 2026 pukul 08.00 WIB."
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                    />
                    <p className="mt-1 text-[11px] text-slate-500">
                      Tip: Tekan Enter untuk membuat beberapa poin pengumuman; otomatis dipisah tanda ◆ di running teks.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                      <div className="text-xs font-semibold text-slate-900">
                        Kecepatan Teks Berjalan
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            ['lambat', 'Lambat'],
                            ['sedang', 'Sedang'],
                            ['cepat', 'Cepat'],
                          ] as [RunningTextSpeed, string][]
                        ).map(([opt, labelText]) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setLatestInfoSpeedDraft(opt)}
                            className={`px-2 py-1.5 text-xs font-semibold rounded-md border transition-colors ${
                              latestInfoSpeedDraft === opt
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            {labelText}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-semibold text-slate-900">
                          Jeda Saat Hover / Sentuh
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Berhenti otomatis saat kursor atau jari di atas teks.
                        </div>
                      </div>
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          checked={latestInfoPauseOnHoverDraft}
                          onChange={(e) => setLatestInfoPauseOnHoverDraft(e.target.checked)}
                          className="rounded border-slate-300 text-blue-700"
                        />
                        <span>{latestInfoPauseOnHoverDraft ? 'Aktif' : 'Nonaktif'}</span>
                      </label>
                    </div>
                  </div>

                  {latestInfoActiveDraft && latestInfoDraft.trim() && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-slate-600">
                        Pratinjau Tampilan Running Teks:
                      </div>
                      <LatestInfoTicker
                        label={latestInfoLabelDraft}
                        text={latestInfoDraft}
                        defaultSpeed={latestInfoSpeedDraft}
                        pauseOnHover={latestInfoPauseOnHoverDraft}
                        variant="banner"
                      />
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="submit"
                      disabled={savingLatestInfo}
                      className="px-4 py-2.5 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg transition-colors inline-flex items-center gap-2"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>
                        {savingLatestInfo ? 'Menyimpan Info...' : 'Simpan Info Terbaru'}
                      </span>
                    </button>
                  </div>
                </form>
              </div>
            </section>

            <div className="lg:col-span-5 space-y-6">
              <section className="bg-white border border-slate-200 rounded-xl p-6">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Identitas, Wali Kelas & Tahun Pelajaran
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Nama sekolah, nama guru / wali kelas, dan tahun pelajaran tampil di halaman login, portal orang tua, dan kop rapor PDF.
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
                      htmlFor="homeroom-teacher-input"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Nama Guru / Wali Kelas
                    </label>
                    <input
                      id="homeroom-teacher-input"
                      type="text"
                      required
                      maxLength={120}
                      placeholder={DEFAULT_HOMEROOM_TEACHER}
                      value={homeroomTeacherDraft}
                      onChange={(e) => setHomeroomTeacherDraft(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                    />
                    <p className="mt-1 text-[11px] text-slate-500">
                      Menyimpan di sini otomatis memperbarui nama wali kelas pada seluruh data siswa, rapor orang tua, dan PDF.
                    </p>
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
                    <span>Simpan Identitas & Wali Kelas</span>
                  </button>
                </form>
              </section>

              <section className="bg-white border border-slate-200 rounded-xl p-6">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      Password Login Wali Kelas
                    </h2>
                    <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                      Atur atau ubah password untuk masuk memakai username{' '}
                      <strong className="text-slate-800">{user.email ?? '-'}</strong> di halaman login Wali Kelas.
                    </p>
                  </div>
                  <LockKeyhole className="w-4 h-4 text-slate-400 shrink-0 mt-1" />
                </div>

                <div className="mt-3 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
                  Status Email/Password:{' '}
                  <strong className="text-slate-900">
                    {user.providerData.some((p) => p.providerId === 'password')
                      ? 'Sudah aktif (siap dipakai login)'
                      : 'Belum diatur pada akun ini'}
                  </strong>
                </div>

                {teacherPwdNotice && (
                  <div
                    role="status"
                    className="mt-3 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 leading-relaxed"
                  >
                    {teacherPwdNotice}
                  </div>
                )}

                {teacherPwdError && (
                  <div
                    role="alert"
                    className="mt-3 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed"
                  >
                    {teacherPwdError}
                  </div>
                )}

                <form onSubmit={handleSaveTeacherPassword} className="mt-4 space-y-3.5">
                  <div>
                    <label
                      htmlFor="teacher-new-pwd"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Password Baru (min. 6 karakter)
                    </label>
                    <div className="relative">
                      <input
                        id="teacher-new-pwd"
                        type={showTeacherPwd ? 'text' : 'password'}
                        required
                        minLength={6}
                        autoComplete="new-password"
                        value={teacherPwdDraft}
                        onChange={(e) => setTeacherPwdDraft(e.target.value)}
                        placeholder="Masukkan password login guru"
                        className="w-full pl-3.5 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                      />
                      <button
                        type="button"
                        onClick={() => setShowTeacherPwd((prev) => !prev)}
                        aria-label={showTeacherPwd ? 'Sembunyikan password' : 'Tampilkan password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                      >
                        {showTeacherPwd ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="teacher-confirm-pwd"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Ulangi Password
                    </label>
                    <input
                      id="teacher-confirm-pwd"
                      type={showTeacherPwd ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      value={teacherPwdConfirm}
                      onChange={(e) => setTeacherPwdConfirm(e.target.value)}
                      placeholder="Ketik ulang password"
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={savingTeacherPwd}
                    className="w-full py-2.5 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors inline-flex items-center justify-center gap-2"
                  >
                    <KeyRound className="w-4 h-4" />
                    <span>
                      {savingTeacherPwd ? 'Menyimpan Password...' : 'Simpan Password Login'}
                    </span>
                  </button>
                </form>
              </section>
            </div>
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
            <div className="mt-3 p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-[11px] text-slate-600">
              <span>Ingin memasukkan banyak siswa sekaligus?</span>
              <button
                type="button"
                onClick={() => {
                  setShowAddStudent(false);
                  openStudentImportModal();
                }}
                className="font-semibold text-blue-700 hover:underline whitespace-nowrap"
              >
                Pakai Template Excel/CSV →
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
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Guru / Wali Kelas
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={newStudent.homeroomTeacher}
                  onChange={(e) =>
                    setNewStudent((p) => ({ ...p, homeroomTeacher: e.target.value }))
                  }
                  placeholder={DEFAULT_HOMEROOM_TEACHER}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Kode Unik / Password Orang Tua
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    required
                    minLength={4}
                    maxLength={32}
                    value={newStudent.accessCode}
                    onChange={(e) =>
                      setNewStudent((p) => ({
                        ...p,
                        accessCode: e.target.value.toUpperCase(),
                      }))
                    }
                    placeholder="Contoh: RK-7M2P9K"
                    className="flex-1 px-3 py-2 text-sm font-mono uppercase tracking-wider border border-slate-300 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const used = new Set(
                        data.students
                          .map((s) => normalizeAccessCode(s.accessCode))
                          .filter(Boolean),
                      );
                      setNewStudent((p) => ({
                        ...p,
                        accessCode: generateUniqueAccessCode(used),
                      }));
                    }}
                    className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1.5 shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Acak</span>
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  Gunakan 4–32 karakter huruf kapital/angka (mis. RK-7M2P9K) untuk dibagikan ke wali murid.
                </p>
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

      {/* Bulk Student Import via Template Modal */}
      {showStudentImportModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Input Data Siswa Massal via Template — Kelas {activeClassName}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  Unduh template Excel/CSV, isi daftar siswa sekaligus, lalu upload agar otomatis masuk ke daftar preview sebelum disimpan. Terisi{' '}
                  <span className="font-mono tabular-nums font-medium text-slate-700">
                    {data.students.length}/{data.maxStudentsPerClass || 35}
                  </span>{' '}
                  siswa.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowStudentImportModal(false)}
                aria-label="Tutup menu import siswa"
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto flex-1">
              {/* Step 1 & 2: Download Template & Upload Area */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setStudentImportDragOver(true);
                }}
                onDragLeave={() => setStudentImportDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setStudentImportDragOver(false);
                  const dropped = e.dataTransfer.files?.[0];
                  if (dropped) {
                    void processStudentImportFile(dropped);
                  }
                }}
                className={`p-4 rounded-xl border transition-colors space-y-3 ${
                  studentImportDragOver
                    ? 'bg-blue-50/70 border-blue-400 border-dashed'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        1. Unduh Template Siswa &nbsp;→&nbsp; 2. Isi di Excel/Sheets &nbsp;→&nbsp; 3. Upload File
                      </div>
                      <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                        Kolom wajib: <strong>NIS</strong> dan <strong>Nama Lengkap Siswa</strong>. Tanggal lahir, nama orang tua, dan kode unik opsional (kode unik otomatis dibuatkan jika dikosongkan).
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        downloadStudentImportTemplate({
                          schoolName: data.schoolSettings.schoolName,
                          className: activeClassName,
                          format: 'xlsx',
                        })
                      }
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5 text-slate-500" />
                      <span>Unduh Template (.xlsx)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        downloadStudentImportTemplate({
                          schoolName: data.schoolSettings.schoolName,
                          className: activeClassName,
                          format: 'csv',
                        })
                      }
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5 text-slate-500" />
                      <span>Template (.csv)</span>
                    </button>

                    <input
                      ref={studentImportInputRef}
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) {
                          void processStudentImportFile(file);
                        }
                      }}
                    />

                    <button
                      type="button"
                      disabled={parsingStudentFile}
                      onClick={() => studentImportInputRef.current?.click()}
                      className="px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>
                        {parsingStudentFile ? 'Membaca File...' : 'Upload File Siswa'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>

              {studentImportError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700"
                >
                  {studentImportError}
                </div>
              )}

              {studentImportRows.length > 0 && (
                <form
                  id="bulk-student-import-form"
                  onSubmit={handleSaveBulkStudents}
                  className="border border-slate-200 rounded-xl overflow-hidden"
                >
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="text-slate-700">
                      <span className="font-semibold text-emerald-700">
                        Pratinjau dari {studentImportFileName}:
                      </span>{' '}
                      <span className="font-mono tabular-nums">
                        {studentImportRows.filter((r) => r.selected).length}
                      </span>{' '}
                      dari{' '}
                      <span className="font-mono tabular-nums">
                        {studentImportRows.length}
                      </span>{' '}
                      baris dipilih untuk disimpan. Anda masih bisa mengedit langsung di tabel.
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setStudentImportRows((prev) =>
                            prev.map((r) => ({ ...r, selected: true })),
                          )
                        }
                        className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md"
                      >
                        Pilih Semua
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setStudentImportRows([]);
                          setStudentImportFileName(null);
                        }}
                        className="px-2.5 py-1 text-[11px] font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-md"
                      >
                        Bersihkan
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto max-h-[45vh]">
                    <table className="w-full text-left border-collapse">
                      <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 z-10">
                        <tr>
                          <th className="py-2 px-3 w-10 text-center">Pilih</th>
                          <th className="py-2 px-2 w-28">NIS</th>
                          <th className="py-2 px-2 min-w-[180px]">Nama Lengkap Siswa</th>
                          <th className="py-2 px-2 w-32">Tgl Lahir</th>
                          <th className="py-2 px-2 w-20">Kelas</th>
                          <th className="py-2 px-2 min-w-[150px]">Orang Tua / Wali</th>
                          <th className="py-2 px-2 w-32">Kode Unik</th>
                          <th className="py-2 px-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {studentImportRows.map((row, idx) => {
                          const existingDup = data.students.some(
                            (s) =>
                              s.nis.trim().toLowerCase() === row.nis.trim().toLowerCase(),
                          );
                          const validNis = /^[a-zA-Z0-9_-]{3,32}$/.test(row.nis.trim());
                          const validName = row.name.trim().length > 0;

                          return (
                            <tr
                              key={`${row.rowNumber}-${idx}`}
                              className={row.selected ? 'bg-white' : 'bg-slate-50/70 opacity-75'}
                            >
                              <td className="py-2 px-3 text-center">
                                <input
                                  type="checkbox"
                                  checked={row.selected}
                                  onChange={(e) =>
                                    setStudentImportRows((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? { ...item, selected: e.target.checked }
                                          : item,
                                      ),
                                    )
                                  }
                                  className="rounded border-slate-300 text-blue-700"
                                />
                              </td>
                              <td className="py-2 px-2">
                                <input
                                  type="text"
                                  value={row.nis}
                                  onChange={(e) =>
                                    setStudentImportRows((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, nis: e.target.value } : item,
                                      ),
                                    )
                                  }
                                  className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded bg-white"
                                />
                              </td>
                              <td className="py-2 px-2">
                                <input
                                  type="text"
                                  value={row.name}
                                  onChange={(e) =>
                                    setStudentImportRows((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, name: e.target.value } : item,
                                      ),
                                    )
                                  }
                                  className="w-full px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                                />
                              </td>
                              <td className="py-2 px-2">
                                <input
                                  type="date"
                                  value={row.birthDate}
                                  onChange={(e) =>
                                    setStudentImportRows((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? { ...item, birthDate: e.target.value }
                                          : item,
                                      ),
                                    )
                                  }
                                  className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded bg-white"
                                />
                              </td>
                              <td className="py-2 px-2">
                                <input
                                  type="text"
                                  value={row.className}
                                  onChange={(e) =>
                                    setStudentImportRows((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? { ...item, className: e.target.value }
                                          : item,
                                      ),
                                    )
                                  }
                                  className="w-full px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                                />
                              </td>
                              <td className="py-2 px-2">
                                <input
                                  type="text"
                                  value={row.parentName}
                                  onChange={(e) =>
                                    setStudentImportRows((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? { ...item, parentName: e.target.value }
                                          : item,
                                      ),
                                    )
                                  }
                                  className="w-full px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                                />
                              </td>
                              <td className="py-2 px-2">
                                <input
                                  type="text"
                                  maxLength={32}
                                  value={row.accessCode}
                                  onChange={(e) =>
                                    setStudentImportRows((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? {
                                              ...item,
                                              accessCode: e.target.value.toUpperCase(),
                                            }
                                          : item,
                                      ),
                                    )
                                  }
                                  className="w-full px-2 py-1 text-xs font-mono uppercase border border-slate-300 rounded bg-white"
                                />
                              </td>
                              <td className="py-2 px-3 text-[11px] whitespace-nowrap">
                                {existingDup ? (
                                  <span className="text-amber-700 font-medium">
                                    NIS sudah terdaftar
                                  </span>
                                ) : !validNis || !validName ? (
                                  <span className="text-red-700 font-medium">
                                    Cek NIS / Nama
                                  </span>
                                ) : (
                                  <span className="text-emerald-700 font-medium">
                                    Siap simpan
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </form>
              )}
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-500">
                Sisa kuota kelas:{' '}
                <strong className="font-mono tabular-nums text-slate-800">
                  {Math.max(0, (data.maxStudentsPerClass || 35) - data.students.length)}
                </strong>{' '}
                siswa
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowStudentImportModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  form="bulk-student-import-form"
                  disabled={
                    savingBulkStudents ||
                    studentImportRows.filter((r) => r.selected).length === 0
                  }
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>
                    {savingBulkStudents
                      ? 'Menyimpan ke Firestore...'
                      : `Simpan ${studentImportRows.filter((r) => r.selected).length} Siswa ke Kelas`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Manage Parent Login Access Codes Modal */}
      {showAccessCodesModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Kode Unik Login Orang Tua — Kelas {activeClassName}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  Orang tua masuk hanya dengan <strong>NIS + Kode Unik</strong>. Anda dapat mengubah kode khusus atau mengacak ulang kode kapan saja.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAccessCodesModal(false)}
                aria-label="Tutup pengelola kode login"
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-6 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="relative flex-1 max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={accessCodeSearch}
                  onChange={(e) => setAccessCodeSearch(e.target.value)}
                  placeholder="Cari NIS atau nama siswa..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    downloadStudentAccessCodesFile({
                      schoolName: data.schoolSettings.schoolName,
                      className: activeClassName,
                      students: classStudents,
                      format: 'xlsx',
                    })
                  }
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-slate-500" />
                  <span>Unduh Kode (.xlsx)</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadStudentAccessCodesFile({
                      schoolName: data.schoolSettings.schoolName,
                      className: activeClassName,
                      students: classStudents,
                      format: 'csv',
                    })
                  }
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-slate-500" />
                  <span>Unduh (.csv)</span>
                </button>
              </div>
            </div>

            <div className="overflow-y-auto flex-1">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 z-10">
                  <tr>
                    <th className="py-2.5 px-4 w-10 font-mono">No</th>
                    <th className="py-2.5 px-3">Siswa & Orang Tua</th>
                    <th className="py-2.5 px-3 font-mono whitespace-nowrap">Tgl Lahir</th>
                    <th className="py-2.5 px-3">Kode Unik (Password)</th>
                    <th className="py-2.5 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {classStudents
                    .filter((s) => {
                      const q = accessCodeSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        s.nis.toLowerCase().includes(q) ||
                        s.name.toLowerCase().includes(q) ||
                        s.parentName.toLowerCase().includes(q)
                      );
                    })
                    .map((s, idx) => {
                      const draftVal = (draftAccessCodes[s.nis] ?? s.accessCode ?? '').toUpperCase();
                      const isModified =
                        normalizeAccessCode(draftVal) !== normalizeAccessCode(s.accessCode);
                      const isBusy = busyAccessNis === s.nis;

                      return (
                        <tr key={s.nis} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-mono tabular-nums text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="py-3 px-3">
                            <div className="font-medium text-slate-900">
                              {s.name}{' '}
                              <span className="font-mono tabular-nums text-slate-500 font-normal">
                                ({s.nis})
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              Wali: {s.parentName}
                            </div>
                          </td>
                          <td className="py-3 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {s.birthDate}
                          </td>
                          <td className="py-3 px-3">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                maxLength={32}
                                value={draftVal}
                                onChange={(e) =>
                                  setDraftAccessCodes((prev) => ({
                                    ...prev,
                                    [s.nis]: e.target.value.toUpperCase(),
                                  }))
                                }
                                placeholder="RK-XXXXXX"
                                className="w-36 px-2.5 py-1.5 text-xs font-mono uppercase tracking-wider border border-slate-300 rounded-md bg-white text-slate-900"
                              />
                              {isModified && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleSaveStudentAccessCode(s, draftVal)}
                                  className="px-2.5 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md whitespace-nowrap"
                                >
                                  {isBusy ? '...' : 'Simpan'}
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleSaveStudentAccessCode(s)}
                                title="Buat kode unik baru secara acak"
                                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-md inline-flex items-center gap-1"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                                <span>Acak Ulang</span>
                              </button>
                              <button
                                type="button"
                                disabled={!s.accessCode}
                                onClick={() => handleCopyParentLoginInfo(s)}
                                title="Salin NIS dan kode unik untuk dibagikan ke WhatsApp"
                                className="px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 disabled:opacity-50 rounded-md inline-flex items-center gap-1"
                              >
                                {copiedLoginNis === s.nis ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                                    <span className="text-emerald-700">Tersalin</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" />
                                    <span>Salin Info</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Quick Edit Latest Info Running Text Modal */}
      {showLatestInfoModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-4 pb-3 border-b border-slate-200">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Input Info Terbaru (Running Teks Penting)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  Pengumuman yang disimpan di sini tampil sebagai running teks ber-highlight mencolok di halaman depan dan portal orang tua.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowLatestInfoModal(false)}
                aria-label="Tutup form info terbaru"
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveLatestInfo} className="space-y-4">
              <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div>
                  <div className="text-xs font-semibold text-slate-900">
                    Status Tampilan Running Teks
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Aktifkan agar orang tua langsung melihat pengumuman terbaru.
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={latestInfoActiveDraft}
                    onChange={(e) => setLatestInfoActiveDraft(e.target.checked)}
                    className="rounded border-slate-300 text-blue-700"
                  />
                  <span>{latestInfoActiveDraft ? 'Aktif' : 'Nonaktif'}</span>
                </label>
              </div>

              <div>
                <label
                  htmlFor="modal-latest-info-label"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Label Highlight Penting
                </label>
                <input
                  id="modal-latest-info-label"
                  type="text"
                  maxLength={40}
                  value={latestInfoLabelDraft}
                  onChange={(e) => setLatestInfoLabelDraft(e.target.value.toUpperCase())}
                  placeholder="INFO PENTING"
                  className="w-full px-3.5 py-2 text-sm font-semibold uppercase tracking-wide border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                />
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {['INFO PENTING', 'PENGUMUMAN RESMI', 'SEGERA', 'PERHATIAN'].map(
                    (preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setLatestInfoLabelDraft(preset)}
                        className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors ${
                          latestInfoLabelDraft === preset
                            ? 'bg-red-700 text-white border-red-700'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        {preset}
                      </button>
                    ),
                  )}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="modal-latest-info-text"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Teks Info Terbaru
                  </label>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400">
                    {latestInfoDraft.length}/600
                  </span>
                </div>
                <textarea
                  id="modal-latest-info-text"
                  rows={3}
                  maxLength={600}
                  value={latestInfoDraft}
                  onChange={(e) => setLatestInfoDraft(e.target.value)}
                  placeholder="Tulis pengumuman penting untuk orang tua / wali murid..."
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Bisa menulis beberapa pengumuman (pisahkan dengan baris baru / Enter).
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                  <div className="text-xs font-semibold text-slate-900">
                    Kecepatan Teks Berjalan
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        ['lambat', 'Lambat'],
                        ['sedang', 'Sedang'],
                        ['cepat', 'Cepat'],
                      ] as [RunningTextSpeed, string][]
                    ).map(([opt, labelText]) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setLatestInfoSpeedDraft(opt)}
                        className={`px-2 py-1.5 text-xs font-semibold rounded-md border transition-colors ${
                          latestInfoSpeedDraft === opt
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        {labelText}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-slate-900">
                      Jeda Saat Hover / Sentuh
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Teks berhenti saat diarahkan kursor atau disentuh.
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={latestInfoPauseOnHoverDraft}
                      onChange={(e) => setLatestInfoPauseOnHoverDraft(e.target.checked)}
                      className="rounded border-slate-300 text-blue-700"
                    />
                    <span>{latestInfoPauseOnHoverDraft ? 'Aktif' : 'Nonaktif'}</span>
                  </label>
                </div>
              </div>

              {latestInfoActiveDraft && latestInfoDraft.trim() && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-slate-600">
                    Pratinjau Running Teks:
                  </div>
                  <LatestInfoTicker
                    label={latestInfoLabelDraft}
                    text={latestInfoDraft}
                    defaultSpeed={latestInfoSpeedDraft}
                    pauseOnHover={latestInfoPauseOnHoverDraft}
                    variant="banner"
                  />
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowLatestInfoModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingLatestInfo}
                  className="px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg inline-flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingLatestInfo ? 'Menyimpan...' : 'Simpan & Tayangkan'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
