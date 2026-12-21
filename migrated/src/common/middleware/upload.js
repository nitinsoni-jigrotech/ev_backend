import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';

const UPLOAD_SUBDIRS = ['kyc', 'bank', 'charger', 'profile', 'vehicles', 'stations'];
const ALLOWED_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.pdf', '.csv', '.txt', '.json', '.pem', '.crt',
]);
const EXT_TO_ALLOWED_MIMES = {
  '.png': ['image/png', 'image/x-png'],
  '.jpg': ['image/jpeg', 'image/jpg', 'image/pjpeg'],
  '.jpeg': ['image/jpeg', 'image/jpg', 'image/pjpeg'],
  '.webp': ['image/webp'],
  '.gif': ['image/gif'],
  '.pdf': ['application/pdf'],
  '.csv': ['text/csv', 'application/csv', 'text/plain'],
  '.txt': ['text/plain'],
  '.json': ['application/json', 'text/json', 'text/plain'],
  '.pem': ['application/x-pem-file', 'application/x-x509-ca-cert', 'text/plain'],
  '.crt': ['application/x-x509-ca-cert', 'application/pkix-cert', 'text/plain'],
};

export function ensureUploadDirs(baseDir = path.resolve(process.cwd(), 'uploads')) {
  const roots = Array.from(new Set([baseDir]));
  for (const dir of roots) {
    try {
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      for (const sub of UPLOAD_SUBDIRS) {
        const subPath = path.join(dir, sub);
        if (!fs.existsSync(subPath)) fs.mkdirSync(subPath, { recursive: true });
      }
    } catch {
      // ignore permission issues
    }
  }
  return roots;
}

export function createUploadMiddleware(baseDir = path.resolve(process.cwd(), 'uploads')) {
  ensureUploadDirs(baseDir);

  const storage = multer.diskStorage({
    destination: (req, _file, cb) => {
      const folder = String(req.query?.folder || req.body?.folder || '')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .toLowerCase();
      const target = UPLOAD_SUBDIRS.includes(folder) ? path.join(baseDir, folder) : baseDir;
      fs.mkdirSync(target, { recursive: true });
      cb(null, target);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.bin';
      cb(null, `${Date.now()}-${crypto.randomUUID()}${safeExt}`);
    },
  });

  return multer({
    storage,
    limits: { fileSize: 20 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      if (ext && !ALLOWED_EXTENSIONS.has(ext)) {
        const err = new Error(`Unsupported file extension: ${ext}`);
        err.statusCode = 400;
        return cb(err);
      }
      const mime = String(file.mimetype || '').toLowerCase().split(';')[0].trim();
      if (ext && mime && mime !== 'application/octet-stream') {
        const allowedMimes = EXT_TO_ALLOWED_MIMES[ext];
        if (allowedMimes && !allowedMimes.includes(mime)) {
          const err = new Error(`MIME type mismatch: '${mime}' is not valid for '${ext}'`);
          err.statusCode = 400;
          return cb(err);
        }
      }
      return cb(null, true);
    },
  });
}

export function uploadsFallbackMiddleware(req, res, next) {
  const url = String(req.originalUrl || req.url || '').split('?')[0];
  if (!url.startsWith('/uploads/')) return next();

  if (/\.(png|jpe?g|webp|gif|svg)$/i.test(url)) {
    const targetUrl =
      url.includes('/profile/') || url.includes('/avatar/')
        ? 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=300&q=80'
        : 'https://images.unsplash.com/photo-1593941707882-a5bba14938c7?auto=format&fit=crop&w=600&q=80';
    return res.status(302).set('Location', targetUrl).end();
  }

  return res.status(404).json({
    success: false,
    statusCode: 404,
    message: `File not found: ${url}`,
    error: 'Not Found',
  });
}
