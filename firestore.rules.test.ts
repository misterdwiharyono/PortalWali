/**
 * Security Rules Red-Team Specification Runner for RaporKu SDN 2 Barukan.
 * Intended for @firebase/rules-unit-testing against Firestore Emulator.
 */
import { createHash } from 'node:crypto';

export interface DirtyDozenTestCase {
  id: number;
  name: string;
  actor: 'unverifiedTeacher' | 'parentA' | 'parentB' | 'anonymous' | 'teacher';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

export const DIRTY_DOZEN_CASES: DirtyDozenTestCase[] = [
  {
    id: 1,
    name: 'Unverified teacher email spoof cannot create student',
    actor: 'unverifiedTeacher',
    operation: 'create',
    path: 'students/2024999',
    payload: {
      nis: '2024999',
      name: 'Spoof Student',
      birthDate: '2014-01-01',
      className: '6',
      semester: 'Ganjil',
      academicYear: '2026/2027',
      schoolName: 'SDN 2 Barukan',
      homeroomTeacher: 'Ibu Ratna Dewi, S.Pd.',
      homeroomNote: 'Note',
      parentName: 'Parent',
      raporPublished: false,
      raporPublishedAt: null,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Shadow field injection rejected on learningScores create',
    actor: 'teacher',
    operation: 'create',
    path: 'students/2024001/learningScores/ls-shadow',
    payload: {
      id: 'ls-shadow',
      nis: '2024001',
      subject: 'Matematika',
      assessmentType: 'Tugas',
      title: 'Latihan',
      score: 90,
      kkm: 75,
      teacherName: 'Ibu Ratna Dewi, S.Pd.',
      note: 'Bagus',
      date: '2026-12-08',
      isVerified: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Parent A cannot read Parent B student record (PII isolation)',
    actor: 'parentA',
    operation: 'get',
    path: 'students/2024002',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Parent cannot list all students',
    actor: 'parentA',
    operation: 'list',
    path: 'students',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Parent cannot read unpublished rapor grades',
    actor: 'parentA',
    operation: 'list',
    path: 'students/2024001/grades',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Parent cannot link arbitrary child without matching studentClaimIndex',
    actor: 'parentA',
    operation: 'create',
    path: 'parentLinks/parent-a-uid',
    payload: {
      uid: 'parent-a-uid',
      nis: '2024002',
      claimKey: sha256Hex('2024002|1999-99-99'),
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Parent cannot enumerate studentClaimIndex',
    actor: 'parentA',
    operation: 'list',
    path: 'studentClaimIndex',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Parent cannot spoof senderRole as teacher in messages',
    actor: 'parentA',
    operation: 'create',
    path: 'students/2024001/messages/m-spoof',
    payload: {
      id: 'm-spoof',
      nis: '2024001',
      senderRole: 'teacher',
      senderName: 'Ibu Ratna Dewi, S.Pd.',
      senderUid: 'parent-a-uid',
      category: 'Konsultasi',
      content: 'Fake teacher message',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Parent cannot modify notification title or message (only read: true)',
    actor: 'parentA',
    operation: 'update',
    path: 'students/2024001/notifications/n-1',
    payload: {
      title: 'Hacked title',
      read: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Base64 data URL rejected in settings/school heroImageUrl',
    actor: 'teacher',
    operation: 'update',
    path: 'settings/school',
    payload: {
      schoolName: 'SDN 2 Barukan',
      academicYear: '2026/2027',
      heroImageUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Client-forged createdAt timestamp rejected on message create',
    actor: 'parentA',
    operation: 'create',
    path: 'students/2024001/messages/m-forged-time',
    payload: {
      id: 'm-forged-time',
      nis: '2024001',
      senderRole: 'parent',
      senderName: 'Bapak Hendra',
      senderUid: 'parent-a-uid',
      category: 'Masukan',
      content: 'Testing timestamp forgery',
      createdAt: '2020-01-01T00:00:00.000Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Oversized ID (>128 chars) rejected by ID Poisoning Guard',
    actor: 'teacher',
    operation: 'create',
    path: `students/2024001/learningScores/${'a'.repeat(130)}`,
    payload: {
      id: 'a'.repeat(130),
      nis: '2024001',
      subject: 'Matematika',
      assessmentType: 'Tugas',
      title: 'Test',
      score: 80,
      kkm: 75,
      teacherName: 'Guru',
      note: 'Note',
      date: '2026-12-08',
    },
    expected: 'PERMISSION_DENIED',
  },
];
