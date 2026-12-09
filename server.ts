import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';

dotenv.config();

const PORT = 3000;
const TEACHER_ADMIN_EMAIL = 'misterdwiharyono@gmail.com';
const UPLOAD_DIR = path.resolve(process.cwd(), 'data', 'uploads');
const CONFIG_PATH = path.resolve(process.cwd(), 'firebase-applet-config.json');

interface FirebaseAppletConfigFile {
  projectId?: string;
}

function loadFirebaseProjectId(): string {
  try {
    const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
    const parsed = JSON.parse(raw) as FirebaseAppletConfigFile;
    if (
      typeof parsed.projectId === 'string' &&
      parsed.projectId.trim().length > 0 &&
      parsed.projectId !== 'remixed-project-id'
    ) {
      return parsed.projectId.trim();
    }
  } catch {
    // Handled below
  }
  throw new Error(
    'firebase-applet-config.json belum dikonfigurasi dengan projectId yang valid.',
  );
}

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: loadFirebaseProjectId() });

interface TeacherRequest extends Request {
  teacherToken?: DecodedIdToken;
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

async function requireTeacherIdToken(
  req: TeacherRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Sesi guru tidak ditemukan. Silakan login kembali.' });
    return;
  }

  try {
    const decoded = await getAuth(adminApp).verifyIdToken(token);
    if (
      decoded.email_verified !== true ||
      typeof decoded.email !== 'string' ||
      decoded.email.toLowerCase() !== TEACHER_ADMIN_EMAIL
    ) {
      res.status(403).json({
        error: 'Hanya akun Wali Kelas terverifikasi yang dapat mengunggah gambar sekolah.',
      });
      return;
    }
    req.teacherToken = decoded;
    next();
  } catch {
    res.status(401).json({
      error: 'Token sesi tidak valid atau kedaluwarsa. Silakan login ulang.',
    });
  }
}

function detectImageExtension(
  buf: Buffer,
): { ext: 'png' | 'jpg' | 'webp'; mime: string } | null {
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
const server = http.createServer(app);

app.get('/api/uploads/:filename', (req: Request, res: Response) => {
  const filename = req.params.filename;
  if (
    typeof filename !== 'string' ||
    !/^school-hero-[a-f0-9-]+\.(png|jpg|webp)$/.test(filename)
  ) {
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

app.post(
  '/api/teacher/school-image',
  express.json({ limit: '5mb' }),
  requireTeacherIdToken,
  (req: TeacherRequest, res: Response) => {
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

    const newFilename = `school-hero-${crypto.randomUUID()}.${detected.ext}`;
    const destPath = path.resolve(UPLOAD_DIR, newFilename);
    if (!destPath.startsWith(UPLOAD_DIR + path.sep)) {
      res.status(400).json({ error: 'Lokasi penyimpanan berkas tidak valid.' });
      return;
    }

    fs.writeFileSync(destPath, buffer);
    res.json({ heroImageUrl: `/api/uploads/${newFilename}` });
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
