import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { mapGradesToAsasSlots } from '../constants/asasSubjects';
import type { AttendanceRecord, StudentRecord, SubjectGrade } from '../types';

function formatIndonesianDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const months = [
    'Januari',
    'Februari',
    'Maret',
    'April',
    'Mei',
    'Juni',
    'Juli',
    'Agustus',
    'September',
    'Oktober',
    'November',
    'Desember',
  ];
  const year = parts[0];
  const monthIdx = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);
  const monthName = months[monthIdx] ?? parts[1];
  return `${day} ${monthName} ${year}`;
}

export function downloadReportCardPdf(
  student: StudentRecord,
  grades: SubjectGrade[],
  attendance: AttendanceRecord[],
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(student.schoolName.toUpperCase(), pageWidth / 2, 18, { align: 'center' });

  doc.setFontSize(11);
  doc.text('LAPORAN HASIL ASAS SEMESTER GANJIL', pageWidth / 2, 24, {
    align: 'center',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Semester ${student.semester}  ·  Tahun Ajaran ${student.academicYear}`,
    pageWidth / 2,
    30,
    { align: 'center' },
  );

  doc.setDrawColor(30, 58, 138);
  doc.setLineWidth(0.7);
  doc.line(14, 34, pageWidth - 14, 34);

  // Student Identity Block
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);

  const leftLabels = [
    ['Nama Siswa', `: ${student.name}`],
    ['Nomor Induk (NIS)', `: ${student.nis}`],
    ['Tanggal Lahir', `: ${formatIndonesianDate(student.birthDate)}`],
  ];
  const rightLabels = [
    ['Kelas', `: ${student.className}`],
    ['Wali Kelas', `: ${student.homeroomTeacher}`],
    ['Orang Tua / Wali', `: ${student.parentName}`],
  ];

  const y = 42;
  leftLabels.forEach(([label, val], idx) => {
    doc.setFont('helvetica', 'bold');
    doc.text(label, 14, y + idx * 6);
    doc.setFont('helvetica', 'normal');
    doc.text(val, 50, y + idx * 6);
  });

  rightLabels.forEach(([label, val], idx) => {
    doc.setFont('helvetica', 'bold');
    doc.text(label, 112, y + idx * 6);
    doc.setFont('helvetica', 'normal');
    doc.text(val, 145, y + idx * 6);
  });

  // Canonical 10 ASAS Subjects Table
  const slots = mapGradesToAsasSlots(grades);
  const filledScores = slots
    .map((s) => s.grade?.finalScore ?? null)
    .filter((v): v is number => v !== null);
  const avgScore =
    filledScores.length > 0
      ? (filledScores.reduce((acc, s) => acc + s, 0) / filledScores.length).toFixed(1)
      : '0.0';

  const tableRows = slots.map(({ def, grade }, index) => {
    const kkm = grade?.kkm ?? def.defaultKkm;
    if (!grade) {
      return [
        String(index + 1),
        def.code,
        String(kkm),
        '-',
        '-',
        'Belum Diinput',
        '-',
      ];
    }
    return [
      String(index + 1),
      def.code,
      String(kkm),
      String(grade.finalScore),
      grade.predicate,
      grade.finalScore >= kkm ? 'Tuntas' : 'Perlu Bimbingan',
      grade.description || '-',
    ];
  });

  autoTable(doc, {
    startY: 64,
    head: [
      ['No', 'Mata Pelajaran', 'KKM', 'Nilai ASAS', 'Predikat', 'Keterangan', 'Catatan Capaian'],
    ],
    body: tableRows,
    foot: [['', 'Rata-Rata Nilai ASAS Semester Ganjil', '', avgScore, '', '', '']],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.2,
      cellPadding: 2.3,
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [30, 58, 138],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
    },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 9 },
      1: { halign: 'left', cellWidth: 34 },
      2: { halign: 'center', cellWidth: 12 },
      3: { halign: 'center', cellWidth: 18, fontStyle: 'bold' },
      4: { halign: 'center', cellWidth: 15, fontStyle: 'bold' },
      5: { halign: 'center', cellWidth: 26 },
      6: { halign: 'left', cellWidth: 68 },
    },
  });

  const finalYAfterGrades =
    (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 150;

  // Attendance Summary
  const hadir = attendance.filter((a) => a.status === 'Hadir').length;
  const izin = attendance.filter((a) => a.status === 'Izin').length;
  const sakit = attendance.filter((a) => a.status === 'Sakit').length;
  const alpha = attendance.filter((a) => a.status === 'Alpha').length;

  autoTable(doc, {
    startY: finalYAfterGrades + 8,
    head: [['Rekapitulasi Kehadiran Harian', 'Jumlah Hari']],
    body: [
      ['Hadir', `${hadir} hari`],
      ['Izin', `${izin} hari`],
      ['Sakit', `${sakit} hari`],
      ['Tanpa Keterangan (Alpha)', `${alpha} hari`],
    ],
    theme: 'grid',
    tableWidth: 92,
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      cellPadding: 2.2,
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
    },
    columnStyles: {
      1: { halign: 'right', cellWidth: 28 },
    },
  });

  const afterAttendanceY =
    (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ??
    finalYAfterGrades + 45;

  // Homeroom Note Box
  const noteY = afterAttendanceY + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('Catatan Wali Kelas:', 14, noteY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const splitNote = doc.splitTextToSize(student.homeroomNote || '-', pageWidth - 28);
  const noteHeight = Math.max(16, splitNote.length * 4.8 + 6);
  doc.setDrawColor(203, 213, 225);
  doc.rect(14, noteY + 2, pageWidth - 28, noteHeight);
  doc.text(splitNote, 17, noteY + 7);

  // Signatures
  let signY = noteY + noteHeight + 14;
  if (signY > 260) {
    doc.addPage();
    signY = 25;
  }

  const todayText = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('Mengetahui,', 24, signY);
  doc.text('Orang Tua / Wali Siswa', 24, signY + 5);
  doc.text(`( ${student.parentName} )`, 24, signY + 26);

  doc.text(`Dicetak pada ${todayText}`, pageWidth - 78, signY - 5);
  doc.text('Wali Kelas,', pageWidth - 78, signY);
  doc.setFont('helvetica', 'bold');
  doc.text(student.homeroomTeacher, pageWidth - 78, signY + 26);

  const safeName = student.name.replace(/[^a-zA-Z0-9]+/g, '_');
  doc.save(`Hasil_ASAS_Ganjil_${student.nis}_${safeName}.pdf`);
}
