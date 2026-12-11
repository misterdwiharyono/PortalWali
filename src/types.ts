export type AttendanceStatus = 'Hadir' | 'Izin' | 'Sakit' | 'Alpha';

export type DayOfWeek = 'Senin' | 'Selasa' | 'Rabu' | 'Kamis' | 'Jumat' | 'Sabtu';

export type MessageCategory =
  | 'Masukan'
  | 'Pertanyaan Nilai'
  | 'Izin / Absensi'
  | 'Konsultasi';

export type GradePredicate = 'A' | 'B' | 'C' | 'D';

export type LearningScoreType =
  | 'Tugas'
  | 'Ulangan Harian'
  | 'Kuis'
  | 'Praktik'
  | 'Proyek';

export interface LearningScoreEntry {
  id: string;
  nis: string;
  subject: string;
  assessmentType: LearningScoreType;
  title: string;
  score: number;
  kkm: number;
  teacherName: string;
  note: string;
  date: string; // YYYY-MM-DD
  createdAt: string; // ISO timestamp
}

export interface StudentRecord {
  nis: string;
  name: string;
  birthDate: string; // YYYY-MM-DD
  className: string;
  semester: string;
  academicYear: string;
  schoolName: string;
  homeroomTeacher: string;
  homeroomNote: string;
  parentName: string;
  raporPublished: boolean;
  raporPublishedAt: string | null;
  accessCode: string;
  activeClaimKey: string;
}

export interface SubjectGrade {
  id: string;
  nis: string;
  subject: string;
  teacherName: string;
  kkm: number;
  tugas: number;
  uh: number;
  uts: number;
  uas: number;
  finalScore: number;
  predicate: GradePredicate;
  description: string;
  updatedAt: string;
}

export interface LearningProgressPoint {
  id: string;
  nis: string;
  label: string;
  averageScore: number;
  recordedAt: string;
}

export interface AttendanceRecord {
  id: string;
  nis: string;
  date: string; // YYYY-MM-DD
  status: AttendanceStatus;
  note: string;
  recordedBy: string;
  updatedAt: string;
}

export interface ScheduleItem {
  id: string;
  className: string;
  day: DayOfWeek;
  startTime: string;
  endTime: string;
  subject: string;
  teacher: string;
  room: string;
}

export interface ParentTeacherMessage {
  id: string;
  nis: string;
  senderRole: 'parent' | 'teacher';
  senderName: string;
  category: MessageCategory;
  content: string;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  nis: string;
  type: 'grade' | 'attendance' | 'message' | 'note' | 'rapor';
  title: string;
  message: string;
  createdAt: string;
  read: boolean;
}

export interface ParentDashboardPayload {
  student: StudentRecord;
  learningScores: LearningScoreEntry[]; // Max 10 latest learning scores
  raporPublished: boolean;
  raporPublishedAt: string | null;
  grades: SubjectGrade[]; // Only populated when raporPublished === true
  progressHistory: LearningProgressPoint[];
  attendance: AttendanceRecord[];
  schedule: ScheduleItem[];
  messages: ParentTeacherMessage[];
  notifications: AppNotification[];
}

export type RunningTextSpeed = 'lambat' | 'sedang' | 'cepat';

export interface SchoolSettings {
  schoolName: string;
  academicYear: string;
  heroImageUrl: string;
  homeroomTeacher: string;
  latestInfo: string;
  latestInfoLabel: string;
  latestInfoActive: boolean;
  latestInfoSpeed: RunningTextSpeed;
  latestInfoPauseOnHover: boolean;
  latestInfoUpdatedAt: string | null;
}

export interface DemoHint {
  nis: string;
  birthDate: string;
  name: string;
  className: string;
}
