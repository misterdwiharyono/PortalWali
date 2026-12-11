import type { GradePredicate, SubjectGrade } from '../types';

export type AsasSubjectCode =
  | 'PAI'
  | 'Pancasila'
  | 'Bahasa Indonesia'
  | 'Matematika'
  | 'IPAS'
  | 'Seni'
  | 'PJOK'
  | 'Bahasa Inggris'
  | 'Bahasa Jawa'
  | 'BTQ';

export interface AsasSubjectDefinition {
  code: AsasSubjectCode;
  shortLabel: string;
  fullName: string;
  defaultKkm: number;
}

export const ASAS_SUBJECTS: AsasSubjectDefinition[] = [
  { code: 'PAI', shortLabel: 'PAI', fullName: 'Pendidikan Agama Islam (PAI)', defaultKkm: 75 },
  { code: 'Pancasila', shortLabel: 'Pancasila', fullName: 'Pendidikan Pancasila', defaultKkm: 75 },
  { code: 'Bahasa Indonesia', shortLabel: 'B. Indo', fullName: 'Bahasa Indonesia', defaultKkm: 75 },
  { code: 'Matematika', shortLabel: 'Matematika', fullName: 'Matematika', defaultKkm: 70 },
  { code: 'IPAS', shortLabel: 'IPAS', fullName: 'Ilmu Pengetahuan Alam dan Sosial (IPAS)', defaultKkm: 75 },
  { code: 'Seni', shortLabel: 'Seni', fullName: 'Seni Budaya dan Prakarya', defaultKkm: 75 },
  { code: 'PJOK', shortLabel: 'PJOK', fullName: 'Pendidikan Jasmani, Olahraga & Kesehatan', defaultKkm: 75 },
  { code: 'Bahasa Inggris', shortLabel: 'B. Inggris', fullName: 'Bahasa Inggris', defaultKkm: 75 },
  { code: 'Bahasa Jawa', shortLabel: 'B. Jawa', fullName: 'Bahasa Jawa', defaultKkm: 70 },
  { code: 'BTQ', shortLabel: 'BTQ', fullName: 'Baca Tulis Al-Qur’an (BTQ)', defaultKkm: 75 },
];

export const ASAS_SUBJECT_CODES: AsasSubjectCode[] = ASAS_SUBJECTS.map((s) => s.code);

export function getDefaultKkmForSubject(subject: string): number {
  const code = normalizeAsasSubject(subject);
  if (!code) return 75;
  return ASAS_SUBJECTS.find((s) => s.code === code)?.defaultKkm ?? 75;
}

export function createDefaultKkmBySubject(): Record<AsasSubjectCode, number> {
  const map = {} as Record<AsasSubjectCode, number>;
  for (const def of ASAS_SUBJECTS) {
    map[def.code] = def.defaultKkm;
  }
  return map;
}

export function normalizeAsasSubject(rawSubject: string): AsasSubjectCode | null {
  const lower = rawSubject.trim().toLowerCase();
  if (!lower) return null;

  if (lower === 'pai' || lower.includes('pendidikan agama') || lower.includes('agama islam')) {
    return 'PAI';
  }
  if (lower === 'pancasila' || lower.includes('pendidikan pancasila') || lower === 'ppkn') {
    return 'Pancasila';
  }
  if (lower === 'bahasa indonesia' || lower === 'b. indonesia' || lower === 'b. indo') {
    return 'Bahasa Indonesia';
  }
  if (lower === 'matematika' || lower === 'mtk') {
    return 'Matematika';
  }
  if (lower === 'ipas' || lower.includes('ilmu pengetahuan alam dan sosial')) {
    return 'IPAS';
  }
  if (lower === 'seni' || lower.includes('seni budaya') || lower === 'sbdp') {
    return 'Seni';
  }
  if (lower === 'pjok' || lower.includes('jasmani') || lower === 'olahraga') {
    return 'PJOK';
  }
  if (
    lower === 'bahasa inggris' ||
    lower === 'bahasa ingris' ||
    lower === 'b. inggris' ||
    lower === 'english'
  ) {
    return 'Bahasa Inggris';
  }
  if (lower === 'bahasa jawa' || lower === 'b. jawa') {
    return 'Bahasa Jawa';
  }
  if (lower === 'btq' || lower.includes('baca tulis')) {
    return 'BTQ';
  }
  return null;
}

export function computeAsasPredicate(score: number, kkm = 75): GradePredicate {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= kkm) return 'C';
  return 'D';
}

export function getAsasRatingLabel(score: number, kkm = 75): string {
  if (score >= 90) return 'Sangat Baik';
  if (score >= 80) return 'Baik';
  if (score >= kkm) return 'Cukup';
  return 'Perlu Bimbingan';
}

export interface AsasSubjectSlot {
  def: AsasSubjectDefinition;
  grade: SubjectGrade | null;
}

/**
 * Maps student grades into the canonical 10 ASAS Semester Ganjil slots.
 * If multiple documents normalize to the same ASAS subject, the latest updatedAt wins.
 */
export function mapGradesToAsasSlots(grades: SubjectGrade[]): AsasSubjectSlot[] {
  const byCode = new Map<AsasSubjectCode, SubjectGrade>();
  for (const g of grades) {
    const code = normalizeAsasSubject(g.subject);
    if (!code) continue;
    const prev = byCode.get(code);
    if (!prev || g.updatedAt.localeCompare(prev.updatedAt) >= 0) {
      byCode.set(code, g);
    }
  }

  return ASAS_SUBJECTS.map((def) => ({
    def,
    grade: byCode.get(def.code) ?? null,
  }));
}
