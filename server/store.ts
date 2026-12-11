import fs from 'node:fs';
import path from 'node:path';
import type {
  AppNotification,
  AttendanceRecord,
  GradePredicate,
  LearningProgressPoint,
  LearningScoreEntry,
  LearningScoreType,
  ParentTeacherMessage,
  ScheduleItem,
  SchoolSettings,
  StudentRecord,
  SubjectGrade,
} from '../src/types.ts';

export const DEFAULT_SCHOOL_NAME = 'SDN 2 Barukan';
export const DEFAULT_ACADEMIC_YEAR = '2026/2027';
export const DEFAULT_CLASS_NAME = '6';
export const DEFAULT_HOMEROOM_TEACHER = 'Dwi Haryono, S.Pd';
export const MAX_STUDENTS_PER_CLASS = 35;
export const MAX_PARENT_LEARNING_SCORES = 10;
export const DEFAULT_HERO_IMAGE_URL =
  '/src/assets/images/hero_school_portal_1796806861476.jpg';

export interface SchoolDatabase {
  teacherPasscodeHash: string | null;
  schoolSettings: SchoolSettings;
  students: StudentRecord[];
  learningScores: LearningScoreEntry[];
  grades: SubjectGrade[];
  progressHistory: LearningProgressPoint[];
  attendance: AttendanceRecord[];
  schedule: ScheduleItem[];
  messages: ParentTeacherMessage[];
  notifications: AppNotification[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'school-db.json');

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

function makeGrade(
  id: string,
  nis: string,
  subject: string,
  teacherName: string,
  kkm: number,
  tugas: number,
  uh: number,
  uts: number,
  uas: number,
  description: string,
  updatedAt: string,
): SubjectGrade {
  const finalScore = computeFinalScore(tugas, uh, uts, uas);
  return {
    id,
    nis,
    subject,
    teacherName,
    kkm,
    tugas,
    uh,
    uts,
    uas,
    finalScore,
    predicate: computePredicate(finalScore),
    description,
    updatedAt,
  };
}

function makeLearningScore(
  id: string,
  nis: string,
  subject: string,
  assessmentType: LearningScoreType,
  title: string,
  score: number,
  kkm: number,
  teacherName: string,
  note: string,
  date: string,
  createdAt: string,
): LearningScoreEntry {
  return {
    id,
    nis,
    subject,
    assessmentType,
    title,
    score,
    kkm,
    teacherName,
    note,
    date,
    createdAt,
  };
}

function createInitialData(): SchoolDatabase {
  const now = '2026-12-08T08:30:00.000Z';
  const students: StudentRecord[] = [
    {
      nis: '2024001',
      name: 'Aisyah Putri Maharani',
      birthDate: '2014-05-14',
      className: DEFAULT_CLASS_NAME,
      semester: 'Ganjil',
      academicYear: DEFAULT_ACADEMIC_YEAR,
      schoolName: DEFAULT_SCHOOL_NAME,
      homeroomTeacher: 'Dwi Haryono, S.Pd',
      homeroomNote:
        'Aisyah menunjukkan konsistensi belajar yang sangat baik di Kelas 6, aktif berdiskusi, dan memiliki sikap peduli terhadap teman sekelas.',
      parentName: 'Bapak Hendra Wijaya',
      raporPublished: false,
      raporPublishedAt: null,
      accessCode: 'AISYAH01',
      activeClaimKey: '',
    },
    {
      nis: '2024002',
      name: 'Bima Pratama Putra',
      birthDate: '2014-09-21',
      className: DEFAULT_CLASS_NAME,
      semester: 'Ganjil',
      academicYear: DEFAULT_ACADEMIC_YEAR,
      schoolName: DEFAULT_SCHOOL_NAME,
      homeroomTeacher: 'Dwi Haryono, S.Pd',
      homeroomNote:
        'Bima unggul pada pelajaran Matematika dan PJOK. Perlu sedikit tambahan latihan membaca pemahaman pada Bahasa Indonesia.',
      parentName: 'Ibu Sari Kusuma',
      raporPublished: false,
      raporPublishedAt: null,
      accessCode: 'BIMA02',
      activeClaimKey: '',
    },
    {
      nis: '2024003',
      name: 'Nadia Kirana Sari',
      birthDate: '2014-02-08',
      className: DEFAULT_CLASS_NAME,
      semester: 'Ganjil',
      academicYear: DEFAULT_ACADEMIC_YEAR,
      schoolName: DEFAULT_SCHOOL_NAME,
      homeroomTeacher: 'Dwi Haryono, S.Pd',
      homeroomNote:
        'Nadia sangat tekun mengerjakan tugas Kelas 6 tepat waktu dan memiliki ketertarikan tinggi pada percobaan IPAS.',
      parentName: 'Bapak Agus Santoso',
      raporPublished: false,
      raporPublishedAt: null,
      accessCode: 'NADIA03',
      activeClaimKey: '',
    },
  ];

  const learningScores: LearningScoreEntry[] = [
    // Aisyah (12 entries so parent dashboard strictly shows the latest 10)
    makeLearningScore('ls-12', '2024001', 'Matematika', 'Ulangan Harian', 'Operasi Hitung Campuran & Desimal', 92, 75, 'Dwi Haryono, S.Pd', 'Langkah penyelesaian rapi dan akurat.', '2026-12-08', '2026-12-08T09:15:00.000Z'),
    makeLearningScore('ls-11', '2024001', 'Ilmu Pengetahuan Alam dan Sosial (IPAS)', 'Praktik', 'Rangkaian Listrik Seri dan Paralel', 94, 75, 'Dwi Haryono, S.Pd', 'Berhasil merakit rangkaian lampu paralel bersama kelompok.', '2026-12-07', '2026-12-07T11:20:00.000Z'),
    makeLearningScore('ls-10', '2024001', 'Bahasa Indonesia', 'Tugas', 'Menyusun Teks Eksplanasi Ilmiah', 90, 75, 'Dwi Haryono, S.Pd', 'Struktur paragraf runtut dan EYD tepat.', '2026-12-06', '2026-12-06T10:10:00.000Z'),
    makeLearningScore('ls-9', '2024001', 'Pendidikan Agama dan Budi Pekerti', 'Kuis', 'Hafalan Surah Pendek & Tajwid', 95, 75, 'Bpk. Ahmad Fauzi, S.Pd.I.', 'Bacaan lancar sesuai makhraj.', '2026-12-05', '2026-12-05T09:40:00.000Z'),
    makeLearningScore('ls-8', '2024001', 'Pendidikan Pancasila', 'Tugas', 'Analisis Kasus Musyawarah di Sekolah', 89, 75, 'Dwi Haryono, S.Pd', 'Aktif memberikan pendapat saat diskusi kelas.', '2026-12-04', '2026-12-04T11:00:00.000Z'),
    makeLearningScore('ls-7', '2024001', 'Bahasa Inggris', 'Kuis', 'Daily Activities & Simple Present', 88, 75, 'Ms. Clara Wijaya, S.Pd.', 'Kosakata dan pelafalan semakin percaya diri.', '2026-12-03', '2026-12-03T10:35:00.000Z'),
    makeLearningScore('ls-6', '2024001', 'PJOK', 'Praktik', 'Kebugaran Jasmani & Bola Basket', 89, 75, 'Bpk. Hendro Susilo, S.Pd.', 'Teknik passing dan koordinasi sangat baik.', '2026-12-02', '2026-12-02T08:45:00.000Z'),
    makeLearningScore('ls-5', '2024001', 'Seni Budaya dan Prakarya (SBdP)', 'Proyek', 'Karya Reklame & Poster Lingkungan', 87, 75, 'Ibu Maya Putri, S.Sn.', 'Komposisi warna menarik dan pesan jelas.', '2026-12-01', '2026-12-01T11:15:00.000Z'),
    makeLearningScore('ls-4', '2024001', 'Bahasa Jawa', 'Tugas', 'Membaca & Menulis Aksara Jawa', 86, 75, 'Dwi Haryono, S.Pd', 'Memahami pasangan aksara dasar dengan baik.', '2026-11-29', '2026-11-29T10:00:00.000Z'),
    makeLearningScore('ls-3', '2024001', 'Matematika', 'Kuis', 'Keliling dan Luas Lingkaran', 90, 75, 'Dwi Haryono, S.Pd', 'Cepat menyelesaikan soal cerita lingkaran.', '2026-11-28', '2026-11-28T08:30:00.000Z'),
    // Older than 10th (hidden on parent's 10-latest feed, kept in teacher archive)
    makeLearningScore('ls-2', '2024001', 'Ilmu Pengetahuan Alam dan Sosial (IPAS)', 'Ulangan Harian', 'Sistem Tata Surya', 88, 75, 'Dwi Haryono, S.Pd', 'Memahami ciri planet dengan baik.', '2026-11-25', '2026-11-25T09:00:00.000Z'),
    makeLearningScore('ls-1', '2024001', 'Bahasa Indonesia', 'Kuis', 'Gagasan Pokok & Kalimat Efektif', 85, 75, 'Dwi Haryono, S.Pd', 'Sudah memahami ide pokok paragraf.', '2026-11-22', '2026-11-22T09:00:00.000Z'),

    // Bima (2024002)
    makeLearningScore('ls-b5', '2024002', 'Matematika', 'Ulangan Harian', 'Operasi Hitung Campuran & Desimal', 89, 75, 'Dwi Haryono, S.Pd', 'Teliti saat menghitung soal pecahan.', '2026-12-08', '2026-12-08T09:15:00.000Z'),
    makeLearningScore('ls-b4', '2024002', 'PJOK', 'Praktik', 'Kebugaran Jasmani & Bola Basket', 95, 75, 'Bpk. Hendro Susilo, S.Pd.', 'Ketangkasan dan kerja sama tim sangat menonjol.', '2026-12-07', '2026-12-07T08:45:00.000Z'),
    makeLearningScore('ls-b3', '2024002', 'Ilmu Pengetahuan Alam dan Sosial (IPAS)', 'Praktik', 'Rangkaian Listrik Seri dan Paralel', 84, 75, 'Dwi Haryono, S.Pd', 'Aktif membantu pengujian nyala lampu.', '2026-12-06', '2026-12-06T11:20:00.000Z'),
    makeLearningScore('ls-b2', '2024002', 'Bahasa Indonesia', 'Tugas', 'Menyusun Teks Eksplanasi Ilmiah', 73, 75, 'Dwi Haryono, S.Pd', 'Perlu memperhatikan tanda baca dan kalimat efektif.', '2026-12-05', '2026-12-05T10:10:00.000Z'),
    makeLearningScore('ls-b1', '2024002', 'Pendidikan Pancasila', 'Tugas', 'Analisis Kasus Musyawarah di Sekolah', 82, 75, 'Dwi Haryono, S.Pd', 'Mampu memberi contoh musyawarah di rumah.', '2026-12-03', '2026-12-03T11:00:00.000Z'),

    // Nadia (2024003)
    makeLearningScore('ls-n4', '2024003', 'Ilmu Pengetahuan Alam dan Sosial (IPAS)', 'Praktik', 'Rangkaian Listrik Seri dan Paralel', 96, 75, 'Dwi Haryono, S.Pd', 'Laporan hasil percobaan sangat lengkap dan rapi.', '2026-12-08', '2026-12-08T11:20:00.000Z'),
    makeLearningScore('ls-n3', '2024003', 'Matematika', 'Ulangan Harian', 'Operasi Hitung Campuran & Desimal', 91, 75, 'Dwi Haryono, S.Pd', 'Menguasai soal cerita dengan sangat baik.', '2026-12-07', '2026-12-07T09:15:00.000Z'),
    makeLearningScore('ls-n2', '2024003', 'Bahasa Indonesia', 'Tugas', 'Menyusun Teks Eksplanasi Ilmiah', 90, 75, 'Dwi Haryono, S.Pd', 'Pilihan kata tepat dan mudah dipahami.', '2026-12-06', '2026-12-06T10:10:00.000Z'),
    makeLearningScore('ls-n1', '2024003', 'Bahasa Inggris', 'Kuis', 'Daily Activities & Simple Present', 88, 75, 'Ms. Clara Wijaya, S.Pd.', 'Menjawab kuis kosakata dengan tepat.', '2026-12-04', '2026-12-04T10:35:00.000Z'),
  ];

  const grades: SubjectGrade[] = [
    // Aisyah (2024001)
    makeGrade(
      'g-2024001-mtk',
      '2024001',
      'Matematika',
      'Dwi Haryono, S.Pd',
      75,
      90,
      86,
      88,
      92,
      'Sangat menguasai operasi hitung pecahan, desimal, dan bangun ruang dengan teliti.',
      '2026-12-07T10:15:00.000Z',
    ),
    makeGrade(
      'g-2024001-bindo',
      '2024001',
      'Bahasa Indonesia',
      'Dwi Haryono, S.Pd',
      75,
      92,
      88,
      85,
      90,
      'Terampil menyusun teks laporan hasil pengamatan dan membaca pemahaman secara runtut.',
      '2026-12-06T14:20:00.000Z',
    ),
    makeGrade(
      'g-2024001-ipas',
      '2024001',
      'Ilmu Pengetahuan Alam dan Sosial (IPAS)',
      'Dwi Haryono, S.Pd',
      75,
      91,
      89,
      90,
      94,
      'Mampu menjelaskan sistem gerak manusia, energi, serta keragaman budaya Indonesia dengan baik.',
      '2026-12-08T07:45:00.000Z',
    ),
    makeGrade(
      'g-2024001-ppkn',
      '2024001',
      'Pendidikan Pancasila',
      'Dwi Haryono, S.Pd',
      75,
      89,
      87,
      86,
      88,
      'Menunjukkan sikap disiplin, gotong royong, dan pengamalan nilai Pancasila di sekolah.',
      '2026-12-03T13:10:00.000Z',
    ),
    makeGrade(
      'g-2024001-pai',
      '2024001',
      'Pendidikan Agama dan Budi Pekerti',
      'Bpk. Ahmad Fauzi, S.Pd.I.',
      75,
      93,
      90,
      91,
      94,
      'Rajin beribadah, santun bertutur kata, dan hafal surah pendek pilihan dengan baik.',
      '2026-12-08T09:05:00.000Z',
    ),
    makeGrade(
      'g-2024001-bing',
      '2024001',
      'Bahasa Inggris',
      'Ms. Clara Wijaya, S.Pd.',
      75,
      88,
      84,
      86,
      89,
      'Aktif dalam percakapan sederhana dan memahami kosakata kegiatan sehari-hari.',
      '2026-12-05T11:00:00.000Z',
    ),
    makeGrade(
      'g-2024001-sbdp',
      '2024001',
      'Seni Budaya dan Prakarya (SBdP)',
      'Ibu Maya Putri, S.Sn.',
      75,
      86,
      85,
      84,
      87,
      'Kreatif membuat karya patung tanah liat dan menyanyikan lagu daerah dengan tempo tepat.',
      '2026-12-02T15:00:00.000Z',
    ),
    makeGrade(
      'g-2024001-pjok',
      '2024001',
      'PJOK',
      'Bpk. Hendro Susilo, S.Pd.',
      75,
      88,
      86,
      87,
      89,
      'Terampil mempraktikkan gerak dasar permainan bola besar dan menjaga kebugaran jasmani.',
      '2026-12-04T09:30:00.000Z',
    ),
    makeGrade(
      'g-2024001-bjawa',
      '2024001',
      'Bahasa Jawa',
      'Dwi Haryono, S.Pd',
      75,
      87,
      85,
      84,
      88,
      'Mampu menggunakan unggah-ungguh basa krama alus dan membaca aksara Jawa sederhana.',
      '2026-12-03T10:00:00.000Z',
    ),

    // Bima (2024002)
    makeGrade(
      'g-2024002-mtk',
      '2024002',
      'Matematika',
      'Dwi Haryono, S.Pd',
      75,
      88,
      85,
      87,
      90,
      'Mampu menyelesaikan soal operasi bilangan bulat dan luas lingkaran dengan cepat.',
      now,
    ),
    makeGrade(
      'g-2024002-bindo',
      '2024002',
      'Bahasa Indonesia',
      'Dwi Haryono, S.Pd',
      75,
      78,
      74,
      76,
      79,
      'Perlu memperbanyak latihan menyimpulkan gagasan pokok paragraf.',
      now,
    ),
    makeGrade(
      'g-2024002-ipas',
      '2024002',
      'Ilmu Pengetahuan Alam dan Sosial (IPAS)',
      'Dwi Haryono, S.Pd',
      75,
      83,
      81,
      80,
      84,
      'Cukup aktif saat diskusi kelompok dan mampu membuat laporan pengamatan.',
      now,
    ),
    makeGrade(
      'g-2024002-pjok',
      '2024002',
      'PJOK',
      'Bpk. Hendro Susilo, S.Pd.',
      75,
      94,
      92,
      90,
      95,
      'Menunjukkan sportivitas dan ketangkasan sangat baik dalam olahraga beregu.',
      now,
    ),

    // Nadia (2024003)
    makeGrade(
      'g-2024003-mtk',
      '2024003',
      'Matematika',
      'Dwi Haryono, S.Pd',
      75,
      89,
      87,
      88,
      91,
      'Teliti dalam langkah penyelesaian soal cerita pecahan dan skala.',
      now,
    ),
    makeGrade(
      'g-2024003-ipas',
      '2024003',
      'Ilmu Pengetahuan Alam dan Sosial (IPAS)',
      'Dwi Haryono, S.Pd',
      75,
      94,
      92,
      91,
      95,
      'Sangat unggul dalam memahami konsep tata surya dan pelestarian lingkungan.',
      now,
    ),
    makeGrade(
      'g-2024003-bindo',
      '2024003',
      'Bahasa Indonesia',
      'Dwi Haryono, S.Pd',
      75,
      90,
      88,
      89,
      91,
      'Mampu menulis teks pidato persuasif dengan pilihan kata yang tepat.',
      now,
    ),
  ];

  const progressHistory: LearningProgressPoint[] = [
    { id: 'p-1', nis: '2024001', label: 'Jul', averageScore: 84.0, recordedAt: '2026-07-30T10:00:00.000Z' },
    { id: 'p-2', nis: '2024001', label: 'Agu', averageScore: 85.4, recordedAt: '2026-08-30T10:00:00.000Z' },
    { id: 'p-3', nis: '2024001', label: 'Sep', averageScore: 86.8, recordedAt: '2026-09-30T10:00:00.000Z' },
    { id: 'p-4', nis: '2024001', label: 'Okt', averageScore: 87.9, recordedAt: '2026-10-30T10:00:00.000Z' },
    { id: 'p-5', nis: '2024001', label: 'Nov', averageScore: 88.8, recordedAt: '2026-11-30T10:00:00.000Z' },
    { id: 'p-6', nis: '2024001', label: 'Des', averageScore: 89.4, recordedAt: '2026-12-08T10:00:00.000Z' },

    { id: 'p-7', nis: '2024002', label: 'Jul', averageScore: 79.5, recordedAt: '2026-07-30T10:00:00.000Z' },
    { id: 'p-8', nis: '2024002', label: 'Agu', averageScore: 81.0, recordedAt: '2026-08-30T10:00:00.000Z' },
    { id: 'p-9', nis: '2024002', label: 'Sep', averageScore: 82.2, recordedAt: '2026-09-30T10:00:00.000Z' },
    { id: 'p-10', nis: '2024002', label: 'Okt', averageScore: 83.1, recordedAt: '2026-10-30T10:00:00.000Z' },
    { id: 'p-11', nis: '2024002', label: 'Nov', averageScore: 84.4, recordedAt: '2026-11-30T10:00:00.000Z' },
    { id: 'p-12', nis: '2024002', label: 'Des', averageScore: 85.2, recordedAt: '2026-12-08T10:00:00.000Z' },

    { id: 'p-13', nis: '2024003', label: 'Jul', averageScore: 87.2, recordedAt: '2026-07-30T10:00:00.000Z' },
    { id: 'p-14', nis: '2024003', label: 'Agu', averageScore: 88.0, recordedAt: '2026-08-30T10:00:00.000Z' },
    { id: 'p-15', nis: '2024003', label: 'Sep', averageScore: 89.5, recordedAt: '2026-09-30T10:00:00.000Z' },
    { id: 'p-16', nis: '2024003', label: 'Okt', averageScore: 90.1, recordedAt: '2026-10-30T10:00:00.000Z' },
    { id: 'p-17', nis: '2024003', label: 'Nov', averageScore: 90.8, recordedAt: '2026-11-30T10:00:00.000Z' },
    { id: 'p-18', nis: '2024003', label: 'Des', averageScore: 91.3, recordedAt: '2026-12-08T10:00:00.000Z' },
  ];

  const attendance: AttendanceRecord[] = [
    { id: 'a-1', nis: '2024001', date: '2026-12-08', status: 'Hadir', note: 'Tepat waktu', recordedBy: 'Dwi Haryono, S.Pd', updatedAt: '2026-12-08T07:15:00.000Z' },
    { id: 'a-2', nis: '2024001', date: '2026-12-07', status: 'Hadir', note: 'Tepat waktu', recordedBy: 'Dwi Haryono, S.Pd', updatedAt: '2026-12-07T07:12:00.000Z' },
    { id: 'a-3', nis: '2024001', date: '2026-12-06', status: 'Hadir', note: 'Mengikuti praktik IPAS', recordedBy: 'Dwi Haryono, S.Pd', updatedAt: '2026-12-06T07:18:00.000Z' },
    { id: 'a-4', nis: '2024001', date: '2026-12-05', status: 'Sakit', note: 'Surat keterangan orang tua diterima', recordedBy: 'Dwi Haryono, S.Pd', updatedAt: '2026-12-05T07:45:00.000Z' },
    { id: 'a-5', nis: '2024001', date: '2026-12-04', status: 'Hadir', note: 'Tepat waktu', recordedBy: 'Dwi Haryono, S.Pd', updatedAt: '2026-12-04T07:10:00.000Z' },
    { id: 'a-6', nis: '2024001', date: '2026-12-03', status: 'Hadir', note: 'Tepat waktu', recordedBy: 'Dwi Haryono, S.Pd', updatedAt: '2026-12-03T07:14:00.000Z' },
    { id: 'a-7', nis: '2024001', date: '2026-12-02', status: 'Hadir', note: 'Tepat waktu', recordedBy: 'Dwi Haryono, S.Pd', updatedAt: '2026-12-02T07:11:00.000Z' },
    { id: 'a-8', nis: '2024001', date: '2026-12-01', status: 'Izin', note: 'Acara keluarga (surat izin resmi)', recordedBy: 'Dwi Haryono, S.Pd', updatedAt: '2026-12-01T07:20:00.000Z' },

    { id: 'a-9', nis: '2024002', date: '2026-12-08', status: 'Hadir', note: 'Tepat waktu', recordedBy: 'Dwi Haryono, S.Pd', updatedAt: '2026-12-08T07:15:00.000Z' },
    { id: 'a-10', nis: '2024002', date: '2026-12-07', status: 'Izin', note: 'Lomba olahraga tingkat kecamatan', recordedBy: 'Dwi Haryono, S.Pd', updatedAt: '2026-12-07T07:30:00.000Z' },
    { id: 'a-11', nis: '2024003', date: '2026-12-08', status: 'Hadir', note: 'Tepat waktu', recordedBy: 'Dwi Haryono, S.Pd', updatedAt: '2026-12-08T07:10:00.000Z' },
  ];

  const schedule: ScheduleItem[] = [
    { id: 's-1', className: DEFAULT_CLASS_NAME, day: 'Senin', startTime: '07:00', endTime: '07:45', subject: 'Upacara & Pembiasaan Pagi', teacher: 'Dwi Haryono, S.Pd', room: 'Halaman Sekolah' },
    { id: 's-2', className: DEFAULT_CLASS_NAME, day: 'Senin', startTime: '07:45', endTime: '09:15', subject: 'Matematika', teacher: 'Dwi Haryono, S.Pd', room: 'Ruang Kelas 6' },
    { id: 's-3', className: DEFAULT_CLASS_NAME, day: 'Senin', startTime: '09:35', endTime: '11:05', subject: 'Bahasa Indonesia', teacher: 'Dwi Haryono, S.Pd', room: 'Ruang Kelas 6' },
    { id: 's-4', className: DEFAULT_CLASS_NAME, day: 'Senin', startTime: '11:05', endTime: '12:15', subject: 'Pendidikan Pancasila', teacher: 'Dwi Haryono, S.Pd', room: 'Ruang Kelas 6' },

    { id: 's-5', className: DEFAULT_CLASS_NAME, day: 'Selasa', startTime: '07:15', endTime: '08:45', subject: 'Ilmu Pengetahuan Alam dan Sosial (IPAS)', teacher: 'Dwi Haryono, S.Pd', room: 'Ruang Kelas 6' },
    { id: 's-6', className: DEFAULT_CLASS_NAME, day: 'Selasa', startTime: '09:05', endTime: '10:35', subject: 'Pendidikan Agama dan Budi Pekerti', teacher: 'Bpk. Ahmad Fauzi, S.Pd.I.', room: 'Ruang Kelas 6' },
    { id: 's-7', className: DEFAULT_CLASS_NAME, day: 'Selasa', startTime: '10:35', endTime: '12:00', subject: 'Bahasa Jawa', teacher: 'Dwi Haryono, S.Pd', room: 'Ruang Kelas 6' },

    { id: 's-8', className: DEFAULT_CLASS_NAME, day: 'Rabu', startTime: '07:15', endTime: '08:45', subject: 'PJOK', teacher: 'Bpk. Hendro Susilo, S.Pd.', room: 'Lapangan Sekolah' },
    { id: 's-9', className: DEFAULT_CLASS_NAME, day: 'Rabu', startTime: '09:05', endTime: '10:35', subject: 'Matematika', teacher: 'Dwi Haryono, S.Pd', room: 'Ruang Kelas 6' },
    { id: 's-10', className: DEFAULT_CLASS_NAME, day: 'Rabu', startTime: '10:35', endTime: '12:00', subject: 'Seni Budaya dan Prakarya (SBdP)', teacher: 'Ibu Maya Putri, S.Sn.', room: 'Ruang Kelas 6' },

    { id: 's-11', className: DEFAULT_CLASS_NAME, day: 'Kamis', startTime: '07:15', endTime: '08:45', subject: 'Bahasa Indonesia', teacher: 'Dwi Haryono, S.Pd', room: 'Ruang Kelas 6' },
    { id: 's-12', className: DEFAULT_CLASS_NAME, day: 'Kamis', startTime: '09:05', endTime: '10:35', subject: 'Ilmu Pengetahuan Alam dan Sosial (IPAS)', teacher: 'Dwi Haryono, S.Pd', room: 'Ruang Kelas 6' },
    { id: 's-13', className: DEFAULT_CLASS_NAME, day: 'Kamis', startTime: '10:35', endTime: '12:00', subject: 'Bahasa Inggris', teacher: 'Ms. Clara Wijaya, S.Pd.', room: 'Ruang Kelas 6' },

    { id: 's-14', className: DEFAULT_CLASS_NAME, day: 'Jumat', startTime: '07:15', endTime: '08:30', subject: 'Jumat Sehat & Literasi Kelas 6', teacher: 'Dwi Haryono, S.Pd', room: 'Perpustakaan' },
    { id: 's-15', className: DEFAULT_CLASS_NAME, day: 'Jumat', startTime: '08:45', endTime: '10:15', subject: 'Pendidikan Pancasila', teacher: 'Dwi Haryono, S.Pd', room: 'Ruang Kelas 6' },

    { id: 's-16', className: DEFAULT_CLASS_NAME, day: 'Sabtu', startTime: '07:30', endTime: '09:30', subject: 'Pramuka & Proyek Penguatan Profil Pelajar Pancasila', teacher: 'Tim Pembina', room: 'Halaman Sekolah' },
  ];

  const messages: ParentTeacherMessage[] = [
    {
      id: 'm-1',
      nis: '2024001',
      senderRole: 'teacher',
      senderName: 'Dwi Haryono, S.Pd',
      category: 'Konsultasi',
      content:
        'Selamat pagi Bapak Hendra, nilai UAS Pendidikan Agama dan IPAS Aisyah di Kelas 6 sudah kami perbarui di rapor digital. Mohon dicek ya Pak.',
      createdAt: '2026-12-08T09:10:00.000Z',
    },
    {
      id: 'm-2',
      nis: '2024001',
      senderRole: 'parent',
      senderName: 'Bapak Hendra Wijaya',
      category: 'Masukan',
      content:
        'Terima kasih banyak Ibu Ratna atas bimbingannya. Aisyah sangat antusias belajar IPAS dan persiapan ujian Kelas 6.',
      createdAt: '2026-12-08T10:05:00.000Z',
    },
  ];

  const notifications: AppNotification[] = [
    {
      id: 'n-1',
      nis: '2024001',
      type: 'grade',
      title: 'Nilai Baru: Pendidikan Agama dan Budi Pekerti',
      message: 'Wali kelas memperbarui nilai akhir Pendidikan Agama menjadi 92 (Predikat A).',
      createdAt: '2026-12-08T09:05:00.000Z',
      read: false,
    },
    {
      id: 'n-2',
      nis: '2024001',
      type: 'grade',
      title: 'Nilai Baru: Ilmu Pengetahuan Alam dan Sosial (IPAS)',
      message: 'Nilai UAS IPAS Kelas 6 telah diinput oleh wali kelas (Nilai Akhir: 91, Predikat A).',
      createdAt: '2026-12-08T07:45:00.000Z',
      read: false,
    },
    {
      id: 'n-3',
      nis: '2024001',
      type: 'attendance',
      title: 'Absensi Harian Tercatat',
      message: 'Status kehadiran tanggal 8 Des 2026 tercatat Hadir (Tepat waktu).',
      createdAt: '2026-12-08T07:15:00.000Z',
      read: true,
    },
  ];

  return {
    teacherPasscodeHash: null,
    schoolSettings: {
      schoolName: DEFAULT_SCHOOL_NAME,
      academicYear: DEFAULT_ACADEMIC_YEAR,
      homeroomTeacher: DEFAULT_HOMEROOM_TEACHER,
      heroImageUrl: DEFAULT_HERO_IMAGE_URL,
      latestInfo:
        'Hasil ASAS Semester Ganjil Kelas 6 telah dibuka. Orang tua dapat masuk menggunakan NIS dan Kode Unik dari Wali Kelas.',
      latestInfoLabel: 'INFO PENTING',
      latestInfoActive: true,
      latestInfoSpeed: 'sedang',
      latestInfoPauseOnHover: true,
      latestInfoUpdatedAt: null,
    },
    students,
    learningScores,
    grades,
    progressHistory,
    attendance,
    schedule,
    messages,
    notifications,
  };
}

export function loadDatabase(): SchoolDatabase {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    const initial = createInitialData();
    saveDatabase(initial);
    return initial;
  }
  const raw = fs.readFileSync(DB_FILE, 'utf8');
  const parsed = JSON.parse(raw) as Partial<SchoolDatabase>;
  let dirty = false;

  if (!parsed.schoolSettings) {
    parsed.schoolSettings = {
      schoolName: DEFAULT_SCHOOL_NAME,
      academicYear: DEFAULT_ACADEMIC_YEAR,
      homeroomTeacher: DEFAULT_HOMEROOM_TEACHER,
      heroImageUrl: DEFAULT_HERO_IMAGE_URL,
      latestInfo:
        'Hasil ASAS Semester Ganjil Kelas 6 telah dibuka. Orang tua dapat masuk menggunakan NIS dan Kode Unik dari Wali Kelas.',
      latestInfoLabel: 'INFO PENTING',
      latestInfoActive: true,
      latestInfoSpeed: 'sedang',
      latestInfoPauseOnHover: true,
      latestInfoUpdatedAt: null,
    };
    dirty = true;
  } else {
    if (parsed.schoolSettings.schoolName === 'SMP Negeri 1 Nusantara') {
      parsed.schoolSettings.schoolName = DEFAULT_SCHOOL_NAME;
      dirty = true;
    }
    if (!parsed.schoolSettings.academicYear) {
      parsed.schoolSettings.academicYear = DEFAULT_ACADEMIC_YEAR;
      dirty = true;
    }
    if (!parsed.schoolSettings.homeroomTeacher) {
      parsed.schoolSettings.homeroomTeacher = DEFAULT_HOMEROOM_TEACHER;
      dirty = true;
    }
    if (typeof parsed.schoolSettings.latestInfo !== 'string') {
      parsed.schoolSettings.latestInfo = '';
      dirty = true;
    }
    if (!parsed.schoolSettings.latestInfoLabel) {
      parsed.schoolSettings.latestInfoLabel = 'INFO PENTING';
      dirty = true;
    }
    if (typeof parsed.schoolSettings.latestInfoActive !== 'boolean') {
      parsed.schoolSettings.latestInfoActive = false;
      dirty = true;
    }
    if (!parsed.schoolSettings.latestInfoSpeed) {
      parsed.schoolSettings.latestInfoSpeed = 'sedang';
      dirty = true;
    }
    if (typeof parsed.schoolSettings.latestInfoPauseOnHover !== 'boolean') {
      parsed.schoolSettings.latestInfoPauseOnHover = true;
      dirty = true;
    }
    if (parsed.schoolSettings.latestInfoUpdatedAt === undefined) {
      parsed.schoolSettings.latestInfoUpdatedAt = null;
      dirty = true;
    }
  }

  if (!Array.isArray(parsed.learningScores)) {
    const fresh = createInitialData();
    parsed.learningScores = fresh.learningScores;
    dirty = true;
  }

  if (Array.isArray(parsed.students)) {
    const hasLegacySmpClass = parsed.students.some((s) => s.className === 'VIII-A');
    if (hasLegacySmpClass) {
      const fresh = createInitialData();
      for (const s of parsed.students) {
        if (s.className === 'VIII-A') {
          s.className = DEFAULT_CLASS_NAME;
          if (s.birthDate.startsWith('2012-')) {
            s.birthDate = '2014-' + s.birthDate.slice(5);
          }
          const matchedSeed = fresh.students.find((fs) => fs.nis === s.nis);
          if (matchedSeed) {
            s.homeroomNote = matchedSeed.homeroomNote;
          }
          dirty = true;
        }
        if (s.schoolName === 'SMP Negeri 1 Nusantara') {
          s.schoolName = DEFAULT_SCHOOL_NAME;
          dirty = true;
        }
        if (typeof s.raporPublished !== 'boolean') {
          s.raporPublished = false;
          s.raporPublishedAt = null;
          dirty = true;
        }
      }
      if (Array.isArray(parsed.schedule)) {
        const hasLegacySchedule = parsed.schedule.some((sc) => sc.className === 'VIII-A');
        if (hasLegacySchedule) {
          parsed.schedule = fresh.schedule;
          dirty = true;
        }
      }
      if (Array.isArray(parsed.grades)) {
        const hasLegacySubject = parsed.grades.some(
          (g) => g.subject === 'Informatika' || g.subject === 'Ilmu Pengetahuan Sosial',
        );
        if (hasLegacySubject) {
          parsed.grades = fresh.grades;
          dirty = true;
        }
      }
    } else {
      for (const s of parsed.students) {
        if (s.schoolName === 'SMP Negeri 1 Nusantara') {
          s.schoolName = DEFAULT_SCHOOL_NAME;
          dirty = true;
        }
        if (typeof s.raporPublished !== 'boolean') {
          s.raporPublished = false;
          s.raporPublishedAt = null;
          dirty = true;
        }
      }
    }
  }

  const db = parsed as SchoolDatabase;
  if (dirty) {
    saveDatabase(db);
  }
  return db;
}

export function saveDatabase(db: SchoolDatabase): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}
