import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import {
  computeFinalScore,
  computePredicate,
  DEFAULT_CLASS_NAME,
  DEFAULT_HERO_IMAGE_URL,
  loadDatabase,
  MAX_PARENT_LEARNING_SCORES,
  MAX_STUDENTS_PER_CLASS,
  saveDatabase,
} from './server/store.ts';
import type {
  AppNotification,
  AttendanceRecord,
  AttendanceStatus,
  DayOfWeek,
  LearningScoreEntry,
  LearningScoreType,
  MessageCategory,
  ParentDashboardPayload,
  ParentTeacherMessage,
  ScheduleItem,
  StudentRecord,
  SubjectGrade,
} from './src/types.ts';

dotenv.config();

const PORT = 3000;
const TOKEN_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

interface SessionPayload {
  role: 'parent' | 'teacher';
  nis?: string;
  name: string;
  exp: number;
}

interface AuthenticatedRequest extends Request {
  session?: SessionPayload;
}

interface SocketClientMeta {
  authenticated: boolean;
  role?: 'parent' | 'teacher';
  nis?: string;
}

function signToken(payload: SessionPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): SessionPayload | null {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as SessionPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    if (parsed.role !== 'parent' && parsed.role !== 'teacher') return null;
    return parsed;
  } catch {
    return null;
  }
}

function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasscodeHash(passcode: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(passcode, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function safeEqualString(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function isNonEmptyString(val: unknown, maxLen = 500): val is string {
  return typeof val === 'string' && val.trim().length > 0 && val.trim().length <= maxLen;
}

function isValidScore(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 && val <= 100;
}

const VALID_ATTENDANCE: AttendanceStatus[] = ['Hadir', 'Izin', 'Sakit', 'Alpha'];
const VALID_DAYS: DayOfWeek[] = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const VALID_CATEGORIES: MessageCategory[] = [
  'Masukan',
  'Pertanyaan Nilai',
  'Izin / Absensi',
  'Konsultasi',
];
const VALID_LEARNING_SCORE_TYPES: LearningScoreType[] = [
  'Tugas',
  'Ulangan Harian',
  'Kuis',
  'Praktik',
  'Proyek',
];

function extractBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  return auth.slice('Bearer '.length).trim();
}

function requireRole(role: 'parent' | 'teacher') {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Sesi tidak ditemukan. Silakan login kembali.' });
      return;
    }
    const payload = verifyToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Sesi kedaluwarsa atau tidak valid.' });
      return;
    }
    if (payload.role !== role) {
      res.status(403).json({ error: 'Akses ditolak untuk peran ini.' });
      return;
    }
    req.session = payload;
    next();
  };
}

let db = loadDatabase();
const UPLOAD_DIR = path.resolve(process.cwd(), 'data', 'uploads');

function detectImageExtension(buf: Buffer): { ext: 'png' | 'jpg' | 'webp'; mime: string } | null {
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

const app = express();
app.use((req: Request, res: Response, next: NextFunction) => {
  if (req.path === '/api/teacher/school-image') {
    next();
    return;
  }
  express.json({ limit: '256kb' })(req, res, next);
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
const socketMeta = new WeakMap<WebSocket, SocketClientMeta>();

wss.on('connection', (ws) => {
  socketMeta.set(ws, { authenticated: false });

  const timeout = setTimeout(() => {
    const meta = socketMeta.get(ws);
    if (!meta || !meta.authenticated) {
      ws.close(4001, 'Authentication required');
    }
  }, 10000);

  ws.on('message', (raw) => {
    try {
      const text = typeof raw === 'string' ? raw : raw.toString('utf8');
      if (text.length > 4096) return;
      const msg = JSON.parse(text) as { type?: string; token?: string };
      if (msg.type === 'auth' && typeof msg.token === 'string') {
        const payload = verifyToken(msg.token);
        if (!payload) {
          ws.send(JSON.stringify({ type: 'auth:error', error: 'Invalid token' }));
          ws.close(4003, 'Invalid token');
          return;
        }
        clearTimeout(timeout);
        socketMeta.set(ws, {
          authenticated: true,
          role: payload.role,
          nis: payload.nis,
        });
        ws.send(
          JSON.stringify({
            type: 'auth:ok',
            role: payload.role,
            nis: payload.nis ?? null,
          }),
        );
      }
    } catch {
      // Ignore malformed socket frames
    }
  });

  ws.on('close', () => {
    clearTimeout(timeout);
  });
});

function broadcastToStudentAndTeachers(nis: string, event: Record<string, unknown>): void {
  const payload = JSON.stringify(event);
  for (const client of wss.clients) {
    if (client.readyState !== WebSocket.OPEN) continue;
    const meta = socketMeta.get(client);
    if (!meta || !meta.authenticated) continue;
    if (meta.role === 'teacher' || (meta.role === 'parent' && meta.nis === nis)) {
      client.send(payload);
    }
  }
}

function broadcastToClassAndTeachers(
  className: string,
  event: Record<string, unknown>,
): void {
  const matchingNis = new Set(
    db.students.filter((s) => s.className === className).map((s) => s.nis),
  );
  const payload = JSON.stringify(event);
  for (const client of wss.clients) {
    if (client.readyState !== WebSocket.OPEN) continue;
    const meta = socketMeta.get(client);
    if (!meta || !meta.authenticated) continue;
    if (
      meta.role === 'teacher' ||
      (meta.role === 'parent' && meta.nis && matchingNis.has(meta.nis))
    ) {
      client.send(payload);
    }
  }
}

function broadcastToAllAuthenticated(event: Record<string, unknown>): void {
  const payload = JSON.stringify(event);
  for (const client of wss.clients) {
    if (client.readyState !== WebSocket.OPEN) continue;
    const meta = socketMeta.get(client);
    if (!meta || !meta.authenticated) continue;
    client.send(payload);
  }
}

function updateProgressSnapshot(nis: string, averageScore: number, now: string): void {
  const latestPoint = db.progressHistory.filter((p) => p.nis === nis).slice(-1)[0];
  if (latestPoint && latestPoint.label === 'Saat Ini') {
    latestPoint.averageScore = averageScore;
    latestPoint.recordedAt = now;
  } else {
    db.progressHistory.push({
      id: `p-${crypto.randomUUID()}`,
      nis,
      label: 'Saat Ini',
      averageScore,
      recordedAt: now,
    });
  }
}

function buildParentDashboard(nis: string): ParentDashboardPayload | null {
  const student = db.students.find((s) => s.nis === nis);
  if (!student) return null;

  const learningScores = db.learningScores
    .filter((l) => l.nis === nis)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, MAX_PARENT_LEARNING_SCORES);

  const raporPublished = Boolean(student.raporPublished);
  const grades = raporPublished
    ? db.grades
        .filter((g) => g.nis === nis)
        .sort((a, b) => a.subject.localeCompare(b.subject, 'id'))
    : [];

  const progressHistory = db.progressHistory.filter((p) => p.nis === nis);
  const attendance = db.attendance
    .filter((a) => a.nis === nis)
    .sort((a, b) => b.date.localeCompare(a.date));
  const schedule = db.schedule.filter((s) => s.className === student.className);
  const messages = db.messages
    .filter((m) => m.nis === nis)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const notifications = db.notifications
    .filter((n) => n.nis === nis)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return {
    student,
    learningScores,
    raporPublished,
    raporPublishedAt: student.raporPublishedAt ?? null,
    grades,
    progressHistory,
    attendance,
    schedule,
    messages,
    notifications,
  };
}

function getTeacherAuthSource(): {
  configured: boolean;
  source: 'env' | 'claimed' | 'unclaimed';
} {
  const envPass = process.env.TEACHER_PASSCODE?.trim();
  if (envPass && envPass.length > 0) {
    return { configured: true, source: 'env' };
  }
  if (db.teacherPasscodeHash) {
    return { configured: true, source: 'claimed' };
  }
  return { configured: false, source: 'unclaimed' };
}

// --- Public School Settings & Uploaded Hero Image ---

app.get('/api/school-settings', (_req: Request, res: Response) => {
  res.json(db.schoolSettings);
});

app.get('/api/uploads/:filename', (req: Request, res: Response) => {
  const filename = req.params.filename;
  if (typeof filename !== 'string' || !/^school-hero-[a-f0-9-]+\.(png|jpg|webp)$/.test(filename)) {
    res.status(404).json({ error: 'Berkas tidak ditemukan.' });
    return;
  }
  const resolved = path.resolve(UPLOAD_DIR, filename);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Berkas tidak ditemukan.' });
    return;
  }
  const ext = path.extname(filename).toLowerCase();
  const contentType =
    ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  res.setHeader('Content-Type', contentType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.sendFile(resolved);
});

// --- Auth Endpoints ---

app.post('/api/auth/parent-login', (req: Request, res: Response) => {
  const { nis, birthDate } = req.body as { nis?: unknown; birthDate?: unknown };
  if (
    typeof nis !== 'string' ||
    typeof birthDate !== 'string' ||
    !/^[a-zA-Z0-9-]{3,32}$/.test(nis.trim()) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(birthDate.trim())
  ) {
    res.status(400).json({
      error: 'Masukkan format NIS dan tanggal lahir anak yang valid.',
    });
    return;
  }

  const cleanNis = nis.trim();
  const cleanDob = birthDate.trim();
  const student = db.students.find((s) => s.nis === cleanNis);

  if (!student || !safeEqualString(student.birthDate, cleanDob)) {
    res.status(401).json({
      error: 'NIS atau tanggal lahir anak tidak sesuai. Periksa kembali data siswa.',
    });
    return;
  }

  const token = signToken({
    role: 'parent',
    nis: student.nis,
    name: student.parentName,
    exp: Date.now() + TOKEN_TTL_MS,
  });

  res.json({
    token,
    role: 'parent',
    nis: student.nis,
    parentName: student.parentName,
    studentName: student.name,
  });
});

app.get('/api/auth/teacher-status', (_req: Request, res: Response) => {
  res.json(getTeacherAuthSource());
});

app.post('/api/auth/teacher-setup', (req: Request, res: Response) => {
  const status = getTeacherAuthSource();
  if (status.source !== 'unclaimed') {
    res.status(409).json({
      error: 'Kode akses wali kelas sudah dikonfigurasi.',
    });
    return;
  }

  const { passcode } = req.body as { passcode?: unknown };
  if (typeof passcode !== 'string' || passcode.trim().length < 6 || passcode.trim().length > 128) {
    res.status(400).json({
      error: 'Kode akses harus terdiri dari 6 hingga 128 karakter.',
    });
    return;
  }

  db.teacherPasscodeHash = hashPasscode(passcode.trim());
  saveDatabase(db);

  const token = signToken({
    role: 'teacher',
    name: 'Wali Kelas',
    exp: Date.now() + TOKEN_TTL_MS,
  });

  res.json({ token, role: 'teacher' });
});

app.post('/api/auth/teacher-login', (req: Request, res: Response) => {
  const { passcode } = req.body as { passcode?: unknown };
  if (typeof passcode !== 'string' || passcode.trim().length === 0 || passcode.length > 128) {
    res.status(400).json({ error: 'Masukkan kode akses wali kelas.' });
    return;
  }

  const cleanPass = passcode.trim();
  const envPass = process.env.TEACHER_PASSCODE?.trim();

  let valid = false;
  if (envPass && envPass.length > 0) {
    valid = safeEqualString(cleanPass, envPass);
  } else if (db.teacherPasscodeHash) {
    valid = verifyPasscodeHash(cleanPass, db.teacherPasscodeHash);
  } else {
    res.status(409).json({
      error: 'Kode akses wali kelas belum dibuat. Silakan buat kode akses terlebih dahulu.',
    });
    return;
  }

  if (!valid) {
    res.status(401).json({ error: 'Kode akses wali kelas salah.' });
    return;
  }

  const token = signToken({
    role: 'teacher',
    name: 'Wali Kelas',
    exp: Date.now() + TOKEN_TTL_MS,
  });

  res.json({ token, role: 'teacher' });
});

// --- Parent Routes (Strictly Read-Only for Grades/Schedule/Attendance + Messaging) ---

app.get(
  '/api/parent/dashboard',
  requireRole('parent'),
  (req: AuthenticatedRequest, res: Response) => {
    const nis = req.session?.nis;
    if (!nis) {
      res.status(401).json({ error: 'Sesi orang tua tidak valid.' });
      return;
    }
    const payload = buildParentDashboard(nis);
    if (!payload) {
      res.status(404).json({ error: 'Data siswa tidak ditemukan.' });
      return;
    }
    res.json(payload);
  },
);

app.post(
  '/api/parent/messages',
  requireRole('parent'),
  (req: AuthenticatedRequest, res: Response) => {
    const nis = req.session?.nis;
    if (!nis) {
      res.status(401).json({ error: 'Sesi orang tua tidak valid.' });
      return;
    }
    const student = db.students.find((s) => s.nis === nis);
    if (!student) {
      res.status(404).json({ error: 'Siswa tidak ditemukan.' });
      return;
    }

    const { category, content } = req.body as { category?: unknown; content?: unknown };
    if (
      typeof category !== 'string' ||
      !VALID_CATEGORIES.includes(category as MessageCategory) ||
      !isNonEmptyString(content, 1000)
    ) {
      res.status(400).json({
        error: 'Kategori pesan atau isi pesan tidak valid (maksimal 1000 karakter).',
      });
      return;
    }

    const newMsg: ParentTeacherMessage = {
      id: `m-${crypto.randomUUID()}`,
      nis,
      senderRole: 'parent',
      senderName: student.parentName,
      category: category as MessageCategory,
      content: content.trim(),
      createdAt: new Date().toISOString(),
    };

    db.messages.push(newMsg);
    saveDatabase(db);

    broadcastToStudentAndTeachers(nis, {
      type: 'message:new',
      nis,
      message: newMsg,
    });

    res.status(201).json(newMsg);
  },
);

app.post(
  '/api/parent/notifications/read',
  requireRole('parent'),
  (req: AuthenticatedRequest, res: Response) => {
    const nis = req.session?.nis;
    if (!nis) {
      res.status(401).json({ error: 'Sesi tidak valid.' });
      return;
    }
    const { notificationId } = req.body as { notificationId?: unknown };

    let updatedCount = 0;
    for (const n of db.notifications) {
      if (n.nis !== nis) continue;
      if (typeof notificationId === 'string' && notificationId.length > 0) {
        if (n.id === notificationId && !n.read) {
          n.read = true;
          updatedCount++;
        }
      } else if (!n.read) {
        n.read = true;
        updatedCount++;
      }
    }

    if (updatedCount > 0) {
      saveDatabase(db);
    }

    res.json({ updatedCount });
  },
);

// --- Teacher (Wali Kelas) Routes ---

app.get(
  '/api/teacher/overview',
  requireRole('teacher'),
  (_req: AuthenticatedRequest, res: Response) => {
    res.json({
      schoolSettings: db.schoolSettings,
      maxStudentsPerClass: MAX_STUDENTS_PER_CLASS,
      students: db.students,
      learningScores: db.learningScores
        .slice()
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      grades: db.grades,
      progressHistory: db.progressHistory,
      attendance: db.attendance.slice().sort((a, b) => b.date.localeCompare(a.date)),
      schedule: db.schedule,
      messages: db.messages.slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      notifications: db.notifications.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    });
  },
);

app.post(
  '/api/teacher/school-image',
  express.json({ limit: '5mb' }),
  requireRole('teacher'),
  (req: AuthenticatedRequest, res: Response) => {
    const { dataUrl } = req.body as { dataUrl?: unknown };
    if (typeof dataUrl !== 'string') {
      res.status(400).json({ error: 'Format gambar tidak valid.' });
      return;
    }

    const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(
      dataUrl.trim(),
    );
    if (!match) {
      res.status(400).json({
        error: 'Hanya mendukung berkas gambar PNG, JPG, atau WebP.',
      });
      return;
    }

    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > 3 * 1024 * 1024) {
      res.status(400).json({ error: 'Ukuran gambar maksimal 3 MB.' });
      return;
    }

    const detected = detectImageExtension(buffer);
    if (!detected) {
      res.status(400).json({
        error: 'Isi berkas bukan gambar PNG, JPG, atau WebP yang valid.',
      });
      return;
    }

    if (!fs.existsSync(UPLOAD_DIR)) {
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    }

    // Remove previous uploaded hero file if present
    if (db.schoolSettings.heroImageUrl.startsWith('/api/uploads/')) {
      const oldName = db.schoolSettings.heroImageUrl.slice('/api/uploads/'.length);
      if (/^school-hero-[a-f0-9-]+\.(png|jpg|webp)$/.test(oldName)) {
        const oldPath = path.resolve(UPLOAD_DIR, oldName);
        if (oldPath.startsWith(UPLOAD_DIR + path.sep) && fs.existsSync(oldPath)) {
          fs.unlinkSync(oldPath);
        }
      }
    }

    const newFilename = `school-hero-${crypto.randomUUID()}.${detected.ext}`;
    const destPath = path.resolve(UPLOAD_DIR, newFilename);
    fs.writeFileSync(destPath, buffer);

    db.schoolSettings.heroImageUrl = `/api/uploads/${newFilename}`;
    saveDatabase(db);

    res.json(db.schoolSettings);
  },
);

app.put(
  '/api/teacher/school-settings',
  requireRole('teacher'),
  (req: AuthenticatedRequest, res: Response) => {
    const { schoolName, academicYear, resetHeroImage } = req.body as {
      schoolName?: unknown;
      academicYear?: unknown;
      resetHeroImage?: unknown;
    };

    if (schoolName !== undefined) {
      if (!isNonEmptyString(schoolName, 120)) {
        res.status(400).json({ error: 'Nama sekolah tidak valid (maksimal 120 karakter).' });
        return;
      }
      const trimmed = schoolName.trim();
      db.schoolSettings.schoolName = trimmed;
      for (const s of db.students) {
        s.schoolName = trimmed;
      }
    }

    if (academicYear !== undefined) {
      if (!isNonEmptyString(academicYear, 32)) {
        res.status(400).json({ error: 'Tahun pelajaran tidak valid (maksimal 32 karakter).' });
        return;
      }
      const trimmedYear = academicYear.trim();
      db.schoolSettings.academicYear = trimmedYear;
      for (const s of db.students) {
        s.academicYear = trimmedYear;
      }
    }

    if (resetHeroImage === true) {
      if (db.schoolSettings.heroImageUrl.startsWith('/api/uploads/')) {
        const oldName = db.schoolSettings.heroImageUrl.slice('/api/uploads/'.length);
        if (/^school-hero-[a-f0-9-]+\.(png|jpg|webp)$/.test(oldName)) {
          const oldPath = path.resolve(UPLOAD_DIR, oldName);
          if (oldPath.startsWith(UPLOAD_DIR + path.sep) && fs.existsSync(oldPath)) {
            fs.unlinkSync(oldPath);
          }
        }
      }
      db.schoolSettings.heroImageUrl = DEFAULT_HERO_IMAGE_URL;
    }

    saveDatabase(db);
    broadcastToAllAuthenticated({
      type: 'settings:updated',
      schoolSettings: db.schoolSettings,
    });
    res.json(db.schoolSettings);
  },
);

app.post(
  '/api/teacher/students',
  requireRole('teacher'),
  (req: AuthenticatedRequest, res: Response) => {
    const {
      nis,
      name,
      birthDate,
      className,
      parentName,
      homeroomTeacher,
      semester,
      academicYear,
      schoolName,
    } = req.body as Record<string, unknown>;

    if (
      typeof nis !== 'string' ||
      !/^[a-zA-Z0-9-]{3,32}$/.test(nis.trim()) ||
      !isNonEmptyString(name, 120) ||
      typeof birthDate !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(birthDate.trim()) ||
      !isNonEmptyString(className, 32) ||
      !isNonEmptyString(parentName, 120)
    ) {
      res.status(400).json({ error: 'Data siswa tidak lengkap atau format tidak valid.' });
      return;
    }

    const cleanNis = nis.trim();
    if (db.students.some((s) => s.nis === cleanNis)) {
      res.status(409).json({ error: 'NIS sudah terdaftar di sistem.' });
      return;
    }

    const cleanClassName = isNonEmptyString(className, 32)
      ? className.trim()
      : DEFAULT_CLASS_NAME;
    const classStudentCount = db.students.filter(
      (s) => s.className.toLowerCase() === cleanClassName.toLowerCase(),
    ).length;

    if (classStudentCount >= MAX_STUDENTS_PER_CLASS) {
      res.status(409).json({
        error: `Kapasitas Kelas ${cleanClassName} sudah penuh (maksimal ${MAX_STUDENTS_PER_CLASS} siswa).`,
      });
      return;
    }

    const newStudent: StudentRecord = {
      nis: cleanNis,
      name: name.trim(),
      birthDate: birthDate.trim(),
      className: cleanClassName,
      parentName: parentName.trim(),
      homeroomTeacher: isNonEmptyString(homeroomTeacher, 120)
        ? homeroomTeacher.trim()
        : 'Ibu Ratna Dewi, S.Pd.',
      semester: isNonEmptyString(semester, 32) ? semester.trim() : 'Ganjil',
      academicYear: isNonEmptyString(academicYear, 32)
        ? academicYear.trim()
        : db.schoolSettings.academicYear,
      schoolName: isNonEmptyString(schoolName, 120)
        ? schoolName.trim()
        : db.schoolSettings.schoolName,
      homeroomNote: 'Siswa Kelas 6 terdaftar pada semester berjalan.',
      raporPublished: false,
      raporPublishedAt: null,
    };

    db.students.push(newStudent);
    saveDatabase(db);

    res.status(201).json(newStudent);
  },
);

app.delete(
  '/api/teacher/students/:nis',
  requireRole('teacher'),
  (req: AuthenticatedRequest, res: Response) => {
    const cleanNis = req.params.nis;
    const idx = db.students.findIndex((s) => s.nis === cleanNis);
    if (idx === -1) {
      res.status(404).json({ error: 'Siswa tidak ditemukan.' });
      return;
    }

    const [removed] = db.students.splice(idx, 1);
    db.learningScores = db.learningScores.filter((l) => l.nis !== cleanNis);
    db.grades = db.grades.filter((g) => g.nis !== cleanNis);
    db.progressHistory = db.progressHistory.filter((p) => p.nis !== cleanNis);
    db.attendance = db.attendance.filter((a) => a.nis !== cleanNis);
    db.messages = db.messages.filter((m) => m.nis !== cleanNis);
    db.notifications = db.notifications.filter((n) => n.nis !== cleanNis);
    saveDatabase(db);

    res.json({ deletedNis: removed.nis });
  },
);

app.put(
  '/api/teacher/students/:nis/note',
  requireRole('teacher'),
  (req: AuthenticatedRequest, res: Response) => {
    const cleanNis = req.params.nis;
    const student = db.students.find((s) => s.nis === cleanNis);
    if (!student) {
      res.status(404).json({ error: 'Siswa tidak ditemukan.' });
      return;
    }

    const { homeroomNote } = req.body as { homeroomNote?: unknown };
    if (!isNonEmptyString(homeroomNote, 1200)) {
      res.status(400).json({ error: 'Catatan wali kelas tidak boleh kosong (maksimal 1200 karakter).' });
      return;
    }

    student.homeroomNote = homeroomNote.trim();

    const notif: AppNotification = {
      id: `n-${crypto.randomUUID()}`,
      nis: cleanNis,
      type: 'note',
      title: 'Catatan Wali Kelas Diperbarui',
      message: `${student.homeroomTeacher} memperbarui catatan perkembangan belajar untuk ${student.name}.`,
      createdAt: new Date().toISOString(),
      read: false,
    };
    db.notifications.unshift(notif);
    saveDatabase(db);

    broadcastToStudentAndTeachers(cleanNis, {
      type: 'note:updated',
      nis: cleanNis,
      homeroomNote: student.homeroomNote,
      notification: notif,
    });

    res.json({ student, notification: notif });
  },
);

app.post(
  '/api/teacher/learning-scores',
  requireRole('teacher'),
  (req: AuthenticatedRequest, res: Response) => {
    const {
      nis,
      subject,
      assessmentType,
      title,
      score,
      kkm,
      teacherName,
      note,
      date,
    } = req.body as Record<string, unknown>;

    if (
      typeof nis !== 'string' ||
      !isNonEmptyString(subject, 100) ||
      typeof assessmentType !== 'string' ||
      !VALID_LEARNING_SCORE_TYPES.includes(assessmentType as LearningScoreType) ||
      !isNonEmptyString(title, 160) ||
      !isValidScore(score) ||
      !isValidScore(kkm) ||
      !isNonEmptyString(teacherName, 120) ||
      typeof date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date.trim()) ||
      (note !== undefined && (typeof note !== 'string' || note.trim().length > 400))
    ) {
      res.status(400).json({
        error: 'Data nilai pembelajaran tidak valid. Pastikan nilai 0–100 dan seluruh kolom terisi.',
      });
      return;
    }

    const student = db.students.find((s) => s.nis === nis.trim());
    if (!student) {
      res.status(404).json({ error: 'Siswa dengan NIS tersebut tidak ditemukan.' });
      return;
    }

    const now = new Date().toISOString();
    const cleanSubject = subject.trim();
    const cleanTitle = title.trim();
    const cleanNote =
      typeof note === 'string' && note.trim().length > 0
        ? note.trim()
        : score >= kkm
        ? 'Tuntas sesuai capaian pembelajaran.'
        : 'Perlu pendampingan tambahan pada materi ini.';

    const entry: LearningScoreEntry = {
      id: `ls-${crypto.randomUUID()}`,
      nis: student.nis,
      subject: cleanSubject,
      assessmentType: assessmentType as LearningScoreType,
      title: cleanTitle,
      score,
      kkm,
      teacherName: teacherName.trim(),
      note: cleanNote,
      date: date.trim(),
      createdAt: now,
    };

    db.learningScores.unshift(entry);

    const recentScores = db.learningScores
      .filter((l) => l.nis === student.nis)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, MAX_PARENT_LEARNING_SCORES);
    const avg =
      recentScores.length > 0
        ? Number(
            (recentScores.reduce((acc, item) => acc + item.score, 0) / recentScores.length).toFixed(
              1,
            ),
          )
        : score;
    updateProgressSnapshot(student.nis, avg, now);

    const notif: AppNotification = {
      id: `n-${crypto.randomUUID()}`,
      nis: student.nis,
      type: 'grade',
      title: `Nilai Pembelajaran Baru: ${cleanSubject}`,
      message: `${assessmentType} (${cleanTitle}) — Nilai ${score} (KKM ${kkm}).`,
      createdAt: now,
      read: false,
    };
    db.notifications.unshift(notif);
    saveDatabase(db);

    const studentProgress = db.progressHistory.filter((p) => p.nis === student.nis);
    broadcastToStudentAndTeachers(student.nis, {
      type: 'learningScore:created',
      nis: student.nis,
      learningScore: entry,
      progressHistory: studentProgress,
      notification: notif,
    });

    res.status(201).json({
      learningScore: entry,
      progressHistory: studentProgress,
      notification: notif,
    });
  },
);

app.post(
  '/api/teacher/learning-scores/bulk',
  requireRole('teacher'),
  (req: AuthenticatedRequest, res: Response) => {
    const {
      subject,
      assessmentType,
      title,
      kkm,
      teacherName,
      date,
      defaultNote,
      entries,
    } = req.body as {
      subject?: unknown;
      assessmentType?: unknown;
      title?: unknown;
      kkm?: unknown;
      teacherName?: unknown;
      date?: unknown;
      defaultNote?: unknown;
      entries?: unknown;
    };

    if (
      !isNonEmptyString(subject, 100) ||
      typeof assessmentType !== 'string' ||
      !VALID_LEARNING_SCORE_TYPES.includes(assessmentType as LearningScoreType) ||
      !isNonEmptyString(title, 160) ||
      !isValidScore(kkm) ||
      !isNonEmptyString(teacherName, 120) ||
      typeof date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date.trim()) ||
      (defaultNote !== undefined &&
        (typeof defaultNote !== 'string' || defaultNote.trim().length > 400)) ||
      !Array.isArray(entries) ||
      entries.length === 0 ||
      entries.length > 50
    ) {
      res.status(400).json({
        error:
          'Data nilai pembelajaran kelompok tidak valid. Lengkapi mapel, jenis, judul, tanggal, KKM, dan daftar siswa.',
      });
      return;
    }

    const cleanSubject = subject.trim();
    const cleanTitle = title.trim();
    const cleanTeacher = teacherName.trim();
    const cleanDate = date.trim();
    const fallbackNote = typeof defaultNote === 'string' ? defaultNote.trim() : '';

    const normalizedMap = new Map<
      string,
      { student: StudentRecord; score: number; note: string }
    >();

    for (const rawEntry of entries) {
      if (!rawEntry || typeof rawEntry !== 'object') {
        res.status(400).json({ error: 'Format baris nilai siswa tidak valid.' });
        return;
      }
      const { nis, score, note } = rawEntry as Record<string, unknown>;
      if (
        typeof nis !== 'string' ||
        !isValidScore(score) ||
        (note !== undefined && (typeof note !== 'string' || note.trim().length > 400))
      ) {
        res.status(400).json({ error: 'Nilai setiap siswa wajib berada di antara 0 hingga 100.' });
        return;
      }
      const student = db.students.find((s) => s.nis === nis.trim());
      if (!student) {
        res.status(404).json({ error: `Siswa dengan NIS ${nis.trim()} tidak ditemukan.` });
        return;
      }
      const rowNote = typeof note === 'string' && note.trim().length > 0 ? note.trim() : fallbackNote;
      const finalNote =
        rowNote ||
        (score >= kkm
          ? 'Tuntas sesuai capaian pembelajaran.'
          : 'Perlu pendampingan tambahan pada materi ini.');

      normalizedMap.set(student.nis, { student, score, note: finalNote });
    }

    const baseTime = Date.now();
    const savedEntries: LearningScoreEntry[] = [];
    const broadcasts: Array<{
      nis: string;
      learningScore: LearningScoreEntry;
      progressHistory: typeof db.progressHistory;
      notification: AppNotification;
    }> = [];

    let offsetMs = 0;
    for (const { student, score, note } of normalizedMap.values()) {
      const now = new Date(baseTime + offsetMs++).toISOString();
      const entry: LearningScoreEntry = {
        id: `ls-${crypto.randomUUID()}`,
        nis: student.nis,
        subject: cleanSubject,
        assessmentType: assessmentType as LearningScoreType,
        title: cleanTitle,
        score,
        kkm,
        teacherName: cleanTeacher,
        note,
        date: cleanDate,
        createdAt: now,
      };
      db.learningScores.unshift(entry);
      savedEntries.push(entry);

      const recentScores = db.learningScores
        .filter((l) => l.nis === student.nis)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, MAX_PARENT_LEARNING_SCORES);
      const avg =
        recentScores.length > 0
          ? Number(
              (recentScores.reduce((acc, item) => acc + item.score, 0) / recentScores.length).toFixed(
                1,
              ),
            )
          : score;
      updateProgressSnapshot(student.nis, avg, now);

      const notif: AppNotification = {
        id: `n-${crypto.randomUUID()}`,
        nis: student.nis,
        type: 'grade',
        title: `Nilai Pembelajaran Baru: ${cleanSubject}`,
        message: `${assessmentType} (${cleanTitle}) — Nilai ${score} (KKM ${kkm}).`,
        createdAt: now,
        read: false,
      };
      db.notifications.unshift(notif);

      broadcasts.push({
        nis: student.nis,
        learningScore: entry,
        progressHistory: db.progressHistory.filter((p) => p.nis === student.nis),
        notification: notif,
      });
    }

    saveDatabase(db);

    for (const item of broadcasts) {
      broadcastToStudentAndTeachers(item.nis, {
        type: 'learningScore:created',
        nis: item.nis,
        learningScore: item.learningScore,
        progressHistory: item.progressHistory,
        notification: item.notification,
      });
    }

    res.status(201).json({
      learningScores: savedEntries,
      count: savedEntries.length,
    });
  },
);

app.delete(
  '/api/teacher/learning-scores/:id',
  requireRole('teacher'),
  (req: AuthenticatedRequest, res: Response) => {
    const idx = db.learningScores.findIndex((l) => l.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Data nilai pembelajaran tidak ditemukan.' });
      return;
    }
    const [removed] = db.learningScores.splice(idx, 1);
    saveDatabase(db);

    broadcastToStudentAndTeachers(removed.nis, {
      type: 'learningScore:deleted',
      nis: removed.nis,
      learningScoreId: removed.id,
    });

    res.json({ deletedId: removed.id });
  },
);

app.put(
  '/api/teacher/students/:nis/rapor-publish',
  requireRole('teacher'),
  (req: AuthenticatedRequest, res: Response) => {
    const cleanNis = req.params.nis;
    const student = db.students.find((s) => s.nis === cleanNis);
    if (!student) {
      res.status(404).json({ error: 'Siswa tidak ditemukan.' });
      return;
    }

    const { published } = req.body as { published?: unknown };
    if (typeof published !== 'boolean') {
      res.status(400).json({ error: 'Status publikasi rapor harus berupa boolean.' });
      return;
    }

    const now = new Date().toISOString();
    student.raporPublished = published;
    student.raporPublishedAt = published ? now : null;

    let notif: AppNotification | undefined;
    if (published) {
      notif = {
        id: `n-${crypto.randomUUID()}`,
        nis: cleanNis,
        type: 'rapor',
        title: 'Rapor Nilai Semester Dipublikasikan',
        message: `${student.homeroomTeacher} telah mempublikasikan Rapor Nilai Semester ${student.semester} untuk ${student.name}.`,
        createdAt: now,
        read: false,
      };
      db.notifications.unshift(notif);
    }

    saveDatabase(db);

    const publishedGrades = published
      ? db.grades
          .filter((g) => g.nis === cleanNis)
          .sort((a, b) => a.subject.localeCompare(b.subject, 'id'))
      : [];

    broadcastToStudentAndTeachers(cleanNis, {
      type: 'rapor:published',
      nis: cleanNis,
      raporPublished: student.raporPublished,
      raporPublishedAt: student.raporPublishedAt,
      grades: publishedGrades,
      notification: notif,
    });

    res.json({
      student,
      notification: notif ?? null,
    });
  },
);

app.post(
  '/api/teacher/rapor-publish/bulk',
  requireRole('teacher'),
  (req: AuthenticatedRequest, res: Response) => {
    const { className, nisList, published } = req.body as {
      className?: unknown;
      nisList?: unknown;
      published?: unknown;
    };

    if (typeof published !== 'boolean') {
      res.status(400).json({ error: 'Status publikasi rapor tidak valid.' });
      return;
    }

    let targets: StudentRecord[] = [];
    if (Array.isArray(nisList)) {
      if (nisList.length === 0 || nisList.length > 50) {
        res.status(400).json({ error: 'Daftar NIS publikasi tidak valid.' });
        return;
      }
      const cleanSet = new Set(
        nisList.filter((item): item is string => typeof item === 'string').map((n) => n.trim()),
      );
      targets = db.students.filter((s) => cleanSet.has(s.nis));
    } else if (isNonEmptyString(className, 32)) {
      targets = db.students.filter(
        (s) => s.className.toLowerCase() === className.trim().toLowerCase(),
      );
    } else {
      targets = db.students.slice();
    }

    if (targets.length === 0) {
      res.status(404).json({ error: 'Tidak ada siswa yang sesuai untuk dipublikasikan.' });
      return;
    }

    const now = new Date().toISOString();
    const broadcasts: Array<{
      nis: string;
      raporPublished: boolean;
      raporPublishedAt: string | null;
      grades: SubjectGrade[];
      notification?: AppNotification;
    }> = [];

    for (const student of targets) {
      student.raporPublished = published;
      student.raporPublishedAt = published ? now : null;

      let notif: AppNotification | undefined;
      if (published) {
        notif = {
          id: `n-${crypto.randomUUID()}`,
          nis: student.nis,
          type: 'rapor',
          title: 'Rapor Nilai Semester Dipublikasikan',
          message: `${student.homeroomTeacher} telah mempublikasikan Rapor Nilai Semester ${student.semester} untuk ${student.name}.`,
          createdAt: now,
          read: false,
        };
        db.notifications.unshift(notif);
      }

      broadcasts.push({
        nis: student.nis,
        raporPublished: student.raporPublished,
        raporPublishedAt: student.raporPublishedAt,
        grades: published
          ? db.grades
              .filter((g) => g.nis === student.nis)
              .sort((a, b) => a.subject.localeCompare(b.subject, 'id'))
          : [],
        notification: notif,
      });
    }

    saveDatabase(db);

    for (const item of broadcasts) {
      broadcastToStudentAndTeachers(item.nis, {
        type: 'rapor:published',
        nis: item.nis,
        raporPublished: item.raporPublished,
        raporPublishedAt: item.raporPublishedAt,
        grades: item.grades,
        notification: item.notification,
      });
    }

    res.json({
      updatedCount: targets.length,
      raporPublished: published,
      raporPublishedAt: published ? now : null,
      students: targets,
    });
  },
);

app.post(
  '/api/teacher/grades',
  requireRole('teacher'),
  (req: AuthenticatedRequest, res: Response) => {
    const {
      id,
      nis,
      subject,
      teacherName,
      kkm,
      tugas,
      uh,
      uts,
      uas,
      description,
    } = req.body as Record<string, unknown>;

    if (
      typeof nis !== 'string' ||
      !isNonEmptyString(subject, 100) ||
      !isNonEmptyString(teacherName, 120) ||
      !isValidScore(kkm) ||
      !isValidScore(tugas) ||
      !isValidScore(uh) ||
      !isValidScore(uts) ||
      !isValidScore(uas) ||
      !isNonEmptyString(description, 600)
    ) {
      res.status(400).json({
        error: 'Data nilai tidak valid. Pastikan semua komponen nilai antara 0 hingga 100.',
      });
      return;
    }

    const student = db.students.find((s) => s.nis === nis.trim());
    if (!student) {
      res.status(404).json({ error: 'Siswa dengan NIS tersebut tidak ditemukan.' });
      return;
    }

    const cleanNis = student.nis;
    const cleanSubject = subject.trim();
    const finalScore = computeFinalScore(tugas, uh, uts, uas);
    const predicate = computePredicate(finalScore);
    const now = new Date().toISOString();

    let savedGrade: SubjectGrade;
    const existingIndex =
      typeof id === 'string' && id.trim().length > 0
        ? db.grades.findIndex((g) => g.id === id.trim() && g.nis === cleanNis)
        : db.grades.findIndex(
            (g) =>
              g.nis === cleanNis &&
              g.subject.toLowerCase() === cleanSubject.toLowerCase(),
          );

    const isUpdate = existingIndex >= 0;

    if (isUpdate) {
      savedGrade = {
        ...db.grades[existingIndex],
        subject: cleanSubject,
        teacherName: teacherName.trim(),
        kkm,
        tugas,
        uh,
        uts,
        uas,
        finalScore,
        predicate,
        description: description.trim(),
        updatedAt: now,
      };
      db.grades[existingIndex] = savedGrade;
    } else {
      savedGrade = {
        id: `g-${crypto.randomUUID()}`,
        nis: cleanNis,
        subject: cleanSubject,
        teacherName: teacherName.trim(),
        kkm,
        tugas,
        uh,
        uts,
        uas,
        finalScore,
        predicate,
        description: description.trim(),
        updatedAt: now,
      };
      db.grades.push(savedGrade);
    }

    const studentGrades = db.grades.filter((g) => g.nis === cleanNis);
    if (student.raporPublished) {
      const avg =
        studentGrades.length > 0
          ? Number(
              (
                studentGrades.reduce((acc, g) => acc + g.finalScore, 0) /
                studentGrades.length
              ).toFixed(1),
            )
          : finalScore;
      updateProgressSnapshot(cleanNis, avg, now);
    }

    let notif: AppNotification | undefined;
    if (student.raporPublished) {
      notif = {
        id: `n-${crypto.randomUUID()}`,
        nis: cleanNis,
        type: 'rapor',
        title: isUpdate ? `Pembaruan Rapor: ${cleanSubject}` : `Rapor Mapel Baru: ${cleanSubject}`,
        message: `${student.homeroomTeacher} ${isUpdate ? 'memperbarui' : 'menambahkan'} nilai rapor ${cleanSubject} — Nilai Akhir ${finalScore} (Predikat ${predicate}).`,
        createdAt: now,
        read: false,
      };
      db.notifications.unshift(notif);
    }

    saveDatabase(db);

    const studentProgress = db.progressHistory.filter((p) => p.nis === cleanNis);
    if (student.raporPublished) {
      broadcastToStudentAndTeachers(cleanNis, {
        type: 'grade:updated',
        nis: cleanNis,
        grade: savedGrade,
        progressHistory: studentProgress,
        notification: notif,
      });
    }

    res.status(isUpdate ? 200 : 201).json({
      grade: savedGrade,
      progressHistory: studentProgress,
      notification: notif ?? null,
    });
  },
);

app.post(
  '/api/teacher/grades/bulk',
  requireRole('teacher'),
  (req: AuthenticatedRequest, res: Response) => {
    const { subject, teacherName, kkm, defaultDescription, entries } = req.body as {
      subject?: unknown;
      teacherName?: unknown;
      kkm?: unknown;
      defaultDescription?: unknown;
      entries?: unknown;
    };

    if (
      !isNonEmptyString(subject, 100) ||
      !isNonEmptyString(teacherName, 120) ||
      !isValidScore(kkm) ||
      (defaultDescription !== undefined &&
        (typeof defaultDescription !== 'string' || defaultDescription.trim().length > 600)) ||
      !Array.isArray(entries) ||
      entries.length === 0 ||
      entries.length > 50
    ) {
      res.status(400).json({
        error:
          'Data nilai rapor kelompok tidak valid. Pastikan mata pelajaran, guru, KKM, dan daftar siswa terisi benar.',
      });
      return;
    }

    const cleanSubject = subject.trim();
    const cleanTeacher = teacherName.trim();
    const fallbackDescription =
      typeof defaultDescription === 'string' && defaultDescription.trim().length > 0
        ? defaultDescription.trim()
        : `Menunjukkan penguasaan kompetensi yang baik pada mata pelajaran ${cleanSubject}.`;

    const normalizedMap = new Map<
      string,
      {
        student: StudentRecord;
        tugas: number;
        uh: number;
        uts: number;
        uas: number;
        description: string;
      }
    >();

    for (const rawEntry of entries) {
      if (!rawEntry || typeof rawEntry !== 'object') {
        res.status(400).json({ error: 'Format entri nilai siswa tidak valid.' });
        return;
      }
      const { nis, tugas, uh, uts, uas, description } = rawEntry as Record<string, unknown>;
      if (
        typeof nis !== 'string' ||
        !isValidScore(tugas) ||
        !isValidScore(uh) ||
        !isValidScore(uts) ||
        !isValidScore(uas) ||
        (description !== undefined &&
          (typeof description !== 'string' || description.trim().length > 600))
      ) {
        res.status(400).json({
          error: 'Semua komponen nilai (Tugas, UH, UTS, UAS) wajib bernilai antara 0 hingga 100.',
        });
        return;
      }
      const student = db.students.find((s) => s.nis === nis.trim());
      if (!student) {
        res.status(404).json({ error: `Siswa dengan NIS ${nis.trim()} tidak ditemukan.` });
        return;
      }
      const cleanDesc =
        typeof description === 'string' && description.trim().length > 0
          ? description.trim()
          : fallbackDescription;

      normalizedMap.set(student.nis, {
        student,
        tugas,
        uh,
        uts,
        uas,
        description: cleanDesc,
      });
    }

    const now = new Date().toISOString();
    const savedGrades: SubjectGrade[] = [];
    const broadcasts: Array<{
      nis: string;
      grade: SubjectGrade;
      progressHistory: typeof db.progressHistory;
      notification: AppNotification;
    }> = [];

    for (const { student, tugas, uh, uts, uas, description } of normalizedMap.values()) {
      const cleanNis = student.nis;
      const finalScore = computeFinalScore(tugas, uh, uts, uas);
      const predicate = computePredicate(finalScore);
      const existingIndex = db.grades.findIndex(
        (g) => g.nis === cleanNis && g.subject.toLowerCase() === cleanSubject.toLowerCase(),
      );
      const isUpdate = existingIndex >= 0;

      let savedGrade: SubjectGrade;
      if (isUpdate) {
        savedGrade = {
          ...db.grades[existingIndex],
          subject: cleanSubject,
          teacherName: cleanTeacher,
          kkm,
          tugas,
          uh,
          uts,
          uas,
          finalScore,
          predicate,
          description,
          updatedAt: now,
        };
        db.grades[existingIndex] = savedGrade;
      } else {
        savedGrade = {
          id: `g-${crypto.randomUUID()}`,
          nis: cleanNis,
          subject: cleanSubject,
          teacherName: cleanTeacher,
          kkm,
          tugas,
          uh,
          uts,
          uas,
          finalScore,
          predicate,
          description,
          updatedAt: now,
        };
        db.grades.push(savedGrade);
      }

      savedGrades.push(savedGrade);

      if (student.raporPublished) {
        const studentGrades = db.grades.filter((g) => g.nis === cleanNis);
        const avg =
          studentGrades.length > 0
            ? Number(
                (
                  studentGrades.reduce((acc, g) => acc + g.finalScore, 0) /
                  studentGrades.length
                ).toFixed(1),
              )
            : finalScore;
        updateProgressSnapshot(cleanNis, avg, now);

        const notif: AppNotification = {
          id: `n-${crypto.randomUUID()}`,
          nis: cleanNis,
          type: 'rapor',
          title: isUpdate ? `Pembaruan Rapor: ${cleanSubject}` : `Rapor Mapel Baru: ${cleanSubject}`,
          message: `${student.homeroomTeacher} ${isUpdate ? 'memperbarui' : 'menambahkan'} nilai rapor ${cleanSubject} — Nilai Akhir ${finalScore} (Predikat ${predicate}).`,
          createdAt: now,
          read: false,
        };
        db.notifications.unshift(notif);

        broadcasts.push({
          nis: cleanNis,
          grade: savedGrade,
          progressHistory: db.progressHistory.filter((p) => p.nis === cleanNis),
          notification: notif,
        });
      }
    }

    saveDatabase(db);

    for (const item of broadcasts) {
      broadcastToStudentAndTeachers(item.nis, {
        type: 'grade:updated',
        nis: item.nis,
        grade: item.grade,
        progressHistory: item.progressHistory,
        notification: item.notification,
      });
    }

    res.status(200).json({
      grades: savedGrades,
      count: savedGrades.length,
    });
  },
);

app.delete(
  '/api/teacher/grades/:id',
  requireRole('teacher'),
  (req: AuthenticatedRequest, res: Response) => {
    const idx = db.grades.findIndex((g) => g.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Data nilai tidak ditemukan.' });
      return;
    }
    const [removed] = db.grades.splice(idx, 1);
    const student = db.students.find((s) => s.nis === removed.nis);
    saveDatabase(db);

    if (student?.raporPublished) {
      broadcastToStudentAndTeachers(removed.nis, {
        type: 'grade:deleted',
        nis: removed.nis,
        gradeId: removed.id,
      });
    }

    res.json({ deletedId: removed.id });
  },
);

app.post(
  '/api/teacher/attendance',
  requireRole('teacher'),
  (req: AuthenticatedRequest, res: Response) => {
    const { nis, date, status, note } = req.body as {
      nis?: unknown;
      date?: unknown;
      status?: unknown;
      note?: unknown;
    };

    if (
      typeof nis !== 'string' ||
      typeof date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date.trim()) ||
      typeof status !== 'string' ||
      !VALID_ATTENDANCE.includes(status as AttendanceStatus) ||
      typeof note !== 'string' ||
      note.trim().length > 300
    ) {
      res.status(400).json({ error: 'Data absensi harian tidak valid.' });
      return;
    }

    const student = db.students.find((s) => s.nis === nis.trim());
    if (!student) {
      res.status(404).json({ error: 'Siswa tidak ditemukan.' });
      return;
    }

    const cleanNis = student.nis;
    const cleanDate = date.trim();
    const cleanStatus = status as AttendanceStatus;
    const cleanNote = note.trim() || (cleanStatus === 'Hadir' ? 'Tepat waktu' : '-');
    const now = new Date().toISOString();

    const existingIndex = db.attendance.findIndex(
      (a) => a.nis === cleanNis && a.date === cleanDate,
    );

    let savedRecord: AttendanceRecord;
    if (existingIndex >= 0) {
      savedRecord = {
        ...db.attendance[existingIndex],
        status: cleanStatus,
        note: cleanNote,
        recordedBy: student.homeroomTeacher,
        updatedAt: now,
      };
      db.attendance[existingIndex] = savedRecord;
    } else {
      savedRecord = {
        id: `a-${crypto.randomUUID()}`,
        nis: cleanNis,
        date: cleanDate,
        status: cleanStatus,
        note: cleanNote,
        recordedBy: student.homeroomTeacher,
        updatedAt: now,
      };
      db.attendance.push(savedRecord);
    }

    const notif: AppNotification = {
      id: `n-${crypto.randomUUID()}`,
      nis: cleanNis,
      type: 'attendance',
      title: `Absensi Harian: ${cleanStatus}`,
      message: `Kehadiran tanggal ${cleanDate} tercatat ${cleanStatus} (${cleanNote}).`,
      createdAt: now,
      read: false,
    };
    db.notifications.unshift(notif);
    saveDatabase(db);

    broadcastToStudentAndTeachers(cleanNis, {
      type: 'attendance:updated',
      nis: cleanNis,
      record: savedRecord,
      notification: notif,
    });

    res.status(existingIndex >= 0 ? 200 : 201).json({
      record: savedRecord,
      notification: notif,
    });
  },
);

app.post(
  '/api/teacher/attendance/bulk',
  requireRole('teacher'),
  (req: AuthenticatedRequest, res: Response) => {
    const { date, entries } = req.body as {
      date?: unknown;
      entries?: unknown;
    };

    if (
      typeof date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date.trim()) ||
      !Array.isArray(entries) ||
      entries.length === 0 ||
      entries.length > 50
    ) {
      res.status(400).json({
        error: 'Data absensi massal tidak valid. Pilih tanggal dan minimal satu siswa.',
      });
      return;
    }

    const cleanDate = date.trim();
    const normalizedMap = new Map<
      string,
      { student: StudentRecord; status: AttendanceStatus; note: string }
    >();

    for (const rawEntry of entries) {
      if (!rawEntry || typeof rawEntry !== 'object') {
        res.status(400).json({ error: 'Format baris absensi siswa tidak valid.' });
        return;
      }
      const { nis, status, note } = rawEntry as {
        nis?: unknown;
        status?: unknown;
        note?: unknown;
      };
      if (
        typeof nis !== 'string' ||
        typeof status !== 'string' ||
        !VALID_ATTENDANCE.includes(status as AttendanceStatus) ||
        (note !== undefined && (typeof note !== 'string' || note.trim().length > 300))
      ) {
        res.status(400).json({ error: 'Status atau keterangan absensi siswa tidak valid.' });
        return;
      }

      const student = db.students.find((s) => s.nis === nis.trim());
      if (!student) {
        res.status(404).json({ error: `Siswa dengan NIS ${nis.trim()} tidak ditemukan.` });
        return;
      }

      const cleanStatus = status as AttendanceStatus;
      const rawNote = typeof note === 'string' ? note.trim() : '';
      const cleanNote = rawNote || (cleanStatus === 'Hadir' ? 'Tepat waktu' : '-');
      normalizedMap.set(student.nis, { student, status: cleanStatus, note: cleanNote });
    }

    const now = new Date().toISOString();
    const savedRecords: AttendanceRecord[] = [];
    const broadcasts: Array<{
      nis: string;
      record: AttendanceRecord;
      notification: AppNotification;
    }> = [];

    for (const { student, status, note } of normalizedMap.values()) {
      const cleanNis = student.nis;
      const existingIndex = db.attendance.findIndex(
        (a) => a.nis === cleanNis && a.date === cleanDate,
      );

      let savedRecord: AttendanceRecord;
      if (existingIndex >= 0) {
        savedRecord = {
          ...db.attendance[existingIndex],
          status,
          note,
          recordedBy: student.homeroomTeacher,
          updatedAt: now,
        };
        db.attendance[existingIndex] = savedRecord;
      } else {
        savedRecord = {
          id: `a-${crypto.randomUUID()}`,
          nis: cleanNis,
          date: cleanDate,
          status,
          note,
          recordedBy: student.homeroomTeacher,
          updatedAt: now,
        };
        db.attendance.push(savedRecord);
      }

      const notif: AppNotification = {
        id: `n-${crypto.randomUUID()}`,
        nis: cleanNis,
        type: 'attendance',
        title: `Absensi Harian: ${status}`,
        message: `Kehadiran tanggal ${cleanDate} tercatat ${status} (${note}).`,
        createdAt: now,
        read: false,
      };
      db.notifications.unshift(notif);
      savedRecords.push(savedRecord);
      broadcasts.push({
        nis: cleanNis,
        record: savedRecord,
        notification: notif,
      });
    }

    saveDatabase(db);

    for (const item of broadcasts) {
      broadcastToStudentAndTeachers(item.nis, {
        type: 'attendance:updated',
        nis: item.nis,
        record: item.record,
        notification: item.notification,
      });
    }

    res.status(200).json({
      records: savedRecords,
      count: savedRecords.length,
    });
  },
);

app.post(
  '/api/teacher/schedule',
  requireRole('teacher'),
  (req: AuthenticatedRequest, res: Response) => {
    const { className, day, startTime, endTime, subject, teacher, room } = req.body as Record<
      string,
      unknown
    >;

    if (
      !isNonEmptyString(className, 32) ||
      typeof day !== 'string' ||
      !VALID_DAYS.includes(day as DayOfWeek) ||
      typeof startTime !== 'string' ||
      !/^\d{2}:\d{2}$/.test(startTime.trim()) ||
      typeof endTime !== 'string' ||
      !/^\d{2}:\d{2}$/.test(endTime.trim()) ||
      !isNonEmptyString(subject, 100) ||
      !isNonEmptyString(teacher, 120) ||
      !isNonEmptyString(room, 64)
    ) {
      res.status(400).json({ error: 'Data jadwal pelajaran tidak valid.' });
      return;
    }

    const item: ScheduleItem = {
      id: `s-${crypto.randomUUID()}`,
      className: className.trim(),
      day: day as DayOfWeek,
      startTime: startTime.trim(),
      endTime: endTime.trim(),
      subject: subject.trim(),
      teacher: teacher.trim(),
      room: room.trim(),
    };

    db.schedule.push(item);
    saveDatabase(db);

    broadcastToClassAndTeachers(item.className, {
      type: 'schedule:updated',
      className: item.className,
      schedule: db.schedule.filter((s) => s.className === item.className),
    });

    res.status(201).json(item);
  },
);

app.delete(
  '/api/teacher/schedule/:id',
  requireRole('teacher'),
  (req: AuthenticatedRequest, res: Response) => {
    const idx = db.schedule.findIndex((s) => s.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Jadwal tidak ditemukan.' });
      return;
    }
    const [removed] = db.schedule.splice(idx, 1);
    saveDatabase(db);

    broadcastToClassAndTeachers(removed.className, {
      type: 'schedule:updated',
      className: removed.className,
      schedule: db.schedule.filter((s) => s.className === removed.className),
    });

    res.json({ deletedId: removed.id });
  },
);

app.post(
  '/api/teacher/messages',
  requireRole('teacher'),
  (req: AuthenticatedRequest, res: Response) => {
    const { nis, category, content } = req.body as {
      nis?: unknown;
      category?: unknown;
      content?: unknown;
    };

    if (
      typeof nis !== 'string' ||
      typeof category !== 'string' ||
      !VALID_CATEGORIES.includes(category as MessageCategory) ||
      !isNonEmptyString(content, 1000)
    ) {
      res.status(400).json({ error: 'Pesan tidak valid.' });
      return;
    }

    const student = db.students.find((s) => s.nis === nis.trim());
    if (!student) {
      res.status(404).json({ error: 'Siswa tidak ditemukan.' });
      return;
    }

    const now = new Date().toISOString();
    const newMsg: ParentTeacherMessage = {
      id: `m-${crypto.randomUUID()}`,
      nis: student.nis,
      senderRole: 'teacher',
      senderName: student.homeroomTeacher,
      category: category as MessageCategory,
      content: content.trim(),
      createdAt: now,
    };

    const notif: AppNotification = {
      id: `n-${crypto.randomUUID()}`,
      nis: student.nis,
      type: 'message',
      title: `Pesan Baru dari Wali Kelas`,
      message: `${student.homeroomTeacher}: "${content.trim().slice(0, 90)}${content.trim().length > 90 ? '...' : ''}"`,
      createdAt: now,
      read: false,
    };

    db.messages.push(newMsg);
    db.notifications.unshift(notif);
    saveDatabase(db);

    broadcastToStudentAndTeachers(student.nis, {
      type: 'message:new',
      nis: student.nis,
      message: newMsg,
      notification: notif,
    });

    res.status(201).json({ message: newMsg, notification: notif });
  },
);

async function startServer(): Promise<void> {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`RaporKu server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
