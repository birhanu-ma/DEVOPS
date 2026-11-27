import { NextResponse } from 'next/server';
import { getMaxUploadBytes, getUploadDir, STORAGE_DRIVER } from '@/lib/storage';
import { getDataDir } from '@/lib/tasks';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    status: 'ok',
    uptimeSeconds: Math.floor(process.uptime()),
    storageDriver: STORAGE_DRIVER,
    uploadDir: getUploadDir(),
    dataDir: getDataDir(),
    maxUploadMb: Math.round(getMaxUploadBytes() / (1024 * 1024)),
    timestamp: new Date().toISOString(),
  });
}
