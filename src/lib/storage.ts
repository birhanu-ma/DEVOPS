import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import type { Attachment, AttachmentKind } from './types';

export const STORAGE_DRIVER = process.env.STORAGE_DRIVER || 'local';

export function getUploadDir(): string {
  const configured = process.env.UPLOAD_DIR || './uploads';
  return path.isAbsolute(configured) ? configured : path.resolve(process.cwd(), configured);
}

export function getMaxUploadBytes(): number {
  const mb = Number(process.env.MAX_UPLOAD_MB);
  const effectiveMb = Number.isFinite(mb) && mb > 0 ? mb : 25;
  return effectiveMb * 1024 * 1024;
}

function sanitizeFileName(name: string): string {
  const base = path.basename(name).replace(/[^a-zA-Z0-9._-]/g, '_');
  return base.slice(-80) || 'upload.bin';
}

function isSafeKey(key: string): boolean {
  return Boolean(key) && path.basename(key) === key && !key.includes('..');
}

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.zip': 'application/zip',
  '.md': 'text/markdown; charset=utf-8',
};

export function inferMimeType(fileName: string, fallback = 'application/octet-stream'): string {
  const ext = path.extname(fileName).toLowerCase();
  return MIME_BY_EXT[ext] || fallback;
}

/**
 * Storage abstraction: currently writes to local disk (`UPLOAD_DIR`).
 * When migrating to S3 / MinIO / Cloudflare R2, replace save/read/delete
 * implementations here without changing API routes or UI code.
 */
export async function saveUploadedFile(file: File, kind: AttachmentKind): Promise<Attachment> {
  if (file.size <= 0) {
    throw new Error(`Uploaded ${kind} "${file.name}" is empty.`);
  }
  const maxBytes = getMaxUploadBytes();
  if (file.size > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    throw new Error(`File "${file.name}" exceeds ${maxMb} MB limit.`);
  }
  if (kind === 'image' && file.type && !file.type.startsWith('image/')) {
    throw new Error(`File "${file.name}" must be an image.`);
  }

  const uploadDir = getUploadDir();
  await fs.mkdir(uploadDir, { recursive: true });

  const key = `${crypto.randomUUID()}-${sanitizeFileName(file.name)}`;
  const targetPath = path.join(uploadDir, key);
  const buffer = Buffer.from(await file.arrayBuffer());
  await fs.writeFile(targetPath, buffer);

  const mimeType = file.type || inferMimeType(file.name);
  return {
    key,
    originalName: file.name,
    mimeType,
    size: file.size,
    kind,
    url: `/api/files/${encodeURIComponent(key)}`,
  };
}

export async function readStoredFile(key: string): Promise<{ buffer: Buffer; mimeType: string } | null> {
  if (!isSafeKey(key)) {
    return null;
  }
  const targetPath = path.join(getUploadDir(), key);
  try {
    const buffer = await fs.readFile(targetPath);
    return { buffer, mimeType: inferMimeType(key) };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

export async function deleteStoredFile(key: string): Promise<void> {
  if (!isSafeKey(key)) {
    return;
  }
  const targetPath = path.join(getUploadDir(), key);
  try {
    await fs.unlink(targetPath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw err;
    }
  }
}
