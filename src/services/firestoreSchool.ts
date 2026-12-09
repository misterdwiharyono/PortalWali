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
  ScheduleItem,
  SchoolSettings,
  StudentRecord,
  SubjectGrade,
} from '../types';

export const TEACHER_ADMIN_EMAIL = 'misterdwiharyono@gmail.com';
export const DEFAULT_SCHOOL_NAME = 'SDN 2 Barukan';
export const DEFAULT_ACADEMIC_YEAR = '2026/2027';
export const DEFAULT_CLASS_NAME = '6';
export const DEFAULT_HOMEROOM_TEACHER = 'Ibu Ratna Dewi, S.Pd.';
export const MAX_STUDENTS_PER_CLASS = 35;
export const MAX_PARENT_LEARNING_SCORES = 10;
export const DEFAULT_HERO_IMAGE_URL =
  '/src/assets/images/hero_school_portal_1796806861476.jpg';

export const DEFAULT_SCHOOL_SETTINGS: SchoolSettings = {
  schoolName: DEFAULT_SCHOOL_NAME,
  academicYear: DEFAULT_ACADEMIC_YEAR,
  heroImageUrl: DEFAULT_HERO_IMAGE_URL,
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

export function computePredicate(score: number): GradePredicate {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 75) return 'C';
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

export async function computeStudentClaimKey(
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

// --- Mappers ---

function mapStudentDoc(id: string, data: Record<string, unknown>): StudentRecord {
  return {
    nis: typeof data.nis === 'string' ? data.nis : id,
    name: String(data.name ?? ''),
    birthDate: String(data.birthDate ?? ''),
    className: String(data.className ?? DEFAULT_CLASS_NAME),
    semester: String(data.semester ?? 'Ganjil'),
    academicYear: String(data.academicYear ?? DEFAULT_ACADEMIC_YEAR),
    schoolName: String(data.schoolName ?? DEFAULT_SCHOOL_NAME),
    homeroomTeacher: String(data.homeroomTeacher ?? DEFAULT_HOMEROOM_TEACHER),
    homeroomNote: String(data.homeroomNote ?? ''),
    parentName: String(data.parentName ?? ''),
    raporPublished: Boolean(data.raporPublished),
    raporPublishedAt: toNullableIsoString(data.raporPublishedAt),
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
    teacherName: String(data.teacherName ?? ''),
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
    teacherName: String(data.teacherName ?? ''),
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
    recordedBy: String(data.recordedBy ?? DEFAULT_HOMEROOM_TEACHER),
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
    teacher: String(data.teacher ?? ''),
    room: String(data.room ?? ''),
  };
}

function mapMessageDoc(id: string, data: Record<string, unknown>): ParentTeacherMessage {
  return {
    id: typeof data.id === 'string' ? data.id : id,
    nis: String(data.nis ?? ''),
    senderRole: data.senderRole === 'teacher' ? 'teacher' : 'parent',
    senderName: String(data.senderName ?? ''),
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
    message: String(data.message ?? ''),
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

export async function verifyAndLinkChild(
  uid: string,
  nis: string,
  birthDate: string,
): Promise<string> {
  const cleanNis = nis.trim();
  const cleanDob = birthDate.trim();
  if (!/^[a-zA-Z0-9_-]{3,32}$/.test(cleanNis) || !/^\d{4}-\d{2}-\d{2}$/.test(cleanDob)) {
    throw new Error('Masukkan format NIS dan tanggal lahir anak yang valid.');
  }

  const claimKey = await computeStudentClaimKey(cleanNis, cleanDob);
  const claimPath = `studentClaimIndex/${claimKey}`;
  let claimSnap;
  try {
    claimSnap = await getDoc(doc(db, 'studentClaimIndex', claimKey));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, claimPath);
  }

  if (!claimSnap.exists() || claimSnap.data()?.nis !== cleanNis) {
    throw new Error(
      'NIS atau tanggal lahir anak tidak sesuai, atau data siswa belum didaftarkan oleh wali kelas.',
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
        heroImageUrl:
          typeof d.heroImageUrl === 'string' ? d.heroImageUrl : DEFAULT_HERO_IMAGE_URL,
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
      handleFirestoreError(error, OperationType.GET, path);
    },
  );
}

export function subscribeLearningScores(
  nis: string,
  maxItems: number,
  onData: (scores: LearningScoreEntry[]) => void,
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
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export function subscribeGrades(
  nis: string,
  onData: (grades: SubjectGrade[]) => void,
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
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export function subscribeProgressHistory(
  nis: string,
  onData: (points: LearningProgressPoint[]) => void,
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
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export function subscribeAttendance(
  nis: string,
  onData: (records: AttendanceRecord[]) => void,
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
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export function subscribeMessages(
  nis: string,
  onData: (messages: ParentTeacherMessage[]) => void,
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
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export function subscribeNotifications(
  nis: string,
  onData: (notifications: AppNotification[]) => void,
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
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export function subscribeClassSchedule(
  className: string,
  onData: (items: ScheduleItem[]) => void,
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
      handleFirestoreError(error, OperationType.LIST, 'students');
    },
  );
}

export function subscribeAllSchedules(
  onData: (items: ScheduleItem[]) => void,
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

// --- Teacher Write Actions ---

export async function updateSchoolSettings(
  next: SchoolSettings,
  students: StudentRecord[],
): Promise<void> {
  const batch = writeBatch(db);
  batch.set(doc(db, 'settings', 'school'), {
    schoolName: next.schoolName.trim().slice(0, 120),
    academicYear: next.academicYear.trim().slice(0, 32),
    heroImageUrl: next.heroImageUrl.trim().slice(0, 500),
    updatedAt: serverTimestamp(),
  });
  for (const s of students) {
    batch.update(doc(db, 'students', s.nis), {
      schoolName: next.schoolName.trim().slice(0, 120),
      academicYear: next.academicYear.trim().slice(0, 32),
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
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
  schoolSettings: SchoolSettings;
  existingStudents: StudentRecord[];
}): Promise<StudentRecord> {
  const cleanNis = params.nis.trim();
  const cleanName = params.name.trim();
  const cleanDob = params.birthDate.trim();
  const cleanClass = params.className.trim() || DEFAULT_CLASS_NAME;
  const cleanParent = params.parentName.trim();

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

  const claimKey = await computeStudentClaimKey(cleanNis, cleanDob);
  const newStudent: StudentRecord = {
    nis: cleanNis,
    name: cleanName.slice(0, 120),
    birthDate: cleanDob,
    className: cleanClass.slice(0, 32),
    semester: 'Ganjil',
    academicYear: params.schoolSettings.academicYear,
    schoolName: params.schoolSettings.schoolName,
    homeroomTeacher: DEFAULT_HOMEROOM_TEACHER,
    homeroomNote: 'Siswa Kelas 6 terdaftar pada semester berjalan.',
    parentName: cleanParent.slice(0, 120),
    raporPublished: false,
    raporPublishedAt: null,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'students', cleanNis), {
    ...newStudent,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'studentClaimIndex', claimKey), {
    nis: cleanNis,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return newStudent;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `students/${cleanNis}`);
  }
}

export async function deleteStudentRecord(student: StudentRecord): Promise<void> {
  const claimKey = await computeStudentClaimKey(student.nis, student.birthDate);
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
  docRefs.push(doc(db, 'studentClaimIndex', claimKey));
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

  const sampleStudents: Array<Omit<StudentRecord, 'raporPublishedAt'> & { raporPublishedAt: null }> = [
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
        'Aisyah menunjukkan konsistensi belajar yang sangat baik di Kelas 6, aktif berdiskusi, dan memiliki sikap peduli terhadap teman sekelas.',
      parentName: 'Bapak Hendra Wijaya',
      raporPublished: false,
      raporPublishedAt: null,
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
        'Bima unggul pada pelajaran Matematika dan PJOK. Perlu sedikit tambahan latihan membaca pemahaman pada Bahasa Indonesia.',
      parentName: 'Ibu Sari Kusuma',
      raporPublished: false,
      raporPublishedAt: null,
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
        'Nadia sangat tekun mengerjakan tugas Kelas 6 tepat waktu dan memiliki ketertarikan tinggi pada percobaan IPAS.',
      parentName: 'Bapak Agus Santoso',
      raporPublished: false,
      raporPublishedAt: null,
    },
  ];

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'settings', 'school'), {
      schoolName: DEFAULT_SCHOOL_NAME,
      academicYear: DEFAULT_ACADEMIC_YEAR,
      heroImageUrl: DEFAULT_HERO_IMAGE_URL,
      updatedAt: serverTimestamp(),
    });

    for (const s of sampleStudents) {
      const claimKey = await computeStudentClaimKey(s.nis, s.birthDate);
      batch.set(doc(db, 'students', s.nis), {
        ...s,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'studentClaimIndex', claimKey), {
        nis: s.nis,
        createdAt: serverTimestamp(),
      });
    }

    // Compact sample learning scores for Aisyah (10 latest), Bima, and Nadia
    const sampleScores: Array<{
      id: string;
      nis: string;
      subject: string;
      assessmentType: LearningScoreType;
      title: string;
      score: number;
      kkm: number;
      teacherName: string;
      note: string;
      date: string;
    }> = [
      { id: 'ls-10', nis: '2024001', subject: 'Matematika', assessmentType: 'Ulangan Harian', title: 'Operasi Hitung Campuran & Desimal', score: 92, kkm: 75, teacherName: DEFAULT_HOMEROOM_TEACHER, note: 'Langkah penyelesaian rapi dan akurat.', date: '2026-12-08' },
      { id: 'ls-9', nis: '2024001', subject: 'Ilmu Pengetahuan Alam dan Sosial (IPAS)', assessmentType: 'Praktik', title: 'Rangkaian Listrik Seri dan Paralel', score: 94, kkm: 75, teacherName: DEFAULT_HOMEROOM_TEACHER, note: 'Berhasil merakit rangkaian lampu paralel bersama kelompok.', date: '2026-12-07' },
      { id: 'ls-8', nis: '2024001', subject: 'Bahasa Indonesia', assessmentType: 'Tugas', title: 'Menyusun Teks Eksplanasi Ilmiah', score: 90, kkm: 75, teacherName: DEFAULT_HOMEROOM_TEACHER, note: 'Struktur paragraf runtut dan EYD tepat.', date: '2026-12-06' },
      { id: 'ls-7', nis: '2024001', subject: 'Bahasa Inggris', assessmentType: 'Kuis', title: 'Daily Activities & Simple Present', score: 88, kkm: 75, teacherName: 'Ms. Clara Wijaya, S.Pd.', note: 'Kosakata dan pelafalan semakin percaya diri.', date: '2026-12-05' },
      { id: 'ls-6', nis: '2024001', subject: 'Pendidikan Agama dan Budi Pekerti', assessmentType: 'Kuis', title: 'Hafalan Surah Pendek & Tajwid', score: 95, kkm: 75, teacherName: 'Bpk. Ahmad Fauzi, S.Pd.I.', note: 'Bacaan lancar sesuai makhraj.', date: '2026-12-04' },
      { id: 'ls-5', nis: '2024001', subject: 'Pendidikan Pancasila', assessmentType: 'Tugas', title: 'Analisis Kasus Musyawarah di Sekolah', score: 89, kkm: 75, teacherName: DEFAULT_HOMEROOM_TEACHER, note: 'Aktif memberikan pendapat saat diskusi kelas.', date: '2026-12-03' },
      { id: 'ls-b2', nis: '2024002', subject: 'Matematika', assessmentType: 'Ulangan Harian', title: 'Operasi Hitung Campuran & Desimal', score: 89, kkm: 75, teacherName: DEFAULT_HOMEROOM_TEACHER, note: 'Teliti saat menghitung soal pecahan.', date: '2026-12-08' },
      { id: 'ls-b1', nis: '2024002', subject: 'PJOK', assessmentType: 'Praktik', title: 'Kebugaran Jasmani & Bola Basket', score: 95, kkm: 75, teacherName: 'Bpk. Hendro Susilo, S.Pd.', note: 'Ketangkasan dan kerja sama tim sangat menonjol.', date: '2026-12-07' },
      { id: 'ls-n2', nis: '2024003', subject: 'Ilmu Pengetahuan Alam dan Sosial (IPAS)', assessmentType: 'Praktik', title: 'Rangkaian Listrik Seri dan Paralel', score: 96, kkm: 75, teacherName: DEFAULT_HOMEROOM_TEACHER, note: 'Laporan hasil percobaan sangat lengkap dan rapi.', date: '2026-12-08' },
      { id: 'ls-n1', nis: '2024003', subject: 'Matematika', assessmentType: 'Ulangan Harian', title: 'Operasi Hitung Campuran & Desimal', score: 91, kkm: 75, teacherName: DEFAULT_HOMEROOM_TEACHER, note: 'Menguasai soal cerita dengan sangat baik.', date: '2026-12-07' },
    ];

    for (const sc of sampleScores) {
      batch.set(doc(db, 'students', sc.nis, 'learningScores', sc.id), {
        ...sc,
        createdAt: serverTimestamp(),
      });
    }

    // Draft rapor grades (hidden from parents until teacher clicks Publish Rapor)
    const sampleGrades = [
      { nis: '2024001', subject: 'Matematika', teacherName: DEFAULT_HOMEROOM_TEACHER, kkm: 75, tugas: 90, uh: 86, uts: 88, uas: 92, description: 'Sangat menguasai operasi hitung pecahan, desimal, dan bangun ruang dengan teliti.' },
      { nis: '2024001', subject: 'Bahasa Indonesia', teacherName: DEFAULT_HOMEROOM_TEACHER, kkm: 75, tugas: 92, uh: 88, uts: 85, uas: 90, description: 'Terampil menyusun teks laporan hasil pengamatan dan membaca pemahaman secara runtut.' },
      { nis: '2024001', subject: 'Ilmu Pengetahuan Alam dan Sosial (IPAS)', teacherName: DEFAULT_HOMEROOM_TEACHER, kkm: 75, tugas: 91, uh: 89, uts: 90, uas: 94, description: 'Mampu menjelaskan sistem gerak manusia, energi, serta keragaman budaya Indonesia.' },
      { nis: '2024002', subject: 'Matematika', teacherName: DEFAULT_HOMEROOM_TEACHER, kkm: 75, tugas: 88, uh: 85, uts: 87, uas: 90, description: 'Mampu menyelesaikan soal operasi bilangan bulat dan luas lingkaran dengan cepat.' },
      { nis: '2024003', subject: 'Ilmu Pengetahuan Alam dan Sosial (IPAS)', teacherName: DEFAULT_HOMEROOM_TEACHER, kkm: 75, tugas: 94, uh: 92, uts: 91, uas: 95, description: 'Sangat unggul dalam memahami konsep tata surya dan pelestarian lingkungan.' },
    ];
    for (const g of sampleGrades) {
      const id = subjectToDocId(g.subject);
      const finalScore = computeFinalScore(g.tugas, g.uh, g.uts, g.uas);
      batch.set(doc(db, 'students', g.nis, 'grades', id), {
        id,
        nis: g.nis,
        subject: g.subject,
        teacherName: g.teacherName,
        kkm: g.kkm,
        tugas: g.tugas,
        uh: g.uh,
        uts: g.uts,
        uas: g.uas,
        finalScore,
        predicate: computePredicate(finalScore),
        description: g.description,
        updatedAt: serverTimestamp(),
      });
    }

    // Initial progress & attendance
    for (const s of sampleStudents) {
      batch.set(doc(db, 'students', s.nis, 'progress', 'p-current'), {
        id: 'p-current',
        nis: s.nis,
        label: 'Des',
        averageScore: s.nis === '2024001' ? 91.2 : s.nis === '2024002' ? 88.5 : 93.5,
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
      { id: 's-3', day: 'Selasa', startTime: '07:15', endTime: '08:45', subject: 'Ilmu Pengetahuan Alam dan Sosial (IPAS)', teacher: DEFAULT_HOMEROOM_TEACHER, room: 'Ruang Kelas 6' },
      { id: 's-4', day: 'Rabu', startTime: '07:15', endTime: '08:45', subject: 'PJOK', teacher: 'Bpk. Hendro Susilo, S.Pd.', room: 'Lapangan Sekolah' },
      { id: 's-5', day: 'Kamis', startTime: '10:35', endTime: '12:00', subject: 'Bahasa Inggris', teacher: 'Ms. Clara Wijaya, S.Pd.', room: 'Ruang Kelas 6' },
      { id: 's-6', day: 'Jumat', startTime: '07:15', endTime: '08:30', subject: 'Jumat Sehat & Literasi Kelas 6', teacher: DEFAULT_HOMEROOM_TEACHER, room: 'Perpustakaan' },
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
        'Selamat pagi Bapak Hendra, nilai pembelajaran Aisyah di Kelas 6 sudah diperbarui. Silakan dicek pada menu 10 Nilai Masuk.',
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
