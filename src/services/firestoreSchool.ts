import type { User } from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../firebase';
import { getDefaultKkmForSubject } from '../constants/asasSubjects';
import type {
  AppNotification,
  AttendanceRecord,
  AttendanceStatus,
  DayOfWeek,
  GradePredicate,
  LearningProgressPoint,
  LearningScoreEntry,
  LearningScoreType,
  MessageCategory,
  ParentTeacherMessage,
  RunningTextSpeed,
  ScheduleItem,
  SchoolSettings,
  StudentRecord,
  SubjectGrade,
} from '../types';

export const TEACHER_ADMIN_EMAIL = 'misterdwiharyono@gmail.com';
export const DEFAULT_SCHOOL_NAME = 'SDN 2 Barukan';
export const DEFAULT_ACADEMIC_YEAR = '2026/2027';
export const DEFAULT_CLASS_NAME = '6';
export const DEFAULT_HOMEROOM_TEACHER = 'Dwi Haryono, S.Pd';
export const DEFAULT_LATEST_INFO_LABEL = 'INFO PENTING';
export const DEFAULT_LATEST_INFO =
  'Hasil ASAS Semester Ganjil Kelas 6 telah dibuka. Orang tua dapat masuk menggunakan NIS dan Kode Unik dari Wali Kelas.';
export const DEFAULT_LATEST_INFO_SPEED: RunningTextSpeed = 'sedang';
export const DEFAULT_LATEST_INFO_PAUSE_ON_HOVER = true;
export const MAX_STUDENTS_PER_CLASS = 35;
export const MAX_PARENT_LEARNING_SCORES = 10;
export const DEFAULT_HERO_IMAGE_URL =
  '/src/assets/images/hero_school_portal_1796806861476.jpg';

export const DEFAULT_SCHOOL_SETTINGS: SchoolSettings = {
  schoolName: DEFAULT_SCHOOL_NAME,
  academicYear: DEFAULT_ACADEMIC_YEAR,
  homeroomTeacher: DEFAULT_HOMEROOM_TEACHER,
  heroImageUrl: DEFAULT_HERO_IMAGE_URL,
  latestInfo: DEFAULT_LATEST_INFO,
  latestInfoLabel: DEFAULT_LATEST_INFO_LABEL,
  latestInfoActive: true,
  latestInfoSpeed: DEFAULT_LATEST_INFO_SPEED,
  latestInfoPauseOnHover: DEFAULT_LATEST_INFO_PAUSE_ON_HOVER,
  latestInfoUpdatedAt: null,
};

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string' && val.length > 0) {
    return val;
  }
  return new Date().toISOString();
}

function toNullableIsoString(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  return toIsoString(val);
}

export function computeFinalScore(
  tugas: number,
  uh: number,
  uts: number,
  uas: number,
): number {
  return Math.round(tugas * 0.2 + uh * 0.25 + uts * 0.25 + uas * 0.3);
}

export function computePredicate(score: number, kkm = 75): GradePredicate {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= kkm) return 'C';
  return 'D';
}

export function makeSafeId(prefix: string): string {
  const raw =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${raw}`.slice(0, 120);
}

export function subjectToDocId(subject: string): string {
  const slug = subject
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `g-${slug || 'mapel'}`.slice(0, 120);
}

export function normalizeAccessCode(code: string): string {
  return code.trim().toUpperCase();
}

export function isValidAccessCodeFormat(code: string): boolean {
  return /^[A-Z0-9_-]{4,32}$/.test(normalizeAccessCode(code));
}

const ACCESS_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function generateUniqueAccessCode(usedCodes?: Set<string>): string {
  for (let attempt = 0; attempt < 40; attempt++) {
    let suffix = '';
    const bytes =
      typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function'
        ? crypto.getRandomValues(new Uint8Array(6))
        : null;
    for (let i = 0; i < 6; i++) {
      const idx = bytes
        ? bytes[i] % ACCESS_CODE_ALPHABET.length
        : Math.floor(Math.random() * ACCESS_CODE_ALPHABET.length);
      suffix += ACCESS_CODE_ALPHABET[idx];
    }
    const candidate = `RK-${suffix}`;
    if (!usedCodes || !usedCodes.has(candidate)) {
      return candidate;
    }
  }
  return `RK-${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

export async function computeStudentClaimKey(
  nis: string,
  accessCode: string,
): Promise<string> {
  const input = `${nis.trim()}|${normalizeAccessCode(accessCode)}`;
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function computeLegacyDobCodeClaimKey(
  nis: string,
  birthDate: string,
  accessCode: string,
): Promise<string> {
  const input = `${nis.trim()}|${birthDate.trim()}|${normalizeAccessCode(accessCode)}`;
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function computeLegacyStudentClaimKey(
  nis: string,
  birthDate: string,
): Promise<string> {
  const input = `${nis.trim()}|${birthDate.trim()}`;
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function isHexClaimKey(val: unknown): val is string {
  return typeof val === 'string' && /^[a-f0-9]{64}$/.test(val);
}

const LEGACY_HOMEROOM_TEACHER_PATTERN = /Ibu\s+Ratna\s+Dewi,\s*S\.?Pd\.?/gi;

export function normalizeLegacyTeacherText(
  text: string,
  replacement: string = DEFAULT_HOMEROOM_TEACHER,
): string {
  if (!text) return text;
  const cleanReplacement = replacement.trim() || DEFAULT_HOMEROOM_TEACHER;
  return text.replace(LEGACY_HOMEROOM_TEACHER_PATTERN, cleanReplacement);
}

// --- Mappers ---

function mapStudentDoc(id: string, data: Record<string, unknown>): StudentRecord {
  const rawTeacher =
    typeof data.homeroomTeacher === 'string' && data.homeroomTeacher.trim()
      ? data.homeroomTeacher
      : DEFAULT_HOMEROOM_TEACHER;
  return {
    nis: typeof data.nis === 'string' ? data.nis : id,
    name: String(data.name ?? ''),
    birthDate: String(data.birthDate ?? ''),
    className: String(data.className ?? DEFAULT_CLASS_NAME),
    semester: String(data.semester ?? 'Ganjil'),
    academicYear: String(data.academicYear ?? DEFAULT_ACADEMIC_YEAR),
    schoolName: String(data.schoolName ?? DEFAULT_SCHOOL_NAME),
    homeroomTeacher: normalizeLegacyTeacherText(rawTeacher),
    homeroomNote: String(data.homeroomNote ?? ''),
    parentName: String(data.parentName ?? ''),
    raporPublished: Boolean(data.raporPublished),
    raporPublishedAt: toNullableIsoString(data.raporPublishedAt),
    accessCode: typeof data.accessCode === 'string' ? data.accessCode : '',
    activeClaimKey: typeof data.activeClaimKey === 'string' ? data.activeClaimKey : '',
  };
}

function mapLearningScoreDoc(id: string, data: Record<string, unknown>): LearningScoreEntry {
  return {
    id: typeof data.id === 'string' ? data.id : id,
    nis: String(data.nis ?? ''),
    subject: String(data.subject ?? ''),
    assessmentType: (data.assessmentType as LearningScoreType) ?? 'Tugas',
    title: String(data.title ?? ''),
    score: Number(data.score ?? 0),
    kkm: Number(data.kkm ?? 75),
    teacherName: normalizeLegacyTeacherText(String(data.teacherName ?? '')),
    note: String(data.note ?? ''),
    date: String(data.date ?? ''),
    createdAt: toIsoString(data.createdAt),
  };
}

function mapGradeDoc(id: string, data: Record<string, unknown>): SubjectGrade {
  return {
    id: typeof data.id === 'string' ? data.id : id,
    nis: String(data.nis ?? ''),
    subject: String(data.subject ?? ''),
    teacherName: normalizeLegacyTeacherText(String(data.teacherName ?? '')),
    kkm: Number(data.kkm ?? 75),
    tugas: Number(data.tugas ?? 0),
    uh: Number(data.uh ?? 0),
    uts: Number(data.uts ?? 0),
    uas: Number(data.uas ?? 0),
    finalScore: Number(data.finalScore ?? 0),
    predicate: (data.predicate as GradePredicate) ?? 'C',
    description: String(data.description ?? ''),
    updatedAt: toIsoString(data.updatedAt),
  };
}

function mapProgressDoc(id: string, data: Record<string, unknown>): LearningProgressPoint {
  return {
    id: typeof data.id === 'string' ? data.id : id,
    nis: String(data.nis ?? ''),
    label: String(data.label ?? ''),
    averageScore: Number(data.averageScore ?? 0),
    recordedAt: toIsoString(data.recordedAt),
  };
}

function mapAttendanceDoc(id: string, data: Record<string, unknown>): AttendanceRecord {
  return {
    id: typeof data.id === 'string' ? data.id : id,
    nis: String(data.nis ?? ''),
    date: String(data.date ?? id),
    status: (data.status as AttendanceStatus) ?? 'Hadir',
    note: String(data.note ?? '-'),
    recordedBy: normalizeLegacyTeacherText(
      String(data.recordedBy ?? DEFAULT_HOMEROOM_TEACHER),
    ),
    updatedAt: toIsoString(data.updatedAt),
  };
}

function mapScheduleDoc(id: string, data: Record<string, unknown>): ScheduleItem {
  return {
    id: typeof data.id === 'string' ? data.id : id,
    className: String(data.className ?? DEFAULT_CLASS_NAME),
    day: (data.day as DayOfWeek) ?? 'Senin',
    startTime: String(data.startTime ?? '07:00'),
    endTime: String(data.endTime ?? '08:00'),
    subject: String(data.subject ?? ''),
    teacher: normalizeLegacyTeacherText(String(data.teacher ?? '')),
    room: String(data.room ?? ''),
  };
}

function mapMessageDoc(id: string, data: Record<string, unknown>): ParentTeacherMessage {
  const senderRole = data.senderRole === 'teacher' ? 'teacher' : 'parent';
  const rawSenderName = String(data.senderName ?? '');
  return {
    id: typeof data.id === 'string' ? data.id : id,
    nis: String(data.nis ?? ''),
    senderRole,
    senderName:
      senderRole === 'teacher' ? normalizeLegacyTeacherText(rawSenderName) : rawSenderName,
    category: (data.category as MessageCategory) ?? 'Masukan',
    content: String(data.content ?? ''),
    createdAt: toIsoString(data.createdAt),
  };
}

function mapNotificationDoc(id: string, data: Record<string, unknown>): AppNotification {
  return {
    id: typeof data.id === 'string' ? data.id : id,
    nis: String(data.nis ?? ''),
    type: (data.type as AppNotification['type']) ?? 'grade',
    title: String(data.title ?? ''),
    message: normalizeLegacyTeacherText(String(data.message ?? '')),
    createdAt: toIsoString(data.createdAt),
    read: Boolean(data.read),
  };
}

// --- Role & Auth Verification ---

export async function checkIsTeacherUser(user: User | null): Promise<boolean> {
  if (!user || !user.emailVerified) return false;
  if (user.email?.toLowerCase() === TEACHER_ADMIN_EMAIL) return true;

  const path = `admins/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function getLinkedParentNis(uid: string): Promise<string | null> {
  const path = `parentLinks/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'parentLinks', uid));
    if (!snap.exists()) return null;
    const nis = snap.data()?.nis;
    return typeof nis === 'string' && nis.length > 0 ? nis : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function verifyAndLinkChildWithCode(
  uid: string,
  nis: string,
  accessCode: string,
): Promise<string> {
  const cleanNis = nis.trim();
  const cleanCode = normalizeAccessCode(accessCode);

  if (!/^[a-zA-Z0-9_-]{3,32}$/.test(cleanNis)) {
    throw new Error('Masukkan format NIS siswa yang valid.');
  }
  if (!/^[A-Z0-9_-]{4,32}$/.test(cleanCode)) {
    throw new Error(
      'Kode unik harus terdiri dari 4–32 karakter (huruf kapital, angka, tanda hubung - atau _).',
    );
  }

  const claimKey = await computeStudentClaimKey(cleanNis, cleanCode);
  const claimPath = `studentClaimIndex/${claimKey}`;
  let claimSnap;
  try {
    claimSnap = await getDoc(doc(db, 'studentClaimIndex', claimKey));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, claimPath);
  }

  if (!claimSnap.exists() || claimSnap.data()?.nis !== cleanNis) {
    throw new Error(
      'Kombinasi NIS atau kode unik tidak cocok. Hubungi wali kelas untuk memastikan kode unik siswa.',
    );
  }

  const linkPath = `parentLinks/${uid}`;
  try {
    await setDoc(doc(db, 'parentLinks', uid), {
      uid,
      nis: cleanNis,
      claimKey,
      linkedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, linkPath);
  }

  return cleanNis;
}

export async function unlinkParentChild(uid: string): Promise<void> {
  const linkPath = `parentLinks/${uid}`;
  try {
    await deleteDoc(doc(db, 'parentLinks', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, linkPath);
  }
}

// --- Public School Settings ---

export function subscribeSchoolSettings(
  onData: (settings: SchoolSettings) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, 'settings', 'school'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_SCHOOL_SETTINGS);
        return;
      }
      const d = snap.data();
      onData({
        schoolName: typeof d.schoolName === 'string' ? d.schoolName : DEFAULT_SCHOOL_NAME,
        academicYear:
          typeof d.academicYear === 'string' ? d.academicYear : DEFAULT_ACADEMIC_YEAR,
        homeroomTeacher:
          typeof d.homeroomTeacher === 'string' && d.homeroomTeacher.trim()
            ? d.homeroomTeacher
            : DEFAULT_HOMEROOM_TEACHER,
        heroImageUrl:
          typeof d.heroImageUrl === 'string' ? d.heroImageUrl : DEFAULT_HERO_IMAGE_URL,
        latestInfo:
          'latestInfo' in d && typeof d.latestInfo === 'string'
            ? d.latestInfo
            : DEFAULT_LATEST_INFO,
        latestInfoLabel:
          typeof d.latestInfoLabel === 'string' && d.latestInfoLabel.trim()
            ? d.latestInfoLabel
            : DEFAULT_LATEST_INFO_LABEL,
        latestInfoActive:
          typeof d.latestInfoActive === 'boolean' ? d.latestInfoActive : true,
        latestInfoSpeed:
          d.latestInfoSpeed === 'lambat' ||
          d.latestInfoSpeed === 'sedang' ||
          d.latestInfoSpeed === 'cepat'
            ? d.latestInfoSpeed
            : DEFAULT_LATEST_INFO_SPEED,
        latestInfoPauseOnHover:
          typeof d.latestInfoPauseOnHover === 'boolean'
            ? d.latestInfoPauseOnHover
            : DEFAULT_LATEST_INFO_PAUSE_ON_HOVER,
        latestInfoUpdatedAt: toNullableIsoString(d.latestInfoUpdatedAt),
      });
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, 'settings/school');
    },
  );
}

// --- Parent Live Listeners ---

export function subscribeStudentRecord(
  nis: string,
  onData: (student: StudentRecord | null) => void,
  onPermissionDenied?: () => void,
): Unsubscribe {
  const path = `students/${nis}`;
  return onSnapshot(
    doc(db, 'students', nis),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(mapStudentDoc(snap.id, snap.data()));
    },
    (error) => {
      const code = (error as { code?: string })?.code ?? '';
      if (code === 'permission-denied' && onPermissionDenied) {
        onPermissionDenied();
        return;
      }
      handleFirestoreError(error, OperationType.GET, path);
    },
  );
}

export function subscribeLearningScores(
  nis: string,
  maxItems: number,
  onData: (scores: LearningScoreEntry[]) => void,
  onPermissionDenied?: () => void,
): Unsubscribe {
  const path = `students/${nis}/learningScores`;
  const q = query(
    collection(db, 'students', nis, 'learningScores'),
    orderBy('createdAt', 'desc'),
    limit(maxItems),
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapLearningScoreDoc(d.id, d.data()))
        .sort((a, b) => {
          const byDate = b.date.localeCompare(a.date);
          return byDate !== 0 ? byDate : b.createdAt.localeCompare(a.createdAt);
        });
      onData(items);
    },
    (error) => {
      const code = (error as { code?: string })?.code ?? '';
      if (code === 'permission-denied' && onPermissionDenied) {
        onPermissionDenied();
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export function subscribeGrades(
  nis: string,
  onData: (grades: SubjectGrade[]) => void,
  onPermissionDenied?: () => void,
): Unsubscribe {
  const path = `students/${nis}/grades`;
  const q = query(collection(db, 'students', nis, 'grades'), limit(40));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapGradeDoc(d.id, d.data()))
        .sort((a, b) => a.subject.localeCompare(b.subject, 'id'));
      onData(items);
    },
    (error) => {
      const code = (error as { code?: string })?.code ?? '';
      if (code === 'permission-denied' && onPermissionDenied) {
        onPermissionDenied();
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export function subscribeProgressHistory(
  nis: string,
  onData: (points: LearningProgressPoint[]) => void,
  onPermissionDenied?: () => void,
): Unsubscribe {
  const path = `students/${nis}/progress`;
  const q = query(
    collection(db, 'students', nis, 'progress'),
    orderBy('recordedAt', 'asc'),
    limit(24),
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => mapProgressDoc(d.id, d.data())));
    },
    (error) => {
      const code = (error as { code?: string })?.code ?? '';
      if (code === 'permission-denied' && onPermissionDenied) {
        onPermissionDenied();
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export function subscribeAttendance(
  nis: string,
  onData: (records: AttendanceRecord[]) => void,
  onPermissionDenied?: () => void,
): Unsubscribe {
  const path = `students/${nis}/attendance`;
  const q = query(
    collection(db, 'students', nis, 'attendance'),
    orderBy('date', 'desc'),
    limit(120),
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => mapAttendanceDoc(d.id, d.data())));
    },
    (error) => {
      const code = (error as { code?: string })?.code ?? '';
      if (code === 'permission-denied' && onPermissionDenied) {
        onPermissionDenied();
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export function subscribeMessages(
  nis: string,
  onData: (messages: ParentTeacherMessage[]) => void,
  onPermissionDenied?: () => void,
): Unsubscribe {
  const path = `students/${nis}/messages`;
  const q = query(
    collection(db, 'students', nis, 'messages'),
    orderBy('createdAt', 'asc'),
    limit(100),
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => mapMessageDoc(d.id, d.data())));
    },
    (error) => {
      const code = (error as { code?: string })?.code ?? '';
      if (code === 'permission-denied' && onPermissionDenied) {
        onPermissionDenied();
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export function subscribeNotifications(
  nis: string,
  onData: (notifications: AppNotification[]) => void,
  onPermissionDenied?: () => void,
): Unsubscribe {
  const path = `students/${nis}/notifications`;
  const q = query(
    collection(db, 'students', nis, 'notifications'),
    orderBy('createdAt', 'desc'),
    limit(30),
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => mapNotificationDoc(d.id, d.data())));
    },
    (error) => {
      const code = (error as { code?: string })?.code ?? '';
      if (code === 'permission-denied' && onPermissionDenied) {
        onPermissionDenied();
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export function subscribeClassSchedule(
  className: string,
  onData: (items: ScheduleItem[]) => void,
  onPermissionDenied?: () => void,
): Unsubscribe {
  const path = 'schedules';
  const q = query(
    collection(db, 'schedules'),
    where('className', '==', className),
    limit(60),
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapScheduleDoc(d.id, d.data()))
        .sort((a, b) => a.startTime.localeCompare(b.startTime));
      onData(items);
    },
    (error) => {
      const code = (error as { code?: string })?.code ?? '';
      if (code === 'permission-denied' && onPermissionDenied) {
        onPermissionDenied();
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

// --- Parent Write Actions ---

export async function sendParentMessage(params: {
  nis: string;
  senderName: string;
  senderUid: string;
  category: MessageCategory;
  content: string;
}): Promise<void> {
  const id = makeSafeId('m');
  const path = `students/${params.nis}/messages/${id}`;
  try {
    await setDoc(doc(db, 'students', params.nis, 'messages', id), {
      id,
      nis: params.nis,
      senderRole: 'parent',
      senderName: params.senderName.trim().slice(0, 120) || 'Orang Tua',
      senderUid: params.senderUid,
      category: params.category,
      content: params.content.trim().slice(0, 1000),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function markNotificationsRead(
  nis: string,
  unreadIds: string[],
): Promise<void> {
  if (unreadIds.length === 0) return;
  const path = `students/${nis}/notifications`;
  try {
    const batch = writeBatch(db);
    for (const id of unreadIds.slice(0, 30)) {
      batch.update(doc(db, 'students', nis, 'notifications', id), { read: true });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// --- Teacher Subscriptions & Read Helpers ---

export function subscribeAllStudents(
  onData: (students: StudentRecord[]) => void,
  onPermissionDenied?: () => void,
): Unsubscribe {
  const q = query(collection(db, 'students'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapStudentDoc(d.id, d.data()))
        .sort((a, b) => a.name.localeCompare(b.name, 'id'));
      onData(items);
    },
    (error) => {
      const code = (error as { code?: string })?.code ?? '';
      if (code === 'permission-denied' && onPermissionDenied) {
        onPermissionDenied();
        return;
      }
      handleFirestoreError(error, OperationType.LIST, 'students');
    },
  );
}

export function subscribeAllSchedules(
  onData: (items: ScheduleItem[]) => void,
  onPermissionDenied?: () => void,
): Unsubscribe {
  const q = query(collection(db, 'schedules'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapScheduleDoc(d.id, d.data()))
        .sort((a, b) => a.startTime.localeCompare(b.startTime));
      onData(items);
    },
    (error) => {
      const code = (error as { code?: string })?.code ?? '';
      if (code === 'permission-denied' && onPermissionDenied) {
        onPermissionDenied();
        return;
      }
      handleFirestoreError(error, OperationType.LIST, 'schedules');
    },
  );
}

export async function fetchClassAttendanceForDate(
  students: StudentRecord[],
  date: string,
): Promise<Record<string, AttendanceRecord>> {
  const map: Record<string, AttendanceRecord> = {};
  await Promise.all(
    students.map(async (s) => {
      const path = `students/${s.nis}/attendance/${date}`;
      try {
        const snap = await getDoc(doc(db, 'students', s.nis, 'attendance', date));
        if (snap.exists()) {
          map[s.nis] = mapAttendanceDoc(snap.id, snap.data());
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, path);
      }
    }),
  );
  return map;
}

export async function fetchClassGradesForSubject(
  students: StudentRecord[],
  subject: string,
): Promise<Record<string, SubjectGrade>> {
  const map: Record<string, SubjectGrade> = {};
  const cleanSubject = subject.trim();
  if (!cleanSubject) return map;
  const docId = subjectToDocId(cleanSubject);

  await Promise.all(
    students.map(async (s) => {
      const path = `students/${s.nis}/grades/${docId}`;
      try {
        const snap = await getDoc(doc(db, 'students', s.nis, 'grades', docId));
        if (snap.exists()) {
          map[s.nis] = mapGradeDoc(snap.id, snap.data());
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, path);
      }
    }),
  );
  return map;
}

export async function fetchAllClassGrades(
  students: StudentRecord[],
): Promise<SubjectGrade[]> {
  if (students.length === 0) return [];
  const all: SubjectGrade[] = [];
  await Promise.all(
    students.map(async (s) => {
      const path = `students/${s.nis}/grades`;
      try {
        const snap = await getDocs(
          query(collection(db, 'students', s.nis, 'grades'), limit(25)),
        );
        for (const d of snap.docs) {
          all.push(mapGradeDoc(d.id, d.data()));
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    }),
  );
  return all;
}

// --- Teacher Write Actions ---

export async function updateSchoolSettings(
  next: SchoolSettings,
  students: StudentRecord[],
): Promise<void> {
  const cleanSchoolName = next.schoolName.trim().slice(0, 120) || DEFAULT_SCHOOL_NAME;
  const cleanAcademicYear = next.academicYear.trim().slice(0, 32) || DEFAULT_ACADEMIC_YEAR;
  const cleanHomeroomTeacher =
    next.homeroomTeacher.trim().slice(0, 120) || DEFAULT_HOMEROOM_TEACHER;
  const cleanHeroImageUrl = next.heroImageUrl.trim().slice(0, 500) || DEFAULT_HERO_IMAGE_URL;

  const schoolRef = doc(db, 'settings', 'school');
  const existingSnap = await getDoc(schoolRef);

  const batch = writeBatch(db);
  if (existingSnap.exists()) {
    batch.update(schoolRef, {
      schoolName: cleanSchoolName,
      academicYear: cleanAcademicYear,
      homeroomTeacher: cleanHomeroomTeacher,
      heroImageUrl: cleanHeroImageUrl,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(schoolRef, {
      schoolName: cleanSchoolName,
      academicYear: cleanAcademicYear,
      homeroomTeacher: cleanHomeroomTeacher,
      heroImageUrl: cleanHeroImageUrl,
      latestInfo: next.latestInfo.trim().slice(0, 600),
      latestInfoLabel: next.latestInfoLabel.trim().slice(0, 40) || DEFAULT_LATEST_INFO_LABEL,
      latestInfoActive: Boolean(next.latestInfoActive),
      latestInfoSpeed: next.latestInfoSpeed ?? DEFAULT_LATEST_INFO_SPEED,
      latestInfoPauseOnHover:
        typeof next.latestInfoPauseOnHover === 'boolean'
          ? next.latestInfoPauseOnHover
          : DEFAULT_LATEST_INFO_PAUSE_ON_HOVER,
      latestInfoUpdatedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  for (const s of students) {
    batch.update(doc(db, 'students', s.nis), {
      schoolName: cleanSchoolName,
      academicYear: cleanAcademicYear,
      homeroomTeacher: cleanHomeroomTeacher,
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/school');
  }
}

export async function updateLatestSchoolInfo(params: {
  latestInfo: string;
  latestInfoLabel: string;
  latestInfoActive: boolean;
  latestInfoSpeed?: RunningTextSpeed;
  latestInfoPauseOnHover?: boolean;
  currentSettings: SchoolSettings;
}): Promise<void> {
  const cleanInfo = params.latestInfo.trim().slice(0, 600);
  const cleanLabel =
    params.latestInfoLabel.trim().slice(0, 40) || DEFAULT_LATEST_INFO_LABEL;
  const isActive = Boolean(params.latestInfoActive) && cleanInfo.length > 0;
  const cleanSpeed: RunningTextSpeed =
    params.latestInfoSpeed ??
    params.currentSettings.latestInfoSpeed ??
    DEFAULT_LATEST_INFO_SPEED;
  const cleanPauseOnHover =
    typeof params.latestInfoPauseOnHover === 'boolean'
      ? params.latestInfoPauseOnHover
      : params.currentSettings.latestInfoPauseOnHover ?? DEFAULT_LATEST_INFO_PAUSE_ON_HOVER;

  const schoolRef = doc(db, 'settings', 'school');
  try {
    const existingSnap = await getDoc(schoolRef);
    if (existingSnap.exists()) {
      await updateDoc(schoolRef, {
        latestInfo: cleanInfo,
        latestInfoLabel: cleanLabel,
        latestInfoActive: isActive,
        latestInfoSpeed: cleanSpeed,
        latestInfoPauseOnHover: cleanPauseOnHover,
        latestInfoUpdatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(schoolRef, {
        schoolName:
          params.currentSettings.schoolName.trim().slice(0, 120) || DEFAULT_SCHOOL_NAME,
        academicYear:
          params.currentSettings.academicYear.trim().slice(0, 32) || DEFAULT_ACADEMIC_YEAR,
        homeroomTeacher:
          params.currentSettings.homeroomTeacher.trim().slice(0, 120) ||
          DEFAULT_HOMEROOM_TEACHER,
        heroImageUrl:
          params.currentSettings.heroImageUrl.trim().slice(0, 500) ||
          DEFAULT_HERO_IMAGE_URL,
        latestInfo: cleanInfo,
        latestInfoLabel: cleanLabel,
        latestInfoActive: isActive,
        latestInfoSpeed: cleanSpeed,
        latestInfoPauseOnHover: cleanPauseOnHover,
        latestInfoUpdatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/school');
  }
}

export async function createStudentRecord(params: {
  nis: string;
  name: string;
  birthDate: string;
  className: string;
  parentName: string;
  homeroomTeacher?: string;
  accessCode?: string;
  schoolSettings: SchoolSettings;
  existingStudents: StudentRecord[];
}): Promise<StudentRecord> {
  const cleanNis = params.nis.trim();
  const cleanName = params.name.trim();
  const cleanDob = params.birthDate.trim();
  const cleanClass = params.className.trim() || DEFAULT_CLASS_NAME;
  const cleanParent = params.parentName.trim();
  const cleanHomeroomTeacher = (
    params.homeroomTeacher?.trim() ||
    params.schoolSettings.homeroomTeacher.trim() ||
    DEFAULT_HOMEROOM_TEACHER
  ).slice(0, 120);

  if (
    !/^[a-zA-Z0-9_-]{3,32}$/.test(cleanNis) ||
    !cleanName ||
    !/^\d{4}-\d{2}-\d{2}$/.test(cleanDob) ||
    !cleanParent
  ) {
    throw new Error('Data siswa tidak lengkap atau format NIS/tanggal lahir tidak valid.');
  }
  if (params.existingStudents.some((s) => s.nis === cleanNis)) {
    throw new Error('NIS sudah terdaftar di sistem.');
  }
  const classCount = params.existingStudents.filter(
    (s) => s.className.toLowerCase() === cleanClass.toLowerCase(),
  ).length;
  if (classCount >= MAX_STUDENTS_PER_CLASS) {
    throw new Error(
      `Kapasitas Kelas ${cleanClass} sudah penuh (maksimal ${MAX_STUDENTS_PER_CLASS} siswa).`,
    );
  }

  const usedCodes = new Set(
    params.existingStudents.map((s) => normalizeAccessCode(s.accessCode)).filter(Boolean),
  );
  const rawCode = params.accessCode ? normalizeAccessCode(params.accessCode) : '';
  const finalAccessCode = rawCode || generateUniqueAccessCode(usedCodes);

  if (!/^[A-Z0-9_-]{4,32}$/.test(finalAccessCode)) {
    throw new Error(
      'Kode unik harus 4–32 karakter (hanya huruf kapital, angka, tanda hubung - atau _).',
    );
  }
  if (usedCodes.has(finalAccessCode)) {
    throw new Error('Kode unik tersebut sudah dipakai oleh siswa lain. Gunakan kode lain.');
  }

  const claimKey = await computeStudentClaimKey(cleanNis, finalAccessCode);
  const newStudent: StudentRecord = {
    nis: cleanNis,
    name: cleanName.slice(0, 120),
    birthDate: cleanDob,
    className: cleanClass.slice(0, 32),
    semester: 'Ganjil',
    academicYear: params.schoolSettings.academicYear,
    schoolName: params.schoolSettings.schoolName,
    homeroomTeacher: cleanHomeroomTeacher,
    homeroomNote: 'Siswa Kelas 6 terdaftar pada semester berjalan.',
    parentName: cleanParent.slice(0, 120),
    raporPublished: false,
    raporPublishedAt: null,
    accessCode: finalAccessCode,
    activeClaimKey: claimKey,
  };

  const existingClaimSnap = await getDoc(doc(db, 'studentClaimIndex', claimKey));
  const batch = writeBatch(db);
  batch.set(doc(db, 'students', cleanNis), {
    ...newStudent,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  if (!existingClaimSnap.exists()) {
    batch.set(doc(db, 'studentClaimIndex', claimKey), {
      nis: cleanNis,
      createdAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return newStudent;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `students/${cleanNis}`);
  }
}

export interface BulkStudentInput {
  nis: string;
  name: string;
  birthDate: string;
  className: string;
  parentName: string;
  accessCode?: string;
}

export async function createStudentsBulk(params: {
  rows: BulkStudentInput[];
  schoolSettings: SchoolSettings;
  existingStudents: StudentRecord[];
  homeroomTeacher?: string;
}): Promise<{ created: StudentRecord[]; skippedNis: string[] }> {
  if (params.rows.length === 0) {
    throw new Error('Tidak ada data siswa yang dipilih untuk disimpan.');
  }

  const existingNisSet = new Set(
    params.existingStudents.map((s) => s.nis.trim().toLowerCase()),
  );
  const usedCodes = new Set(
    params.existingStudents.map((s) => normalizeAccessCode(s.accessCode)).filter(Boolean),
  );
  const classCounts = new Map<string, number>();
  for (const s of params.existingStudents) {
    const key = s.className.trim().toLowerCase();
    classCounts.set(key, (classCounts.get(key) ?? 0) + 1);
  }

  const cleanHomeroomTeacher = (
    params.homeroomTeacher?.trim() ||
    params.schoolSettings.homeroomTeacher.trim() ||
    DEFAULT_HOMEROOM_TEACHER
  ).slice(0, 120);
  const cleanAcademicYear =
    params.schoolSettings.academicYear.trim().slice(0, 32) || DEFAULT_ACADEMIC_YEAR;
  const cleanSchoolName =
    params.schoolSettings.schoolName.trim().slice(0, 120) || DEFAULT_SCHOOL_NAME;

  const created: StudentRecord[] = [];
  const skippedNis: string[] = [];
  const seenInBatch = new Set<string>();
  const batch = writeBatch(db);

  for (const row of params.rows) {
    const cleanNis = row.nis.trim();
    const nisKey = cleanNis.toLowerCase();
    const cleanName = row.name.trim().slice(0, 120);
    const cleanDob = row.birthDate.trim();
    const cleanClass = (row.className.trim() || DEFAULT_CLASS_NAME).slice(0, 32);
    const cleanParent = (row.parentName.trim() || 'Orang Tua / Wali').slice(0, 120);

    if (
      !/^[a-zA-Z0-9_-]{3,32}$/.test(cleanNis) ||
      !cleanName ||
      !/^\d{4}-\d{2}-\d{2}$/.test(cleanDob)
    ) {
      throw new Error(
        `Data siswa NIS "${cleanNis || '-'}" (${cleanName || 'Tanpa Nama'}) tidak valid. Periksa format NIS, nama, dan tanggal lahir (YYYY-MM-DD).`,
      );
    }

    if (existingNisSet.has(nisKey) || seenInBatch.has(nisKey)) {
      skippedNis.push(cleanNis);
      continue;
    }
    seenInBatch.add(nisKey);

    const classKey = cleanClass.toLowerCase();
    const nextClassCount = (classCounts.get(classKey) ?? 0) + 1;
    if (nextClassCount > MAX_STUDENTS_PER_CLASS) {
      throw new Error(
        `Kapasitas Kelas ${cleanClass} melebihi batas maksimal ${MAX_STUDENTS_PER_CLASS} siswa.`,
      );
    }
    classCounts.set(classKey, nextClassCount);

    const requestedCode = row.accessCode ? normalizeAccessCode(row.accessCode) : '';
    let finalAccessCode = '';
    if (requestedCode) {
      if (!/^[A-Z0-9_-]{4,32}$/.test(requestedCode)) {
        throw new Error(
          `Kode unik untuk NIS ${cleanNis} harus 4–32 karakter (huruf kapital, angka, - atau _).`,
        );
      }
      if (usedCodes.has(requestedCode)) {
        throw new Error(
          `Kode unik "${requestedCode}" pada NIS ${cleanNis} duplikat dengan siswa lain.`,
        );
      }
      finalAccessCode = requestedCode;
    } else {
      finalAccessCode = generateUniqueAccessCode(usedCodes);
    }
    usedCodes.add(finalAccessCode);

    const claimKey = await computeStudentClaimKey(cleanNis, finalAccessCode);
    const newStudent: StudentRecord = {
      nis: cleanNis,
      name: cleanName,
      birthDate: cleanDob,
      className: cleanClass,
      semester: 'Ganjil',
      academicYear: cleanAcademicYear,
      schoolName: cleanSchoolName,
      homeroomTeacher: cleanHomeroomTeacher,
      homeroomNote: `Siswa Kelas ${cleanClass} terdaftar pada semester berjalan.`,
      parentName: cleanParent,
      raporPublished: false,
      raporPublishedAt: null,
      accessCode: finalAccessCode,
      activeClaimKey: claimKey,
    };

    const existingClaimSnap = await getDoc(doc(db, 'studentClaimIndex', claimKey));
    batch.set(doc(db, 'students', cleanNis), {
      ...newStudent,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    if (!existingClaimSnap.exists()) {
      batch.set(doc(db, 'studentClaimIndex', claimKey), {
        nis: cleanNis,
        createdAt: serverTimestamp(),
      });
    }
    created.push(newStudent);
  }

  if (created.length === 0) {
    return { created: [], skippedNis };
  }

  try {
    await batch.commit();
    return { created, skippedNis };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'students/*');
  }
}

export async function updateStudentAccessCode(params: {
  student: StudentRecord;
  nextAccessCode?: string;
  existingStudents?: StudentRecord[];
}): Promise<string> {
  const usedCodes = new Set(
    (params.existingStudents ?? [])
      .filter((s) => s.nis !== params.student.nis)
      .map((s) => normalizeAccessCode(s.accessCode))
      .filter(Boolean),
  );

  const requested = params.nextAccessCode ? normalizeAccessCode(params.nextAccessCode) : '';
  const finalCode = requested || generateUniqueAccessCode(usedCodes);

  if (!/^[A-Z0-9_-]{4,32}$/.test(finalCode)) {
    throw new Error(
      'Kode unik harus 4–32 karakter (hanya huruf kapital, angka, tanda hubung - atau _).',
    );
  }
  if (usedCodes.has(finalCode)) {
    throw new Error('Kode unik tersebut sudah dipakai oleh siswa lain.');
  }

  const newClaimKey = await computeStudentClaimKey(params.student.nis, finalCode);
  const legacyDobCodeKey = await computeLegacyDobCodeClaimKey(
    params.student.nis,
    params.student.birthDate,
    finalCode,
  );
  const legacyClaimKey = await computeLegacyStudentClaimKey(
    params.student.nis,
    params.student.birthDate,
  );

  const existingNewClaim = await getDoc(doc(db, 'studentClaimIndex', newClaimKey));
  const batch = writeBatch(db);
  batch.update(doc(db, 'students', params.student.nis), {
    accessCode: finalCode,
    activeClaimKey: newClaimKey,
    updatedAt: serverTimestamp(),
  });

  if (!existingNewClaim.exists()) {
    batch.set(doc(db, 'studentClaimIndex', newClaimKey), {
      nis: params.student.nis,
      createdAt: serverTimestamp(),
    });
  }

  if (isHexClaimKey(params.student.activeClaimKey) && params.student.activeClaimKey !== newClaimKey) {
    batch.delete(doc(db, 'studentClaimIndex', params.student.activeClaimKey));
  }
  if (legacyDobCodeKey !== newClaimKey && legacyDobCodeKey !== params.student.activeClaimKey) {
    batch.delete(doc(db, 'studentClaimIndex', legacyDobCodeKey));
  }
  if (legacyClaimKey !== newClaimKey) {
    batch.delete(doc(db, 'studentClaimIndex', legacyClaimKey));
  }

  try {
    await batch.commit();
    return finalCode;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `students/${params.student.nis}`);
  }
}

export async function ensureStudentsHaveAccessCodes(
  students: StudentRecord[],
): Promise<number> {
  if (students.length === 0) return 0;

  const defaultSampleCodes: Record<string, string> = {
    '2024001': 'AISYAH01',
    '2024002': 'BIMA02',
    '2024003': 'NADIA03',
  };

  const usedCodes = new Set(
    students.map((s) => normalizeAccessCode(s.accessCode)).filter(Boolean),
  );

  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  for (const s of students) {
    const existingCode = normalizeAccessCode(s.accessCode);
    let nextCode = isValidAccessCodeFormat(existingCode) ? existingCode : '';
    if (!nextCode) {
      const sampleCandidate = defaultSampleCodes[s.nis];
      if (sampleCandidate && !usedCodes.has(sampleCandidate)) {
        nextCode = sampleCandidate;
      } else {
        nextCode = generateUniqueAccessCode(usedCodes);
      }
    }
    usedCodes.add(nextCode);

    const nextClaimKey = await computeStudentClaimKey(s.nis, nextCode);
    const needsUpdate =
      !isValidAccessCodeFormat(s.accessCode) ||
      !isHexClaimKey(s.activeClaimKey) ||
      s.activeClaimKey !== nextClaimKey;
    if (!needsUpdate) {
      continue;
    }

    const legacyDobCodeKey = await computeLegacyDobCodeClaimKey(s.nis, s.birthDate, nextCode);
    const legacyKey = await computeLegacyStudentClaimKey(s.nis, s.birthDate);
    const existingClaimSnap = await getDoc(doc(db, 'studentClaimIndex', nextClaimKey));

    ops.push((batch) => {
      batch.update(doc(db, 'students', s.nis), {
        accessCode: nextCode,
        activeClaimKey: nextClaimKey,
        updatedAt: serverTimestamp(),
      });
      if (!existingClaimSnap.exists()) {
        batch.set(doc(db, 'studentClaimIndex', nextClaimKey), {
          nis: s.nis,
          createdAt: serverTimestamp(),
        });
      }
      if (isHexClaimKey(s.activeClaimKey) && s.activeClaimKey !== nextClaimKey) {
        batch.delete(doc(db, 'studentClaimIndex', s.activeClaimKey));
      }
      if (legacyDobCodeKey !== nextClaimKey && legacyDobCodeKey !== s.activeClaimKey) {
        batch.delete(doc(db, 'studentClaimIndex', legacyDobCodeKey));
      }
      if (legacyKey !== nextClaimKey) {
        batch.delete(doc(db, 'studentClaimIndex', legacyKey));
      }
    });
  }

  if (ops.length === 0) return 0;

  try {
    for (let i = 0; i < ops.length; i += 100) {
      const batch = writeBatch(db);
      for (const apply of ops.slice(i, i + 100)) {
        apply(batch);
      }
      await batch.commit();
    }
    return ops.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'students/*');
  }
}

export async function deleteStudentRecord(student: StudentRecord): Promise<void> {
  const legacyClaimKey = await computeLegacyStudentClaimKey(student.nis, student.birthDate);
  const subcollections = [
    'learningScores',
    'grades',
    'progress',
    'attendance',
    'messages',
    'notifications',
  ] as const;

  const docRefs: Array<ReturnType<typeof doc>> = [];
  for (const sub of subcollections) {
    const snap = await getDocs(query(collection(db, 'students', student.nis, sub), limit(150)));
    for (const d of snap.docs) {
      docRefs.push(d.ref);
    }
  }
  if (isHexClaimKey(student.activeClaimKey)) {
    docRefs.push(doc(db, 'studentClaimIndex', student.activeClaimKey));
  }
  if (student.accessCode) {
    const computedKey = await computeStudentClaimKey(student.nis, student.accessCode);
    if (computedKey !== student.activeClaimKey) {
      docRefs.push(doc(db, 'studentClaimIndex', computedKey));
    }
    const legacyDobCodeKey = await computeLegacyDobCodeClaimKey(
      student.nis,
      student.birthDate,
      student.accessCode,
    );
    if (legacyDobCodeKey !== student.activeClaimKey && legacyDobCodeKey !== computedKey) {
      docRefs.push(doc(db, 'studentClaimIndex', legacyDobCodeKey));
    }
  }
  docRefs.push(doc(db, 'studentClaimIndex', legacyClaimKey));
  docRefs.push(doc(db, 'students', student.nis));

  try {
    for (let i = 0; i < docRefs.length; i += 400) {
      const batch = writeBatch(db);
      for (const ref of docRefs.slice(i, i + 400)) {
        batch.delete(ref);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `students/${student.nis}`);
  }
}

export async function saveHomeroomNote(
  student: StudentRecord,
  homeroomNote: string,
): Promise<void> {
  const cleanNote = homeroomNote.trim().slice(0, 1200);
  if (!cleanNote) {
    throw new Error('Catatan wali kelas tidak boleh kosong.');
  }
  const notifId = makeSafeId('n');
  const batch = writeBatch(db);
  batch.update(doc(db, 'students', student.nis), {
    homeroomNote: cleanNote,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'students', student.nis, 'notifications', notifId), {
    id: notifId,
    nis: student.nis,
    type: 'note',
    title: 'Catatan Wali Kelas Diperbarui',
    message: `${student.homeroomTeacher} memperbarui catatan perkembangan belajar untuk ${student.name}.`.slice(
      0,
      500,
    ),
    createdAt: serverTimestamp(),
    read: false,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `students/${student.nis}`);
  }
}

export async function saveBulkLearningScores(params: {
  subject: string;
  assessmentType: LearningScoreType;
  title: string;
  kkm: number;
  teacherName: string;
  date: string;
  defaultNote: string;
  entries: Array<{ nis: string; score: number; note?: string }>;
}): Promise<number> {
  const cleanSubject = params.subject.trim().slice(0, 100);
  const cleanTitle = params.title.trim().slice(0, 160);
  const cleanTeacher = params.teacherName.trim().slice(0, 120);
  const cleanDate = params.date.trim();
  const fallbackNote = params.defaultNote.trim();

  const batch = writeBatch(db);
  for (const row of params.entries) {
    const scoreId = makeSafeId('ls');
    const notifId = makeSafeId('n');
    const cleanNote = (
      row.note?.trim() ||
      fallbackNote ||
      (row.score >= params.kkm
        ? 'Tuntas sesuai capaian pembelajaran.'
        : 'Perlu pendampingan tambahan pada materi ini.')
    ).slice(0, 400);

    batch.set(doc(db, 'students', row.nis, 'learningScores', scoreId), {
      id: scoreId,
      nis: row.nis,
      subject: cleanSubject,
      assessmentType: params.assessmentType,
      title: cleanTitle,
      score: row.score,
      kkm: params.kkm,
      teacherName: cleanTeacher,
      note: cleanNote,
      date: cleanDate,
      createdAt: serverTimestamp(),
    });

    batch.set(doc(db, 'students', row.nis, 'progress', 'p-current'), {
      id: 'p-current',
      nis: row.nis,
      label: 'Saat Ini',
      averageScore: row.score,
      recordedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'students', row.nis, 'notifications', notifId), {
      id: notifId,
      nis: row.nis,
      type: 'grade',
      title: `Nilai Pembelajaran Baru: ${cleanSubject}`.slice(0, 160),
      message: `${params.assessmentType} (${cleanTitle}) — Nilai ${row.score} (KKM ${params.kkm}).`.slice(
        0,
        500,
      ),
      createdAt: serverTimestamp(),
      read: false,
    });
  }

  try {
    await batch.commit();
    return params.entries.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'students/*/learningScores');
  }
}

export async function saveSingleLearningScore(params: {
  nis: string;
  subject: string;
  assessmentType: LearningScoreType;
  title: string;
  score: number;
  kkm: number;
  teacherName: string;
  date: string;
  note: string;
}): Promise<void> {
  await saveBulkLearningScores({
    subject: params.subject,
    assessmentType: params.assessmentType,
    title: params.title,
    kkm: params.kkm,
    teacherName: params.teacherName,
    date: params.date,
    defaultNote: params.note,
    entries: [{ nis: params.nis, score: params.score, note: params.note }],
  });
}

export async function deleteLearningScore(nis: string, scoreId: string): Promise<void> {
  const path = `students/${nis}/learningScores/${scoreId}`;
  try {
    await deleteDoc(doc(db, 'students', nis, 'learningScores', scoreId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function toggleStudentRaporPublish(
  student: StudentRecord,
  published: boolean,
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'students', student.nis), {
    raporPublished: published,
    raporPublishedAt: published ? serverTimestamp() : null,
    updatedAt: serverTimestamp(),
  });
  if (published) {
    const notifId = makeSafeId('n');
    batch.set(doc(db, 'students', student.nis, 'notifications', notifId), {
      id: notifId,
      nis: student.nis,
      type: 'rapor',
      title: 'Rapor Nilai Semester Dipublikasikan',
      message: `${student.homeroomTeacher} telah mempublikasikan Rapor Nilai Semester ${student.semester} untuk ${student.name}.`.slice(
        0,
        500,
      ),
      createdAt: serverTimestamp(),
      read: false,
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `students/${student.nis}`);
  }
}

export async function bulkToggleRaporPublish(
  students: StudentRecord[],
  published: boolean,
): Promise<number> {
  if (students.length === 0) return 0;
  const batch = writeBatch(db);
  for (const student of students) {
    batch.update(doc(db, 'students', student.nis), {
      raporPublished: published,
      raporPublishedAt: published ? serverTimestamp() : null,
      updatedAt: serverTimestamp(),
    });
    if (published) {
      const notifId = makeSafeId('n');
      batch.set(doc(db, 'students', student.nis, 'notifications', notifId), {
        id: notifId,
        nis: student.nis,
        type: 'rapor',
        title: 'Rapor Nilai Semester Dipublikasikan',
        message: `${student.homeroomTeacher} telah mempublikasikan Rapor Nilai Semester ${student.semester} untuk ${student.name}.`.slice(
          0,
          500,
        ),
        createdAt: serverTimestamp(),
        read: false,
      });
    }
  }

  try {
    await batch.commit();
    return students.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'students/*');
  }
}

export async function saveSingleSubjectGrade(params: {
  gradeId?: string | null;
  student: StudentRecord;
  subject: string;
  teacherName: string;
  kkm: number;
  tugas: number;
  uh: number;
  uts: number;
  uas: number;
  description: string;
}): Promise<{ finalScore: number; predicate: GradePredicate }> {
  const cleanSubject = params.subject.trim().slice(0, 100);
  const id = params.gradeId?.trim() || subjectToDocId(cleanSubject);
  const finalScore = computeFinalScore(params.tugas, params.uh, params.uts, params.uas);
  const predicate = computePredicate(finalScore);
  const cleanDesc = (
    params.description.trim() ||
    `Menunjukkan penguasaan kompetensi dasar pada mata pelajaran ${cleanSubject}.`
  ).slice(0, 600);

  const batch = writeBatch(db);
  batch.set(doc(db, 'students', params.student.nis, 'grades', id), {
    id,
    nis: params.student.nis,
    subject: cleanSubject,
    teacherName: params.teacherName.trim().slice(0, 120) || params.student.homeroomTeacher,
    kkm: params.kkm,
    tugas: params.tugas,
    uh: params.uh,
    uts: params.uts,
    uas: params.uas,
    finalScore,
    predicate,
    description: cleanDesc,
    updatedAt: serverTimestamp(),
  });

  if (params.student.raporPublished) {
    const notifId = makeSafeId('n');
    batch.set(doc(db, 'students', params.student.nis, 'notifications', notifId), {
      id: notifId,
      nis: params.student.nis,
      type: 'rapor',
      title: `Pembaruan Rapor: ${cleanSubject}`.slice(0, 160),
      message: `${params.student.homeroomTeacher} memperbarui nilai rapor ${cleanSubject} — Nilai Akhir ${finalScore} (Predikat ${predicate}).`.slice(
        0,
        500,
      ),
      createdAt: serverTimestamp(),
      read: false,
    });
  }

  try {
    await batch.commit();
    return { finalScore, predicate };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `students/${params.student.nis}/grades/${id}`);
  }
}

export async function saveBulkSubjectGrades(params: {
  subject: string;
  teacherName: string;
  kkm: number;
  defaultDescription: string;
  studentsByNis: Map<string, StudentRecord>;
  entries: Array<{
    nis: string;
    tugas: number;
    uh: number;
    uts: number;
    uas: number;
    description?: string;
  }>;
}): Promise<number> {
  const cleanSubject = params.subject.trim().slice(0, 100);
  const gradeId = subjectToDocId(cleanSubject);
  const cleanTeacher = params.teacherName.trim().slice(0, 120) || DEFAULT_HOMEROOM_TEACHER;
  const fallbackDesc =
    params.defaultDescription.trim() ||
    `Menunjukkan penguasaan kompetensi dasar yang baik pada mata pelajaran ${cleanSubject}.`;

  const batch = writeBatch(db);
  for (const row of params.entries) {
    const student = params.studentsByNis.get(row.nis);
    if (!student) continue;
    const finalScore = computeFinalScore(row.tugas, row.uh, row.uts, row.uas);
    const predicate = computePredicate(finalScore);
    const desc = (row.description?.trim() || fallbackDesc).slice(0, 600);

    batch.set(doc(db, 'students', student.nis, 'grades', gradeId), {
      id: gradeId,
      nis: student.nis,
      subject: cleanSubject,
      teacherName: cleanTeacher,
      kkm: params.kkm,
      tugas: row.tugas,
      uh: row.uh,
      uts: row.uts,
      uas: row.uas,
      finalScore,
      predicate,
      description: desc,
      updatedAt: serverTimestamp(),
    });

    if (student.raporPublished) {
      const notifId = makeSafeId('n');
      batch.set(doc(db, 'students', student.nis, 'notifications', notifId), {
        id: notifId,
        nis: student.nis,
        type: 'rapor',
        title: `Pembaruan Rapor: ${cleanSubject}`.slice(0, 160),
        message: `${student.homeroomTeacher} memperbarui nilai rapor ${cleanSubject} — Nilai Akhir ${finalScore} (Predikat ${predicate}).`.slice(
          0,
          500,
        ),
        createdAt: serverTimestamp(),
        read: false,
      });
    }
  }

  try {
    await batch.commit();
    return params.entries.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'students/*/grades');
  }
}

export async function deleteSubjectGrade(nis: string, gradeId: string): Promise<void> {
  const path = `students/${nis}/grades/${gradeId}`;
  try {
    await deleteDoc(doc(db, 'students', nis, 'grades', gradeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveBulkAsasSubjectScores(params: {
  subject: string;
  teacherName: string;
  kkm: number;
  defaultDescription: string;
  publishToParents: boolean;
  studentsByNis: Map<string, StudentRecord>;
  entries: Array<{
    nis: string;
    score: number;
    description?: string;
  }>;
}): Promise<number> {
  const cleanSubject = params.subject.trim().slice(0, 100);
  const gradeId = subjectToDocId(cleanSubject);
  const cleanTeacher = params.teacherName.trim().slice(0, 120) || DEFAULT_HOMEROOM_TEACHER;
  const fallbackDesc =
    params.defaultDescription.trim() ||
    `Capaian ASAS Semester Ganjil pada mata pelajaran ${cleanSubject}.`;

  const batch = writeBatch(db);
  for (const row of params.entries) {
    const student = params.studentsByNis.get(row.nis);
    if (!student) continue;
    const score = Math.max(0, Math.min(100, Math.round(row.score)));
    const predicate = computePredicate(score, params.kkm);
    const desc = (row.description?.trim() || fallbackDesc).slice(0, 600);

    batch.set(doc(db, 'students', student.nis, 'grades', gradeId), {
      id: gradeId,
      nis: student.nis,
      subject: cleanSubject,
      teacherName: cleanTeacher,
      kkm: params.kkm,
      tugas: score,
      uh: score,
      uts: score,
      uas: score,
      finalScore: score,
      predicate,
      description: desc,
      updatedAt: serverTimestamp(),
    });

    if (params.publishToParents && !student.raporPublished) {
      batch.update(doc(db, 'students', student.nis), {
        raporPublished: true,
        raporPublishedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (params.publishToParents || student.raporPublished) {
      const notifId = makeSafeId('n');
      batch.set(doc(db, 'students', student.nis, 'notifications', notifId), {
        id: notifId,
        nis: student.nis,
        type: 'rapor',
        title: `Nilai ASAS Ganjil: ${cleanSubject}`.slice(0, 160),
        message: `${student.homeroomTeacher} menginput hasil ASAS Semester Ganjil ${cleanSubject} — Nilai ${score} (Predikat ${predicate}).`.slice(
          0,
          500,
        ),
        createdAt: serverTimestamp(),
        read: false,
      });
    }
  }

  try {
    await batch.commit();
    return params.entries.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'students/*/grades');
  }
}

export async function saveStudentAllAsasScores(params: {
  student: StudentRecord;
  teacherName: string;
  kkm?: number;
  publishToParents: boolean;
  entries: Array<{
    subject: string;
    score: number;
    kkm?: number;
    description?: string;
  }>;
}): Promise<number> {
  if (params.entries.length === 0) return 0;
  const cleanTeacher =
    params.teacherName.trim().slice(0, 120) || params.student.homeroomTeacher;
  const batch = writeBatch(db);
  let totalScore = 0;

  for (const entry of params.entries) {
    const cleanSubject = entry.subject.trim().slice(0, 100);
    const gradeId = subjectToDocId(cleanSubject);
    const score = Math.max(0, Math.min(100, Math.round(entry.score)));
    const subjectKkm = Math.max(
      0,
      Math.min(
        100,
        Math.round(entry.kkm ?? params.kkm ?? getDefaultKkmForSubject(cleanSubject)),
      ),
    );
    const predicate = computePredicate(score, subjectKkm);
    const desc = (
      entry.description?.trim() ||
      `Capaian ASAS Semester Ganjil pada mata pelajaran ${cleanSubject}.`
    ).slice(0, 600);
    totalScore += score;

    batch.set(doc(db, 'students', params.student.nis, 'grades', gradeId), {
      id: gradeId,
      nis: params.student.nis,
      subject: cleanSubject,
      teacherName: cleanTeacher,
      kkm: subjectKkm,
      tugas: score,
      uh: score,
      uts: score,
      uas: score,
      finalScore: score,
      predicate,
      description: desc,
      updatedAt: serverTimestamp(),
    });
  }

  const avg = Number((totalScore / params.entries.length).toFixed(1));
  batch.set(doc(db, 'students', params.student.nis, 'progress', 'p-current'), {
    id: 'p-current',
    nis: params.student.nis,
    label: 'ASAS Ganjil',
    averageScore: avg,
    recordedAt: serverTimestamp(),
  });

  if (params.publishToParents && !params.student.raporPublished) {
    batch.update(doc(db, 'students', params.student.nis), {
      raporPublished: true,
      raporPublishedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  if (params.publishToParents || params.student.raporPublished) {
    const notifId = makeSafeId('n');
    batch.set(doc(db, 'students', params.student.nis, 'notifications', notifId), {
      id: notifId,
      nis: params.student.nis,
      type: 'rapor',
      title: 'Hasil ASAS Semester Ganjil Diperbarui',
      message: `${params.student.homeroomTeacher} memperbarui ${params.entries.length} nilai ASAS Semester Ganjil untuk ${params.student.name} (Rata-rata ${avg}).`.slice(
        0,
        500,
      ),
      createdAt: serverTimestamp(),
      read: false,
    });
  }

  try {
    await batch.commit();
    return params.entries.length;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `students/${params.student.nis}/grades`,
    );
  }
}

export async function saveBulkAsasMatrixScores(params: {
  teacherName: string;
  kkm?: number;
  kkmBySubject?: Partial<Record<string, number>>;
  publishToParents: boolean;
  studentsByNis: Map<string, StudentRecord>;
  entries: Array<{
    nis: string;
    scores: Array<{ subject: string; score: number; kkm?: number }>;
  }>;
}): Promise<{ studentCount: number; gradeCount: number }> {
  const cleanTeacher = params.teacherName.trim().slice(0, 120) || DEFAULT_HOMEROOM_TEACHER;
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  let gradeCount = 0;
  let studentCount = 0;

  for (const row of params.entries) {
    const student = params.studentsByNis.get(row.nis);
    if (!student || row.scores.length === 0) continue;
    studentCount++;

    let totalScore = 0;
    for (const item of row.scores) {
      const cleanSubject = item.subject.trim().slice(0, 100);
      const gradeId = subjectToDocId(cleanSubject);
      const score = Math.max(0, Math.min(100, Math.round(item.score)));
      const subjectKkm = Math.max(
        0,
        Math.min(
          100,
          Math.round(
            item.kkm ??
              params.kkmBySubject?.[cleanSubject] ??
              getDefaultKkmForSubject(cleanSubject) ??
              params.kkm ??
              75,
          ),
        ),
      );
      const predicate = computePredicate(score, subjectKkm);
      const desc = `Capaian ASAS Semester Ganjil pada mata pelajaran ${cleanSubject}.`.slice(
        0,
        600,
      );
      totalScore += score;
      gradeCount++;

      ops.push((batch) => {
        batch.set(doc(db, 'students', student.nis, 'grades', gradeId), {
          id: gradeId,
          nis: student.nis,
          subject: cleanSubject,
          teacherName: cleanTeacher,
          kkm: subjectKkm,
          tugas: score,
          uh: score,
          uts: score,
          uas: score,
          finalScore: score,
          predicate,
          description: desc,
          updatedAt: serverTimestamp(),
        });
      });
    }

    const avg = Number((totalScore / row.scores.length).toFixed(1));
    ops.push((batch) => {
      batch.set(doc(db, 'students', student.nis, 'progress', 'p-current'), {
        id: 'p-current',
        nis: student.nis,
        label: 'ASAS Ganjil',
        averageScore: avg,
        recordedAt: serverTimestamp(),
      });
    });

    if (params.publishToParents && !student.raporPublished) {
      ops.push((batch) => {
        batch.update(doc(db, 'students', student.nis), {
          raporPublished: true,
          raporPublishedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
    }

    if (params.publishToParents || student.raporPublished) {
      const notifId = makeSafeId('n');
      ops.push((batch) => {
        batch.set(doc(db, 'students', student.nis, 'notifications', notifId), {
          id: notifId,
          nis: student.nis,
          type: 'rapor',
          title: 'Hasil ASAS Semester Ganjil Diperbarui',
          message: `${student.homeroomTeacher} mengunggah ${row.scores.length} nilai ASAS Semester Ganjil untuk ${student.name} (Rata-rata ${avg}).`.slice(
            0,
            500,
          ),
          createdAt: serverTimestamp(),
          read: false,
        });
      });
    }
  }

  try {
    for (let i = 0; i < ops.length; i += 350) {
      const batch = writeBatch(db);
      for (const apply of ops.slice(i, i + 350)) {
        apply(batch);
      }
      await batch.commit();
    }
    return { studentCount, gradeCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'students/*/grades');
  }
}

export async function saveSingleAttendance(params: {
  student: StudentRecord;
  date: string;
  status: AttendanceStatus;
  note: string;
}): Promise<void> {
  const cleanDate = params.date.trim();
  const cleanNote = (
    params.note.trim() || (params.status === 'Hadir' ? 'Tepat waktu' : '-')
  ).slice(0, 300);
  const notifId = makeSafeId('n');

  const batch = writeBatch(db);
  batch.set(doc(db, 'students', params.student.nis, 'attendance', cleanDate), {
    id: cleanDate,
    nis: params.student.nis,
    date: cleanDate,
    status: params.status,
    note: cleanNote,
    recordedBy: params.student.homeroomTeacher,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'students', params.student.nis, 'notifications', notifId), {
    id: notifId,
    nis: params.student.nis,
    type: 'attendance',
    title: `Absensi Harian: ${params.status}`.slice(0, 160),
    message: `Kehadiran tanggal ${cleanDate} tercatat ${params.status} (${cleanNote}).`.slice(
      0,
      500,
    ),
    createdAt: serverTimestamp(),
    read: false,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `students/${params.student.nis}/attendance/${cleanDate}`,
    );
  }
}

export async function saveBulkAttendance(params: {
  date: string;
  studentsByNis: Map<string, StudentRecord>;
  entries: Array<{ nis: string; status: AttendanceStatus; note: string }>;
}): Promise<number> {
  const cleanDate = params.date.trim();
  const batch = writeBatch(db);

  for (const row of params.entries) {
    const student = params.studentsByNis.get(row.nis);
    if (!student) continue;
    const cleanNote = (
      row.note.trim() || (row.status === 'Hadir' ? 'Tepat waktu' : '-')
    ).slice(0, 300);
    const notifId = makeSafeId('n');

    batch.set(doc(db, 'students', student.nis, 'attendance', cleanDate), {
      id: cleanDate,
      nis: student.nis,
      date: cleanDate,
      status: row.status,
      note: cleanNote,
      recordedBy: student.homeroomTeacher,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'students', student.nis, 'notifications', notifId), {
      id: notifId,
      nis: student.nis,
      type: 'attendance',
      title: `Absensi Harian: ${row.status}`.slice(0, 160),
      message: `Kehadiran tanggal ${cleanDate} tercatat ${row.status} (${cleanNote}).`.slice(
        0,
        500,
      ),
      createdAt: serverTimestamp(),
      read: false,
    });
  }

  try {
    await batch.commit();
    return params.entries.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'students/*/attendance');
  }
}

export async function addScheduleSlot(params: {
  className: string;
  day: DayOfWeek;
  startTime: string;
  endTime: string;
  subject: string;
  teacher: string;
  room: string;
}): Promise<void> {
  const id = makeSafeId('s');
  const path = `schedules/${id}`;
  try {
    await setDoc(doc(db, 'schedules', id), {
      id,
      className: params.className.trim().slice(0, 32),
      day: params.day,
      startTime: params.startTime.trim(),
      endTime: params.endTime.trim(),
      subject: params.subject.trim().slice(0, 100),
      teacher: params.teacher.trim().slice(0, 120),
      room: params.room.trim().slice(0, 64),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteScheduleSlot(scheduleId: string): Promise<void> {
  const path = `schedules/${scheduleId}`;
  try {
    await deleteDoc(doc(db, 'schedules', scheduleId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function sendTeacherReply(params: {
  student: StudentRecord;
  senderUid: string;
  category: MessageCategory;
  content: string;
}): Promise<void> {
  const msgId = makeSafeId('m');
  const notifId = makeSafeId('n');
  const trimmed = params.content.trim().slice(0, 1000);
  if (!trimmed) return;

  const batch = writeBatch(db);
  batch.set(doc(db, 'students', params.student.nis, 'messages', msgId), {
    id: msgId,
    nis: params.student.nis,
    senderRole: 'teacher',
    senderName: params.student.homeroomTeacher,
    senderUid: params.senderUid,
    category: params.category,
    content: trimmed,
    createdAt: serverTimestamp(),
  });
  batch.set(doc(db, 'students', params.student.nis, 'notifications', notifId), {
    id: notifId,
    nis: params.student.nis,
    type: 'message',
    title: 'Pesan Baru dari Wali Kelas',
    message: `${params.student.homeroomTeacher}: "${trimmed.slice(0, 90)}${trimmed.length > 90 ? '...' : ''}"`.slice(
      0,
      500,
    ),
    createdAt: serverTimestamp(),
    read: false,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `students/${params.student.nis}/messages/${msgId}`,
    );
  }
}

// --- Explicit One-Time Sample Data Seeding (Teacher Click Only) ---

export async function seedInitialSchoolData(teacherUid: string): Promise<boolean> {
  const metaSnap = await getDoc(doc(db, 'settings', 'seedMeta'));
  if (metaSnap.exists()) {
    return false;
  }

  const sampleStudents: Array<
    Omit<StudentRecord, 'raporPublishedAt' | 'activeClaimKey'>
  > = [
    {
      nis: '2024001',
      name: 'Aisyah Putri Maharani',
      birthDate: '2014-05-14',
      className: DEFAULT_CLASS_NAME,
      semester: 'Ganjil',
      academicYear: DEFAULT_ACADEMIC_YEAR,
      schoolName: DEFAULT_SCHOOL_NAME,
      homeroomTeacher: DEFAULT_HOMEROOM_TEACHER,
      homeroomNote:
        'Aisyah menunjukkan hasil ASAS Semester Ganjil yang sangat konsisten pada 10 mata pelajaran Kelas 6.',
      parentName: 'Bapak Hendra Wijaya',
      raporPublished: true,
      accessCode: 'AISYAH01',
    },
    {
      nis: '2024002',
      name: 'Bima Pratama Putra',
      birthDate: '2014-09-21',
      className: DEFAULT_CLASS_NAME,
      semester: 'Ganjil',
      academicYear: DEFAULT_ACADEMIC_YEAR,
      schoolName: DEFAULT_SCHOOL_NAME,
      homeroomTeacher: DEFAULT_HOMEROOM_TEACHER,
      homeroomNote:
        'Bima unggul pada hasil ASAS Matematika dan PJOK. Terus pertahankan ketekunan membaca pada Bahasa Indonesia dan BTQ.',
      parentName: 'Ibu Sari Kusuma',
      raporPublished: true,
      accessCode: 'BIMA02',
    },
    {
      nis: '2024003',
      name: 'Nadia Kirana Sari',
      birthDate: '2014-02-08',
      className: DEFAULT_CLASS_NAME,
      semester: 'Ganjil',
      academicYear: DEFAULT_ACADEMIC_YEAR,
      schoolName: DEFAULT_SCHOOL_NAME,
      homeroomTeacher: DEFAULT_HOMEROOM_TEACHER,
      homeroomNote:
        'Nadia meraih capaian ASAS Semester Ganjil yang sangat baik terutama di IPAS, Seni, dan Bahasa Inggris.',
      parentName: 'Bapak Agus Santoso',
      raporPublished: true,
      accessCode: 'NADIA03',
    },
  ];

  const asasSampleMatrix: Record<string, Array<{ subject: string; score: number; teacher: string; desc: string }>> = {
    '2024001': [
      { subject: 'PAI', score: 94, teacher: 'Bpk. Ahmad Fauzi, S.Pd.I.', desc: 'Sangat baik dalam pemahaman akhlak terpuji dan tajwid.' },
      { subject: 'Pancasila', score: 90, teacher: DEFAULT_HOMEROOM_TEACHER, desc: 'Memahami penerapan nilai Pancasila dan musyawarah dengan sangat baik.' },
      { subject: 'Bahasa Indonesia', score: 91, teacher: DEFAULT_HOMEROOM_TEACHER, desc: 'Terampil memahami teks eksplanasi dan menyusun kalimat efektif.' },
      { subject: 'Matematika', score: 92, teacher: DEFAULT_HOMEROOM_TEACHER, desc: 'Menguasai operasi hitung pecahan, desimal, dan bangun ruang.' },
      { subject: 'IPAS', score: 95, teacher: DEFAULT_HOMEROOM_TEACHER, desc: 'Sangat teliti menjelaskan konsep energi listrik dan sistem gerak.' },
      { subject: 'Seni', score: 89, teacher: DEFAULT_HOMEROOM_TEACHER, desc: 'Kreatif dalam karya seni rupa dan prakarya tematik.' },
      { subject: 'PJOK', score: 88, teacher: 'Bpk. Hendro Susilo, S.Pd.', desc: 'Aktif mengikuti kebugaran jasmani dan permainan bola besar.' },
      { subject: 'Bahasa Inggris', score: 90, teacher: 'Ms. Clara Wijaya, S.Pd.', desc: 'Menguasai kosakata aktivitas harian dan kalimat sederhana.' },
      { subject: 'Bahasa Jawa', score: 87, teacher: DEFAULT_HOMEROOM_TEACHER, desc: 'Mampu membaca teks aksara Jawa dan unggah-ungguh basa dengan baik.' },
      { subject: 'BTQ', score: 96, teacher: 'Bpk. Ahmad Fauzi, S.Pd.I.', desc: 'Bacaan Al-Qur’an tartil dan penulisan huruf hijaiyah sangat rapi.' },
    ],
    '2024002': [
      { subject: 'PAI', score: 86, teacher: 'Bpk. Ahmad Fauzi, S.Pd.I.', desc: 'Baik dalam pemahaman materi ibadah dan kisah teladan.' },
      { subject: 'Pancasila', score: 85, teacher: DEFAULT_HOMEROOM_TEACHER, desc: 'Mampu mengidentifikasi hak dan kewajiban warga sekolah.' },
      { subject: 'Bahasa Indonesia', score: 83, teacher: DEFAULT_HOMEROOM_TEACHER, desc: 'Baik dalam memahami ide pokok bacaan.' },
      { subject: 'Matematika', score: 91, teacher: DEFAULT_HOMEROOM_TEACHER, desc: 'Cepat dan akurat menyelesaikan soal hitung campuran.' },
      { subject: 'IPAS', score: 88, teacher: DEFAULT_HOMEROOM_TEACHER, desc: 'Antusias memahami materi tata surya dan ekosistem.' },
      { subject: 'Seni', score: 84, teacher: DEFAULT_HOMEROOM_TEACHER, desc: 'Baik dalam berkarya seni musik dan rupa.' },
      { subject: 'PJOK', score: 95, teacher: 'Bpk. Hendro Susilo, S.Pd.', desc: 'Sangat unggul pada ketangkasan dan sportivitas tim.' },
      { subject: 'Bahasa Inggris', score: 84, teacher: 'Ms. Clara Wijaya, S.Pd.', desc: 'Berkembang baik dalam pemahaman bacaan sederhana.' },
      { subject: 'Bahasa Jawa', score: 82, teacher: DEFAULT_HOMEROOM_TEACHER, desc: 'Cukup lancar menggunakan basa krama dalam dialog.' },
      { subject: 'BTQ', score: 88, teacher: 'Bpk. Ahmad Fauzi, S.Pd.I.', desc: 'Kelancaran membaca surah pendek semakin meningkat.' },
    ],
    '2024003': [
      { subject: 'PAI', score: 92, teacher: 'Bpk. Ahmad Fauzi, S.Pd.I.', desc: 'Sangat baik dalam hafalan dan pemahaman hukum bacaan.' },
      { subject: 'Pancasila', score: 91, teacher: DEFAULT_HOMEROOM_TEACHER, desc: 'Aktif berdiskusi tentang persatuan dalam keberagaman.' },
      { subject: 'Bahasa Indonesia', score: 93, teacher: DEFAULT_HOMEROOM_TEACHER, desc: 'Sangat rapi dalam menyusun ringkasan dan paragraf ilmiah.' },
      { subject: 'Matematika', score: 90, teacher: DEFAULT_HOMEROOM_TEACHER, desc: 'Teliti mengerjakan soal cerita dan bangun datar.' },
      { subject: 'IPAS', score: 96, teacher: DEFAULT_HOMEROOM_TEACHER, desc: 'Capaian tertinggi pada pemahaman konsep sains terapan.' },
      { subject: 'Seni', score: 94, teacher: DEFAULT_HOMEROOM_TEACHER, desc: 'Detail dan estetika karya seni sangat menonjol.' },
      { subject: 'PJOK', score: 89, teacher: 'Bpk. Hendro Susilo, S.Pd.', desc: 'Menguasai gerak dasar kebugaran dengan baik.' },
      { subject: 'Bahasa Inggris', score: 93, teacher: 'Ms. Clara Wijaya, S.Pd.', desc: 'Pelafalan dan struktur kalimat sangat baik.' },
      { subject: 'Bahasa Jawa', score: 90, teacher: DEFAULT_HOMEROOM_TEACHER, desc: 'Sangat baik dalam memahami geguritan dan aksara Jawa.' },
      { subject: 'BTQ', score: 94, teacher: 'Bpk. Ahmad Fauzi, S.Pd.I.', desc: 'Penulisan dan bacaan tajwid sudah sangat baik.' },
    ],
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'settings', 'school'), {
      schoolName: DEFAULT_SCHOOL_NAME,
      academicYear: DEFAULT_ACADEMIC_YEAR,
      homeroomTeacher: DEFAULT_HOMEROOM_TEACHER,
      heroImageUrl: DEFAULT_HERO_IMAGE_URL,
      latestInfo: DEFAULT_LATEST_INFO,
      latestInfoLabel: DEFAULT_LATEST_INFO_LABEL,
      latestInfoActive: true,
      latestInfoSpeed: DEFAULT_LATEST_INFO_SPEED,
      latestInfoPauseOnHover: DEFAULT_LATEST_INFO_PAUSE_ON_HOVER,
      latestInfoUpdatedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (const s of sampleStudents) {
      const claimKey = await computeStudentClaimKey(s.nis, s.accessCode);
      batch.set(doc(db, 'students', s.nis), {
        ...s,
        activeClaimKey: claimKey,
        raporPublished: true,
        raporPublishedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'studentClaimIndex', claimKey), {
        nis: s.nis,
        createdAt: serverTimestamp(),
      });

      const items = asasSampleMatrix[s.nis] ?? [];
      for (const item of items) {
        const id = subjectToDocId(item.subject);
        const itemKkm = getDefaultKkmForSubject(item.subject);
        batch.set(doc(db, 'students', s.nis, 'grades', id), {
          id,
          nis: s.nis,
          subject: item.subject,
          teacherName: item.teacher,
          kkm: itemKkm,
          tugas: item.score,
          uh: item.score,
          uts: item.score,
          uas: item.score,
          finalScore: item.score,
          predicate: computePredicate(item.score, itemKkm),
          description: item.desc,
          updatedAt: serverTimestamp(),
        });
      }
    }

    // Initial progress & attendance
    for (const s of sampleStudents) {
      const items = asasSampleMatrix[s.nis] ?? [];
      const avg =
        items.length > 0
          ? Number(
              (items.reduce((acc, i) => acc + i.score, 0) / items.length).toFixed(1),
            )
          : 90;
      batch.set(doc(db, 'students', s.nis, 'progress', 'p-current'), {
        id: 'p-current',
        nis: s.nis,
        label: 'ASAS Ganjil',
        averageScore: avg,
        recordedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'students', s.nis, 'attendance', '2026-12-08'), {
        id: '2026-12-08',
        nis: s.nis,
        date: '2026-12-08',
        status: 'Hadir',
        note: 'Tepat waktu',
        recordedBy: DEFAULT_HOMEROOM_TEACHER,
        updatedAt: serverTimestamp(),
      });
    }

    // Sample schedule slots for Class 6
    const sampleSchedule: Array<{
      id: string;
      day: DayOfWeek;
      startTime: string;
      endTime: string;
      subject: string;
      teacher: string;
      room: string;
    }> = [
      { id: 's-1', day: 'Senin', startTime: '07:45', endTime: '09:15', subject: 'Matematika', teacher: DEFAULT_HOMEROOM_TEACHER, room: 'Ruang Kelas 6' },
      { id: 's-2', day: 'Senin', startTime: '09:35', endTime: '11:05', subject: 'Bahasa Indonesia', teacher: DEFAULT_HOMEROOM_TEACHER, room: 'Ruang Kelas 6' },
      { id: 's-3', day: 'Selasa', startTime: '07:15', endTime: '08:45', subject: 'IPAS', teacher: DEFAULT_HOMEROOM_TEACHER, room: 'Ruang Kelas 6' },
      { id: 's-4', day: 'Rabu', startTime: '07:15', endTime: '08:45', subject: 'PJOK', teacher: 'Bpk. Hendro Susilo, S.Pd.', room: 'Lapangan Sekolah' },
      { id: 's-5', day: 'Kamis', startTime: '10:35', endTime: '12:00', subject: 'Bahasa Inggris', teacher: 'Ms. Clara Wijaya, S.Pd.', room: 'Ruang Kelas 6' },
      { id: 's-6', day: 'Jumat', startTime: '07:15', endTime: '08:30', subject: 'PAI & BTQ', teacher: 'Bpk. Ahmad Fauzi, S.Pd.I.', room: 'Ruang Kelas 6' },
    ];
    for (const sc of sampleSchedule) {
      batch.set(doc(db, 'schedules', sc.id), {
        ...sc,
        className: DEFAULT_CLASS_NAME,
        createdAt: serverTimestamp(),
      });
    }

    batch.set(doc(db, 'students', '2024001', 'messages', 'm-1'), {
      id: 'm-1',
      nis: '2024001',
      senderRole: 'teacher',
      senderName: DEFAULT_HOMEROOM_TEACHER,
      senderUid: teacherUid,
      category: 'Konsultasi',
      content:
        'Selamat pagi Bapak Hendra, hasil nilai ASAS Semester Ganjil Aisyah untuk 10 mata pelajaran Kelas 6 sudah diterbitkan. Silakan dicek pada menu Hasil ASAS.',
      createdAt: serverTimestamp(),
    });

    batch.set(doc(db, 'settings', 'seedMeta'), {
      seeded: true,
      seededBy: teacherUid,
      seededAt: serverTimestamp(),
    });

    await batch.commit();
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/seedMeta');
  }
}
