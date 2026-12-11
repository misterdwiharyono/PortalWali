import * as XLSX from 'xlsx';
import type { SpreadsheetFormat } from './asasSpreadsheet';

export interface ParsedStudentTemplateRow {
  rowNumber: number;
  nis: string;
  name: string;
  birthDate: string;
  className: string;
  parentName: string;
  accessCode: string;
  selected: boolean;
  warnings: string[];
}

export interface ParsedStudentUploadResult {
  fileName: string;
  rows: ParsedStudentTemplateRow[];
  skippedEmptyRows: number;
}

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

function normalizeHeaderText(raw: unknown): string {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pad2(num: number): string {
  return String(num).padStart(2, '0');
}

export function normalizeBirthDateCell(raw: unknown): {
  value: string;
  inferred: boolean;
  invalid: boolean;
} {
  if (raw === null || raw === undefined || String(raw).trim() === '') {
    return { value: '2014-01-01', inferred: true, invalid: false };
  }

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getFullYear();
    const m = pad2(raw.getMonth() + 1);
    const d = pad2(raw.getDate());
    return { value: `${y}-${m}-${d}`, inferred: false, invalid: false };
  }

  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 1000) {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y >= 1990 && parsed.y <= 2030) {
      return {
        value: `${parsed.y}-${pad2(parsed.m)}-${pad2(parsed.d)}`,
        inferred: false,
        invalid: false,
      };
    }
  }

  const str = String(raw).trim();
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(str);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (y >= 1990 && y <= 2030 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return { value: `${y}-${pad2(m)}-${pad2(d)}`, inferred: false, invalid: false };
    }
  }

  const dmyMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(str);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    if (y >= 1990 && y <= 2030 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return { value: `${y}-${pad2(m)}-${pad2(d)}`, inferred: false, invalid: false };
    }
  }

  return { value: '2014-01-01', inferred: true, invalid: true };
}

/**
 * Download Excel / CSV template for bulk student registration.
 */
export function downloadStudentImportTemplate(params: {
  schoolName: string;
  className: string;
  format: SpreadsheetFormat;
}) {
  const cleanClass = params.className.trim() || '6';
  const rows = [
    {
      No: 1,
      NIS: '2026001',
      'Nama Lengkap Siswa': 'Contoh: Ahmad Zaki Pratama',
      'Tanggal Lahir (YYYY-MM-DD)': '2014-04-12',
      Kelas: cleanClass,
      'Nama Orang Tua / Wali': 'Bapak Budi Santoso',
      'Kode Unik (Opsional)': '',
    },
    {
      No: 2,
      NIS: '2026002',
      'Nama Lengkap Siswa': 'Contoh: Siti Rahmawati',
      'Tanggal Lahir (YYYY-MM-DD)': '2014-08-25',
      Kelas: cleanClass,
      'Nama Orang Tua / Wali': 'Ibu Dewi Lestari',
      'Kode Unik (Opsional)': '',
    },
  ];

  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 5 },
    { wch: 15 },
    { wch: 30 },
    { wch: 24 },
    { wch: 10 },
    { wch: 26 },
    { wch: 22 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Template_Data_Siswa');

  const filename = `Template_Input_Siswa_${sanitizeFilename(params.schoolName)}_Kelas_${sanitizeFilename(cleanClass)}`;
  downloadWorkbook(wb, ws, filename, params.format);
}

/**
 * Parse uploaded .xlsx / .xls / .csv file of student records.
 */
export async function parseStudentImportFile(params: {
  file: File;
  defaultClassName: string;
}): Promise<ParsedStudentUploadResult> {
  const buffer = await params.file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('File tidak memiliki sheet yang dapat dibaca.');
  }

  const sheet = workbook.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    raw: true,
  });

  if (rawRows.length === 0) {
    throw new Error('File kosong. Gunakan template data siswa yang tersedia.');
  }

  let headerIdx = -1;
  for (let i = 0; i < Math.min(rawRows.length, 20); i++) {
    const rowText = rawRows[i].map(normalizeHeaderText);
    const hasNis = rowText.some((h) => h === 'nis' || h.startsWith('nis ') || h.includes('nomor induk'));
    const hasName = rowText.some(
      (h) => h === 'nama' || h.includes('nama siswa') || h.includes('nama lengkap'),
    );
    if (hasNis || hasName) {
      headerIdx = i;
      break;
    }
  }

  if (headerIdx === -1) {
    throw new Error(
      'Header kolom "NIS" atau "Nama Lengkap Siswa" tidak ditemukan. Pastikan Anda menggunakan template yang disediakan.',
    );
  }

  const headers = rawRows[headerIdx].map(normalizeHeaderText);
  const nisCol = headers.findIndex(
    (h) => h === 'nis' || h.startsWith('nis ') || h.includes('nomor induk'),
  );
  const nameCol = headers.findIndex(
    (h) => h.includes('nama siswa') || h.includes('nama lengkap') || h === 'nama',
  );
  const dobCol = headers.findIndex(
    (h) => h.includes('tanggal lahir') || h.includes('tgl lahir') || h === 'lahir' || h === 'dob',
  );
  const classCol = headers.findIndex((h) => h === 'kelas' || h === 'class');
  const parentCol = headers.findIndex(
    (h) =>
      h.includes('orang tua') ||
      h.includes('wali murid') ||
      h === 'wali' ||
      h.includes('nama wali'),
  );
  const codeCol = headers.findIndex(
    (h) => h.includes('kode unik') || h.includes('access code') || h === 'password' || h === 'kode',
  );

  if (nisCol === -1 || nameCol === -1) {
    throw new Error(
      'Kolom wajib "NIS" dan "Nama Lengkap Siswa" harus ada pada file template.',
    );
  }

  const parsedRows: ParsedStudentTemplateRow[] = [];
  let skippedEmptyRows = 0;
  const fallbackClass = params.defaultClassName.trim() || '6';

  for (let r = headerIdx + 1; r < rawRows.length; r++) {
    const row = rawRows[r];
    if (!row || row.length === 0) continue;

    const rawNis = String(row[nisCol] ?? '').trim();
    const rawName = String(row[nameCol] ?? '')
      .replace(/^Contoh:\s*/i, '')
      .trim();

    if (!rawNis && !rawName) {
      skippedEmptyRows += 1;
      continue;
    }

    const warnings: string[] = [];
    const dobParsed =
      dobCol >= 0
        ? normalizeBirthDateCell(row[dobCol])
        : { value: '2014-01-01', inferred: true, invalid: false };
    if (dobParsed.invalid) {
      warnings.push('Format tanggal lahir tidak dikenali, diisi default 2014-01-01');
    }

    const rawClass =
      classCol >= 0 ? String(row[classCol] ?? '').trim() : '';
    const rawParent =
      parentCol >= 0 ? String(row[parentCol] ?? '').trim() : '';
    const rawCode =
      codeCol >= 0
        ? String(row[codeCol] ?? '')
            .trim()
            .toUpperCase()
        : '';

    const cleanNis = rawNis.replace(/\s+/g, '');
    if (!/^[a-zA-Z0-9_-]{3,32}$/.test(cleanNis)) {
      warnings.push('NIS harus 3–32 karakter (huruf/angka/-/_)');
    }
    if (!rawName) {
      warnings.push('Nama siswa wajib diisi');
    }
    if (rawCode && !/^[A-Z0-9_-]{4,32}$/.test(rawCode)) {
      warnings.push('Kode unik harus 4–32 karakter huruf kapital/angka');
    }

    parsedRows.push({
      rowNumber: r + 1,
      nis: cleanNis,
      name: rawName.slice(0, 120),
      birthDate: dobParsed.value,
      className: (rawClass || fallbackClass).slice(0, 32),
      parentName: (rawParent || 'Orang Tua / Wali').slice(0, 120),
      accessCode: rawCode,
      selected: Boolean(cleanNis && rawName && /^[a-zA-Z0-9_-]{3,32}$/.test(cleanNis)),
      warnings,
    });
  }

  if (parsedRows.length === 0) {
    throw new Error(
      'Tidak ada baris data siswa yang ditemukan. Isi minimal kolom NIS dan Nama Lengkap Siswa.',
    );
  }

  return {
    fileName: params.file.name,
    rows: parsedRows,
    skippedEmptyRows,
  };
}
