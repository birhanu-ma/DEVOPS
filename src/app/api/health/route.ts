import { NextResponse } from 'next/server';
import { getMaxUploadBytes, getS3Summary, getStorageDriver, getUploadDir } from '@/lib/storage';
import { getDataDir } from '@/lib/tasks';

export const dynamic = 'force-dynamic';

export async function GET() {
  const storageDriver = getStorageDriver();
  return NextResponse.json({
    status: 'ok',
    uptimeSeconds: Math.floor(process.uptime()),
    storageDriver,
    ...(storageDriver === 's3'
      ? { s3: getS3Summary() }
      : { uploadDir: getUploadDir() }),
    dataDir: getDataDir(),
    maxUploadMb: Math.round(getMaxUploadBytes() / (1024 * 1024)),
    timestamp: new Date().toISOString(),
  });
}
