import * as XLSX from 'xlsx';
import {
  ASAS_SUBJECTS,
  normalizeAsasSubject,
  type AsasSubjectCode,
} from '../constants/asasSubjects';
import type { StudentRecord, SubjectGrade } from '../types';

export type SpreadsheetFormat = 'xlsx' | 'csv';

function sanitizeFilename(input: string): string {
  return input
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function downloadWorkbook(
  wb: XLSX.WorkBook,
  ws: XLSX.WorkSheet,
  filenameBase: string,
  format: SpreadsheetFormat,
) {
  if (format === 'csv') {
    const csvContent = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob(['\uFEFF' + csvContent], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${filenameBase}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    return;
  }

  XLSX.writeFile(wb, `${filenameBase}.xlsx`);
}

/**
 * Template 1: Per-Subject Class Sheet (NIS, Nama Siswa, Nilai ASAS, Catatan Capaian)
 */
export function downloadAsasSubjectTemplate(params: {
  subject: AsasSubjectCode;
  className: string;
  students: StudentRecord[];
  grades: SubjectGrade[];
  format: SpreadsheetFormat;
}) {
  const rows = params.students.map((s, index) => {
    const existing = params.grades.find(
      (g) => g.nis === s.nis && normalizeAsasSubject(g.subject) === params.subject,
    );
    return {
      No: index + 1,
      NIS: s.nis,
      'Nama Siswa': s.name,
      'Mata Pelajaran': params.subject,
      'Nilai ASAS (0-100)': existing ? existing.finalScore : '',
      'Catatan Capaian': existing ? existing.description : '',
    };
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 5 },
    { wch: 14 },
    { wch: 30 },
    { wch: 20 },
    { wch: 18 },
    { wch: 46 },
  ];

  const wb = XLSX.utils.book_new();
  const safeSheet = `ASAS_${sanitizeFilename(params.subject)}`.slice(0, 31);
  XLSX.utils.book_append_sheet(wb, ws, safeSheet || 'Template_ASAS');

  const filename = `Template_ASAS_${sanitizeFilename(params.subject)}_Kelas_${sanitizeFilename(params.className)}`;
  downloadWorkbook(wb, ws, filename, params.format);
}

/**
 * Template 2: Full Class Matrix (All 10 ASAS subjects in columns for all students)
 */
export function downloadAsasClassMatrixTemplate(params: {
  className: string;
  students: StudentRecord[];
  grades: SubjectGrade[];
  format: SpreadsheetFormat;
}) {
  const rows = params.students.map((s, index) => {
    const row: Record<string, string | number> = {
      No: index + 1,
      NIS: s.nis,
      'Nama Siswa': s.name,
    };

    for (const def of ASAS_SUBJECTS) {
      const existing = params.grades.find(
        (g) => g.nis === s.nis && normalizeAsasSubject(g.subject) === def.code,
      );
      row[def.code] = existing ? existing.finalScore : '';
    }
    return row;
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 5 },
    { wch: 14 },
    { wch: 28 },
    ...ASAS_SUBJECTS.map((s) => ({ wch: Math.max(10, s.code.length + 3) })),
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'ASAS_10_Mapel');

  const filename = `Template_ASAS_10_Mapel_Kelas_${sanitizeFilename(params.className)}`;
  downloadWorkbook(wb, ws, filename, params.format);
}

/**
 * Template 3: Single Student 10 ASAS Subjects Sheet
 */
export function downloadStudentAsasTemplate(params: {
  student: StudentRecord;
  grades: SubjectGrade[];
  kkm?: number;
  kkmBySubject?: Partial<Record<AsasSubjectCode, number>>;
  format: SpreadsheetFormat;
}) {
  const rows = ASAS_SUBJECTS.map((def, index) => {
    const existing = params.grades.find(
      (g) =>
        g.nis === params.student.nis && normalizeAsasSubject(g.subject) === def.code,
    );
    return {
      No: index + 1,
      NIS: params.student.nis,
      'Nama Siswa': params.student.name,
      'Mata Pelajaran': def.code,
      'Nama Lengkap Mapel': def.fullName,
      KKM: existing
        ? existing.kkm
        : params.kkmBySubject?.[def.code] ?? def.defaultKkm ?? params.kkm ?? 75,
      'Nilai ASAS (0-100)': existing ? existing.finalScore : '',
      'Catatan Capaian': existing ? existing.description : '',
    };
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 5 },
    { wch: 12 },
    { wch: 26 },
    { wch: 20 },
    { wch: 36 },
    { wch: 8 },
    { wch: 18 },
    { wch: 46 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Nilai_ASAS_Siswa');

  const filename = `Template_ASAS_${sanitizeFilename(params.student.nis)}_${sanitizeFilename(params.student.name)}`;
  downloadWorkbook(wb, ws, filename, params.format);
}

export interface ParsedSubjectRowEntry {
  nis: string;
  studentName: string;
  score: number;
  description?: string;
}

export interface ParsedMatrixStudentEntry {
  nis: string;
  studentName: string;
  scores: Partial<Record<AsasSubjectCode, number>>;
}

export interface ParsedStudentSubjectEntry {
  subject: AsasSubjectCode;
  score: number;
  kkm?: number;
  description?: string;
}

export type ParsedAsasUploadResult =
  | {
      kind: 'per-subject';
      fileName: string;
      detectedSubject: AsasSubjectCode | null;
      entries: ParsedSubjectRowEntry[];
      unmatchedNames: string[];
      invalidValues: string[];
    }
  | {
      kind: 'matrix';
      fileName: string;
      detectedSubjects: AsasSubjectCode[];
      entries: ParsedMatrixStudentEntry[];
      unmatchedNames: string[];
      invalidValues: string[];
    }
  | {
      kind: 'per-student';
      fileName: string;
      entries: ParsedStudentSubjectEntry[];
      unmatchedSubjects: string[];
      invalidValues: string[];
    };

function normalizeHeaderText(raw: unknown): string {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseScoreCell(raw: unknown): { empty: boolean; value: number | null } {
  if (raw === null || raw === undefined) return { empty: true, value: null };
  if (typeof raw === 'number') {
    if (Number.isNaN(raw)) return { empty: false, value: null };
    if (raw < 0 || raw > 100) return { empty: false, value: null };
    return { empty: false, value: Math.round(raw) };
  }
  const str = String(raw).trim();
  if (!str || str === '-') return { empty: true, value: null };
  const normalized = str.replace(',', '.');
  const num = Number(normalized);
  if (Number.isNaN(num) || num < 0 || num > 100) {
    return { empty: false, value: null };
  }
  return { empty: false, value: Math.round(num) };
}

function matchStudent(
  nisRaw: unknown,
  nameRaw: unknown,
  students: StudentRecord[],
): StudentRecord | null {
  const nis = String(nisRaw ?? '').trim();
  if (nis) {
    const byNis = students.find((s) => s.nis.trim().toLowerCase() === nis.toLowerCase());
    if (byNis) return byNis;
  }

  const name = String(nameRaw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
  if (name) {
    const byName = students.find(
      (s) => s.name.trim().replace(/\s+/g, ' ').toLowerCase() === name,
    );
    if (byName) return byName;
  }
  return null;
}

export async function parseAsasUploadFile(params: {
  file: File;
  students: StudentRecord[];
  preferredMode: 'class' | 'student';
  targetStudent?: StudentRecord | null;
}): Promise<ParsedAsasUploadResult> {
  const ext = params.file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!['xlsx', 'xls', 'csv'].includes(ext)) {
    throw new Error('Format berkas tidak didukung. Gunakan file Excel (.xlsx, .xls) atau CSV (.csv).');
  }

  const buffer = await params.file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('Berkas spreadsheet kosong atau tidak memiliki lembar kerja.');
  }

  const ws = wb.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    defval: '',
    blankrows: false,
  });

  if (rawRows.length < 2) {
    throw new Error('Berkas tidak memiliki baris data nilai. Pastikan baris header dan data terisi.');
  }

  // Locate header row within top 10 rows
  let headerRowIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < Math.min(10, rawRows.length); i++) {
    const cells = rawRows[i].map(normalizeHeaderText);
    let score = 0;
    for (const c of cells) {
      if (c === 'nis' || c === 'no induk' || c === 'nomor induk') score += 3;
      if (c === 'nama siswa' || c === 'nama' || c === 'nama lengkap') score += 2;
      if (c.includes('nilai') || c === 'skor' || c === 'score') score += 2;
      if (c === 'mata pelajaran' || c === 'mapel' || c === 'subject') score += 2;
      if (normalizeAsasSubject(c)) score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      headerRowIdx = i;
    }
  }

  const headerCells = rawRows[headerRowIdx];
  const headersNorm = headerCells.map(normalizeHeaderText);
  const dataRows = rawRows.slice(headerRowIdx + 1);

  const nisCol = headersNorm.findIndex(
    (h) => h === 'nis' || h === 'no induk' || h === 'nomor induk' || h === 'nisn',
  );
  const nameCol = headersNorm.findIndex(
    (h) => h === 'nama siswa' || h === 'nama' || h === 'siswa' || h === 'nama lengkap',
  );
  const subjectCol = headersNorm.findIndex(
    (h) => h === 'mata pelajaran' || h === 'mapel' || h === 'subject' || h === 'kode mapel',
  );
  const scoreCol = headersNorm.findIndex(
    (h) =>
      h === 'nilai asas' ||
      h === 'nilai' ||
      h === 'hasil asas' ||
      h === 'skor' ||
      h === 'score' ||
      h === 'angka',
  );
  const noteCol = headersNorm.findIndex(
    (h) =>
      h === 'catatan capaian' ||
      h === 'catatan' ||
      h === 'keterangan' ||
      h === 'deskripsi' ||
      h === 'note',
  );
  const kkmCol = headersNorm.findIndex(
    (h) => h === 'kkm' || h === 'batas kkm' || h === 'kkm mapel',
  );

  // Detect ASAS subject columns in header (e.g., PAI, Pancasila, Matematika, ...)
  const subjectColumns: Array<{ colIdx: number; code: AsasSubjectCode }> = [];
  headersNorm.forEach((h, idx) => {
    if (idx === subjectCol || idx === nameCol || idx === nisCol || idx === noteCol) return;
    const code = normalizeAsasSubject(h);
    if (code && !subjectColumns.some((sc) => sc.code === code)) {
      subjectColumns.push({ colIdx: idx, code });
    }
  });

  // Case A: Matrix spreadsheet (>= 2 ASAS subject columns)
  if (subjectColumns.length >= 2) {
    if (nisCol === -1 && nameCol === -1) {
      throw new Error(
        'Kolom NIS atau Nama Siswa tidak ditemukan pada file template 10 mapel.',
      );
    }

    // If user is on per-student tab and uploaded a class matrix, extract that student's 10 scores
    if (params.preferredMode === 'student' && params.targetStudent) {
      const targetRow = dataRows.find((r) => {
        const matched = matchStudent(
          nisCol >= 0 ? r[nisCol] : '',
          nameCol >= 0 ? r[nameCol] : '',
          [params.targetStudent!],
        );
        return Boolean(matched);
      });

      if (!targetRow) {
        throw new Error(
          `Data siswa ${params.targetStudent.name} (NIS ${params.targetStudent.nis}) tidak ditemukan di file matriks ini.`,
        );
      }

      const entries: ParsedStudentSubjectEntry[] = [];
      const invalidValues: string[] = [];
      for (const sc of subjectColumns) {
        const parsed = parseScoreCell(targetRow[sc.colIdx]);
        if (parsed.empty) continue;
        if (parsed.value === null) {
          invalidValues.push(`${sc.code}: "${String(targetRow[sc.colIdx])}"`);
          continue;
        }
        entries.push({ subject: sc.code, score: parsed.value });
      }

      return {
        kind: 'per-student',
        fileName: params.file.name,
        entries,
        unmatchedSubjects: [],
        invalidValues,
      };
    }

    const entries: ParsedMatrixStudentEntry[] = [];
    const unmatchedNames: string[] = [];
    const invalidValues: string[] = [];

    for (const row of dataRows) {
      const nisVal = nisCol >= 0 ? row[nisCol] : '';
      const nameVal = nameCol >= 0 ? row[nameCol] : '';
      if (!String(nisVal).trim() && !String(nameVal).trim()) continue;

      const student = matchStudent(nisVal, nameVal, params.students);
      if (!student) {
        unmatchedNames.push(String(nameVal || nisVal).trim());
        continue;
      }

      const scores: Partial<Record<AsasSubjectCode, number>> = {};
      let hasAnyScore = false;
      for (const sc of subjectColumns) {
        const parsed = parseScoreCell(row[sc.colIdx]);
        if (parsed.empty) continue;
        if (parsed.value === null) {
          invalidValues.push(`${student.name} (${sc.code}): "${String(row[sc.colIdx])}"`);
          continue;
        }
        scores[sc.code] = parsed.value;
        hasAnyScore = true;
      }

      if (hasAnyScore) {
        entries.push({
          nis: student.nis,
          studentName: student.name,
          scores,
        });
      }
    }

    return {
      kind: 'matrix',
      fileName: params.file.name,
      detectedSubjects: subjectColumns.map((s) => s.code),
      entries,
      unmatchedNames,
      invalidValues,
    };
  }

  const distinctSubjectsInCol =
    subjectCol >= 0
      ? new Set(
          dataRows
            .map((r) => normalizeAsasSubject(String(r[subjectCol] ?? '')))
            .filter(Boolean),
        ).size
      : 0;
  const distinctNisInCol =
    nisCol >= 0
      ? new Set(
          dataRows
            .map((r) => String(r[nisCol] ?? '').trim().toLowerCase())
            .filter(Boolean),
        ).size
      : 0;

  // Case B: Per-student 10-subject list (Mata Pelajaran + Nilai ASAS)
  if (
    subjectCol >= 0 &&
    scoreCol >= 0 &&
    (distinctSubjectsInCol >= 2 ||
      (nisCol === -1 && nameCol === -1) ||
      (params.preferredMode === 'student' && distinctNisInCol <= 1))
  ) {

    const entries: ParsedStudentSubjectEntry[] = [];
    const unmatchedSubjects: string[] = [];
    const invalidValues: string[] = [];

    for (const row of dataRows) {
      const rawSubj = String(row[subjectCol] ?? '').trim();
      if (!rawSubj) continue;
      const code = normalizeAsasSubject(rawSubj);
      if (!code) {
        unmatchedSubjects.push(rawSubj);
        continue;
      }

      const parsed = parseScoreCell(row[scoreCol]);
      if (parsed.empty) continue;
      if (parsed.value === null) {
        invalidValues.push(`${code}: "${String(row[scoreCol])}"`);
        continue;
      }

      const desc = noteCol >= 0 ? String(row[noteCol] ?? '').trim() : '';
      const kkmParsed = kkmCol >= 0 ? parseScoreCell(row[kkmCol]) : null;
      entries.push({
        subject: code,
        score: parsed.value,
        kkm:
          kkmParsed && !kkmParsed.empty && kkmParsed.value !== null
            ? kkmParsed.value
            : undefined,
        description: desc || undefined,
      });
    }

    return {
      kind: 'per-student',
      fileName: params.file.name,
      entries,
      unmatchedSubjects,
      invalidValues,
    };
  }

  // Case C: Per-subject class sheet (NIS / Nama Siswa + Nilai ASAS or 1 subject column)
  if (nisCol === -1 && nameCol === -1) {
    throw new Error(
      'Kolom "NIS" atau "Nama Siswa" tidak ditemukan. Gunakan template yang disediakan agar kolom sesuai.',
    );
  }

  const effectiveScoreCol =
    scoreCol >= 0 ? scoreCol : subjectColumns.length === 1 ? subjectColumns[0].colIdx : -1;

  if (effectiveScoreCol === -1) {
    throw new Error(
      'Kolom "Nilai ASAS" tidak ditemukan. Pastikan header kolom nilai bernama "Nilai ASAS" atau nama mata pelajaran ASAS.',
    );
  }

  let detectedSubject: AsasSubjectCode | null =
    subjectColumns.length === 1 ? subjectColumns[0].code : null;

  if (!detectedSubject && subjectCol >= 0) {
    for (const row of dataRows) {
      const candidate = normalizeAsasSubject(String(row[subjectCol] ?? ''));
      if (candidate) {
        detectedSubject = candidate;
        break;
      }
    }
  }

  const entries: ParsedSubjectRowEntry[] = [];
  const unmatchedNames: string[] = [];
  const invalidValues: string[] = [];

  for (const row of dataRows) {
    const nisVal = nisCol >= 0 ? row[nisCol] : '';
    const nameVal = nameCol >= 0 ? row[nameCol] : '';
    if (!String(nisVal).trim() && !String(nameVal).trim()) continue;

    const student = matchStudent(nisVal, nameVal, params.students);
    if (!student) {
      unmatchedNames.push(String(nameVal || nisVal).trim());
      continue;
    }

    const parsed = parseScoreCell(row[effectiveScoreCol]);
    if (parsed.empty) continue;
    if (parsed.value === null) {
      invalidValues.push(`${student.name}: "${String(row[effectiveScoreCol])}"`);
      continue;
    }

    const desc = noteCol >= 0 ? String(row[noteCol] ?? '').trim() : '';
    entries.push({
      nis: student.nis,
      studentName: student.name,
      score: parsed.value,
      description: desc || undefined,
    });
  }

  return {
    kind: 'per-subject',
    fileName: params.file.name,
    detectedSubject,
    entries,
    unmatchedNames,
    invalidValues,
  };
}

/**
 * Export Student Parent Login Access Codes (.xlsx or .csv)
 */
export function downloadStudentAccessCodesFile(params: {
  schoolName: string;
  className: string;
  students: StudentRecord[];
  format: SpreadsheetFormat;
}) {
  const rows = params.students.map((s, index) => ({
    No: index + 1,
    NIS: s.nis,
    'Nama Siswa': s.name,
    Kelas: s.className,
    'Tanggal Lahir (YYYY-MM-DD)': s.birthDate,
    'Nama Orang Tua / Wali': s.parentName,
    'Kode Unik Login': s.accessCode || '-',
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 5 },
    { wch: 14 },
    { wch: 28 },
    { wch: 10 },
    { wch: 24 },
    { wch: 26 },
    { wch: 20 },
  ];

  const wb = XLSX.utils.book_new();
  const safeSheet = `Kode_Akses_Kelas_${sanitizeFilename(params.className)}`.slice(0, 31);
  XLSX.utils.book_append_sheet(wb, ws, safeSheet || 'Kode_Akses');

  const filename = `Kode_Akses_OrangTua_${sanitizeFilename(params.schoolName)}_Kelas_${sanitizeFilename(params.className)}`;
  downloadWorkbook(wb, ws, filename, params.format);
}

