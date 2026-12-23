import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { Attachment, AttachmentKind } from './types';

export function getStorageDriver(): 'local' | 's3' {
  return process.env.STORAGE_DRIVER?.toLowerCase() === 's3' ? 's3' : 'local';
}

export const STORAGE_DRIVER = getStorageDriver();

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

interface S3Config {
  bucket: string;
  region: string;
  endpoint?: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
  prefix: string;
}

function getS3Config(): S3Config {
  const bucket = (process.env.S3_BUCKET || '').trim();
  const accessKeyId = (process.env.S3_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.S3_SECRET_ACCESS_KEY || '').trim();
  const region = (process.env.S3_REGION || 'us-east-1').trim();
  const endpoint = (process.env.S3_ENDPOINT || '').trim() || undefined;
  const forcePathStyle = process.env.S3_FORCE_PATH_STYLE?.toLowerCase() === 'true';
  const rawPrefix = (process.env.S3_PREFIX || '').trim().replace(/^\/+|\/+$/g, '');
  const prefix = rawPrefix ? `${rawPrefix}/` : '';

  if (!bucket || !accessKeyId || !secretAccessKey) {
    throw new Error(
      'S3 storage is enabled, but S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY must be set in .env.'
    );
  }

  return { bucket, region, endpoint, accessKeyId, secretAccessKey, forcePathStyle, prefix };
}

let cachedS3Client: { signature: string; client: S3Client } | null = null;

function createS3Client(cfg: S3Config): S3Client {
  const signature = `${cfg.endpoint || ''}|${cfg.region}|${cfg.accessKeyId}|${cfg.forcePathStyle}`;
  if (cachedS3Client && cachedS3Client.signature === signature) {
    return cachedS3Client.client;
  }
  const client = new S3Client({
    region: cfg.region,
    endpoint: cfg.endpoint,
    forcePathStyle: cfg.forcePathStyle,
    credentials: {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    },
  });
  cachedS3Client = { signature, client };
  return client;
}

export function getS3Summary(): { bucket: string | null; endpoint: string | null; region: string | null } {
  if (getStorageDriver() !== 's3') {
    return { bucket: null, endpoint: null, region: null };
  }
  return {
    bucket: (process.env.S3_BUCKET || '').trim() || null,
    endpoint: (process.env.S3_ENDPOINT || '').trim() || null,
    region: (process.env.S3_REGION || '').trim() || null,
  };
}

function toS3ObjectKey(key: string, prefix: string): string {
  return `${prefix}${key}`;
}

/**
 * Storage abstraction supporting both local disk (`STORAGE_DRIVER=local`) and
 * any S3-compatible object bucket (`STORAGE_DRIVER=s3`: Telecloud OBS, AWS S3, R2, MinIO).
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

  const key = `${crypto.randomUUID()}-${sanitizeFileName(file.name)}`;
  const buffer = Buffer.from(await file.arrayBuffer());
  const mimeType = file.type || inferMimeType(file.name);

  if (getStorageDriver() === 's3') {
    const cfg = getS3Config();
    const client = createS3Client(cfg);
    await client.send(
      new PutObjectCommand({
        Bucket: cfg.bucket,
        Key: toS3ObjectKey(key, cfg.prefix),
        Body: buffer,
        ContentType: mimeType,
      })
    );
  } else {
    const uploadDir = getUploadDir();
    await fs.mkdir(uploadDir, { recursive: true });
    await fs.writeFile(path.join(uploadDir, key), buffer);
  }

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

  if (getStorageDriver() === 's3') {
    const cfg = getS3Config();
    const client = createS3Client(cfg);
    try {
      const response = await client.send(
        new GetObjectCommand({
          Bucket: cfg.bucket,
          Key: toS3ObjectKey(key, cfg.prefix),
        })
      );
      if (!response.Body) {
        return null;
      }
      const bytes = await response.Body.transformToByteArray();
      return {
        buffer: Buffer.from(bytes),
        mimeType: response.ContentType || inferMimeType(key),
      };
    } catch (err) {
      const name = (err as { name?: string; $metadata?: { httpStatusCode?: number } })?.name;
      const status = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
      if (name === 'NoSuchKey' || status === 404) {
        return null;
      }
      throw err;
    }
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

  if (getStorageDriver() === 's3') {
    const cfg = getS3Config();
    const client = createS3Client(cfg);
    await client.send(
      new DeleteObjectCommand({
        Bucket: cfg.bucket,
        Key: toS3ObjectKey(key, cfg.prefix),
      })
    );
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
